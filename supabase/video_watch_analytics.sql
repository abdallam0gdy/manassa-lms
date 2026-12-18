-- =============================================================================
-- Manassa LMS — Migration: Smart YouTube Video Watch Analytics & View Limits
-- =============================================================================
-- Safe & Idempotent: Run this in Supabase SQL Editor.
-- Features:
--   1. `lesson_watch_progress` table (resume timestamp, real watched 10s buckets,
--      watch %, fair view counter, teacher extra views override, Realtime enabled).
--   2. Server-side `sync_lesson_watch_progress` RPC (anti-skip bucket merging,
--      counts 1 view per session only after 20% or 120s real playback).
--   3. Updated `get_course_curriculum` RPC & `lessons` RLS that strictly REDACT
--      `video_id` once a student exhausts `max_views + extra_views_granted`.
--   4. `verify_lesson_pdf_access` RPC so enrolled students retain PDF access
--      even after exhausting video views (while preserving prerequisite gating).
--   5. Staff-only `grant_extra_lesson_views` & `get_student_watch_analytics` RPCs.
-- =============================================================================

-- 1. Watch Progress Table
CREATE TABLE IF NOT EXISTS public.lesson_watch_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  last_position_seconds integer NOT NULL DEFAULT 0 CHECK (last_position_seconds >= 0),
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  watched_seconds integer NOT NULL DEFAULT 0 CHECK (watched_seconds >= 0),
  watched_buckets jsonb NOT NULL DEFAULT '[]'::jsonb,
  watch_percentage numeric(5, 2) NOT NULL DEFAULT 0 CHECK (watch_percentage >= 0 AND watch_percentage <= 100),
  views_consumed integer NOT NULL DEFAULT 0 CHECK (views_consumed >= 0),
  extra_views_granted integer NOT NULL DEFAULT 0 CHECK (extra_views_granted >= 0),
  last_session_token uuid,
  session_watched_seconds integer NOT NULL DEFAULT 0 CHECK (session_watched_seconds >= 0),
  session_counted boolean NOT NULL DEFAULT false,
  last_watched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT lesson_watch_progress_user_lesson_unique UNIQUE (user_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_lesson_watch_progress_tenant_user
  ON public.lesson_watch_progress (tenant_id, user_id);
CREATE INDEX IF NOT EXISTS idx_lesson_watch_progress_tenant_lesson
  ON public.lesson_watch_progress (tenant_id, lesson_id);

-- Strict RLS (Read own or tenant staff; ALL writes strictly via SECURITY DEFINER RPCs)
ALTER TABLE public.lesson_watch_progress ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "watch_progress_select_own_or_staff" ON public.lesson_watch_progress;
CREATE POLICY "watch_progress_select_own_or_staff"
  ON public.lesson_watch_progress
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (user_id = auth.uid() OR public.is_tenant_staff())
  );

-- Enable Supabase Realtime safely for teacher live watch analytics
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'lesson_watch_progress'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.lesson_watch_progress;
    END IF;
  END IF;
END;
$$;

-- 2. RLS Helper: Check if student still has remaining views for a lesson
CREATE OR REPLACE FUNCTION public.has_remaining_lesson_views(
  p_lesson_id uuid,
  p_max_views integer
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_max_views IS NULL OR p_max_views <= 0 THEN true
    WHEN auth.uid() IS NULL THEN true
    WHEN public.is_tenant_staff() THEN true
    ELSE NOT EXISTS (
      SELECT 1
      FROM public.lesson_watch_progress wp
      WHERE wp.user_id = auth.uid()
        AND wp.lesson_id = p_lesson_id
        AND wp.tenant_id = public.current_tenant_id()
        AND wp.views_consumed >= (p_max_views + wp.extra_views_granted)
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.has_remaining_lesson_views(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_remaining_lesson_views(uuid, integer) TO anon, authenticated;

-- Tighten `lessons` SELECT policy so exhausted video_id cannot be read via direct REST API either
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
            AND public.has_met_lesson_prerequisite(prerequisite_assessment_id, min_pass_percentage)
            AND public.has_remaining_lesson_views(id, max_views)
          )
        )
      )
    )
  );

-- 3. Dedicated PDF Access Verifier (used by /api/storage/sign so students keep PDF access even if video views finished)
CREATE OR REPLACE FUNCTION public.verify_lesson_pdf_access(p_lesson_id uuid)
RETURNS TABLE (
  id uuid,
  pdf_url text,
  pdf_source_type text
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
    SELECT l.id, l.pdf_url, l.pdf_source_type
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
              AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage)
            )
          )
        )
      )
    LIMIT 1;
END;
$$;

REVOKE ALL ON FUNCTION public.verify_lesson_pdf_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_lesson_pdf_access(uuid) TO authenticated;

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
         OR NOT public.has_met_lesson_prerequisite(v_lesson.prerequisite_assessment_id, v_lesson.min_pass_percentage) THEN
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

