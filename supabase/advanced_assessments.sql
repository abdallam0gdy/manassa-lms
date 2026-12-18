-- =============================================================================
-- Manassa LMS — Migration: Advanced Assessment Engine v2
-- =============================================================================
-- Safe & Idempotent: Run this in Supabase SQL Editor.
-- Features:
--   1. `assessment_passages` table (Reading Comprehension / English Passage groups).
--   2. `assessments` scheduling (`available_from`, `available_until`) & shuffling
--      (`shuffle_questions`, `shuffle_options`).
--   3. `questions` expanded types (`mcq`, `true_false`, `essay`), `passage_id`,
--      and `explanation_text` (revealed only after grading when permitted).
--   4. `assessment_submissions` live auto-saved `draft_answers` + anti-cheat
--      `focus_lost_count` (monotonic server-side protection).
--   5. Upgraded `start_or_resume_assessment`, `save_assessment_draft`,
--      `submit_assessment`, `grade_essay_answer`, and `get_submission_review` RPCs.
-- =============================================================================

-- 1. Reading Comprehension Passages Table
CREATE TABLE IF NOT EXISTS public.assessment_passages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT 'قطعة الفهم',
  passage_text text NOT NULL,
  passage_image_url text,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assessment_passages_assessment
  ON public.assessment_passages (tenant_id, assessment_id, order_index);

ALTER TABLE public.assessment_passages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "assessment_passages_all_staff" ON public.assessment_passages;
CREATE POLICY "assessment_passages_all_staff"
  ON public.assessment_passages
  FOR ALL
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.assessments a
      WHERE a.id = assessment_passages.assessment_id
        AND a.tenant_id = public.current_tenant_id()
    )
  );

-- 2. Extend `assessments` Table (Shuffling + Scheduled Window)
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS shuffle_questions boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS shuffle_options boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS available_from timestamptz DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS available_until timestamptz DEFAULT NULL;

-- 3. Extend `questions` Table (true_false + passage_id + explanation_text)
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
      AND rel.relname = 'questions'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%type%'
      AND pg_get_constraintdef(con.oid) ILIKE '%mcq%'
  LOOP
    EXECUTE format('ALTER TABLE public.questions DROP CONSTRAINT IF EXISTS %I', v_constraint_name);
  END LOOP;

  ALTER TABLE public.questions
    ADD CONSTRAINT questions_type_check
    CHECK (type IN ('mcq', 'true_false', 'essay'));
END;
$$;

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS passage_id uuid REFERENCES public.assessment_passages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS explanation_text text DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_questions_passage
  ON public.questions (passage_id)
  WHERE passage_id IS NOT NULL;

-- 4. Extend `assessment_submissions` Table (Auto-Save Drafts + Focus-Loss Anti-Cheat)
ALTER TABLE public.assessment_submissions
  ADD COLUMN IF NOT EXISTS draft_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS focus_lost_count integer NOT NULL DEFAULT 0 CHECK (focus_lost_count >= 0);

-- Ensure essay image validation helper exists even if run independently of add_r2_storage.sql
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
  IF v_clean IS NULL OR v_clean ~ '(\.\.|\\|\s)' THEN
    RETURN false;
  END IF;
  IF v_clean ~* '^https://' THEN
    RETURN true;
  END IF;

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

-- 5. Upgraded start_or_resume_assessment RPC
-- Enforces scheduling window, returns passages + drafts + focus_lost_count,
-- and STRICTLY omits correct_option_id, model_answer_text, and explanation_text!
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
    IF NOT EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = v_assessment.course_id
        AND c.tenant_id = v_tenant_id
        AND c.is_published = true
    ) OR NOT public.is_enrolled_in_course(v_assessment.course_id) THEN
      RETURN jsonb_build_object('success', false, 'code', 'NOT_ENROLLED', 'message', 'يجب الاشتراك في الكورس أولاً لدخول الاختبار');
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

