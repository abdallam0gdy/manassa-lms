-- =============================================================================
-- Manassa LMS - Multi-Tenant Egyptian High School Educational Platform
-- Complete Idempotent Database Schema, Hardened RLS Policies & Atomic RPCs
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. ENUMS
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE public.user_role AS ENUM ('student', 'teacher', 'assistant', 'super_admin');
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 2. TABLES (12 Mandatory Tables)
-- -----------------------------------------------------------------------------

-- 2.1 Tenants
CREATE TABLE IF NOT EXISTS public.tenants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  custom_domain text UNIQUE,
  brand_name text NOT NULL,
  logo_url text,
  primary_color text NOT NULL DEFAULT '#2563eb',
  secondary_color text NOT NULL DEFAULT '#0f172a',
  theme_key text NOT NULL DEFAULT 'default',
  hero_config jsonb NOT NULL DEFAULT '{}'::jsonb,
  settings jsonb NOT NULL DEFAULT '{
    "default_max_devices": 1,
    "is_multi_teacher": false,
    "academic_tracks": []
  }'::jsonb,
  features jsonb NOT NULL DEFAULT '{
    "enable_pdf_upload": false,
    "allow_essay_image_upload": true,
    "enable_qr_attendance": false
  }'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.2 Profiles (Linked to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  role public.user_role NOT NULL DEFAULT 'student',
  full_name text NOT NULL,
  phone text NOT NULL,
  parent_phone text,
  grade_level text CHECK (grade_level IS NULL OR grade_level IN ('1sec', '2sec', '3sec')),
  education_type text CHECK (education_type IS NULL OR education_type IN ('arabic', 'languages')),
  academic_track text,
  study_mode text CHECK (study_mode IS NULL OR study_mode IN ('online', 'center')),
  max_devices_override integer CHECK (max_devices_override IS NULL OR max_devices_override >= 1),
  max_attempts_override integer CHECK (max_attempts_override IS NULL OR max_attempts_override >= 1),
  active_session_id uuid,
  is_banned boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_tenant_phone_unique UNIQUE (tenant_id, phone),
  CONSTRAINT profiles_parent_phone_diff CHECK (parent_phone IS NULL OR parent_phone <> phone)
);

-- 2.3 User Devices
CREATE TABLE IF NOT EXISTS public.user_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_id text NOT NULL,
  device_label text NOT NULL,
  last_active_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT user_devices_user_device_unique UNIQUE (user_id, device_id)
);

-- 2.4 Courses
CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text,
  thumbnail_url text,
  grade_level text NOT NULL CHECK (grade_level IN ('1sec', '2sec', '3sec')),
  education_type text CHECK (education_type IS NULL OR education_type IN ('arabic', 'languages')),
  academic_track text,
  price numeric(10, 2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  is_published boolean NOT NULL DEFAULT false,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.5 Lessons (prerequisite_assessment_id FK attached after assessments table creation)
CREATE TABLE IF NOT EXISTS public.lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  section_title text,
  title text NOT NULL,
  description text,
  order_index integer NOT NULL DEFAULT 0,
  video_provider text NOT NULL DEFAULT 'youtube' CHECK (video_provider IN ('youtube', 'bunny')),
  video_id text NOT NULL,
  max_views integer DEFAULT NULL,
  pdf_source_type text DEFAULT 'external_link' CHECK (pdf_source_type IS NULL OR pdf_source_type IN ('external_link', 'supabase_storage')),
  pdf_url text,
  prerequisite_assessment_id uuid,
  min_pass_percentage integer NOT NULL DEFAULT 0 CHECK (min_pass_percentage >= 0 AND min_pass_percentage <= 100),
  is_free_preview boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2.6 Access Codes
CREATE TABLE IF NOT EXISTS public.access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  code text NOT NULL,
  batch_label text NOT NULL DEFAULT '',
  is_used boolean NOT NULL DEFAULT false,
  used_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT access_codes_tenant_code_unique UNIQUE (tenant_id, code)
);

-- 2.7 Enrollments
CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  access_code_id uuid REFERENCES public.access_codes(id) ON DELETE SET NULL,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT enrollments_user_course_unique UNIQUE (user_id, course_id)
);

-- 2.8 Assessments
CREATE TABLE IF NOT EXISTS public.assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  lesson_id uuid REFERENCES public.lessons(id) ON DELETE SET NULL,
  type text NOT NULL CHECK (type IN ('exam', 'homework')),
  title text NOT NULL,
  description text,
  duration_minutes integer CHECK (duration_minutes IS NULL OR duration_minutes > 0),
  max_attempts integer NOT NULL DEFAULT 1 CHECK (max_attempts >= 1),
  show_correct_answers boolean NOT NULL DEFAULT true,
  order_index integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Attach deferred FK lessons.prerequisite_assessment_id -> assessments.id
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'lessons_prerequisite_assessment_id_fkey'
  ) THEN
    ALTER TABLE public.lessons
      ADD CONSTRAINT lessons_prerequisite_assessment_id_fkey
      FOREIGN KEY (prerequisite_assessment_id)
      REFERENCES public.assessments(id)
      ON DELETE SET NULL;
  END IF;
END
$$;

-- 2.9 Questions
CREATE TABLE IF NOT EXISTS public.questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('mcq', 'essay')),
  question_text text NOT NULL,
  question_image_url text,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_option_id text,
  model_answer_text text,
  points numeric(8, 2) NOT NULL DEFAULT 1 CHECK (points > 0),
  order_index integer NOT NULL DEFAULT 0
);

