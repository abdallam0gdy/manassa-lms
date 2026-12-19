-- =============================================================================
-- Manassa LMS — Course Studio 2.0 Migration (Standalone SQL Editor Script)
-- =============================================================================
-- Safe & Idempotent (can be re-run safely anytime on an existing database).
-- Run this ONCE in: Supabase Dashboard -> SQL Editor -> New query -> Run.
--
-- What this migration applies:
--   1. Creates `public.course_sections` with strict multi-tenant RLS & indexes.
--   2. Extends `public.lessons` with `section_id`, `item_type` ('video'|'pdf'|'assessment'),
--      `assessment_id`, and `unlock_rule` (making video_id/video_provider nullable).
--   3. Safely auto-migrates any existing unsectioned lessons into real sections.
--   4. Adds server-side unlock-rule engine (`evaluate_unlock_rule`, `has_met_item_unlock_rules`,
--      `is_enrolled_for_assessment`) and updates RLS on `lessons` & `assessments`.
--   5. Upgrades RPCs: `get_public_course_preview`, `sync_lesson_watch_progress`,
--      `start_or_resume_assessment`, `submit_assessment`, `verify_lesson_pdf_access`,
--      and `get_course_curriculum`.
--   6. Reloads PostgREST schema cache automatically.
-- =============================================================================

-- =============================================================================
-- SECTION 10B: COURSE STUDIO 2.0 (SECTIONS, POLYMORPHIC ITEMS & UNLOCK RULES)
-- =============================================================================

-- 1. First-Class Course Sections Table (الأقسام / الوحدات)
CREATE TABLE IF NOT EXISTS public.course_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  order_index integer NOT NULL DEFAULT 0,
  unlock_rule jsonb DEFAULT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_sections_course_order
  ON public.course_sections (tenant_id, course_id, order_index, created_at);

ALTER TABLE public.course_sections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "course_sections_select_tenant" ON public.course_sections;
CREATE POLICY "course_sections_select_tenant"
  ON public.course_sections
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (
      public.is_tenant_staff()
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = course_sections.course_id
          AND c.tenant_id = course_sections.tenant_id
          AND c.is_published = true
      )
    )
  );

DROP POLICY IF EXISTS "course_sections_insert_staff" ON public.course_sections;
CREATE POLICY "course_sections_insert_staff"
  ON public.course_sections
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_sections.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
  );

DROP POLICY IF EXISTS "course_sections_update_staff" ON public.course_sections;
CREATE POLICY "course_sections_update_staff"
  ON public.course_sections
  FOR UPDATE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_sections.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
  );

