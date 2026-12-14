-- =============================================================================
-- Manassa LMS - Secure Self-Service Profile Update RPC (`update_my_profile`)
-- Idempotent migration script (safe to run repeatedly in Supabase SQL Editor)
-- Allows authenticated non-banned students & teachers to update ONLY safe
-- personal/academic fields (never role, tenant_id, phone, is_banned, or limits).
-- =============================================================================

CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_full_name text,
  p_parent_phone text DEFAULT NULL,
  p_grade_level text DEFAULT NULL,
  p_education_type text DEFAULT NULL,
  p_academic_track text DEFAULT NULL,
  p_study_mode text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_tenant_id uuid;
  v_existing public.profiles%ROWTYPE;
  v_updated public.profiles%ROWTYPE;
  v_clean_name text;
  v_clean_parent text;
  v_clean_grade text;
  v_clean_edu text;
  v_clean_track text;
  v_clean_mode text;
BEGIN
  v_user_id := auth.uid();
  v_tenant_id := public.current_tenant_id();

  IF v_user_id IS NULL OR v_tenant_id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'code', 'UNAUTHENTICATED', 'message', 'يرجى تسجيل الدخول أولاً');
  END IF;

  SELECT * INTO v_existing
  FROM public.profiles
  WHERE id = v_user_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('success', false, 'code', 'NOT_FOUND', 'message', 'لم يتم العثور على الملف الشخصي');
  END IF;

  IF v_existing.is_banned THEN
    RETURN jsonb_build_object('success', false, 'code', 'ACCOUNT_BANNED', 'message', 'هذا الحساب موقوف حالياً');
  END IF;

  v_clean_name := trim(regexp_replace(COALESCE(p_full_name, ''), '\s+', ' ', 'g'));
  IF length(v_clean_name) < 3 THEN
    RETURN jsonb_build_object('success', false, 'code', 'INVALID_NAME', 'message', 'يرجى إدخال اسم صحيح (3 أحرف على الأقل)');
  END IF;

  IF v_existing.role = 'student'::public.user_role THEN
    v_clean_parent := NULLIF(regexp_replace(COALESCE(p_parent_phone, ''), '\D', '', 'g'), '');
    IF v_clean_parent IS NOT NULL THEN
      IF v_clean_parent !~ '^01[0125][0-9]{8}$' THEN
        RETURN jsonb_build_object('success', false, 'code', 'INVALID_PARENT_PHONE', 'message', 'رقم موبايل ولي الأمر غير صحيح (11 رقماً مصرياً)');
      END IF;
      IF v_clean_parent = v_existing.phone THEN
        RETURN jsonb_build_object('success', false, 'code', 'SAME_PARENT_PHONE', 'message', 'يجب أن يكون رقم ولي الأمر مختلفاً عن رقم الطالب');
      END IF;
    END IF;

    v_clean_grade := COALESCE(NULLIF(trim(p_grade_level), ''), v_existing.grade_level);
    IF v_clean_grade IS NOT NULL AND v_clean_grade NOT IN ('1sec', '2sec', '3sec') THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_GRADE', 'message', 'الصف الدراسي غير صالح');
    END IF;

    v_clean_edu := COALESCE(NULLIF(trim(p_education_type), ''), v_existing.education_type);
    IF v_clean_edu IS NOT NULL AND v_clean_edu NOT IN ('arabic', 'languages') THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_EDU_TYPE', 'message', 'نظام التعليم غير صالح');
    END IF;

    v_clean_mode := COALESCE(NULLIF(trim(p_study_mode), ''), v_existing.study_mode);
    IF v_clean_mode IS NOT NULL AND v_clean_mode NOT IN ('online', 'center') THEN
      RETURN jsonb_build_object('success', false, 'code', 'INVALID_STUDY_MODE', 'message', 'نظام الدراسة غير صالح');
    END IF;

    IF v_clean_grade = '1sec' THEN
      v_clean_track := NULL;
    ELSE
      v_clean_track := NULLIF(trim(COALESCE(p_academic_track, '')), '');
    END IF;

    UPDATE public.profiles
    SET full_name = v_clean_name,
        parent_phone = COALESCE(v_clean_parent, parent_phone),
        grade_level = v_clean_grade,
        education_type = v_clean_edu,
        academic_track = v_clean_track,
        study_mode = v_clean_mode
    WHERE id = v_user_id
      AND tenant_id = v_tenant_id
    RETURNING * INTO v_updated;
  ELSE
    -- Staff / teacher self-update: strictly full_name only
    UPDATE public.profiles
    SET full_name = v_clean_name
    WHERE id = v_user_id
      AND tenant_id = v_tenant_id
    RETURNING * INTO v_updated;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'message', 'تم تحديث بيانات ملفك الشخصي بنجاح',
    'profile', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_profile(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text, text, text, text, text) TO authenticated;

