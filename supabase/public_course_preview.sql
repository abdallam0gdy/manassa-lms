-- =============================================================================
-- Manassa LMS - Public Course Preview RPC (`get_public_course_preview`)
-- Idempotent migration script (safe to run repeatedly in Supabase SQL Editor)
--
-- Security guarantees:
-- 1. Strictly bound to `public.current_tenant_id()` (zero cross-tenant reads).
-- 2. Only exposes published courses belonging to an active tenant.
-- 3. Returns ONLY public metadata (course info, lesson titles/sections/flags,
--    and assessment titles/types/durations).
-- 4. NEVER exposes `video_id`, `pdf_url`, `pdf_source_type`, `questions`,
--    `correct_option_id`, or `model_answer_text` — and does NOT relax any RLS!
-- =============================================================================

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

  -- Ensure tenant is active
  IF NOT EXISTS (
    SELECT 1
    FROM public.tenants t
    WHERE t.id = v_tenant_id
      AND t.is_active = true
  ) THEN
    RETURN NULL;
  END IF;

  -- Fetch ONLY safe public course metadata for published courses of this tenant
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

  -- Fetch ONLY safe syllabus metadata (NO video_id, NO pdf_url, NO pdf_source_type!)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', l.id,
        'section_title', l.section_title,
        'title', l.title,
        'description', l.description,
        'order_index', l.order_index,
        'is_free_preview', l.is_free_preview,
        'has_pdf', (l.pdf_url IS NOT NULL AND TRIM(l.pdf_url) <> ''),
        'has_prerequisite', (l.prerequisite_assessment_id IS NOT NULL)
      )
      ORDER BY l.order_index ASC, l.created_at ASC
    ),
    '[]'::jsonb
  )
  INTO v_lessons
  FROM public.lessons l
  WHERE l.course_id = p_course_id
    AND l.tenant_id = v_tenant_id;

  -- Fetch ONLY safe assessment titles/types/durations (NO questions or answer keys!)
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
  WHERE a.course_id = p_course_id
    AND a.tenant_id = v_tenant_id;

  RETURN jsonb_build_object(
    'course', v_course,
    'lessons', v_lessons,
    'assessments', v_assessments
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_course_preview(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_course_preview(uuid) TO anon, authenticated;

