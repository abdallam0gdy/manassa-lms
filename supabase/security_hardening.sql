-- =============================================================================
-- Manassa LMS — Migration: Multi-Tenant Security Hardening & Protected PDFs
-- =============================================================================
-- Safe & Idempotent: Run this in Supabase SQL Editor.
-- Features:
--   1. `lessons.allow_pdf_download` (default false = In-App Protected View-Only).
--   2. `pdf_download_logs` table + `log_pdf_download` & `lookup_pdf_watermark_code`
--      RPCs for forensic leak tracing by the teacher.
--   3. `security_rate_limits` table + hardened `redeem_access_code` RPC
--      (5 failed guesses in 10 mins -> 15-minute cooldown against brute-force bots).
--   4. Updated `verify_lesson_pdf_access` & `get_course_curriculum` RPCs returning
--      `allow_pdf_download`.
-- =============================================================================

-- 1. Add per-lesson PDF download permission (Default FALSE = View-Only inside app!)
ALTER TABLE public.lessons
  ADD COLUMN IF NOT EXISTS allow_pdf_download boolean NOT NULL DEFAULT false;

-- 2. Forensic PDF Download Audit Trail Table
CREATE TABLE IF NOT EXISTS public.pdf_download_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  watermark_code text NOT NULL UNIQUE,
  downloaded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pdf_download_logs_tenant_code
  ON public.pdf_download_logs (tenant_id, watermark_code);
CREATE INDEX IF NOT EXISTS idx_pdf_download_logs_tenant_user
  ON public.pdf_download_logs (tenant_id, user_id, downloaded_at DESC);

ALTER TABLE public.pdf_download_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pdf_download_logs_select_staff" ON public.pdf_download_logs;
CREATE POLICY "pdf_download_logs_select_staff"
  ON public.pdf_download_logs
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 3. Server-Only Security Rate Limiting Table (ZERO client policies — RPC-only!)
CREATE TABLE IF NOT EXISTS public.security_rate_limits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_key text NOT NULL,
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz DEFAULT NULL,
  CONSTRAINT security_rate_limits_unique UNIQUE (tenant_id, user_id, action_key)
);

ALTER TABLE public.security_rate_limits ENABLE ROW LEVEL SECURITY;

-- 4. Updated verify_lesson_pdf_access RPC (Returns allow_pdf_download for Edge stream enforcement)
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

-- 5. Updated get_course_curriculum RPC (Includes allow_pdf_download alongside watch analytics)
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
  allow_pdf_download boolean,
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
      (v_is_staff OR COALESCE(l.allow_pdf_download, false)) AS allow_pdf_download,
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

-- 6. Forensic Download Logger RPC (Called when student downloads a teacher-permitted watermarked PDF)
CREATE OR REPLACE FUNCTION public.log_pdf_download(
  p_lesson_id uuid,
  p_watermark_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_access RECORD;
  v_clean_code text;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED');
  END IF;

  SELECT * INTO v_access
  FROM public.verify_lesson_pdf_access(p_lesson_id)
  LIMIT 1;

  IF NOT FOUND OR NOT COALESCE(v_access.allow_pdf_download, false) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'DOWNLOAD_DISABLED',
      'message', 'تحميل هذه المذكرة غير مسموح به من قِبل المعلم (قراءة داخل المنصة فقط)'
    );
  END IF;

  v_clean_code := UPPER(TRIM(COALESCE(p_watermark_code, '')));
  IF length(v_clean_code) < 6 OR length(v_clean_code) > 64 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_CODE');
  END IF;

  INSERT INTO public.pdf_download_logs (tenant_id, user_id, lesson_id, watermark_code)
  VALUES (v_tenant_id, v_user_id, p_lesson_id, v_clean_code)
  ON CONFLICT (watermark_code) DO NOTHING;

  RETURN jsonb_build_object('success', true, 'code', 'OK', 'watermark_code', v_clean_code);
END;
$$;