-- 2.10 Assessment Submissions
CREATE TABLE IF NOT EXISTS public.assessment_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'pending_review', 'graded')),
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  auto_score numeric(8, 2) NOT NULL DEFAULT 0,
  manual_score numeric(8, 2) NOT NULL DEFAULT 0,
  total_score numeric(8, 2) NOT NULL DEFAULT 0,
  max_possible_score numeric(8, 2) NOT NULL DEFAULT 0,
  percentage numeric(5, 2) NOT NULL DEFAULT 0
);

-- 2.11 Submission Answers
CREATE TABLE IF NOT EXISTS public.submission_answers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  submission_id uuid NOT NULL REFERENCES public.assessment_submissions(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  selected_option_id text,
  essay_text text,
  essay_image_url text,
  is_correct boolean,
  awarded_points numeric(8, 2) NOT NULL DEFAULT 0,
  teacher_feedback text,
  CONSTRAINT submission_answers_sub_question_unique UNIQUE (submission_id, question_id)
);

-- 2.12 Lesson Views (Passive view tracking in MVP, ready for future view-limiting)
CREATE TABLE IF NOT EXISTS public.lesson_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now()
);

-- -----------------------------------------------------------------------------
-- 3. INDEXES FOR MULTI-TENANT PERFORMANCE & INTEGRITY
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_tenants_slug ON public.tenants(slug);
CREATE INDEX IF NOT EXISTS idx_tenants_custom_domain ON public.tenants(custom_domain);

CREATE INDEX IF NOT EXISTS idx_profiles_tenant_id ON public.profiles(tenant_id);
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_role ON public.profiles(tenant_id, role);
CREATE INDEX IF NOT EXISTS idx_profiles_tenant_phone ON public.profiles(tenant_id, phone);

CREATE INDEX IF NOT EXISTS idx_user_devices_tenant_id ON public.user_devices(tenant_id);
CREATE INDEX IF NOT EXISTS idx_user_devices_user_id ON public.user_devices(user_id);

CREATE INDEX IF NOT EXISTS idx_courses_tenant_id ON public.courses(tenant_id);
CREATE INDEX IF NOT EXISTS idx_courses_tenant_published ON public.courses(tenant_id, is_published, order_index);

