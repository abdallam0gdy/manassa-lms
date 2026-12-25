-- =============================================================================
-- Manassa LMS - Isolated Tenant Seed: Mr. Mohamed Saeed ("المؤرخ") (`slug: 'elmourakh'`)
-- Idempotent & safe to re-run anytime in Supabase Dashboard -> SQL Editor.
--
-- What this script does:
--   1. Safely expands `profiles.grade_level` & `courses.grade_level` CHECK constraints
--      and `update_my_profile` RPC to support Preparatory grades (`1prep`, `2prep`, `3prep`)
--      alongside Secondary grades (`1sec`, `2sec`, `3sec`) without touching existing tenants.
--   2. Upserts the isolated `elmourakh` tenant row configured for Grades 1prep -> 2sec.
-- =============================================================================

-- 1. Expand `profiles.grade_level` and `courses.grade_level` CHECK constraints safely
DO $$
DECLARE
  v_con RECORD;
BEGIN
  FOR v_con IN
    SELECT con.conname, rel.relname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname IN ('profiles', 'courses')
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%grade_level%'
  LOOP
    EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT IF EXISTS %I', v_con.relname, v_con.conname);
  END LOOP;

  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_grade_level_check
    CHECK (grade_level IS NULL OR grade_level IN ('1prep', '2prep', '3prep', '1sec', '2sec', '3sec'));

  ALTER TABLE public.courses
    ADD CONSTRAINT courses_grade_level_check
    CHECK (grade_level IN ('1prep', '2prep', '3prep', '1sec', '2sec', '3sec'));
END;
$$;

-- 2. Update `update_my_profile` RPC to accept Preparatory & Secondary grades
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
  v_clean_name text;
  v_clean_parent text;
  v_clean_grade text;
  v_clean_edu text;
  v_clean_track text;
  v_clean_mode text;
  v_updated public.profiles%ROWTYPE;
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
    RETURN jsonb_build_object('success', false, 'code', 'PROFILE_NOT_FOUND', 'message', 'الحساب غير موجود');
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
    IF v_clean_grade IS NOT NULL AND v_clean_grade NOT IN ('1prep', '2prep', '3prep', '1sec', '2sec', '3sec') THEN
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

    IF v_clean_grade IS NOT NULL AND v_clean_grade NOT IN ('2sec', '3sec') THEN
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
    UPDATE public.profiles
    SET full_name = v_clean_name
    WHERE id = v_user_id
      AND tenant_id = v_tenant_id
    RETURNING * INTO v_updated;
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'message', 'تم حفظ تعديلات ملفك الشخصي بنجاح',
    'profile', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.update_my_profile(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text, text, text, text, text) TO authenticated;