REVOKE ALL ON FUNCTION public.log_pdf_download(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_pdf_download(uuid, text) TO authenticated;

-- 7. Staff-Only Forensic Leak Inspector Lookup RPC
CREATE OR REPLACE FUNCTION public.lookup_pdf_watermark_code(p_watermark_code text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_clean_code text;
  v_record RECORD;
BEGIN
  v_tenant_id := public.current_tenant_id();
  IF v_tenant_id IS NULL OR NOT public.is_tenant_staff() THEN
    RETURN jsonb_build_object('success', false, 'code', 'FORBIDDEN', 'message', 'غير مصرح لك بهذا الفحص');
  END IF;

  v_clean_code := UPPER(TRIM(COALESCE(p_watermark_code, '')));
  IF v_clean_code = '' THEN
    RETURN jsonb_build_object('success', false, 'code', 'EMPTY_CODE', 'message', 'كود البصمة غير صالح');
  END IF;

  SELECT
    dl.watermark_code,
    dl.downloaded_at,
    p.id AS student_id,
    p.full_name AS student_name,
    p.phone AS student_phone,
    p.parent_phone,
    p.grade_level,
    l.title AS lesson_title,
    c.title AS course_title
  INTO v_record
  FROM public.pdf_download_logs dl
  JOIN public.profiles p ON p.id = dl.user_id AND p.tenant_id = v_tenant_id
  JOIN public.lessons l ON l.id = dl.lesson_id AND l.tenant_id = v_tenant_id
  JOIN public.courses c ON c.id = l.course_id AND c.tenant_id = v_tenant_id
  WHERE dl.tenant_id = v_tenant_id
    AND dl.watermark_code = v_clean_code
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'NOT_FOUND',
      'message', 'لم يُعثر على هذا الكود في سجل تحميلات منصتك'
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'record', jsonb_build_object(
      'watermark_code', v_record.watermark_code,
      'downloaded_at', v_record.downloaded_at,
      'student_id', v_record.student_id,
      'student_name', v_record.student_name,
      'student_phone', v_record.student_phone,
      'parent_phone', v_record.parent_phone,
      'grade_level', v_record.grade_level,
      'lesson_title', v_record.lesson_title,
      'course_title', v_record.course_title
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_pdf_watermark_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_pdf_watermark_code(text) TO authenticated;

-- 8. Hardened redeem_access_code RPC with Anti-Brute-Force Rate Limiting (5 failed attempts -> 15 min lock)
CREATE OR REPLACE FUNCTION public.redeem_access_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_clean_code text;
  v_code_row public.access_codes%ROWTYPE;
  v_rl public.security_rate_limits%ROWTYPE;
  v_course_title text;
  v_wait_minutes integer;
  v_next_attempts integer;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'message', 'يرجى تسجيل الدخول أولاً'
    );
  END IF;

  IF NOT public.is_user_not_banned() THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ACCOUNT_BANNED',
      'message', 'هذا الحساب موقوف حالياً'
    );
  END IF;

  v_clean_code := UPPER(REGEXP_REPLACE(COALESCE(p_code, ''), '\s+', '', 'g'));
  IF v_clean_code = '' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'EMPTY_CODE',
      'message', 'يرجى إدخال كود التفعيل'
    );
  END IF;

  -- Serialize concurrent redemption attempts by the same user
  PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;

  -- Check anti-brute-force rate limit bucket
  INSERT INTO public.security_rate_limits (tenant_id, user_id, action_key)
  VALUES (v_tenant_id, v_user_id, 'redeem_access_code')
  ON CONFLICT (tenant_id, user_id, action_key) DO NOTHING;

  SELECT * INTO v_rl
  FROM public.security_rate_limits
  WHERE tenant_id = v_tenant_id
    AND user_id = v_user_id
    AND action_key = 'redeem_access_code'
  FOR UPDATE;

  IF v_rl.locked_until IS NOT NULL AND v_rl.locked_until > now() THEN
    v_wait_minutes := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_rl.locked_until - now())) / 60.0)::integer);
    RETURN jsonb_build_object(
      'success', false,
      'code', 'RATE_LIMITED',
      'message', format('تم إيقاف محاولات إدخال الأكواد مؤقتاً لحماية المنصة بعد عدة محاولات خاطئة. يرجى المحاولة بعد %s دقيقة.', v_wait_minutes)
    );
  END IF;

  -- Atomically lock the access code row within the current tenant
  SELECT * INTO v_code_row
  FROM public.access_codes
  WHERE tenant_id = v_tenant_id
    AND UPPER(code) = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    IF v_rl.window_started_at < now() - interval '10 minutes' THEN
      v_next_attempts := 1;
    ELSE
      v_next_attempts := COALESCE(v_rl.failed_attempts, 0) + 1;
    END IF;

    UPDATE public.security_rate_limits
    SET failed_attempts = v_next_attempts,
        window_started_at = CASE WHEN v_next_attempts = 1 THEN now() ELSE window_started_at END,
        locked_until = CASE WHEN v_next_attempts >= 5 THEN now() + interval '15 minutes' ELSE NULL END
    WHERE id = v_rl.id;

    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_CODE',
      'message', CASE
        WHEN v_next_attempts >= 5 THEN 'تم إدخال 5 أكواد خاطئة متتالية — تم إيقاف المحاولات لمدة 15 دقيقة لحماية المنصة.'
        ELSE format('كود التفعيل غير صحيح، تأكد من كتابة الكود بشكل سليم (متبقي %s محاولات قبل الإيقاف المؤقت)', 5 - v_next_attempts)
      END
    );
  END IF;

  IF v_code_row.is_used THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CODE_ALREADY_USED',
      'message', 'هذا الكود تم استخدامه مسبقاً ولا يمكن استخدامه مرة أخرى'
    );
  END IF;

  SELECT title INTO v_course_title
  FROM public.courses
  WHERE id = v_code_row.course_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_COURSE',
      'message', 'الكورس المرتبط بهذا الكود غير متاح على هذه المنصة'
    );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.enrollments
    WHERE user_id = v_user_id
      AND course_id = v_code_row.course_id
      AND tenant_id = v_tenant_id
  ) THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ALREADY_ENROLLED',
      'message', 'أنت مشترك بالفعل في هذا الكورس! لم يتم استهلاك الكود.'
    );
  END IF;

  UPDATE public.access_codes
  SET is_used = true,
      used_by = v_user_id,
      used_at = now()
  WHERE id = v_code_row.id
    AND is_used = false;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CODE_ALREADY_USED',
      'message', 'هذا الكود تم استخدامه مسبقاً ولا يمكن استخدامه مرة أخرى'
    );
  END IF;

  INSERT INTO public.enrollments (
    tenant_id,
    user_id,
    course_id,
    access_code_id
  ) VALUES (
    v_tenant_id,
    v_user_id,
    v_code_row.course_id,
    v_code_row.id
  );

  -- Reset failed rate-limit counter on successful redemption
  UPDATE public.security_rate_limits
  SET failed_attempts = 0,
      locked_until = NULL
  WHERE id = v_rl.id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'course_id', v_code_row.course_id,
    'course_title', COALESCE(v_course_title, ''),
    'message', format('تم تفعيل الاشتراك في "%s" بنجاح!', COALESCE(v_course_title, 'الكورس'))
  );
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object(
    'success', false,
    'code', 'ALREADY_ENROLLED',
    'message', 'أنت مشترك بالفعل في هذا الكورس! لم يتم استهلاك الكود.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_access_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(text) TO authenticated;