DROP POLICY IF EXISTS "course_sections_delete_staff" ON public.course_sections;
CREATE POLICY "course_sections_delete_staff"
  ON public.course_sections
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 2. Extend `lessons` to support standalone Video, PDF & Assessment items + Section FK + Unlock Rule
ALTER TABLE public.lessons
  ALTER COLUMN video_id DROP NOT NULL,
  ALTER COLUMN video_provider DROP NOT NULL;

ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS section_id uuid REFERENCES public.course_sections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS item_type text NOT NULL DEFAULT 'video',
  ADD COLUMN IF NOT EXISTS assessment_id uuid REFERENCES public.assessments(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS unlock_rule jsonb DEFAULT NULL;

DO $$
DECLARE
  v_constraint_name text;
BEGIN
  FOR v_constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'lessons'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%item_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.lessons DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;

  ALTER TABLE public.lessons
    ADD CONSTRAINT lessons_item_type_check
    CHECK (item_type IN ('video', 'pdf', 'assessment'));
END;
$$;

CREATE INDEX IF NOT EXISTS idx_lessons_section_order
  ON public.lessons (course_id, section_id, order_index);
CREATE INDEX IF NOT EXISTS idx_lessons_assessment_id
  ON public.lessons (assessment_id)
  WHERE assessment_id IS NOT NULL;

-- 3. Idempotent One-Time Auto-Migration: Group any existing unsectioned lessons into real `course_sections`
DO $$
DECLARE
  v_group RECORD;
  v_sec_id uuid;
  v_next_order integer;
BEGIN
  FOR v_group IN
    SELECT
      l.tenant_id,
      l.course_id,
      COALESCE(NULLIF(TRIM(l.section_title), ''), 'محتوى الكورس') AS clean_title,
      MIN(l.order_index) AS min_order
    FROM public.lessons l
    WHERE l.section_id IS NULL
    GROUP BY l.tenant_id, l.course_id, COALESCE(NULLIF(TRIM(l.section_title), ''), 'محتوى الكورس')
    ORDER BY l.course_id, MIN(l.order_index) ASC
  LOOP
    SELECT cs.id INTO v_sec_id
    FROM public.course_sections cs
    WHERE cs.course_id = v_group.course_id
      AND cs.tenant_id = v_group.tenant_id
      AND cs.title = v_group.clean_title
    ORDER BY cs.order_index ASC
    LIMIT 1;

    IF v_sec_id IS NULL THEN
      SELECT COALESCE(MAX(cs.order_index), 0) + 1 INTO v_next_order
      FROM public.course_sections cs
      WHERE cs.course_id = v_group.course_id
        AND cs.tenant_id = v_group.tenant_id;

      INSERT INTO public.course_sections (tenant_id, course_id, title, order_index)
      VALUES (v_group.tenant_id, v_group.course_id, v_group.clean_title, v_next_order)
      RETURNING id INTO v_sec_id;
    END IF;

    UPDATE public.lessons
    SET section_id = v_sec_id,
        section_title = v_group.clean_title
    WHERE course_id = v_group.course_id
      AND tenant_id = v_group.tenant_id
      AND section_id IS NULL
      AND COALESCE(NULLIF(TRIM(section_title), ''), 'محتوى الكورس') = v_group.clean_title;
  END LOOP;
END;
$$;

-- 4. Helper: Check if student is enrolled in the assessment's primary course OR any course linking it as a curriculum item
CREATE OR REPLACE FUNCTION public.is_enrolled_for_assessment(
  p_assessment_id uuid,
  p_primary_course_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT (
    (
      EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = p_primary_course_id
          AND c.tenant_id = public.current_tenant_id()
          AND c.is_published = true
      )
      AND public.is_enrolled_in_course(p_primary_course_id)
    )
    OR EXISTS (
      SELECT 1
      FROM public.lessons l
      JOIN public.courses c ON c.id = l.course_id AND c.tenant_id = l.tenant_id
      WHERE l.tenant_id = public.current_tenant_id()
        AND l.item_type = 'assessment'
        AND l.assessment_id = p_assessment_id
        AND c.is_published = true
        AND public.is_enrolled_in_course(l.course_id)
    )
  );
$$;

REVOKE ALL ON FUNCTION public.is_enrolled_for_assessment(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_enrolled_for_assessment(uuid, uuid) TO anon, authenticated;

-- Update assessments SELECT policy so enrolled students in linked courses can view assessment metadata cleanly
DROP POLICY IF EXISTS "assessments_select_enrolled_or_staff" ON public.assessments;
CREATE POLICY "assessments_select_enrolled_or_staff"
  ON public.assessments
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (
      public.is_tenant_staff()
      OR (
        public.is_user_not_banned()
        AND public.is_enrolled_for_assessment(assessments.id, assessments.course_id)
      )
    )
  );

-- 5. Centralized Server-Side Unlock Rule Evaluator (Supports Section & Item Rules!)
CREATE OR REPLACE FUNCTION public.evaluate_unlock_rule(
  p_rule jsonb,
  p_course_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_user_id uuid;
  v_mode text;
  v_sec_id uuid;
  v_sec_title text;
  v_scope text;
  v_match text;
  v_min_pct integer;
  v_min_watch integer;
  v_total integer := 0;
  v_met integer := 0;
  v_first_missing_assessment_id uuid := NULL;
  v_first_missing_assessment_title text := NULL;
  v_first_missing_lesson_id uuid := NULL;
  v_first_missing_lesson_title text := NULL;
  v_rec RECORD;
  v_watch_pct numeric;
  v_scope_label text;
BEGIN
  IF p_rule IS NULL OR jsonb_typeof(p_rule) <> 'object' THEN
    RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
  END IF;

  v_mode := NULLIF(TRIM(COALESCE(p_rule ->> 'mode', '')), '');
  IF v_mode IS NULL OR v_mode = 'none' THEN
    RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
  END IF;

  IF public.is_tenant_staff() THEN
    RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
  END IF;

  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();
  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object(
      'unlocked', false,
      'reason', 'يجب تسجيل الدخول والاشتراك في الكورس لفتح هذا المحتوى'
    );
  END IF;

  -- Mode 1: Specific Assessment(s) — require ALL or ANY of chosen assessments
  IF v_mode = 'specific_assessments' THEN
    v_match := CASE WHEN LOWER(COALESCE(p_rule ->> 'match', 'all')) = 'any' THEN 'any' ELSE 'all' END;
    v_min_pct := GREATEST(0, LEAST(100, COALESCE((p_rule ->> 'min_percentage')::integer, 0)));

    FOR v_rec IN
      SELECT DISTINCT a.id, a.title
      FROM public.assessments a
      WHERE a.tenant_id = v_tenant_id
        AND a.id IN (
          SELECT (val)::uuid
          FROM jsonb_array_elements_text(COALESCE(p_rule -> 'assessment_ids', '[]'::jsonb)) AS val
          WHERE val ~ '^[0-9a-fA-F-]{36}$'
        )
      ORDER BY a.title ASC
    LOOP
      v_total := v_total + 1;
      IF public.has_met_lesson_prerequisite(v_rec.id, v_min_pct) THEN
        v_met := v_met + 1;
      ELSIF v_first_missing_assessment_id IS NULL THEN
        v_first_missing_assessment_id := v_rec.id;
        v_first_missing_assessment_title := v_rec.title;
      END IF;
    END LOOP;

    IF v_total = 0 OR (v_match = 'any' AND v_met >= 1) OR (v_match = 'all' AND v_met >= v_total) THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;

    RETURN jsonb_build_object(
      'unlocked', false,
      'target_assessment_id', v_first_missing_assessment_id,
      'reason', CASE
        WHEN v_total = 1 THEN
          CASE
            WHEN v_min_pct > 0 THEN format('يجب اجتياز "%s" بنسبة %s%% على الأقل (بعد التصحيح) للفتح', v_first_missing_assessment_title, v_min_pct)
            ELSE format('يجب تسليم "%s" أولاً للفتح', v_first_missing_assessment_title)
          END
        WHEN v_match = 'any' THEN
          CASE
            WHEN v_min_pct > 0 THEN format('يجب اجتياز أحد الاختبارات المطلوبة (مثل "%s") بنسبة %s%% على الأقل للفتح', v_first_missing_assessment_title, v_min_pct)
            ELSE format('يجب تسليم أحد الاختبارات المطلوبة (مثل "%s") للفتح', v_first_missing_assessment_title)
          END
        ELSE
          CASE
            WHEN v_min_pct > 0 THEN format('يجب اجتياز %s اختبار مطلوب بنسبة %s%%+ (المتبقي %s — التالي: "%s")', v_total, v_min_pct, (v_total - v_met), v_first_missing_assessment_title)
            ELSE format('يجب تسليم %s اختبار مطلوب (المتبقي %s — التالي: "%s")', v_total, (v_total - v_met), v_first_missing_assessment_title)
          END
      END
    );
  END IF;

  -- Mode 2: All Exams / Homeworks / Both inside a Previous Section
  IF v_mode = 'section_assessments' THEN
    IF COALESCE(p_rule ->> 'section_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;
    v_sec_id := (p_rule ->> 'section_id')::uuid;
    v_scope := LOWER(COALESCE(p_rule ->> 'scope', 'all'));
    v_min_pct := GREATEST(0, LEAST(100, COALESCE((p_rule ->> 'min_percentage')::integer, 0)));

    SELECT cs.title INTO v_sec_title
    FROM public.course_sections cs
    WHERE cs.id = v_sec_id
      AND cs.course_id = p_course_id
      AND cs.tenant_id = v_tenant_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;

    v_scope_label := CASE
      WHEN v_scope = 'exam' THEN 'جميع امتحانات'
      WHEN v_scope = 'homework' THEN 'جميع واجبات'
      ELSE 'جميع امتحانات وواجبات'
    END;

    FOR v_rec IN
      SELECT DISTINCT a.id, a.title, a.order_index
      FROM public.assessments a
      WHERE a.tenant_id = v_tenant_id
        AND (v_scope = 'all' OR a.type = v_scope)
        AND (
          EXISTS (
            SELECT 1 FROM public.lessons l
            WHERE l.tenant_id = v_tenant_id
              AND l.course_id = p_course_id
              AND l.section_id = v_sec_id
              AND l.item_type = 'assessment'
              AND l.assessment_id = a.id
          )
          OR EXISTS (
            SELECT 1 FROM public.lessons l
            WHERE l.tenant_id = v_tenant_id
              AND l.course_id = p_course_id
              AND l.section_id = v_sec_id
              AND a.lesson_id = l.id
          )
        )
      ORDER BY a.order_index ASC, a.title ASC
    LOOP
      v_total := v_total + 1;
      IF public.has_met_lesson_prerequisite(v_rec.id, v_min_pct) THEN
        v_met := v_met + 1;
      ELSIF v_first_missing_assessment_id IS NULL THEN
        v_first_missing_assessment_id := v_rec.id;
        v_first_missing_assessment_title := v_rec.title;
      END IF;
    END LOOP;

    IF v_total = 0 OR v_met >= v_total THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;

    RETURN jsonb_build_object(
      'unlocked', false,
      'target_assessment_id', v_first_missing_assessment_id,
      'reason', CASE
        WHEN v_min_pct > 0 THEN
          format('يجب إنهاء %s قسم "%s" بنسبة %s%% على الأقل (متبقي %s — التالي: "%s")', v_scope_label, v_sec_title, v_min_pct, (v_total - v_met), v_first_missing_assessment_title)
        ELSE
          format('يجب تسليم %s قسم "%s" أولاً (متبقي %s — التالي: "%s")', v_scope_label, v_sec_title, (v_total - v_met), v_first_missing_assessment_title)
      END
    );
  END IF;

  -- Mode 3: Watch Specific Video Lesson(s) to a Minimum Percentage
  IF v_mode = 'lesson_watch' THEN
    v_min_watch := GREATEST(1, LEAST(100, COALESCE((p_rule ->> 'min_watch_percentage')::integer, 70)));

    FOR v_rec IN
      SELECT l.id, l.title, l.order_index
      FROM public.lessons l
      WHERE l.tenant_id = v_tenant_id
        AND l.course_id = p_course_id
        AND l.item_type = 'video'
        AND l.id IN (
          SELECT (val)::uuid
          FROM jsonb_array_elements_text(COALESCE(p_rule -> 'lesson_ids', '[]'::jsonb)) AS val
          WHERE val ~ '^[0-9a-fA-F-]{36}$'
        )
      ORDER BY l.order_index ASC
    LOOP
      v_total := v_total + 1;
      SELECT COALESCE(wp.watch_percentage, 0) INTO v_watch_pct
      FROM public.lesson_watch_progress wp
      WHERE wp.user_id = v_user_id
        AND wp.lesson_id = v_rec.id
        AND wp.tenant_id = v_tenant_id;

      IF COALESCE(v_watch_pct, 0) >= v_min_watch THEN
        v_met := v_met + 1;
      ELSIF v_first_missing_lesson_id IS NULL THEN
        v_first_missing_lesson_id := v_rec.id;
        v_first_missing_lesson_title := v_rec.title;
      END IF;
    END LOOP;

    IF v_total = 0 OR v_met >= v_total THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;

    RETURN jsonb_build_object(
      'unlocked', false,
      'target_lesson_id', v_first_missing_lesson_id,
      'reason', CASE
        WHEN v_total = 1 THEN
          format('يجب مشاهدة حصة "%s" بنسبة %s%% على الأقل لفتح هذا المحتوى', v_first_missing_lesson_title, v_min_watch)
        ELSE
          format('يجب مشاهدة %s حصص مطلوبة بنسبة %s%%+ (المتبقي %s — التالية: "%s")', v_total, v_min_watch, (v_total - v_met), v_first_missing_lesson_title)
      END
    );
  END IF;

  -- Mode 4: Complete Entire Previous Section (Videos Watch % + All Section Exams/Homeworks)
  IF v_mode = 'section_complete' THEN
    IF COALESCE(p_rule ->> 'section_id', '') !~ '^[0-9a-fA-F-]{36}$' THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;
    v_sec_id := (p_rule ->> 'section_id')::uuid;
    v_min_watch := GREATEST(0, LEAST(100, COALESCE((p_rule ->> 'min_watch_percentage')::integer, 70)));
    v_min_pct := GREATEST(0, LEAST(100, COALESCE((p_rule ->> 'min_pass_percentage')::integer, 0)));

    SELECT cs.title INTO v_sec_title
    FROM public.course_sections cs
    WHERE cs.id = v_sec_id
      AND cs.course_id = p_course_id
      AND cs.tenant_id = v_tenant_id;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
    END IF;

    -- 4a. Check all video lessons in the required section
    IF v_min_watch > 0 THEN
      FOR v_rec IN
        SELECT l.id, l.title, l.order_index
        FROM public.lessons l
        WHERE l.tenant_id = v_tenant_id
          AND l.course_id = p_course_id
          AND l.section_id = v_sec_id
          AND l.item_type = 'video'
        ORDER BY l.order_index ASC
      LOOP
        SELECT COALESCE(wp.watch_percentage, 0) INTO v_watch_pct
        FROM public.lesson_watch_progress wp
        WHERE wp.user_id = v_user_id
          AND wp.lesson_id = v_rec.id
          AND wp.tenant_id = v_tenant_id;

        IF COALESCE(v_watch_pct, 0) < v_min_watch THEN
          v_first_missing_lesson_id := v_rec.id;
          v_first_missing_lesson_title := v_rec.title;
          EXIT;
        END IF;
      END LOOP;

      IF v_first_missing_lesson_id IS NOT NULL THEN
        RETURN jsonb_build_object(
          'unlocked', false,
          'target_lesson_id', v_first_missing_lesson_id,
          'reason', format('يجب إنهاء قسم "%s" أولاً — شاهد حصة "%s" بنسبة %s%% على الأقل', v_sec_title, v_first_missing_lesson_title, v_min_watch)
        );
      END IF;
    END IF;

    -- 4b. Check all assessments in the required section
    FOR v_rec IN
      SELECT DISTINCT a.id, a.title, a.order_index
      FROM public.assessments a
      WHERE a.tenant_id = v_tenant_id
        AND (
          EXISTS (
            SELECT 1 FROM public.lessons l
            WHERE l.tenant_id = v_tenant_id
              AND l.course_id = p_course_id
              AND l.section_id = v_sec_id
              AND l.item_type = 'assessment'
              AND l.assessment_id = a.id
          )
          OR EXISTS (
            SELECT 1 FROM public.lessons l
            WHERE l.tenant_id = v_tenant_id
              AND l.course_id = p_course_id
              AND l.section_id = v_sec_id
              AND a.lesson_id = l.id
          )
        )
      ORDER BY a.order_index ASC, a.title ASC
    LOOP
      IF NOT public.has_met_lesson_prerequisite(v_rec.id, v_min_pct) THEN
        v_first_missing_assessment_id := v_rec.id;
        v_first_missing_assessment_title := v_rec.title;
        EXIT;
      END IF;
    END LOOP;

    IF v_first_missing_assessment_id IS NOT NULL THEN
      RETURN jsonb_build_object(
        'unlocked', false,
        'target_assessment_id', v_first_missing_assessment_id,
        'reason', CASE
          WHEN v_min_pct > 0 THEN
            format('يجب إنهاء قسم "%s" أولاً — اجتز "%s" بنسبة %s%% على الأقل', v_sec_title, v_first_missing_assessment_title, v_min_pct)
          ELSE
            format('يجب إنهاء قسم "%s" أولاً — أتمم "%s"', v_sec_title, v_first_missing_assessment_title)
        END
      );
    END IF;

    RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
  END IF;

  RETURN jsonb_build_object('unlocked', true, 'reason', NULL);
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_unlock_rule(jsonb, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.evaluate_unlock_rule(jsonb, uuid) TO anon, authenticated;

-- 6. Boolean Convenience Helper: Checks Section Rule + Item Rule + Legacy Prerequisite
CREATE OR REPLACE FUNCTION public.has_met_item_unlock_rules(p_lesson_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_lesson RECORD;
  v_sec_rule jsonb;
  v_eval jsonb;
BEGIN
  IF public.is_tenant_staff() THEN
    RETURN true;
  END IF;

  SELECT l.id, l.course_id, l.section_id, l.unlock_rule, l.prerequisite_assessment_id, l.min_pass_percentage
  INTO v_lesson
  FROM public.lessons l
  WHERE l.id = p_lesson_id
    AND l.tenant_id = public.current_tenant_id()
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  -- 1. Check Section-level unlock rule first
  IF v_lesson.section_id IS NOT NULL THEN
    SELECT cs.unlock_rule INTO v_sec_rule
    FROM public.course_sections cs
    WHERE cs.id = v_lesson.section_id
      AND cs.tenant_id = public.current_tenant_id();

    IF v_sec_rule IS NOT NULL THEN
      v_eval := public.evaluate_unlock_rule(v_sec_rule, v_lesson.course_id);
      IF NOT COALESCE((v_eval ->> 'unlocked')::boolean, false) THEN
        RETURN false;
      END IF;
    END IF;
  END IF;

  -- 2. Check Item-level unlock rule
  IF v_lesson.unlock_rule IS NOT NULL THEN
    v_eval := public.evaluate_unlock_rule(v_lesson.unlock_rule, v_lesson.course_id);
    IF NOT COALESCE((v_eval ->> 'unlocked')::boolean, false) THEN
      RETURN false;
    END IF;
  END IF;

  -- 3. Backwards compatibility with legacy prerequisite_assessment_id
  IF v_lesson.prerequisite_assessment_id IS NOT NULL THEN
    IF NOT public.has_met_lesson_prerequisite(v_lesson.prerequisite_assessment_id, v_lesson.min_pass_percentage) THEN
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.has_met_item_unlock_rules(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_met_item_unlock_rules(uuid) TO anon, authenticated;

-- 7. Tighten `lessons` RLS policies to enforce Section/Item unlock rules & same-tenant section/assessment FKs
DROP POLICY IF EXISTS "lessons_select_unlocked_or_staff" ON public.lessons;
CREATE POLICY "lessons_select_unlocked_or_staff"
  ON public.lessons
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (
      public.is_tenant_staff()
      OR (
        EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.id = lessons.course_id
            AND c.tenant_id = lessons.tenant_id
            AND c.is_published = true
        )
        AND (
          (
            is_free_preview = true
            AND (auth.uid() IS NULL OR public.is_user_not_banned())
          )
          OR (
            public.is_user_not_banned()
            AND public.is_enrolled_in_course(course_id)
            AND public.has_met_item_unlock_rules(id)
            AND (
              item_type <> 'video'
              OR public.has_remaining_lesson_views(id, max_views)
            )
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "lessons_insert_staff" ON public.lessons;
CREATE POLICY "lessons_insert_staff"
  ON public.lessons
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = lessons.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      lessons.section_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.course_sections cs
        WHERE cs.id = lessons.section_id
          AND cs.course_id = lessons.course_id
          AND cs.tenant_id = public.current_tenant_id()
      )
    )
    AND (
      lessons.assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.assessment_id
          AND a.tenant_id = public.current_tenant_id()
      )
    )
    AND (
      lessons.prerequisite_assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.prerequisite_assessment_id
          AND a.tenant_id = public.current_tenant_id()
      )
    )
  );

DROP POLICY IF EXISTS "lessons_update_staff" ON public.lessons;
CREATE POLICY "lessons_update_staff"
  ON public.lessons
  FOR UPDATE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = lessons.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      lessons.section_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.course_sections cs
        WHERE cs.id = lessons.section_id
          AND cs.course_id = lessons.course_id
          AND cs.tenant_id = public.current_tenant_id()
      )
    )
    AND (
      lessons.assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.assessment_id
          AND a.tenant_id = public.current_tenant_id()
      )
    )
    AND (
      lessons.prerequisite_assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.prerequisite_assessment_id
          AND a.tenant_id = public.current_tenant_id()
      )
    )
  );