-- 6. Live Auto-Save Draft & Anti-Cheat Focus-Loss RPC
CREATE OR REPLACE FUNCTION public.save_assessment_draft(
  p_submission_id uuid,
  p_draft_answers jsonb,
  p_focus_lost_count integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_sub public.assessment_submissions%ROWTYPE;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_sub
  FROM public.assessment_submissions
  WHERE id = p_submission_id
    AND tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND status = 'in_progress'
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_ACTIVE');
  END IF;

  UPDATE public.assessment_submissions
  SET draft_answers = CASE
        WHEN p_draft_answers IS NOT NULL AND jsonb_typeof(p_draft_answers) = 'object' THEN p_draft_answers
        ELSE draft_answers
      END,
      -- Strictly monotonic so client can never decrement focus_lost_count
      focus_lost_count = GREATEST(
        COALESCE(focus_lost_count, 0),
        GREATEST(0, COALESCE(p_focus_lost_count, 0))
      )
  WHERE id = v_sub.id;

  RETURN jsonb_build_object('success', true, 'code', 'OK');
END;
$$;

REVOKE ALL ON FUNCTION public.save_assessment_draft(uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_assessment_draft(uuid, jsonb, integer) TO authenticated;

-- 7. Upgraded submit_assessment RPC (Auto-grades BOTH mcq & true_false + clears drafts + validates R2 essay keys)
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

-- 8. Upgraded grade_essay_answer RPC (Includes true_false in auto_score total!)
CREATE OR REPLACE FUNCTION public.grade_essay_answer(
  p_answer_id uuid,
  p_awarded_points numeric,
  p_feedback text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_ans public.submission_answers%ROWTYPE;
  v_question public.questions%ROWTYPE;
  v_sub public.assessment_submissions%ROWTYPE;
  v_manual_score numeric(8, 2);
  v_auto_score numeric(8, 2);
  v_total_score numeric(8, 2);
  v_calc_max_score numeric(8, 2);
  v_effective_max_score numeric(8, 2);
  v_percentage numeric(5, 2);
  v_ungraded_essays integer;
  v_new_status text;
BEGIN
  v_tenant_id := public.current_tenant_id();

  IF v_tenant_id IS NULL OR NOT public.is_tenant_staff() THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'غير مصرح لك بتصحيح الإجابات');
  END IF;

  SELECT * INTO v_ans
  FROM public.submission_answers
  WHERE id = p_answer_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'ANSWER_NOT_FOUND', 'message', 'لم يتم العثور على الإجابة المطلوبة');
  END IF;

  SELECT * INTO v_question
  FROM public.questions
  WHERE id = v_ans.question_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND OR v_question.type <> 'essay' THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_ESSAY_QUESTION', 'message', 'هذا السؤال ليس سؤالاً مقالياً');
  END IF;

  IF p_awarded_points IS NULL OR p_awarded_points < 0 OR p_awarded_points > v_question.points THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_POINTS', 'message', format('الدرجة الممنوحة يجب أن تكون بين 0 و %s', v_question.points));
  END IF;

  UPDATE public.submission_answers
  SET awarded_points = p_awarded_points,
      teacher_feedback = NULLIF(TRIM(COALESCE(p_feedback, '')), ''),
      is_correct = (p_awarded_points > 0)
  WHERE id = v_ans.id;

  SELECT * INTO v_sub
  FROM public.assessment_submissions
  WHERE id = v_ans.submission_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND OR v_sub.status = 'in_progress' THEN
    RETURN jsonb_build_object('success', false, 'code', 'SUBMISSION_NOT_SUBMITTED', 'message', 'لا يمكن تصحيح محاولة لم يتم تسليمها بعد');
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN q.type IN ('mcq', 'true_false') THEN sa.awarded_points ELSE 0 END), 0),
    COALESCE(SUM(CASE WHEN q.type = 'essay' THEN sa.awarded_points ELSE 0 END), 0),
    COALESCE(SUM(q.points), 0),
    COUNT(*) FILTER (WHERE q.type = 'essay' AND sa.is_correct IS NULL)
  INTO v_auto_score, v_manual_score, v_calc_max_score, v_ungraded_essays
  FROM public.submission_answers sa
  JOIN public.questions q ON q.id = sa.question_id
  WHERE sa.submission_id = v_sub.id
    AND sa.tenant_id = v_tenant_id;

  v_effective_max_score := CASE
    WHEN v_calc_max_score > 0 THEN v_calc_max_score
    ELSE v_sub.max_possible_score
  END;
  v_total_score := v_auto_score + v_manual_score;
  v_percentage := CASE
    WHEN v_effective_max_score > 0 THEN LEAST(100, ROUND((v_total_score / v_effective_max_score) * 100, 2))
    ELSE 100
  END;
  v_new_status := CASE WHEN v_ungraded_essays = 0 THEN 'graded' ELSE 'pending_review' END;

  UPDATE public.assessment_submissions
  SET auto_score = v_auto_score,
      manual_score = v_manual_score,
      total_score = v_total_score,
      max_possible_score = v_effective_max_score,
      percentage = v_percentage,
      status = v_new_status
  WHERE id = v_sub.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'submission_id', v_sub.id,
    'status', v_new_status,
    'auto_score', v_auto_score,
    'manual_score', v_manual_score,
    'total_score', v_total_score,
    'max_possible_score', v_effective_max_score,
    'percentage', v_percentage,
    'remaining_ungraded_essays', v_ungraded_essays
  );
