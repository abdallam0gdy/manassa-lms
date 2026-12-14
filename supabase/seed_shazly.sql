-- =============================================================================
-- Manassa LMS - Isolated Tenant Seed: Mr. El-Shazly (`slug: 'shazly'`)
-- Brand Identity: THE COMPASS IN ENGLISH
-- Idempotent standalone SQL script (safe to run repeatedly to refresh branding)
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
  'THE COMPASS IN ENGLISH - مستر الشاذلي',
  NULL,
  '#C2A673',
  '#DCC496',
  'shazly',
  '{
    "teacher_name": "مستر الشاذلي",
    "teacher_title": "بوصلتك للدرجة النهائية في الإنجليزية",
    "teacher_photo_url": "",
    "headline": "لا تبحث عن الطريق.. اجعل البوصلة تقودك للدرجة النهائية",
    "bio": "مع مستر الشاذلي، تتحول اللغة الإنجليزية من مادة حفظٍ مشتتة إلى خريطة ذهنية دقيقة الإحداثيات — فهم عميق للقواعد، تدريب منهجي على التقييم الحديث، ومسار واضح نحو الـ 50/50.",
    "whatsapp_number": "201000000000",
    "facebook_url": "",
    "youtube_url": "",
    "highlights": [
      "خرائط القواعد المنطقية بدل الحفظ الصمّ ومخططات بصرية مركّزة",
      "تصحيح مسار فوري بالاختبارات الدورية وتصحيح مقالي بملاحظات المعلم",
      "إتقان مهارات القطعة والترجمة وكتابة المقال وفق أحدث مواصفات الوزارة",
      "مشاهدة محمية بعلامة مائية ذكية ومذكرات PDF منظمة لكل وحدة"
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
ON CONFLICT (slug) DO UPDATE SET
  brand_name = EXCLUDED.brand_name,
  primary_color = EXCLUDED.primary_color,
  secondary_color = EXCLUDED.secondary_color,
  theme_key = EXCLUDED.theme_key,
  hero_config = EXCLUDED.hero_config,
  settings = EXCLUDED.settings,
  features = EXCLUDED.features,
  is_active = EXCLUDED.is_active;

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