-- 8. Upgraded Public Course Preview RPC (Includes real Sections + Item Types — ZERO video_id or pdf_url leakage!)
CREATE OR REPLACE FUNCTION public.get_public_course_preview(p_course_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_course jsonb;
  v_sections jsonb;
  v_lessons jsonb;
  v_assessments jsonb;
BEGIN
  IF p_course_id IS NULL THEN
    RETURN NULL;
  END IF;

  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.tenants t
    WHERE t.id = v_tenant_id
      AND t.is_active = true
  ) THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'id', c.id,
    'tenant_id', c.tenant_id,
    'title', c.title,
    'description', c.description,
    'thumbnail_url', c.thumbnail_url,
    'grade_level', c.grade_level,
    'education_type', c.education_type,
    'academic_track', c.academic_track,
    'price', c.price,
    'order_index', c.order_index,
    'created_at', c.created_at
  )
  INTO v_course
  FROM public.courses c
  WHERE c.id = p_course_id
    AND c.tenant_id = v_tenant_id
    AND c.is_published = true
  LIMIT 1;

  IF v_course IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', cs.id,
        'title', cs.title,
        'description', cs.description,
        'order_index', cs.order_index,
        'has_unlock_rule', (cs.unlock_rule IS NOT NULL)
      )
      ORDER BY cs.order_index ASC, cs.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_sections
  FROM public.course_sections cs
  WHERE cs.course_id = p_course_id
    AND cs.tenant_id = v_tenant_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'section_id', l.section_id,
        'section_title', COALESCE(cs.title, l.section_title),
        'item_type', COALESCE(l.item_type, 'video'),
        'assessment_id', l.assessment_id,
        'title', l.title,
        'description', l.description,
        'order_index', l.order_index,
        'is_free_preview', l.is_free_preview,
        'has_pdf', (l.item_type = 'pdf' OR (l.pdf_url IS NOT NULL AND TRIM(l.pdf_url) <> '')),
        'has_prerequisite', (l.prerequisite_assessment_id IS NOT NULL OR l.unlock_rule IS NOT NULL OR cs.unlock_rule IS NOT NULL)
      )
      ORDER BY COALESCE(cs.order_index, 999999) ASC, l.order_index ASC, l.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_lessons
  FROM public.lessons l
  LEFT JOIN public.course_sections cs
    ON cs.id = l.section_id
   AND cs.tenant_id = v_tenant_id
  WHERE l.course_id = p_course_id
    AND l.tenant_id = v_tenant_id;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', a.id,
        'lesson_id', a.lesson_id,
        'type', a.type,
        'title', a.title,
        'description', a.description,
        'duration_minutes', a.duration_minutes,
        'order_index', a.order_index
      )
      ORDER BY a.order_index ASC, a.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_assessments
  FROM public.assessments a
  WHERE a.tenant_id = v_tenant_id
    AND (
      a.course_id = p_course_id
      OR EXISTS (
        SELECT 1 FROM public.lessons l
        WHERE l.course_id = p_course_id
          AND l.tenant_id = v_tenant_id
          AND l.item_type = 'assessment'
          AND l.assessment_id = a.id
      )
    );

  RETURN jsonb_build_object(
    'course', v_course,
    'sections', v_sections,
    'lessons', v_lessons,
    'assessments', v_assessments
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_course_preview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_course_preview(uuid) TO anon, authenticated;

-- =============================================================================
-- UPGRADED RPCs FOR COURSE STUDIO 2.0
-- =============================================================================

-- 4. Heartbeat RPC: sync_lesson_watch_progress (Anti-skip bucket merge + fair view counting)
CREATE OR REPLACE FUNCTION public.sync_lesson_watch_progress(
  p_lesson_id uuid,
  p_current_second integer,
  p_duration_seconds integer,
  p_bucket_indices integer[],
  p_session_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_is_staff boolean;
  v_lesson public.lessons%ROWTYPE;
  v_row public.lesson_watch_progress%ROWTYPE;
  v_effective_duration integer;
  v_clean_pos integer;
  v_max_bucket integer;
  v_filtered_buckets integer[];
  v_incoming_count integer;
  v_merged_buckets jsonb;
  v_total_buckets integer;
  v_watched_seconds integer;
  v_watch_pct numeric(5, 2);
  v_is_new_session boolean;
  v_session_watched integer;
  v_session_counted boolean;
  v_views_consumed integer;
  v_extra_views integer;
  v_effective_max_views integer;
  v_view_threshold integer;
  v_view_just_counted boolean := false;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول');
  END IF;

  IF NOT public.is_user_not_banned() THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_BANNED', 'message', 'هذا الحساب موقوف حالياً');
  END IF;

  v_is_staff := public.is_tenant_staff();

  SELECT * INTO v_lesson
  FROM public.lessons
  WHERE id = p_lesson_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'المحاضرة غير موجودة');
  END IF;

  IF NOT v_is_staff THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = v_lesson.course_id
        AND c.tenant_id = v_tenant_id
        AND c.is_published = true
    ) THEN
      RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'الكورس غير متاح');
    END IF;

    IF NOT v_lesson.is_free_preview THEN
      IF NOT public.is_enrolled_in_course(v_lesson.course_id)
         OR NOT public.has_met_item_unlock_rules(v_lesson.id) THEN
        RETURN jsonb_build_object('success', false, 'code', 'LOCKED', 'message', 'المحاضرة مغلقة حالياً');
      END IF;
    END IF;
  END IF;

  -- Upsert base row then lock it FOR UPDATE to avoid concurrent heartbeat race conditions
  INSERT INTO public.lesson_watch_progress (tenant_id, user_id, lesson_id)
  VALUES (v_tenant_id, v_user_id, v_lesson.id)
  ON CONFLICT (user_id, lesson_id) DO NOTHING;

  SELECT * INTO v_row
  FROM public.lesson_watch_progress
  WHERE user_id = v_user_id
    AND lesson_id = v_lesson.id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  v_views_consumed := COALESCE(v_row.views_consumed, 0);
  v_extra_views := COALESCE(v_row.extra_views_granted, 0);
  v_effective_max_views := CASE
    WHEN v_lesson.max_views IS NOT NULL THEN (v_lesson.max_views + v_extra_views)
    ELSE NULL
  END;

  v_is_new_session := (p_session_token IS NULL OR v_row.last_session_token IS DISTINCT FROM p_session_token);

  -- Block new playback sessions if view limit is already exhausted
  IF NOT v_is_staff
     AND NOT v_lesson.is_free_preview
     AND v_effective_max_views IS NOT NULL
     AND v_is_new_session
     AND v_views_consumed >= v_effective_max_views THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'VIEW_LIMIT_REACHED',
      'views_consumed', v_views_consumed,
      'max_views', v_lesson.max_views,
      'extra_views_granted', v_extra_views,
      'effective_max_views', v_effective_max_views,
      'remaining_views', 0,
      'limit_reached', true,
      'message', format('لقد استنفدت الحد الأقصى لمشاهدات هذه المحاضرة (%s من %s مشاهدة)', v_views_consumed, v_effective_max_views)
    );
  END IF;

  v_effective_duration := GREATEST(COALESCE(v_row.duration_seconds, 0), GREATEST(0, COALESCE(p_duration_seconds, 0)));
  v_clean_pos := GREATEST(0, COALESCE(p_current_second, 0));
  IF v_effective_duration > 0 THEN
    v_clean_pos := LEAST(v_clean_pos, v_effective_duration);
  END IF;

  -- Clamp valid 10-second buckets & cap at 12 buckets per call (blocks client skip-cheating)
  v_max_bucket := CASE
    WHEN v_effective_duration > 0 THEN CEIL(v_effective_duration::numeric / 10.0)::integer
    ELSE 3600
  END;

  SELECT COALESCE(array_agg(b), ARRAY[]::integer[])
  INTO v_filtered_buckets
  FROM (
    SELECT DISTINCT elem AS b
    FROM unnest(COALESCE(p_bucket_indices, ARRAY[]::integer[])) AS elem
    WHERE elem >= 0 AND elem <= v_max_bucket
    ORDER BY elem ASC
    LIMIT 12
  ) sub;

  v_incoming_count := COALESCE(array_length(v_filtered_buckets, 1), 0);

  -- Merge existing watched_buckets + newly played buckets into sorted distinct JSONB array
  SELECT COALESCE(jsonb_agg(val ORDER BY val ASC), '[]'::jsonb)
  INTO v_merged_buckets
  FROM (
    SELECT DISTINCT (j.val)::integer AS val
    FROM jsonb_array_elements_text(
      CASE WHEN jsonb_typeof(v_row.watched_buckets) = 'array' THEN v_row.watched_buckets ELSE '[]'::jsonb END
    ) AS j(val)
    WHERE j.val ~ '^[0-9]+$'
    UNION
    SELECT DISTINCT unnest(v_filtered_buckets) AS val
  ) combined;

  v_total_buckets := jsonb_array_length(v_merged_buckets);
  v_watched_seconds := v_total_buckets * 10;
  IF v_effective_duration > 0 THEN
    v_watched_seconds := LEAST(v_effective_duration, v_watched_seconds);
    -- Consider >= 95% watched as 100% completed so last partial bucket doesn't stick at 97%
    v_watch_pct := ROUND((v_watched_seconds::numeric / v_effective_duration::numeric) * 100, 2);
    IF v_watch_pct >= 95 THEN
      v_watch_pct := 100;
    END IF;
  ELSE
    v_watch_pct := COALESCE(v_row.watch_percentage, 0);
  END IF;

  -- Session watch accumulation (counts 1 view once student watches >= 20% OR 120s in a session)
  IF v_is_new_session THEN
    v_session_watched := v_incoming_count * 10;
    v_session_counted := false;
  ELSE
    v_session_watched := COALESCE(v_row.session_watched_seconds, 0) + (v_incoming_count * 10);
    v_session_counted := COALESCE(v_row.session_counted, false);
  END IF;

  v_view_threshold := CASE
    WHEN v_effective_duration > 0 THEN LEAST(120, GREATEST(20, FLOOR(v_effective_duration * 0.20)::integer))
    ELSE 60
  END;

  IF NOT v_session_counted AND NOT v_is_staff AND v_session_watched >= v_view_threshold THEN
    v_views_consumed := v_views_consumed + 1;
    v_session_counted := true;
    v_view_just_counted := true;

    -- Also log passive audit entry in lesson_views
    INSERT INTO public.lesson_views (tenant_id, user_id, lesson_id)
    VALUES (v_tenant_id, v_user_id, v_lesson.id);
  END IF;

  UPDATE public.lesson_watch_progress
  SET last_position_seconds = v_clean_pos,
      duration_seconds = v_effective_duration,
      watched_seconds = v_watched_seconds,
      watched_buckets = v_merged_buckets,
      watch_percentage = v_watch_pct,
      views_consumed = v_views_consumed,
      last_session_token = COALESCE(p_session_token, last_session_token),
      session_watched_seconds = v_session_watched,
      session_counted = v_session_counted,
      last_watched_at = now()
  WHERE id = v_row.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'views_consumed', v_views_consumed,
    'max_views', v_lesson.max_views,
    'extra_views_granted', v_extra_views,
    'effective_max_views', v_effective_max_views,
    'remaining_views', CASE
      WHEN v_effective_max_views IS NULL THEN NULL
      ELSE GREATEST(0, v_effective_max_views - v_views_consumed)
    END,
    'watch_percentage', v_watch_pct,
    'watched_seconds', v_watched_seconds,
    'last_position_seconds', v_clean_pos,
    'duration_seconds', v_effective_duration,
    'view_just_counted', v_view_just_counted,
    'limit_reached', (
      NOT v_is_staff
      AND NOT v_lesson.is_free_preview
      AND v_effective_max_views IS NOT NULL
      AND v_views_consumed >= v_effective_max_views
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.sync_lesson_watch_progress(uuid, integer, integer, integer[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_lesson_watch_progress(uuid, integer, integer, integer[], uuid) TO authenticated;

-- Upgraded start_or_resume_assessment RPC (Supports cross-course linked assessments & PREREQUISITE_LOCKED)
CREATE OR REPLACE FUNCTION public.start_or_resume_assessment(p_assessment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_is_staff boolean;
  v_profile_max_attempts integer;
  v_effective_max_attempts integer;
  v_assessment public.assessments%ROWTYPE;
  v_submission public.assessment_submissions%ROWTYPE;
  v_attempts_count integer;
  v_question_count integer;
  v_max_score numeric(8, 2);
  v_questions jsonb;
  v_passages jsonb;
  v_remaining_seconds integer;
  v_expires_at timestamptz;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول أولاً');
  END IF;

  IF NOT public.is_user_not_banned() THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_BANNED', 'message', 'هذا الحساب موقوف حالياً');
  END IF;

  v_is_staff := public.is_tenant_staff();

  -- Serialize concurrent start requests by the same student so max_attempts cannot be bypassed
  SELECT max_attempts_override INTO v_profile_max_attempts
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  SELECT * INTO v_assessment
  FROM public.assessments
  WHERE id = p_assessment_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'الاختبار غير موجود');
  END IF;

  IF NOT v_is_staff THEN
    IF NOT public.is_enrolled_for_assessment(v_assessment.id, v_assessment.course_id) THEN
      RETURN jsonb_build_object('success', false, 'code', 'NOT_ENROLLED', 'message', 'يجب الاشتراك في الكورس أولاً لدخول الاختبار');
    END IF;

    -- Enforce section/item unlock rules if this assessment is placed in an enrolled course's curriculum
    IF EXISTS (
      SELECT 1
      FROM public.lessons l
      WHERE l.tenant_id = v_tenant_id
        AND l.item_type = 'assessment'
        AND l.assessment_id = v_assessment.id
        AND public.is_enrolled_in_course(l.course_id)
    ) AND NOT EXISTS (
      SELECT 1
      FROM public.lessons l
      WHERE l.tenant_id = v_tenant_id
        AND l.item_type = 'assessment'
        AND l.assessment_id = v_assessment.id
        AND public.is_enrolled_in_course(l.course_id)
        AND (l.is_free_preview = true OR public.has_met_item_unlock_rules(l.id))
    ) THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'PREREQUISITE_LOCKED',
        'course_id', v_assessment.course_id,
        'message', 'هذا الاختبار مغلق حالياً حتى تستوفي شروط فتح القسم أو الحصص المطلوبة قبله'
      );
    END IF;
  END IF;

  v_effective_max_attempts := GREATEST(1, COALESCE(v_profile_max_attempts, v_assessment.max_attempts, 1));

  SELECT COUNT(*), COALESCE(SUM(points), 0)
  INTO v_question_count, v_max_score
  FROM public.questions
  WHERE assessment_id = v_assessment.id
    AND tenant_id = v_tenant_id;

  IF v_question_count = 0 THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'NO_QUESTIONS',
      'course_id', v_assessment.course_id,
      'message', 'لم يضف المعلم أسئلة لهذا الاختبار بعد'
    );
  END IF;

  -- Check if there is an active in_progress submission
  SELECT * INTO v_submission
  FROM public.assessment_submissions
  WHERE assessment_id = v_assessment.id
    AND user_id = v_user_id
    AND tenant_id = v_tenant_id
    AND status = 'in_progress'
  ORDER BY started_at DESC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_assessment.duration_minutes IS NOT NULL THEN
      v_remaining_seconds := EXTRACT(EPOCH FROM (
        (v_submission.started_at + make_interval(mins => v_assessment.duration_minutes)) - now()
      ))::integer;

      IF v_remaining_seconds <= 0 THEN
        UPDATE public.assessment_submissions
        SET status = 'graded',
            submitted_at = v_submission.started_at + make_interval(mins => v_assessment.duration_minutes),
            max_possible_score = v_max_score,
            percentage = 0
        WHERE id = v_submission.id;
        v_submission.id := NULL;
      END IF;
    END IF;
  END IF;

  -- Creating a new attempt: validate schedule window & max_attempts
  IF v_submission.id IS NULL THEN
    IF NOT v_is_staff THEN
      IF v_assessment.available_from IS NOT NULL AND now() < v_assessment.available_from THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'NOT_YET_OPEN',
          'course_id', v_assessment.course_id,
          'available_from', v_assessment.available_from,
          'message', 'لم يحن موعد بدء هذا الاختبار بعد، يرجى العودة في الموعد المحدد'
        );
      END IF;

      IF v_assessment.available_until IS NOT NULL AND now() > v_assessment.available_until THEN
        RETURN jsonb_build_object(
          'success', false,
          'code', 'EXAM_CLOSED',
          'course_id', v_assessment.course_id,
          'available_until', v_assessment.available_until,
          'message', 'انتهى الموعد المحدد لأداء هذا الاختبار وتم إغلاقه'
        );
      END IF;
    END IF;

    SELECT COUNT(*) INTO v_attempts_count
    FROM public.assessment_submissions
    WHERE assessment_id = v_assessment.id
      AND user_id = v_user_id
      AND tenant_id = v_tenant_id;

    IF v_attempts_count >= v_effective_max_attempts THEN
      RETURN jsonb_build_object(
        'success', false,
        'code', 'MAX_ATTEMPTS_REACHED',
        'course_id', v_assessment.course_id,
        'attempts_used', v_attempts_count,
        'max_attempts', v_effective_max_attempts,
        'message', format('لقد استنفدت جميع المحاولات المتاحة لهذا الاختبار (%s من %s محاولة)', v_attempts_count, v_effective_max_attempts)
      );
    END IF;

    INSERT INTO public.assessment_submissions (
      tenant_id,
      assessment_id,
      user_id,
      status,
      started_at,
      max_possible_score,
      draft_answers,
      focus_lost_count
    ) VALUES (
      v_tenant_id,
      v_assessment.id,
      v_user_id,
      'in_progress',
      now(),
      v_max_score,
      '{}'::jsonb,
      0
    )
    RETURNING * INTO v_submission;
  END IF;

  SELECT COUNT(*) INTO v_attempts_count
  FROM public.assessment_submissions
  WHERE assessment_id = v_assessment.id
    AND user_id = v_user_id
    AND tenant_id = v_tenant_id;

  IF v_assessment.duration_minutes IS NOT NULL THEN
    v_expires_at := v_submission.started_at + make_interval(mins => v_assessment.duration_minutes);
    v_remaining_seconds := GREATEST(
      0,
      EXTRACT(EPOCH FROM (v_expires_at - now()))::integer
    );
  ELSE
    v_expires_at := NULL;
    v_remaining_seconds := NULL;
  END IF;

  -- Reading comprehension passages payload
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'title', p.title,
        'passage_text', p.passage_text,
        'passage_image_url', p.passage_image_url,
        'order_index', p.order_index
      )
      ORDER BY p.order_index ASC, p.created_at ASC
    ),
    '[]'::jsonb
  ) INTO v_passages
  FROM public.assessment_passages p
  WHERE p.assessment_id = v_assessment.id
    AND p.tenant_id = v_tenant_id;

  -- Sanitized questions payload (strictly omits correct_option_id, model_answer_text & explanation_text!)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'type', q.type,
        'passage_id', q.passage_id,
        'question_text', q.question_text,
        'question_image_url', q.question_image_url,
        'options', q.options,
        'points', q.points,
        'order_index', q.order_index
      )
      ORDER BY q.order_index ASC
    ),
    '[]'::jsonb
  ) INTO v_questions
  FROM public.questions q
  WHERE q.assessment_id = v_assessment.id
    AND q.tenant_id = v_tenant_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'submission', jsonb_build_object(
      'id', v_submission.id,
      'assessment_id', v_submission.assessment_id,
      'status', v_submission.status,
      'started_at', v_submission.started_at,
      'expires_at', v_expires_at,
      'server_now', now(),
      'remaining_seconds', v_remaining_seconds,
      'attempt_number', v_attempts_count,
      'draft_answers', COALESCE(v_submission.draft_answers, '{}'::jsonb),
      'focus_lost_count', COALESCE(v_submission.focus_lost_count, 0)
    ),
    'assessment', jsonb_build_object(
      'id', v_assessment.id,
      'course_id', v_assessment.course_id,
      'lesson_id', v_assessment.lesson_id,
      'type', v_assessment.type,
      'title', v_assessment.title,
      'description', v_assessment.description,
      'duration_minutes', v_assessment.duration_minutes,
      'max_attempts', v_effective_max_attempts,
      'show_correct_answers', v_assessment.show_correct_answers,
      'shuffle_questions', v_assessment.shuffle_questions,
      'shuffle_options', v_assessment.shuffle_options,
      'available_from', v_assessment.available_from,
      'available_until', v_assessment.available_until
    ),
    'passages', v_passages,
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_or_resume_assessment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_or_resume_assessment(uuid) TO authenticated;