END;
$$;

REVOKE ALL ON FUNCTION public.grade_essay_answer(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grade_essay_answer(uuid, numeric, text) TO authenticated;

-- 9. Upgraded get_submission_review RPC (Returns Passage context + Explanation when revealed!)
CREATE OR REPLACE FUNCTION public.get_submission_review(p_submission_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_is_staff boolean;
  v_sub public.assessment_submissions%ROWTYPE;
  v_assessment public.assessments%ROWTYPE;
  v_reveal_answers boolean;
  v_items jsonb;
BEGIN
  v_tenant_id := public.current_tenant_id();
  v_is_staff := public.is_tenant_staff();

  IF auth.uid() IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول');
  END IF;

  SELECT * INTO v_sub
  FROM public.assessment_submissions
  WHERE id = p_submission_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND OR (v_sub.user_id <> auth.uid() AND NOT v_is_staff) THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'النتيجة غير موجودة');
  END IF;

  IF v_sub.status = 'in_progress' AND NOT v_is_staff THEN
    RETURN jsonb_build_object('success', false, 'code', 'IN_PROGRESS', 'message', 'لم يتم تسليم الاختبار بعد');
  END IF;

  SELECT * INTO v_assessment
  FROM public.assessments
  WHERE id = v_sub.assessment_id
    AND tenant_id = v_tenant_id;

  v_reveal_answers := (v_is_staff OR v_assessment.show_correct_answers);

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'question_id', q.id,
        'type', q.type,
        'passage_id', q.passage_id,
        'passage_title', p.title,
        'passage_text', p.passage_text,
        'passage_image_url', p.passage_image_url,
        'question_text', q.question_text,
        'question_image_url', q.question_image_url,
        'options', q.options,
        'points', q.points,
        'order_index', q.order_index,
        'correct_option_id', CASE WHEN v_reveal_answers THEN q.correct_option_id ELSE NULL END,
        'model_answer_text', CASE WHEN v_reveal_answers THEN q.model_answer_text ELSE NULL END,
        'explanation_text', CASE WHEN v_reveal_answers THEN q.explanation_text ELSE NULL END,
        'answer_id', sa.id,
        'selected_option_id', sa.selected_option_id,
        'essay_text', sa.essay_text,
        'essay_image_url', sa.essay_image_url,
        'is_correct', sa.is_correct,
        'awarded_points', COALESCE(sa.awarded_points, 0),
        'teacher_feedback', sa.teacher_feedback
      )
      ORDER BY q.order_index ASC
    ),
    '[]'::jsonb
  ) INTO v_items
  FROM public.questions q
  LEFT JOIN public.assessment_passages p
    ON p.id = q.passage_id
   AND p.tenant_id = v_tenant_id
  LEFT JOIN public.submission_answers sa
    ON sa.question_id = q.id
   AND sa.submission_id = v_sub.id
   AND sa.tenant_id = v_tenant_id
  WHERE q.assessment_id = v_assessment.id
    AND q.tenant_id = v_tenant_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'reveal_answers', v_reveal_answers,
    'submission', to_jsonb(v_sub),
    'assessment', to_jsonb(v_assessment),
    'items', v_items
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_submission_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_submission_review(uuid) TO authenticated;

