-- =============================================================================
-- Manassa LMS — Migration: Cloudflare R2 Storage Support (2-Bucket Architecture)
-- =============================================================================
-- Safe & Idempotent: Run this in Supabase SQL Editor.
-- Allows lessons.pdf_source_type = 'r2' (protected private PDFs stored in R2_PRIVATE)
-- and allows submit_assessment() to accept verified R2 private essay keys
-- (<tenant_slug>/essays/<user_id>/<uuid>.webp) alongside legacy https:// URLs.
-- =============================================================================

-- 1. Safely expand lessons.pdf_source_type CHECK constraint to include 'r2'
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
      AND pg_get_constraintdef(con.oid) ILIKE '%pdf_source_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.lessons DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;

  ALTER TABLE public.lessons
    ADD CONSTRAINT lessons_pdf_source_type_check
    CHECK (pdf_source_type IS NULL OR pdf_source_type IN ('external_link', 'supabase_storage', 'r2'));
END;
$$;

-- 2. Helper to validate student essay image reference (legacy HTTPS URL OR verified own-tenant R2 private key)
CREATE OR REPLACE FUNCTION public.is_valid_essay_image_ref(
  p_value text,
  p_tenant_id uuid,
  p_user_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text;
  v_slug text;
BEGIN
  v_clean := NULLIF(TRIM(COALESCE(p_value, '')), '');
  IF v_clean IS NULL THEN
    RETURN false;
  END IF;

  -- Reject any path traversal or whitespace characters
  IF v_clean ~ '(\.\.|\\|\s)' THEN
    RETURN false;
  END IF;

  -- Backwards-compatible legacy HTTPS image URL (e.g. existing Supabase Storage photos)
  IF v_clean ~* '^https://' THEN
    RETURN true;
  END IF;

  -- Strictly validate R2 private key ownership: <tenant_slug>/essays/<user_id>/<uuid>.<ext>
  SELECT t.slug INTO v_slug
  FROM public.tenants t
  WHERE t.id = p_tenant_id
  LIMIT 1;

  IF v_slug IS NULL OR v_slug = '' THEN
    RETURN false;
  END IF;

  RETURN v_clean ~* ('^' || v_slug || '/essays/' || p_user_id::text || '/[a-f0-9-]+\.(webp|png|jpe?g)$');
END;
$$;

REVOKE ALL ON FUNCTION public.is_valid_essay_image_ref(text, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 3. Update submit_assessment to accept verified R2 private essay keys (preserving all existing logic)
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

  IF NOT public.is_tenant_staff() AND NOT public.is_enrolled_in_course(v_assessment.course_id) THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_ENROLLED', 'message', 'يجب أن تكون مشتركاً في الكورس لتسليم الاختبار');
  END IF;

  SELECT COALESCE((t.features ->> 'allow_essay_image_upload')::boolean, true)
  INTO v_allow_essay_images
  FROM public.tenants t
  WHERE t.id = v_tenant_id;

  -- Validate timer with a 2-minute network grace window for client auto-submit at 00:00
  IF v_assessment.duration_minutes IS NOT NULL THEN
    IF now() > (v_sub.started_at + make_interval(mins => v_assessment.duration_minutes) + interval '2 minutes') THEN
      UPDATE public.assessment_submissions
      SET status = 'graded',
          submitted_at = v_sub.started_at + make_interval(mins => v_assessment.duration_minutes),
          auto_score = 0,
          manual_score = 0,
          total_score = 0,
          percentage = 0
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
      percentage = v_percentage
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