-- 3. Upsert Mr. Mohamed Saeed ("المؤرخ") Tenant (`slug: 'elmourakh'`)
DO $$
BEGIN
  INSERT INTO public.tenants (
    slug,
    custom_domain,
    brand_name,
    logo_url,
    primary_color,
    secondary_color,
    theme_key,
    hero_config,
    settings,
    features,
    is_active
  )
  VALUES (
    'elmourakh',
    NULL,
    'منصة المؤرخ — أ. محمد سعيد',
    NULL,
    '#F59E0B',
    '#E6681A',
    'elmourakh',
    '{
      "teacher_name": "أ. محمد سعيد — المؤرخ",
      "teacher_title": "أستاذ الدراسات الاجتماعية والتاريخ",
      "teacher_photo_url": "/elmourakh-teacher.webp",
      "headline": "التاريخ لا يُحفظ.. بل يُعاش وتُفهم تفاصيله",
      "bio": "مع أ. محمد سعيد (المؤرخ)، تتحول دروس الدراسات الاجتماعية والتاريخ من الصف الأول الإعدادي حتى الثاني الثانوي إلى رحلة بصرية وقصصية مشوّقة تربط الأحداث بالخرائط بوضوح تام لتصل إلى الدرجة النهائية بثقة.",
      "whatsapp_number": "01221946622",
      "facebook_url": "https://www.facebook.com/profile.php?id=100071533150036",
      "youtube_url": "",
      "highlights": [
        "السرد القصصي للأحداث والمعارك التاريخية بربط السبب بالنتيجة",
        "خرائط جغرافية تفاعلية ومبصّرة تضمن الدرجة الكاملة في الخريطة",
        "خطوط زمنية وملازم PDF محمية وملخصات ذكية سريعة المراجعة",
        "اختبارات إلكترونية دورية وتصحيح مقالي ومتابعة لولي الأمر"
      ]
    }'::jsonb,
    '{
      "default_max_devices": 1,
      "default_max_exam_attempts": 1,
      "is_multi_teacher": false,
      "grade_levels": ["1prep", "2prep", "3prep", "1sec", "2sec"],
      "seo": {
        "meta_title": "منصة المؤرخ — أ. محمد سعيد | الدراسات الاجتماعية والتاريخ",
        "meta_description": "المنصة التعليمية الرسمية للأستاذ محمد سعيد (المؤرخ) لتدريس الدراسات الاجتماعية والتاريخ من الأول الإعدادي حتى الثاني الثانوي — شرح قصصي، خرائط، مذكرات PDF، واختبارات إلكترونية.",
        "og_title": "منصة المؤرخ — أ. محمد سعيد",
        "og_description": "دراسات اجتماعية وتاريخ (1 إعدادي – 2 ثانوي) — شرح بصري، خرائط تفاعلية، ومراجعات نهائية.",
        "subject_name": "الدراسات الاجتماعية والتاريخ",
        "alternate_names": "المؤرخ, أستاذ محمد سعيد, مستر محمد سعيد, محمد سعيد دراسات اجتماعية, محمد سعيد تاريخ, منصة المؤرخ, MOHAMED SAID",
        "keywords": "المؤرخ, منصة المؤرخ, محمد سعيد, مستر محمد سعيد, استاذ محمد سعيد, دراسات اجتماعية, تاريخ, جغرافيا, خرائط, اولى اعدادي, تانية اعدادي, تالتة اعدادي, الشهادة الاعدادية, اولى ثانوي تاريخ, تانية ثانوي تاريخ, شرح دراسات اجتماعية, مراجعة دراسات تالتة اعدادي, ليلة الامتحان دراسات, مذكرات دراسات PDF, امتحانات دراسات الكترونية"
      },
      "academic_tracks": [
        { "id": "lit", "label": "أدبي", "grades": ["2sec"], "active": true },
        { "id": "bacc_art", "label": "بكالوريا - الآداب والفنون", "grades": ["2sec"], "active": true }
      ]
    }'::jsonb,
    '{
      "enable_pdf_upload": false,
      "allow_essay_image_upload": true,
      "enable_qr_attendance": false
    }'::jsonb,
    true
  )
  ON CONFLICT (slug) DO UPDATE SET
    brand_name = EXCLUDED.brand_name,
    primary_color = EXCLUDED.primary_color,
    secondary_color = EXCLUDED.secondary_color,
    theme_key = EXCLUDED.theme_key,
    hero_config = EXCLUDED.hero_config,
    settings = EXCLUDED.settings,
    features = EXCLUDED.features,
    is_active = EXCLUDED.is_active;
END;
$$;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- HOW TO PROMOTE MR. MOHAMED SAEED ("المؤرخ") TO TEACHER ROLE:
-- 1. Register an account at: http://elmourakh.localhost:5173/register
--    (e.g., phone: 01221946622)
-- 2. Then run the SQL below in Supabase SQL Editor (replace the phone if different):
--
-- UPDATE public.profiles
-- SET role = 'teacher',
--     full_name = 'أ. محمد سعيد — المؤرخ'
-- WHERE phone = '01221946622'
--   AND tenant_id = (SELECT id FROM public.tenants WHERE slug = 'elmourakh');
-- =============================================================================

