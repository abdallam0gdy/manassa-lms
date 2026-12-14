-- =============================================================================
-- Manassa LMS - Per-Student Exam Attempts Override Migration
-- Idempotent script (safe to run repeatedly in Supabase SQL Editor)
-- Adds `profiles.max_attempts_override` (default NULL -> falls back to exam default = 1)
-- and updates `start_or_resume_assessment` to enforce per-student attempt limits
-- while preserving every student attempt & answer in `assessment_submissions`
-- and `submission_answers` for teacher review.
-- =============================================================================

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS max_attempts_override integer
  CHECK (max_attempts_override IS NULL OR max_attempts_override >= 1);

CREATE OR REPLACE FUNCTION public.start_or_resume_assessment(p_assessment_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_profile_max_attempts integer;
  v_effective_max_attempts integer;
  v_assessment public.assessments%ROWTYPE;
  v_submission public.assessment_submissions%ROWTYPE;
  v_attempts_count integer;
  v_question_count integer;
  v_max_score numeric(8, 2);
  v_questions jsonb;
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

  IF NOT public.is_tenant_staff() THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = v_assessment.course_id
        AND c.tenant_id = v_tenant_id
        AND c.is_published = true
    ) OR NOT public.is_enrolled_in_course(v_assessment.course_id) THEN
      RETURN jsonb_build_object('success', false, 'code', 'NOT_ENROLLED', 'message', 'يجب الاشتراك في الكورس أولاً لدخول الاختبار');
    END IF;
  END IF;

  -- Resolve effective max attempts: per-student override -> assessment setting -> default 1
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
    -- Check if timer expired while student was away
    IF v_assessment.duration_minutes IS NOT NULL THEN
      v_remaining_seconds := EXTRACT(EPOCH FROM (
        (v_submission.started_at + make_interval(mins => v_assessment.duration_minutes)) - now()
      ))::integer;

      IF v_remaining_seconds <= 0 THEN
        -- Auto-finalize expired attempt with 0 if abandoned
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

  -- If no active valid in_progress attempt, check effective max_attempts and create new one
  IF v_submission.id IS NULL THEN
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
      max_possible_score
    ) VALUES (
      v_tenant_id,
      v_assessment.id,
      v_user_id,
      'in_progress',
      now(),
      v_max_score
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

  -- Sanitized questions payload (strictly omits correct_option_id & model_answer_text!)
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'type', q.type,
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
      'attempt_number', v_attempts_count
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
      'show_correct_answers', v_assessment.show_correct_answers
    ),
    'questions', v_questions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.start_or_resume_assessment(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.start_or_resume_assessment(uuid) TO authenticated;

