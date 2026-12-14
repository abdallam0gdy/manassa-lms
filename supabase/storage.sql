-- =============================================================================
-- Manassa LMS - Supabase Storage Buckets & Hardened Tenant-Isolated RLS Policies
-- =============================================================================
-- Folder convention inside buckets:
--   <tenant_id>/<subfolder>/<user_id>/<filename>
-- First path segment ((storage.foldername(name))[1]) MUST match current_tenant_id()!
-- Note: Public bucket URLs (/object/public/...) continue serving images directly
-- by unguessable UUID path, while SELECT RLS on storage.objects strictly blocks
-- cross-tenant bucket listing / enumeration via Storage API.

-- 1. Create `assessment-images` bucket (WebP compressed question/option & student essay images)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'assessment-images',
  'assessment-images',
  true,
  2097152, -- 2 MB hard ceiling (client WebP compression targets < 100 KB)
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 2. Create `course-pdfs` bucket (Scaffolded behind features.enable_pdf_upload flag)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'course-pdfs',
  'course-pdfs',
  true,
  26214400, -- 25 MB limit
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- Storage RLS Policies for `assessment-images`
-- -----------------------------------------------------------------------------
-- Remove old overly permissive read policy if present
DROP POLICY IF EXISTS "assessment_images_public_read" ON storage.objects;
DROP POLICY IF EXISTS "assessment_images_tenant_read" ON storage.objects;

-- Tenant-isolated SELECT (blocks cross-tenant & cross-student essay folder listing!)
CREATE POLICY "assessment_images_tenant_read"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'assessment-images'
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
    AND (
      public.is_tenant_staff()
      OR (
        public.is_user_not_banned()
        AND (
          (storage.foldername(name))[2] IN ('questions', 'options')
          OR (
            (storage.foldername(name))[2] = 'essays'
            AND (storage.foldername(name))[3] = auth.uid()::text
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS "assessment_images_tenant_insert" ON storage.objects;
CREATE POLICY "assessment_images_tenant_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'assessment-images'
    AND public.is_user_not_banned()
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
    AND (
      public.is_tenant_staff()
      OR (
        (storage.foldername(name))[2] = 'essays'
        AND (storage.foldername(name))[3] = auth.uid()::text
        AND EXISTS (
          SELECT 1
          FROM public.tenants t
          WHERE t.id = public.current_tenant_id()
            AND COALESCE((t.features ->> 'allow_essay_image_upload')::boolean, true) = true
        )
      )
    )
  );

DROP POLICY IF EXISTS "assessment_images_staff_delete" ON storage.objects;
CREATE POLICY "assessment_images_staff_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'assessment-images'
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
    AND (
      public.is_tenant_staff()
      OR (
        public.is_user_not_banned()
        AND (storage.foldername(name))[2] = 'essays'
        AND (storage.foldername(name))[3] = auth.uid()::text
      )
    )
  );

-- -----------------------------------------------------------------------------
-- Storage RLS Policies for `course-pdfs` (Scaffolded behind enable_pdf_upload)
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "course_pdfs_public_read" ON storage.objects;
DROP POLICY IF EXISTS "course_pdfs_tenant_read" ON storage.objects;

-- Tenant-isolated SELECT (prevents cross-tenant PDF enumeration)
CREATE POLICY "course_pdfs_tenant_read"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'course-pdfs'
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
    AND (public.is_tenant_staff() OR public.is_user_not_banned())
  );

DROP POLICY IF EXISTS "course_pdfs_staff_insert" ON storage.objects;
CREATE POLICY "course_pdfs_staff_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'course-pdfs'
    AND public.is_tenant_staff()
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
    AND EXISTS (
      SELECT 1
      FROM public.tenants t
      WHERE t.id = public.current_tenant_id()
        AND COALESCE((t.features ->> 'enable_pdf_upload')::boolean, false) = true
    )
  );

DROP POLICY IF EXISTS "course_pdfs_staff_delete" ON storage.objects;
CREATE POLICY "course_pdfs_staff_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'course-pdfs'
    AND public.is_tenant_staff()
    AND (storage.foldername(name))[1] = public.current_tenant_id()::text
  );