CREATE INDEX IF NOT EXISTS idx_lessons_tenant_id ON public.lessons(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lessons_course_order ON public.lessons(course_id, order_index);

CREATE INDEX IF NOT EXISTS idx_access_codes_tenant_id ON public.access_codes(tenant_id);
CREATE INDEX IF NOT EXISTS idx_access_codes_course_used ON public.access_codes(course_id, is_used);
CREATE INDEX IF NOT EXISTS idx_access_codes_tenant_code ON public.access_codes(tenant_id, code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_access_codes_tenant_upper_code
  ON public.access_codes (tenant_id, UPPER(code));

CREATE INDEX IF NOT EXISTS idx_enrollments_tenant_id ON public.enrollments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_user_id ON public.enrollments(user_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments(course_id);

CREATE INDEX IF NOT EXISTS idx_assessments_tenant_id ON public.assessments(tenant_id);
CREATE INDEX IF NOT EXISTS idx_assessments_course_id ON public.assessments(course_id);
CREATE INDEX IF NOT EXISTS idx_assessments_lesson_id ON public.assessments(lesson_id);

CREATE INDEX IF NOT EXISTS idx_questions_tenant_id ON public.questions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_questions_assessment_order ON public.questions(assessment_id, order_index);

CREATE INDEX IF NOT EXISTS idx_submissions_tenant_id ON public.assessment_submissions(tenant_id);
CREATE INDEX IF NOT EXISTS idx_submissions_user_assessment ON public.assessment_submissions(user_id, assessment_id);
CREATE INDEX IF NOT EXISTS idx_submissions_tenant_status ON public.assessment_submissions(tenant_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS idx_submissions_one_active_per_user_assessment
  ON public.assessment_submissions (user_id, assessment_id)
  WHERE status = 'in_progress';

CREATE INDEX IF NOT EXISTS idx_submission_answers_tenant_id ON public.submission_answers(tenant_id);
CREATE INDEX IF NOT EXISTS idx_submission_answers_submission_id ON public.submission_answers(submission_id);

CREATE INDEX IF NOT EXISTS idx_lesson_views_tenant_id ON public.lesson_views(tenant_id);
CREATE INDEX IF NOT EXISTS idx_lesson_views_user_lesson ON public.lesson_views(user_id, lesson_id);

-- -----------------------------------------------------------------------------
-- 4. REALTIME CONFIGURATION (Session Guard + Live Teacher/Student Dashboard Sync)
-- -----------------------------------------------------------------------------
ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.user_devices REPLICA IDENTITY FULL;
ALTER TABLE public.assessment_submissions REPLICA IDENTITY FULL;
ALTER TABLE public.enrollments REPLICA IDENTITY FULL;
ALTER TABLE public.access_codes REPLICA IDENTITY FULL;

DO $$
DECLARE
  v_table text;
  v_tables text[] := ARRAY[
    'profiles',
    'user_devices',
    'assessment_submissions',
    'enrollments',
    'access_codes'
  ];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY v_tables LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- 5. SECURITY DEFINER RLS HELPER FUNCTIONS (Zero Infinite Recursion)
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_tenant_id()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_headers_raw text;
  v_header_tenant text;
BEGIN
  -- Authenticated user: strictly bound to their own profile's tenant_id (ignores client headers!)
  IF auth.uid() IS NOT NULL THEN
    SELECT tenant_id INTO v_tenant_id
    FROM public.profiles
    WHERE id = auth.uid();
    RETURN v_tenant_id;
  END IF;

  -- Unauthenticated visitor (Landing Page): read explicit x-tenant-id header if active
  v_headers_raw := current_setting('request.headers', true);
  IF v_headers_raw IS NOT NULL AND v_headers_raw <> '' THEN
    BEGIN
      v_header_tenant := (v_headers_raw::jsonb ->> 'x-tenant-id');
    EXCEPTION WHEN OTHERS THEN
      v_header_tenant := NULL;
    END;

    IF v_header_tenant IS NOT NULL
       AND v_header_tenant ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN
      SELECT id INTO v_tenant_id
      FROM public.tenants
      WHERE id = v_header_tenant::uuid
        AND is_active = true;
      RETURN v_tenant_id;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS public.user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.is_user_not_banned()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT NOT is_banned FROM public.profiles WHERE id = auth.uid()),
    false
  );
$$;

CREATE OR REPLACE FUNCTION public.is_tenant_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = auth.uid()
      AND is_banned = false
      AND role IN ('teacher', 'assistant', 'super_admin')
  );
$$;

CREATE OR REPLACE FUNCTION public.is_enrolled_in_course(p_course_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.enrollments e
    JOIN public.courses c ON c.id = e.course_id
    WHERE e.user_id = auth.uid()
      AND e.course_id = p_course_id
      AND e.tenant_id = public.current_tenant_id()
      AND c.tenant_id = public.current_tenant_id()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_met_lesson_prerequisite(
  p_prerequisite_assessment_id uuid,
  p_min_pass_percentage integer
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_prerequisite_assessment_id IS NULL THEN
    RETURN true;
  END IF;

  IF auth.uid() IS NULL THEN
    RETURN false;
  END IF;

  -- min_pass_percentage = 0 means submission/completion only (pending_review or graded)
  IF COALESCE(p_min_pass_percentage, 0) <= 0 THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.assessment_submissions s
      WHERE s.user_id = auth.uid()
        AND s.tenant_id = public.current_tenant_id()
        AND s.assessment_id = p_prerequisite_assessment_id
        AND s.status IN ('pending_review', 'graded')
    );
  END IF;

  -- min_pass_percentage > 0 requires a graded submission achieving >= min_pass_percentage
  RETURN EXISTS (
    SELECT 1
    FROM public.assessment_submissions s
    WHERE s.user_id = auth.uid()
      AND s.tenant_id = public.current_tenant_id()
      AND s.assessment_id = p_prerequisite_assessment_id
      AND s.status = 'graded'
      AND s.percentage >= p_min_pass_percentage
  );
END;
$$;

-- -----------------------------------------------------------------------------
-- 6. TRIGGERS: SAFE SIGNUP & COLUMN-LEVEL PRIVILEGE PROTECTION
-- -----------------------------------------------------------------------------

-- 6.1 Automatic Profile Creation on Signup (Cross-validates synthetic email slug <-> tenant_id)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tenant_id uuid;
  v_meta_tenant_id uuid;
  v_slug text;
  v_email_phone text;
  v_phone text;
  v_parent_phone text;
  v_full_name text;
  v_grade_level text;
  v_education_type text;
  v_academic_track text;
  v_study_mode text;
  v_role public.user_role;
  v_email_parts text[];
BEGIN
  -- 1. Parse synthetic email <phone>@<slug>.lms.local first (authoritative tenant binding)
  IF NEW.email IS NOT NULL THEN
    v_email_parts := regexp_match(lower(NEW.email), '^([0-9]+)@([a-z0-9-]+)\.lms\.local$');
    IF v_email_parts IS NOT NULL THEN
      v_email_phone := v_email_parts[1];
      v_slug := v_email_parts[2];
      SELECT id INTO v_tenant_id
      FROM public.tenants
      WHERE slug = v_slug
        AND is_active = true;
    END IF;
  END IF;

  -- 2. Cross-validate client-provided tenant_id metadata (prevents cross-tenant signup spoofing!)
  IF (NEW.raw_user_meta_data ->> 'tenant_id') IS NOT NULL
     AND (NEW.raw_user_meta_data ->> 'tenant_id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  THEN
    SELECT id INTO v_meta_tenant_id
    FROM public.tenants
    WHERE id = (NEW.raw_user_meta_data ->> 'tenant_id')::uuid
      AND is_active = true;

    IF v_tenant_id IS NOT NULL AND v_meta_tenant_id IS DISTINCT FROM v_tenant_id THEN
      RAISE EXCEPTION 'Tenant mismatch between email domain and registration metadata';
    END IF;

    IF v_tenant_id IS NULL THEN
      v_tenant_id := v_meta_tenant_id;
    END IF;
  END IF;

  -- Skip profile creation only if user is unrelated to any tenant
  IF v_tenant_id IS NULL THEN
    RETURN NEW;
  END IF;

  -- Always prefer the verified email phone component for synthetic phone accounts
  v_phone := COALESCE(
    v_email_phone,
    NULLIF(TRIM(NEW.raw_user_meta_data ->> 'phone'), ''),
    split_part(NEW.email, '@', 1)
  );
  v_parent_phone := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'parent_phone'), '');
  v_full_name := COALESCE(NULLIF(TRIM(NEW.raw_user_meta_data ->> 'full_name'), ''), 'مستخدم جديد');
  v_grade_level := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'grade_level'), '');
  v_education_type := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'education_type'), '');
  v_academic_track := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'academic_track'), '');
  v_study_mode := NULLIF(TRIM(NEW.raw_user_meta_data ->> 'study_mode'), '');

  -- Never trust client raw_user_meta_data for privileged roles; only trust admin-only raw_app_meta_data
  v_role := 'student'::public.user_role;
  IF (NEW.raw_app_meta_data ->> 'role') IN ('student', 'teacher', 'assistant', 'super_admin') THEN
    v_role := (NEW.raw_app_meta_data ->> 'role')::public.user_role;
  END IF;

  INSERT INTO public.profiles (
    id,
    tenant_id,
    role,
    full_name,
    phone,
    parent_phone,
    grade_level,
    education_type,
    academic_track,
    study_mode
  ) VALUES (
    NEW.id,
    v_tenant_id,
    v_role,
    v_full_name,
    v_phone,
    v_parent_phone,
    v_grade_level,
    v_education_type,
    v_academic_track,
    v_study_mode
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- 6.2 Prevent Role / Tenant Escalation on `profiles` via REST API
CREATE OR REPLACE FUNCTION public.protect_profile_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow SQL Editor / service_role (auth.uid() IS NULL) and super_admin
  IF auth.uid() IS NOT NULL AND public.current_user_role() IS DISTINCT FROM 'super_admin'::public.user_role THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'Cannot change profile id';
    END IF;
    IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
      RAISE EXCEPTION 'Cannot change profile tenant_id';
    END IF;
    IF NEW.role IS DISTINCT FROM OLD.role THEN
      RAISE EXCEPTION 'Cannot escalate or modify profile role via API';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_profile_immutable_fields ON public.profiles;
CREATE TRIGGER trg_protect_profile_immutable_fields
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_profile_immutable_fields();

-- 6.3 Prevent Platform-Admin Field Tampering on `tenants` (slug, custom_domain, features, is_active, theme_key)
CREATE OR REPLACE FUNCTION public.protect_tenant_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow SQL Editor / service_role (auth.uid() IS NULL) and super_admin
  IF auth.uid() IS NOT NULL AND public.current_user_role() IS DISTINCT FROM 'super_admin'::public.user_role THEN
    IF NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.custom_domain IS DISTINCT FROM OLD.custom_domain
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.theme_key IS DISTINCT FROM OLD.theme_key
       OR NEW.features IS DISTINCT FROM OLD.features
    THEN
      RAISE EXCEPTION 'Platform-managed tenant fields cannot be modified via teacher API';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_tenant_immutable_fields ON public.tenants;
CREATE TRIGGER trg_protect_tenant_immutable_fields
  BEFORE UPDATE ON public.tenants
  FOR EACH ROW
  EXECUTE FUNCTION public.protect_tenant_immutable_fields();

-- -----------------------------------------------------------------------------
-- 7. ENABLE ROW LEVEL SECURITY ON ALL 12 TABLES & HARDEN ALL POLICIES
-- -----------------------------------------------------------------------------
ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assessment_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submission_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_views ENABLE ROW LEVEL SECURITY;

-- 7.1 Tenants Policies
DROP POLICY IF EXISTS "tenants_select_current" ON public.tenants;
CREATE POLICY "tenants_select_current"
  ON public.tenants
  FOR SELECT
  USING (id = public.current_tenant_id());

DROP POLICY IF EXISTS "tenants_update_staff" ON public.tenants;
CREATE POLICY "tenants_update_staff"
  ON public.tenants
  FOR UPDATE
  USING (id = public.current_tenant_id() AND public.is_tenant_staff())
  WITH CHECK (id = public.current_tenant_id() AND public.is_tenant_staff());

-- 7.2 Profiles Policies (Uses SECURITY DEFINER helpers -> ZERO recursion!)
DROP POLICY IF EXISTS "profiles_select_own_or_staff" ON public.profiles;
CREATE POLICY "profiles_select_own_or_staff"
  ON public.profiles
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (id = auth.uid() OR public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "profiles_update_staff" ON public.profiles;
CREATE POLICY "profiles_update_staff"
  ON public.profiles
  FOR UPDATE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND (role = 'student'::public.user_role OR public.current_user_role() = 'super_admin'::public.user_role)
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND (role = 'student'::public.user_role OR public.current_user_role() = 'super_admin'::public.user_role)
  );

-- 7.3 User Devices Policies
DROP POLICY IF EXISTS "user_devices_select_own_or_staff" ON public.user_devices;
CREATE POLICY "user_devices_select_own_or_staff"
  ON public.user_devices
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (user_id = auth.uid() OR public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "user_devices_delete_staff" ON public.user_devices;
CREATE POLICY "user_devices_delete_staff"
  ON public.user_devices
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 7.4 Courses Policies
DROP POLICY IF EXISTS "courses_select_published_or_staff" ON public.courses;
CREATE POLICY "courses_select_published_or_staff"
  ON public.courses
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (is_published = true OR public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "courses_insert_staff" ON public.courses;
CREATE POLICY "courses_insert_staff"
  ON public.courses
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

DROP POLICY IF EXISTS "courses_update_staff" ON public.courses;
CREATE POLICY "courses_update_staff"
  ON public.courses
  FOR UPDATE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

DROP POLICY IF EXISTS "courses_delete_staff" ON public.courses;
CREATE POLICY "courses_delete_staff"
  ON public.courses
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 7.5 Lessons Policies (Enforces Published Course, Enrollment & Prerequisite Gating + Same-Tenant FK Checks!)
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
      lessons.prerequisite_assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.prerequisite_assessment_id
          AND a.tenant_id = public.current_tenant_id()
          AND a.course_id = lessons.course_id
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
      lessons.prerequisite_assessment_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.assessments a
        WHERE a.id = lessons.prerequisite_assessment_id
          AND a.tenant_id = public.current_tenant_id()
          AND a.course_id = lessons.course_id
      )
    )
  );