-- Upgraded submit_assessment RPC (Supports cross-course linked assessments via is_enrolled_for_assessment)
CREATE OR REPLACE FUNCTION public.submit_assessment(
  p_submission_id uuid,
  p_answers jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_allow_essay_images boolean;
  v_safe_answers jsonb;
  v_sub public.assessment_submissions%ROWTYPE;
  v_assessment public.assessments%ROWTYPE;
  v_q RECORD;
  v_ans jsonb;
  v_selected_opt text;
  v_essay_text text;
  v_essay_img text;
  v_is_correct boolean;
  v_awarded numeric(8, 2);
  v_auto_score numeric(8, 2) := 0;
  v_max_score numeric(8, 2) := 0;
  v_has_essay boolean := false;
  v_new_status text;
  v_percentage numeric(5, 2);
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول أولاً');
  END IF;

  IF NOT public.is_user_not_banned() THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_BANNED', 'message', 'هذا الحساب موقوف حالياً');
  END IF;

  SELECT * INTO v_sub
  FROM public.assessment_submissions
  WHERE id = p_submission_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND OR v_sub.user_id <> v_user_id THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'لم يتم العثور على محاولة الاختبار');
  END IF;

  IF v_sub.status <> 'in_progress' THEN
    RETURN jsonb_build_object('success', false, 'code', 'ALREADY_SUBMITTED', 'message', 'تم تسليم هذا الاختبار مسبقاً');
  END IF;

  SELECT * INTO v_assessment
  FROM public.assessments
  WHERE id = v_sub.assessment_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'الاختبار غير موجود');
  END IF;

  IF NOT public.is_tenant_staff() AND NOT public.is_enrolled_for_assessment(v_assessment.id, v_assessment.course_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_ENROLLED', 'message', 'يجب أن تكون مشتركاً في الكورس لتسليم الاختبار');
  END IF;

  SELECT COALESCE((t.features ->> 'allow_essay_image_upload')::boolean, true)
  INTO v_allow_essay_images
  FROM public.tenants t
  WHERE t.id = v_tenant_id;

  IF v_assessment.duration_minutes IS NOT NULL THEN
    IF now() > (v_sub.started_at + make_interval(mins => v_assessment.duration_minutes) + interval '2 minutes') THEN
      UPDATE public.assessment_submissions
      SET status = 'graded',
          submitted_at = v_sub.started_at + make_interval(mins => v_assessment.duration_minutes),
          auto_score = 0,
          manual_score = 0,
          total_score = 0,
          percentage = 0,
          draft_answers = '{}'::jsonb
      WHERE id = v_sub.id;

      RETURN jsonb_build_object(
        'success', false,
        'code', 'TIME_EXPIRED',
        'message', 'انتهى الوقت المحدد للاختبار قبل استلام الإجابات'
      );
    END IF;
  END IF;

  v_safe_answers := CASE
    WHEN p_answers IS NOT NULL AND jsonb_typeof(p_answers) = 'array' THEN p_answers
    ELSE '[]'::jsonb
  END;

  FOR v_q IN
    SELECT *
    FROM public.questions
    WHERE assessment_id = v_assessment.id
      AND tenant_id = v_tenant_id
    ORDER BY order_index ASC
  LOOP
    v_max_score := v_max_score + v_q.points;

    SELECT elem INTO v_ans
    FROM jsonb_array_elements(v_safe_answers) AS elem
    WHERE jsonb_typeof(elem) = 'object'
      AND (elem ->> 'question_id') = v_q.id::text
    LIMIT 1;

    IF v_q.type IN ('mcq', 'true_false') THEN
      v_selected_opt := NULLIF(TRIM(COALESCE(v_ans ->> 'selected_option_id', '')), '');
      v_essay_text := NULL;
      v_essay_img := NULL;
      v_is_correct := (
        v_selected_opt IS NOT NULL
        AND v_q.correct_option_id IS NOT NULL
        AND v_selected_opt = v_q.correct_option_id
      );
      v_awarded := CASE WHEN v_is_correct THEN v_q.points ELSE 0 END;
      v_auto_score := v_auto_score + v_awarded;
    ELSE
      v_has_essay := true;
      v_selected_opt := NULL;
      v_essay_text := NULLIF(TRIM(COALESCE(v_ans ->> 'essay_text', '')), '');
      v_essay_img := NULLIF(TRIM(COALESCE(v_ans ->> 'essay_image_url', '')), '');
      IF NOT v_allow_essay_images
         OR v_essay_img IS NULL
         OR NOT public.is_valid_essay_image_ref(v_essay_img, v_tenant_id, v_user_id) THEN
        v_essay_img := NULL;
      END IF;
      v_is_correct := NULL;
      v_awarded := 0;
    END IF;

    INSERT INTO public.submission_answers (
      tenant_id,
      submission_id,
      question_id,
      selected_option_id,
      essay_text,
      essay_image_url,
      is_correct,
      awarded_points
    ) VALUES (
      v_tenant_id,
      v_sub.id,
      v_q.id,
      v_selected_opt,
      v_essay_text,
      v_essay_img,
      v_is_correct,
      v_awarded
    )
    ON CONFLICT (submission_id, question_id)
    DO UPDATE SET
      selected_option_id = EXCLUDED.selected_option_id,
      essay_text = EXCLUDED.essay_text,
      essay_image_url = EXCLUDED.essay_image_url,
      is_correct = EXCLUDED.is_correct,
      awarded_points = EXCLUDED.awarded_points;
  END LOOP;

  v_new_status := CASE WHEN v_has_essay THEN 'pending_review' ELSE 'graded' END;
  v_percentage := CASE
    WHEN v_max_score > 0 THEN ROUND((v_auto_score / v_max_score) * 100, 2)
    ELSE 100
  END;

  UPDATE public.assessment_submissions
  SET status = v_new_status,
      submitted_at = now(),
      auto_score = v_auto_score,
      manual_score = 0,
      total_score = v_auto_score,
      max_possible_score = v_max_score,
      percentage = v_percentage,
      draft_answers = '{}'::jsonb
  WHERE id = v_sub.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'submission_id', v_sub.id,
    'status', v_new_status,
    'auto_score', v_auto_score,
    'total_score', v_auto_score,
    'max_possible_score', v_max_score,
    'percentage', v_percentage,
    'has_essay', v_has_essay
  );
