-- =============================================================================
-- Manassa LMS - Isolated Tenant Seed: Mr. El-Shazly (`slug: 'shazly'`)
-- Idempotent standalone SQL script (safe to run repeatedly without side effects)
-- =============================================================================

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
) VALUES (
  'shazly',
  NULL,
  'منصة مستر الشاذلي',
  NULL,
  '#2563eb',
  '#0f172a',
  'shazly',
  '{
    "teacher_name": "مستر الشاذلي",
    "teacher_title": "أستاذ اللغة الإنجليزية للثانوية العامة والبكالوريا المصرية",
    "teacher_photo_url": "",
    "headline": "أتقن اللغة الإنجليزية بأسلوب عصري.. واضمن الدرجة النهائية",
    "bio": "شرح منهجي شامل لقواعد اللغة الإنجليزية والمفردات والمهارات اللغوية للثانوية العامة، مع تدريبات مكثفة على نظام البابل شيت والأسئلة المقالية ومتابعة دورية لمستوى كل طالب.",
    "whatsapp_number": "201000000000",
    "facebook_url": "",
    "youtube_url": "",
    "highlights": [
      "شرح مبسط ومفصل لجميع وحدات القواعد والمفردات للنظام الجديد",
      "تدريبات شاملة على مهارات القراءة والترجمة وكتابة المقال",
      "امتحانات إلكترونية دورية بتصحيح فوري وتصحيح مقالي دقيق",
      "مذكرات PDF منظمة ومراجعات نهائية شاملة على كل وحدة"
    ]
  }'::jsonb,
  '{
    "default_max_devices": 1,
    "is_multi_teacher": false,
    "academic_tracks": [
      { "id": "sci_bio", "label": "علمي علوم", "grades": ["2sec", "3sec"], "active": true },
      { "id": "sci_math", "label": "علمي رياضة", "grades": ["2sec", "3sec"], "active": true },
      { "id": "lit", "label": "أدبي", "grades": ["2sec", "3sec"], "active": true },
      { "id": "bacc_med", "label": "بكالوريا - الطب وعلوم الحياة", "grades": ["2sec", "3sec"], "active": true },
      { "id": "bacc_eng", "label": "بكالوريا - الهندسة وعلوم الحاسب", "grades": ["2sec", "3sec"], "active": true },
      { "id": "bacc_bus", "label": "بكالوريا - الأعمال", "grades": ["2sec", "3sec"], "active": true },
      { "id": "bacc_art", "label": "بكالوريا - الآداب والفنون", "grades": ["2sec", "3sec"], "active": true }
    ]
  }'::jsonb,
  '{
    "enable_pdf_upload": false,
    "allow_essay_image_upload": true,
    "enable_qr_attendance": false
  }'::jsonb,
  true
)
ON CONFLICT (slug) DO NOTHING;

-- =============================================================================
-- Promote Mr. El-Shazly's Account to `teacher` After Registration
-- -----------------------------------------------------------------------------
-- 1. Register an account at: http://shazly.localhost:5173/register
-- 2. Replace '010XXXXXXXX' below with the exact 11-digit phone number used
-- 3. Run this UPDATE query once inside Supabase SQL Editor:
--
-- UPDATE public.profiles
-- SET role = 'teacher'
-- WHERE phone = '010XXXXXXXX'
--   AND tenant_id = (SELECT id FROM public.tenants WHERE slug = 'shazly');
-- =============================================================================