DROP POLICY IF EXISTS "lessons_delete_staff" ON public.lessons;
CREATE POLICY "lessons_delete_staff"
  ON public.lessons
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 7.6 Access Codes Policies (Staff only direct access + Same-Tenant FK Checks; students redeem via RPC)
DROP POLICY IF EXISTS "access_codes_all_staff" ON public.access_codes;
CREATE POLICY "access_codes_all_staff"
  ON public.access_codes
  FOR ALL
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  )
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = access_codes.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      access_codes.used_by IS NULL
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = access_codes.used_by
          AND p.tenant_id = public.current_tenant_id()
      )
    )
  );

-- 7.7 Enrollments Policies (Enforces Same-Tenant User & Course on Staff Manual Grant!)
DROP POLICY IF EXISTS "enrollments_select_own_or_staff" ON public.enrollments;
CREATE POLICY "enrollments_select_own_or_staff"
  ON public.enrollments
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (user_id = auth.uid() OR public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "enrollments_insert_staff" ON public.enrollments;
CREATE POLICY "enrollments_insert_staff"
  ON public.enrollments
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = enrollments.user_id
        AND p.tenant_id = public.current_tenant_id()
    )
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = enrollments.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      enrollments.access_code_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.access_codes ac
        WHERE ac.id = enrollments.access_code_id
          AND ac.tenant_id = public.current_tenant_id()
      )
    )
  );