-- 5. Upgraded get_course_curriculum RPC (Includes watch analytics + server-side video_id redaction on view limit!)
DROP FUNCTION IF EXISTS public.get_course_curriculum(uuid);

CREATE FUNCTION public.get_course_curriculum(p_course_id uuid)
RETURNS TABLE (
  id uuid,
  course_id uuid,
  section_title text,
  title text,
  description text,
  order_index integer,
  video_provider text,
  video_id text,
  pdf_source_type text,
  pdf_url text,
  prerequisite_assessment_id uuid,
  prerequisite_assessment_title text,
  min_pass_percentage integer,
  is_free_preview boolean,
  is_unlocked boolean,
  lock_reason text,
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
    SELECT
      l.id,
      l.course_id,
      l.section_title,
      l.title,
      l.description,
      l.order_index,
      l.video_provider,
      CASE
        WHEN (
          v_is_staff
          OR (l.is_free_preview AND v_not_banned)
          OR (
            auth.uid() IS NOT NULL
            AND v_not_banned
            AND v_is_enrolled
            AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage)
            AND (
              l.max_views IS NULL
              OR COALESCE(wp.views_consumed, 0) < (l.max_views + COALESCE(wp.extra_views_granted, 0))
            )
          )
        ) THEN l.video_id
        ELSE NULL
      END AS video_id,
      CASE
        WHEN (
          v_is_staff
          OR (l.is_free_preview AND v_not_banned)
          OR (auth.uid() IS NOT NULL AND v_not_banned AND v_is_enrolled AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage))
        ) THEN l.pdf_source_type
        ELSE NULL
      END AS pdf_source_type,
      CASE
        WHEN (
          v_is_staff
          OR (l.is_free_preview AND v_not_banned)
          OR (auth.uid() IS NOT NULL AND v_not_banned AND v_is_enrolled AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage))
        ) THEN l.pdf_url
        ELSE NULL
      END AS pdf_url,
      l.prerequisite_assessment_id,
      pa.title AS prerequisite_assessment_title,
      l.min_pass_percentage,
      l.is_free_preview,
      (
        v_is_staff
        OR (l.is_free_preview AND v_not_banned)
        OR (
          auth.uid() IS NOT NULL
          AND v_not_banned
          AND v_is_enrolled
          AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage)
          AND (
            l.max_views IS NULL
            OR COALESCE(wp.views_consumed, 0) < (l.max_views + COALESCE(wp.extra_views_granted, 0))
          )
        )
      ) AS is_unlocked,
      CASE
        WHEN v_is_staff THEN NULL
        WHEN NOT v_not_banned THEN 'تم إيقاف حسابك من قبل إدارة المنصة'
        WHEN l.is_free_preview THEN NULL
        WHEN NOT v_is_enrolled THEN 'يجب الاشتراك في الكورس أولاً لفتح هذه الحصة'
        WHEN NOT public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage) THEN
          CASE
            WHEN l.min_pass_percentage > 0 THEN
              format('يجب اجتياز "%s" بنسبة %s%% على الأقل (بعد التصحيح) لفتح هذه الحصة', COALESCE(pa.title, 'الاختبار السابق'), l.min_pass_percentage)
            ELSE
              format('يجب تسليم "%s" أولاً لفتح هذه الحصة', COALESCE(pa.title, 'الاختبار السابق'))
          END
        WHEN l.max_views IS NOT NULL
             AND COALESCE(wp.views_consumed, 0) >= (l.max_views + COALESCE(wp.extra_views_granted, 0)) THEN
          format(
            'لقد استنفدت الحد الأقصى لمشاهدات هذه المحاضرة (%s من %s مشاهدة). تواصل مع المعلم لطلب مشاهدة إضافية.',
            COALESCE(wp.views_consumed, 0),
            (l.max_views + COALESCE(wp.extra_views_granted, 0))
          )
        ELSE NULL
      END AS lock_reason,
      l.max_views,
      COALESCE(wp.views_consumed, 0) AS views_consumed,
      COALESCE(wp.extra_views_granted, 0) AS extra_views_granted,
      COALESCE(wp.last_position_seconds, 0) AS last_position_seconds,
      COALESCE(wp.duration_seconds, 0) AS duration_seconds,
      COALESCE(wp.watch_percentage, 0) AS watch_percentage,
      (
        NOT v_is_staff
        AND auth.uid() IS NOT NULL
        AND NOT l.is_free_preview
        AND l.max_views IS NOT NULL
        AND COALESCE(wp.views_consumed, 0) >= (l.max_views + COALESCE(wp.extra_views_granted, 0))
      ) AS is_view_limit_reached
    FROM public.lessons l
    LEFT JOIN public.assessments pa
      ON pa.id = l.prerequisite_assessment_id
     AND pa.tenant_id = v_tenant_id
    LEFT JOIN public.lesson_watch_progress wp
      ON wp.lesson_id = l.id
     AND wp.user_id = auth.uid()
     AND wp.tenant_id = v_tenant_id
    WHERE l.course_id = p_course_id
      AND l.tenant_id = v_tenant_id
    ORDER BY l.order_index ASC, l.created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_course_curriculum(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_curriculum(uuid) TO anon, authenticated;

-- 6. Staff-Only RPC: Grant Extra Views (or Reset Views) for a Student on a Specific Lesson
CREATE OR REPLACE FUNCTION public.grant_extra_lesson_views(
  p_user_id uuid,
  p_lesson_id uuid,
  p_delta_views integer DEFAULT 1,
  p_reset_views boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_lesson public.lessons%ROWTYPE;
  v_row public.lesson_watch_progress%ROWTYPE;
BEGIN
  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL OR NOT public.is_tenant_staff() THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'غير مصرح لك بهذا الإجراء');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_user_id AND p.tenant_id = v_tenant_id
  ) THEN
    RETURN jsonb_build_object('success', false, 'code', 'STUDENT_NOT_FOUND', 'message', 'الطالب غير موجود في منصتك');
  END IF;

  SELECT * INTO v_lesson
  FROM public.lessons
  WHERE id = p_lesson_id AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'LESSON_NOT_FOUND', 'message', 'المحاضرة غير موجودة');
  END IF;

  INSERT INTO public.lesson_watch_progress (tenant_id, user_id, lesson_id)
  VALUES (v_tenant_id, p_user_id, p_lesson_id)
  ON CONFLICT (user_id, lesson_id) DO NOTHING;

  UPDATE public.lesson_watch_progress
  SET extra_views_granted = CASE
        WHEN p_reset_views THEN extra_views_granted
        ELSE GREATEST(0, extra_views_granted + COALESCE(p_delta_views, 1))
      END,
      views_consumed = CASE
        WHEN p_reset_views THEN 0
        ELSE views_consumed
      END,
      session_counted = CASE
        WHEN p_reset_views THEN false
        ELSE session_counted
      END
  WHERE user_id = p_user_id
    AND lesson_id = p_lesson_id
    AND tenant_id = v_tenant_id
  RETURNING * INTO v_row;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'views_consumed', v_row.views_consumed,
    'extra_views_granted', v_row.extra_views_granted,
    'max_views', v_lesson.max_views,
    'message', CASE
      WHEN p_reset_views THEN 'تم تصفير عداد مشاهدات الطالب لهذه المحاضرة بنجاح'
      ELSE format('تم منح الطالب +%s مشاهدة إضافية بنجاح', COALESCE(p_delta_views, 1))
    END
  );