END;
$$;

REVOKE ALL ON FUNCTION public.submit_assessment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_assessment(uuid, jsonb) TO authenticated;

-- Upgraded verify_lesson_pdf_access RPC (Enforces Section & Item unlock rules for Edge R2 PDF stream)
DROP FUNCTION IF EXISTS public.verify_lesson_pdf_access(uuid);

CREATE FUNCTION public.verify_lesson_pdf_access(p_lesson_id uuid)
RETURNS TABLE (
  id uuid,
  pdf_url text,
  pdf_source_type text,
  allow_pdf_download boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_is_staff boolean;
BEGIN
  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL OR p_lesson_id IS NULL THEN
    RETURN;
  END IF;

  v_is_staff := public.is_tenant_staff();

  RETURN QUERY
    SELECT
      l.id,
      l.pdf_url,
      l.pdf_source_type,
      (v_is_staff OR COALESCE(l.allow_pdf_download, false)) AS allow_pdf_download
    FROM public.lessons l
    JOIN public.courses c ON c.id = l.course_id AND c.tenant_id = l.tenant_id
    WHERE l.id = p_lesson_id
      AND l.tenant_id = v_tenant_id
      AND (
        v_is_staff
        OR (
          c.is_published = true
          AND public.is_user_not_banned()
          AND (
            l.is_free_preview = true
            OR (
              public.is_enrolled_in_course(l.course_id)
              AND public.has_met_item_unlock_rules(l.id)
            )
          )
        )
      )
    LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_lesson_pdf_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_lesson_pdf_access(uuid) TO authenticated;

-- 5. Updated get_course_curriculum RPC (Full Course Studio 2.0: Sections + Standalone Video/PDF/Assessment + Unlock Rules!)
DROP FUNCTION IF EXISTS public.get_course_curriculum(uuid);

CREATE FUNCTION public.get_course_curriculum(p_course_id uuid)
RETURNS TABLE (
  id uuid,
  course_id uuid,
  section_id uuid,
  section_title text,
  section_order_index integer,
  section_unlock_rule jsonb,
  section_is_unlocked boolean,
  section_lock_reason text,
  item_type text,
  assessment_id uuid,
  assessment_title text,
  assessment_type text,
  assessment_duration_minutes integer,
  assessment_max_attempts integer,
  title text,
  description text,
  order_index integer,
  video_provider text,
  video_id text,
  pdf_source_type text,
  pdf_url text,
  allow_pdf_download boolean,
  unlock_rule jsonb,
  prerequisite_assessment_id uuid,
  prerequisite_assessment_title text,
  min_pass_percentage integer,
  is_free_preview boolean,
  is_unlocked boolean,
  lock_reason text,
  lock_target_assessment_id uuid,
  lock_target_lesson_id uuid,
  max_views integer,
  views_consumed integer,
  extra_views_granted integer,
  last_position_seconds integer,
  duration_seconds integer,
  watch_percentage numeric,
  is_view_limit_reached boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_is_staff boolean;
  v_is_enrolled boolean;
  v_not_banned boolean;
BEGIN
  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL THEN
    RETURN;
  END IF;

  v_is_staff := public.is_tenant_staff();
  v_not_banned := CASE WHEN auth.uid() IS NULL THEN true ELSE public.is_user_not_banned() END;

  IF NOT EXISTS (
    SELECT 1 FROM public.courses c
    WHERE c.id = p_course_id
      AND c.tenant_id = v_tenant_id
      AND (c.is_published = true OR v_is_staff)
  ) THEN
    RETURN;
  END IF;

  v_is_enrolled := CASE WHEN auth.uid() IS NOT NULL THEN public.is_enrolled_in_course(p_course_id) ELSE false END;

  RETURN QUERY
    WITH evaluated AS (
      SELECT
        l.*,
        cs.title AS resolved_section_title,
        COALESCE(cs.order_index, 999999) AS resolved_section_order,
        cs.unlock_rule AS resolved_section_rule,
        CASE
          WHEN v_is_staff OR cs.unlock_rule IS NULL THEN jsonb_build_object('unlocked', true, 'reason', NULL)
          ELSE public.evaluate_unlock_rule(cs.unlock_rule, p_course_id)
        END AS sec_eval,
        CASE
          WHEN v_is_staff OR l.unlock_rule IS NULL THEN jsonb_build_object('unlocked', true, 'reason', NULL)
          ELSE public.evaluate_unlock_rule(l.unlock_rule, p_course_id)
        END AS item_eval,
        CASE
          WHEN v_is_staff OR l.prerequisite_assessment_id IS NULL THEN true
          ELSE public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage)
        END AS legacy_prereq_met,
        pa.title AS prereq_title,
        la.title AS linked_assessment_title,
        la.type AS linked_assessment_type,
        la.duration_minutes AS linked_assessment_duration,
        la.max_attempts AS linked_assessment_max_attempts,
        COALESCE(wp.views_consumed, 0) AS wp_views_consumed,
        COALESCE(wp.extra_views_granted, 0) AS wp_extra_views,
        COALESCE(wp.last_position_seconds, 0) AS wp_last_pos,
        COALESCE(wp.duration_seconds, 0) AS wp_duration,
        COALESCE(wp.watch_percentage, 0) AS wp_watch_pct
      FROM public.lessons l
      LEFT JOIN public.course_sections cs
        ON cs.id = l.section_id
       AND cs.tenant_id = v_tenant_id
      LEFT JOIN public.assessments pa
        ON pa.id = l.prerequisite_assessment_id
       AND pa.tenant_id = v_tenant_id
      LEFT JOIN public.assessments la
        ON la.id = l.assessment_id
       AND la.tenant_id = v_tenant_id
      LEFT JOIN public.lesson_watch_progress wp
        ON wp.lesson_id = l.id
       AND wp.user_id = auth.uid()
       AND wp.tenant_id = v_tenant_id
      WHERE l.course_id = p_course_id
        AND l.tenant_id = v_tenant_id
    ),
    computed AS (
      SELECT
        e.*,
        COALESCE((e.sec_eval ->> 'unlocked')::boolean, false) AS sec_unlocked,
        (e.sec_eval ->> 'reason') AS sec_reason,
        COALESCE((e.item_eval ->> 'unlocked')::boolean, false) AS item_rule_unlocked,
        (e.item_eval ->> 'reason') AS item_rule_reason,
        (
          NOT v_is_staff
          AND auth.uid() IS NOT NULL
          AND NOT e.is_free_preview
          AND COALESCE(e.item_type, 'video') = 'video'
          AND e.max_views IS NOT NULL
          AND e.wp_views_consumed >= (e.max_views + e.wp_extra_views)
        ) AS view_limit_reached,
        (
          v_is_staff
          OR (e.is_free_preview AND v_not_banned)
          OR (
            auth.uid() IS NOT NULL
            AND v_not_banned
            AND v_is_enrolled
            AND COALESCE((e.sec_eval ->> 'unlocked')::boolean, false)
            AND COALESCE((e.item_eval ->> 'unlocked')::boolean, false)
            AND e.legacy_prereq_met
          )
        ) AS prereqs_and_enrollment_ok
      FROM evaluated e
    )
    SELECT
      c.id,
      c.course_id,
      c.section_id,
      COALESCE(c.resolved_section_title, c.section_title) AS section_title,
      c.resolved_section_order AS section_order_index,
      c.resolved_section_rule AS section_unlock_rule,
      (v_is_staff OR c.sec_unlocked) AS section_is_unlocked,
      CASE WHEN v_is_staff THEN NULL ELSE c.sec_reason END AS section_lock_reason,
      COALESCE(c.item_type, 'video') AS item_type,
      c.assessment_id,
      c.linked_assessment_title AS assessment_title,
      c.linked_assessment_type AS assessment_type,
      c.linked_assessment_duration AS assessment_duration_minutes,
      c.linked_assessment_max_attempts AS assessment_max_attempts,
      c.title,
      c.description,
      c.order_index,
      COALESCE(c.video_provider, 'youtube') AS video_provider,
      CASE
        WHEN c.prereqs_and_enrollment_ok AND NOT c.view_limit_reached THEN c.video_id
        ELSE NULL
      END AS video_id,
      CASE
        WHEN c.prereqs_and_enrollment_ok THEN c.pdf_source_type
        ELSE NULL
      END AS pdf_source_type,
      CASE
        WHEN c.prereqs_and_enrollment_ok THEN c.pdf_url
        ELSE NULL
      END AS pdf_url,
      (v_is_staff OR COALESCE(c.allow_pdf_download, false)) AS allow_pdf_download,
      c.unlock_rule,
      c.prerequisite_assessment_id,
      c.prereq_title AS prerequisite_assessment_title,
      c.min_pass_percentage,
      c.is_free_preview,
      (c.prereqs_and_enrollment_ok AND NOT c.view_limit_reached) AS is_unlocked,
      CASE
        WHEN v_is_staff THEN NULL
        WHEN NOT v_not_banned THEN 'تم إيقاف حسابك من قبل إدارة المنصة'
        WHEN c.is_free_preview THEN NULL
        WHEN NOT v_is_enrolled THEN 'يجب الاشتراك في الكورس أولاً لفتح هذا المحتوى'
        WHEN NOT c.sec_unlocked THEN c.sec_reason
        WHEN NOT c.item_rule_unlocked THEN c.item_rule_reason
        WHEN NOT c.legacy_prereq_met THEN
          CASE
            WHEN c.min_pass_percentage > 0 THEN
              format('يجب اجتياز "%s" بنسبة %s%% على الأقل (بعد التصحيح) لفتح هذا المحتوى', COALESCE(c.prereq_title, 'الاختبار السابق'), c.min_pass_percentage)
            ELSE
              format('يجب تسليم "%s" أولاً لفتح هذا المحتوى', COALESCE(c.prereq_title, 'الاختبار السابق'))
          END
        WHEN c.view_limit_reached THEN
          format(
            'لقد استنفدت الحد الأقصى لمشاهدات هذه المحاضرة (%s من %s مشاهدة). تواصل مع المعلم لطلب مشاهدة إضافية.',
            c.wp_views_consumed,
            (c.max_views + c.wp_extra_views)
          )
        ELSE NULL
      END AS lock_reason,
      CASE
        WHEN v_is_staff OR c.is_free_preview OR NOT v_is_enrolled THEN NULL
        WHEN NOT c.sec_unlocked AND (c.sec_eval ->> 'target_assessment_id') ~ '^[0-9a-fA-F-]{36}$' THEN (c.sec_eval ->> 'target_assessment_id')::uuid
        WHEN NOT c.item_rule_unlocked AND (c.item_eval ->> 'target_assessment_id') ~ '^[0-9a-fA-F-]{36}$' THEN (c.item_eval ->> 'target_assessment_id')::uuid
        WHEN NOT c.legacy_prereq_met THEN c.prerequisite_assessment_id
        ELSE NULL
      END AS lock_target_assessment_id,
      CASE
        WHEN v_is_staff OR c.is_free_preview OR NOT v_is_enrolled THEN NULL
        WHEN NOT c.sec_unlocked AND (c.sec_eval ->> 'target_lesson_id') ~ '^[0-9a-fA-F-]{36}$' THEN (c.sec_eval ->> 'target_lesson_id')::uuid
        WHEN NOT c.item_rule_unlocked AND (c.item_eval ->> 'target_lesson_id') ~ '^[0-9a-fA-F-]{36}$' THEN (c.item_eval ->> 'target_lesson_id')::uuid
        ELSE NULL
      END AS lock_target_lesson_id,
      c.max_views,
      c.wp_views_consumed AS views_consumed,
      c.wp_extra_views AS extra_views_granted,
      c.wp_last_pos AS last_position_seconds,
      c.wp_duration AS duration_seconds,
      c.wp_watch_pct AS watch_percentage,
      c.view_limit_reached AS is_view_limit_reached
    FROM computed c
    ORDER BY c.resolved_section_order ASC, c.order_index ASC, c.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_course_curriculum(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_curriculum(uuid) TO anon, authenticated;

-- Reload PostgREST schema cache so new table/columns/RPCs are active immediately
NOTIFY pgrst, 'reload schema';