DROP POLICY IF EXISTS "enrollments_delete_staff" ON public.enrollments;
CREATE POLICY "enrollments_delete_staff"
  ON public.enrollments
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 7.8 Assessments Policies (Enforces Same-Tenant Course & Lesson FK Checks!)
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
        AND public.is_enrolled_in_course(course_id)
      )
    )
  );

DROP POLICY IF EXISTS "assessments_insert_staff" ON public.assessments;
CREATE POLICY "assessments_insert_staff"
  ON public.assessments
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = assessments.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      assessments.lesson_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.lessons l
        WHERE l.id = assessments.lesson_id
          AND l.tenant_id = public.current_tenant_id()
          AND l.course_id = assessments.course_id
      )
    )
  );

DROP POLICY IF EXISTS "assessments_update_staff" ON public.assessments;
CREATE POLICY "assessments_update_staff"
  ON public.assessments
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
      WHERE c.id = assessments.course_id
        AND c.tenant_id = public.current_tenant_id()
    )
    AND (
      assessments.lesson_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.lessons l
        WHERE l.id = assessments.lesson_id
          AND l.tenant_id = public.current_tenant_id()
          AND l.course_id = assessments.course_id
      )
    )
  );

DROP POLICY IF EXISTS "assessments_delete_staff" ON public.assessments;
CREATE POLICY "assessments_delete_staff"
  ON public.assessments
  FOR DELETE
  USING (
    tenant_id = public.current_tenant_id()
    AND public.is_tenant_staff()
  );

-- 7.9 Questions Policies (Staff only direct access so correct_option_id & model_answer_text NEVER leak!)
DROP POLICY IF EXISTS "questions_all_staff" ON public.questions;
CREATE POLICY "questions_all_staff"
  ON public.questions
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
      WHERE a.id = questions.assessment_id
        AND a.tenant_id = public.current_tenant_id()
    )
  );

-- 7.10 Assessment Submissions Policies (Read-only for students; writes exclusively via RPCs!)
DROP POLICY IF EXISTS "submissions_select_own_or_staff" ON public.assessment_submissions;
CREATE POLICY "submissions_select_own_or_staff"
  ON public.assessment_submissions
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (user_id = auth.uid() OR public.is_tenant_staff())
  );

-- 7.11 Submission Answers Policies (Read-only after submission; writes exclusively via RPCs!)
DROP POLICY IF EXISTS "submission_answers_select_own_or_staff" ON public.submission_answers;
CREATE POLICY "submission_answers_select_own_or_staff"
  ON public.submission_answers
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (
      public.is_tenant_staff()
      OR EXISTS (
        SELECT 1 FROM public.assessment_submissions s
        WHERE s.id = submission_answers.submission_id
          AND s.tenant_id = public.current_tenant_id()
          AND s.user_id = auth.uid()
          AND s.status IN ('pending_review', 'graded')
      )
    )
  );

-- 7.12 Lesson Views Policies (Verifies lesson belongs to same tenant and is accessible!)
DROP POLICY IF EXISTS "lesson_views_select_own_or_staff" ON public.lesson_views;
CREATE POLICY "lesson_views_select_own_or_staff"
  ON public.lesson_views
  FOR SELECT
  USING (
    tenant_id = public.current_tenant_id()
    AND (user_id = auth.uid() OR public.is_tenant_staff())
  );

DROP POLICY IF EXISTS "lesson_views_insert_own" ON public.lesson_views;
CREATE POLICY "lesson_views_insert_own"
  ON public.lesson_views
  FOR INSERT
  WITH CHECK (
    tenant_id = public.current_tenant_id()
    AND user_id = auth.uid()
    AND public.is_user_not_banned()
    AND EXISTS (
      SELECT 1 FROM public.lessons l
      JOIN public.courses c ON c.id = l.course_id
      WHERE l.id = lesson_views.lesson_id
        AND l.tenant_id = public.current_tenant_id()
        AND c.tenant_id = public.current_tenant_id()
        AND (
          public.is_tenant_staff()
          OR (
            c.is_published = true
            AND (
              l.is_free_preview = true
              OR (
                public.is_enrolled_in_course(l.course_id)
                AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage)
              )
            )
          )
        )
    )
  );

-- -----------------------------------------------------------------------------
-- 8. ATOMIC SECURITY DEFINER RPCs
-- -----------------------------------------------------------------------------