END;
$$;

REVOKE ALL ON FUNCTION public.grant_extra_lesson_views(uuid, uuid, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grant_extra_lesson_views(uuid, uuid, integer, boolean) TO authenticated;

-- 7. Staff-Only RPC: Inspect All Lesson Watch Analytics for a Student
CREATE OR REPLACE FUNCTION public.get_student_watch_analytics(p_student_id uuid)
RETURNS TABLE (
  lesson_id uuid,
  course_id uuid,
  course_title text,
  lesson_title text,
  lesson_order integer,
  max_views integer,
  views_consumed integer,
  extra_views_granted integer,
  last_position_seconds integer,
  duration_seconds integer,
  watched_seconds integer,
  watch_percentage numeric,
  last_watched_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
BEGIN
  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL OR NOT public.is_tenant_staff() THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = p_student_id AND p.tenant_id = v_tenant_id
  ) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT
      l.id AS lesson_id,
      c.id AS course_id,
      c.title AS course_title,
      l.title AS lesson_title,
      l.order_index AS lesson_order,
      l.max_views,
      COALESCE(wp.views_consumed, 0) AS views_consumed,
      COALESCE(wp.extra_views_granted, 0) AS extra_views_granted,
      COALESCE(wp.last_position_seconds, 0) AS last_position_seconds,
      COALESCE(wp.duration_seconds, 0) AS duration_seconds,
      COALESCE(wp.watched_seconds, 0) AS watched_seconds,
      COALESCE(wp.watch_percentage, 0) AS watch_percentage,
      wp.last_watched_at
    FROM public.enrollments e
    JOIN public.courses c
      ON c.id = e.course_id
     AND c.tenant_id = v_tenant_id
    JOIN public.lessons l
      ON l.course_id = c.id
     AND l.tenant_id = v_tenant_id
    LEFT JOIN public.lesson_watch_progress wp
      ON wp.lesson_id = l.id
     AND wp.user_id = p_student_id
     AND wp.tenant_id = v_tenant_id
    WHERE e.user_id = p_student_id
      AND e.tenant_id = v_tenant_id
    ORDER BY c.order_index ASC, l.order_index ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_student_watch_analytics(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_student_watch_analytics(uuid) TO authenticated;