-- 8.0 Tenant Resolution RPC (Exact-match active tenant discovery without enumeration)
CREATE OR REPLACE FUNCTION public.resolve_tenant(
  p_slug text DEFAULT NULL,
  p_domain text DEFAULT NULL
)
RETURNS SETOF public.tenants
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_slug IS NOT NULL AND TRIM(p_slug) <> '' THEN
    RETURN QUERY
      SELECT t.*
      FROM public.tenants t
      WHERE t.slug = LOWER(TRIM(p_slug))
        AND t.is_active = true
      LIMIT 1;
    RETURN;
  END IF;

  IF p_domain IS NOT NULL AND TRIM(p_domain) <> '' THEN
    RETURN QUERY
      SELECT t.*
      FROM public.tenants t
      WHERE t.custom_domain IS NOT NULL
        AND REGEXP_REPLACE(LOWER(TRIM(t.custom_domain)), '^www\.', '') =
            REGEXP_REPLACE(LOWER(TRIM(p_domain)), '^www\.', '')
        AND t.is_active = true
      LIMIT 1;
    RETURN;
  END IF;
END;
$$;

-- 8.1 Public Course Catalog RPC (Strictly bound to current_tenant_id(); zero cross-tenant reads!)
CREATE OR REPLACE FUNCTION public.get_public_courses_catalog(p_tenant_id uuid)
RETURNS TABLE (
  id uuid,
  tenant_id uuid,
  title text,
  description text,
  thumbnail_url text,
  grade_level text,
  education_type text,
  academic_track text,
  price numeric,
  is_published boolean,
  order_index integer,
  created_at timestamptz,
  lessons_count bigint,
  assessments_count bigint,
  has_free_preview boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_active_tenant_id uuid;
BEGIN
  v_active_tenant_id := public.current_tenant_id();

  -- Authenticated users from Tenant A can NEVER inspect Tenant B's catalog!
  IF v_active_tenant_id IS NULL OR p_tenant_id IS DISTINCT FROM v_active_tenant_id THEN
    RETURN;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = v_active_tenant_id AND t.is_active = true) THEN
    RETURN;
  END IF;

  RETURN QUERY
    SELECT
      c.id,
      c.tenant_id,
      c.title,
      c.description,
      c.thumbnail_url,
      c.grade_level,
      c.education_type,
      c.academic_track,
      c.price,
      c.is_published,
      c.order_index,
      c.created_at,
      COUNT(DISTINCT l.id) AS lessons_count,
      COUNT(DISTINCT a.id) AS assessments_count,
      COALESCE(BOOL_OR(l.is_free_preview), false) AS has_free_preview
    FROM public.courses c
    LEFT JOIN public.lessons l ON l.course_id = c.id AND l.tenant_id = c.tenant_id
    LEFT JOIN public.assessments a ON a.course_id = c.id AND a.tenant_id = c.tenant_id
    WHERE c.tenant_id = v_active_tenant_id
      AND c.is_published = true
    GROUP BY c.id
    ORDER BY c.order_index ASC, c.created_at DESC;
END;
$$;

-- 8.2 Course Curriculum RPC (Returns Syllabus while REDACTING video_id, pdf_url & pdf_source_type on locked lessons!)
CREATE OR REPLACE FUNCTION public.get_course_curriculum(p_course_id uuid)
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
  lock_reason text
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
          OR (auth.uid() IS NOT NULL AND v_not_banned AND v_is_enrolled AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage))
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
        OR (auth.uid() IS NOT NULL AND v_not_banned AND v_is_enrolled AND public.has_met_lesson_prerequisite(l.prerequisite_assessment_id, l.min_pass_percentage))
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
        ELSE NULL
      END AS lock_reason
    FROM public.lessons l
    LEFT JOIN public.assessments pa ON pa.id = l.prerequisite_assessment_id AND pa.tenant_id = v_tenant_id
    WHERE l.course_id = p_course_id
      AND l.tenant_id = v_tenant_id
    ORDER BY l.order_index ASC, l.created_at ASC;
END;
$$;

-- 8.3 Mandatory RPC #1: register_or_verify_device
CREATE OR REPLACE FUNCTION public.register_or_verify_device(
  p_device_id text,
  p_device_label text,
  p_session_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_profile public.profiles%ROWTYPE;
  v_default_limit integer;
  v_effective_limit integer;
  v_current_count integer;
  v_existing_device_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'UNAUTHENTICATED',
      'message', 'يرجى تسجيل الدخول أولاً'
    );
  END IF;

  IF p_device_id IS NULL OR TRIM(p_device_id) = '' OR p_session_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_DEVICE_PAYLOAD',
      'message', 'بيانات الجهاز غير مكتملة'
    );
  END IF;

  -- Lock profile row to prevent race conditions across simultaneous logins
  SELECT * INTO v_profile
  FROM public.profiles
  WHERE id = v_user_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'PROFILE_NOT_FOUND',
      'message', 'لم يتم العثور على ملف المستخدم'
    );
  END IF;

  IF v_profile.is_banned THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ACCOUNT_BANNED',
      'message', 'تم إيقاف هذا الحساب من قبل إدارة المنصة'
    );
  END IF;

  SELECT CASE
    WHEN (t.settings ->> 'default_max_devices') ~ '^[0-9]+$'
      AND (t.settings ->> 'default_max_devices')::integer >= 1
    THEN (t.settings ->> 'default_max_devices')::integer
    ELSE 1
  END
  INTO v_default_limit
  FROM public.tenants t
  WHERE t.id = v_profile.tenant_id
    AND t.is_active = true;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'TENANT_INACTIVE',
      'message', 'هذه المنصة غير مفعّلة حالياً'
    );
  END IF;

  -- Staff accounts default to up to 10 devices unless explicitly overridden; students use strict limit
  IF v_profile.role IN ('teacher', 'assistant', 'super_admin') THEN
    v_effective_limit := COALESCE(v_profile.max_devices_override, GREATEST(v_default_limit, 10));
  ELSE
    v_effective_limit := COALESCE(v_profile.max_devices_override, v_default_limit, 1);
  END IF;

  SELECT id INTO v_existing_device_id
  FROM public.user_devices
  WHERE user_id = v_user_id
    AND tenant_id = v_profile.tenant_id
    AND device_id = TRIM(p_device_id);

  IF v_existing_device_id IS NOT NULL THEN
    UPDATE public.user_devices
    SET last_active_at = now(),
        device_label = COALESCE(NULLIF(TRIM(p_device_label), ''), device_label)
    WHERE id = v_existing_device_id;

    UPDATE public.profiles
    SET active_session_id = p_session_id
    WHERE id = v_user_id;

    RETURN jsonb_build_object(
      'success', true,
      'code', 'OK',
      'active_session_id', p_session_id,
      'max_devices', v_effective_limit
    );
  END IF;

  SELECT COUNT(*) INTO v_current_count
  FROM public.user_devices
  WHERE user_id = v_user_id
    AND tenant_id = v_profile.tenant_id;

  IF v_current_count >= v_effective_limit THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'DEVICE_LIMIT_EXCEEDED',
      'max_devices', v_effective_limit,
      'current_devices', v_current_count,
      'message', format('عفواً، لقد وصلت للحد الأقصى للأجهزة المسموح بها (%s جهاز). تواصل مع المعلم أو الدعم لإعادة ضبط أجهزتك.', v_effective_limit)
    );
  END IF;

  INSERT INTO public.user_devices (
    tenant_id,
    user_id,
    device_id,
    device_label,
    last_active_at
  ) VALUES (
    v_profile.tenant_id,
    v_user_id,
    TRIM(p_device_id),
    COALESCE(NULLIF(TRIM(p_device_label), ''), 'متصفح غير معروف'),
    now()
  );

  UPDATE public.profiles
  SET active_session_id = p_session_id
  WHERE id = v_user_id;

  RETURN jsonb_build_object(
    'success', true,
    'code', 'OK',
    'active_session_id', p_session_id,
    'max_devices', v_effective_limit
  );
END;
$$;

-- 8.4 Mandatory RPC #2: redeem_access_code (Strict FOR UPDATE Locking Against Concurrent Double Redemption!)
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
  v_course_title text;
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

  -- Serialize concurrent redemption attempts by the same user (prevents burning 2 different codes for 1 course)
  PERFORM 1 FROM public.profiles WHERE id = v_user_id FOR UPDATE;

  -- Atomically lock the access code row within the current tenant (prevents concurrent double redemption!)
  SELECT * INTO v_code_row
  FROM public.access_codes
  WHERE tenant_id = v_tenant_id
    AND UPPER(code) = v_clean_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_CODE',
      'message', 'كود التفعيل غير صحيح، تأكد من كتابة الكود بشكل سليم'
    );
  END IF;

  IF v_code_row.is_used THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'CODE_ALREADY_USED',
      'message', 'هذا الكود تم استخدامه مسبقاً ولا يمكن استخدامه مرة أخرى'
    );
  END IF;

  -- Verify target course strictly belongs to the same tenant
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

  -- Prevent wasting an unused code if already enrolled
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

-- 8.5 Supporting Exam Start/Resume RPC (Strictly omits correct_option_id & model_answer_text!)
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

  -- If no active valid in_progress attempt, check max_attempts and create new one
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

-- 8.6 Mandatory RPC #3: submit_assessment (Strict Server-Side MCQ Grading & Timer Enforcement!)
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

  -- Guard against malformed non-array JSONB payloads
  v_safe_answers := CASE
    WHEN p_answers IS NOT NULL AND jsonb_typeof(p_answers) = 'array' THEN p_answers
    ELSE '[]'::jsonb
  END;

  -- Iterate over all questions of the assessment and grade MCQs strictly server-side
  FOR v_q IN
    SELECT *
    FROM public.questions
    WHERE assessment_id = v_assessment.id
      AND tenant_id = v_tenant_id
    ORDER BY order_index ASC
  LOOP
    v_max_score := v_max_score + v_q.points;

    -- Locate student's answer for this question in v_safe_answers JSONB array
    SELECT elem INTO v_ans
    FROM jsonb_array_elements(v_safe_answers) AS elem
    WHERE jsonb_typeof(elem) = 'object'
      AND (elem ->> 'question_id') = v_q.id::text
    LIMIT 1;

    IF v_q.type = 'mcq' THEN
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
      -- Reject disallowed essay images or unsafe non-HTTPS URLs
      IF NOT v_allow_essay_images OR (v_essay_img IS NOT NULL AND v_essay_img !~* '^https://') THEN
        v_essay_img := NULL;
      END IF;
      v_is_correct := NULL; -- NULL denotes awaiting manual teacher review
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

-- 8.7 Mandatory RPC #4: grade_essay_answer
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
    RETURN jsonb_build_object(
      'success', false,
      'code', 'FORBIDDEN',
      'message', 'غير مصرح لك بتصحيح الإجابات'
    );
  END IF;

  SELECT * INTO v_ans
  FROM public.submission_answers
  WHERE id = p_answer_id
    AND tenant_id = v_tenant_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'ANSWER_NOT_FOUND',
      'message', 'لم يتم العثور على الإجابة المطلوبة'
    );
  END IF;

  SELECT * INTO v_question
  FROM public.questions
  WHERE id = v_ans.question_id
    AND tenant_id = v_tenant_id;

  IF NOT FOUND OR v_question.type <> 'essay' THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'NOT_ESSAY_QUESTION',
      'message', 'هذا السؤال ليس سؤالاً مقالياً'
    );
  END IF;

  IF p_awarded_points IS NULL OR p_awarded_points < 0 OR p_awarded_points > v_question.points THEN
    RETURN jsonb_build_object(
      'success', false,
      'code', 'INVALID_POINTS',
      'message', format('الدرجة الممنوحة يجب أن تكون بين 0 و %s', v_question.points)
    );
  END IF;

  -- Mark graded (is_correct non-null signals this essay has been reviewed by teacher)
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
    RETURN jsonb_build_object(
      'success', false,
      'code', 'SUBMISSION_NOT_SUBMITTED',
      'message', 'لا يمكن تصحيح محاولة لم يتم تسليمها بعد'
    );
  END IF;

  SELECT
    COALESCE(SUM(CASE WHEN q.type = 'mcq' THEN sa.awarded_points ELSE 0 END), 0),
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

-- 8.8 Submission Review RPC (Respects show_correct_answers flag and blocks in_progress inspection!)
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
        'question_text', q.question_text,
        'question_image_url', q.question_image_url,
        'options', q.options,
        'points', q.points,
        'order_index', q.order_index,
        'correct_option_id', CASE WHEN v_reveal_answers THEN q.correct_option_id ELSE NULL END,
        'model_answer_text', CASE WHEN v_reveal_answers THEN q.model_answer_text ELSE NULL END,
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

-- 8.9 Teacher Essay Grading Queue RPC
CREATE OR REPLACE FUNCTION public.get_pending_essay_reviews()
RETURNS TABLE (
  answer_id uuid,
  submission_id uuid,
  assessment_id uuid,
  assessment_title text,
  course_title text,
  student_id uuid,
  student_name text,
  student_phone text,
  submitted_at timestamptz,
  question_id uuid,
  question_text text,
  question_image_url text,
  model_answer_text text,
  max_points numeric,
  essay_text text,
  essay_image_url text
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

  RETURN QUERY
    SELECT
      sa.id AS answer_id,
      s.id AS submission_id,
      a.id AS assessment_id,
      a.title AS assessment_title,
      c.title AS course_title,
      p.id AS student_id,
      p.full_name AS student_name,
      p.phone AS student_phone,
      s.submitted_at,
      q.id AS question_id,
      q.question_text,
      q.question_image_url,
      q.model_answer_text,
      q.points AS max_points,
      sa.essay_text,
      sa.essay_image_url
    FROM public.submission_answers sa
    JOIN public.assessment_submissions s ON s.id = sa.submission_id AND s.tenant_id = v_tenant_id
    JOIN public.questions q ON q.id = sa.question_id AND q.tenant_id = v_tenant_id
    JOIN public.assessments a ON a.id = s.assessment_id AND a.tenant_id = v_tenant_id
    JOIN public.courses c ON c.id = a.course_id AND c.tenant_id = v_tenant_id
    JOIN public.profiles p ON p.id = s.user_id AND p.tenant_id = v_tenant_id
    WHERE sa.tenant_id = v_tenant_id
      AND s.status = 'pending_review'
      AND q.type = 'essay'
      AND sa.is_correct IS NULL
    ORDER BY s.submitted_at ASC, q.order_index ASC;
END;
$$;

-- -----------------------------------------------------------------------------
-- 9. EXPLICIT FUNCTION PRIVILEGE HARDENING (REVOKE PUBLIC DEFAULTS!)
-- -----------------------------------------------------------------------------

-- Trigger functions: never directly callable by anon or authenticated
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_profile_immutable_fields() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.protect_tenant_immutable_fields() FROM PUBLIC, anon, authenticated;

-- RLS helper functions: needed during policy evaluation for anon & authenticated
REVOKE ALL ON FUNCTION public.current_tenant_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_tenant_id() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.current_user_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_user_role() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_user_not_banned() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_user_not_banned() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_tenant_staff() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_tenant_staff() TO anon, authenticated;

REVOKE ALL ON FUNCTION public.is_enrolled_in_course(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_enrolled_in_course(uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.has_met_lesson_prerequisite(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_met_lesson_prerequisite(uuid, integer) TO anon, authenticated;

-- Public-capable RPCs (Landing Page & Free Preview syllabus)
REVOKE ALL ON FUNCTION public.resolve_tenant(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.resolve_tenant(text, text) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_public_courses_catalog(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_courses_catalog(uuid) TO anon, authenticated;

REVOKE ALL ON FUNCTION public.get_course_curriculum(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_course_curriculum(uuid) TO anon, authenticated;

-- Authenticated-only RPCs (strictly revoke PUBLIC & anon!)
REVOKE ALL ON FUNCTION public.register_or_verify_device(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_or_verify_device(text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.redeem_access_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_access_code(text) TO authenticated;

REVOKE ALL ON FUNCTION public.start_or_resume_assessment(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_or_resume_assessment(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.submit_assessment(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_assessment(uuid, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.grade_essay_answer(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.grade_essay_answer(uuid, numeric, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_submission_review(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_submission_review(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.get_pending_essay_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_pending_essay_reviews() TO authenticated;

-- 8.10 Secure Self-Service Profile Update RPC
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

-- 8.11 Public Course Preview RPC (Safe SEO/Guest syllabus metadata — ZERO video_id or pdf_url leakage!)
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
