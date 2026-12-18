  -- =============================================================================
  -- Manassa LMS - Isolated Tenant Seed: Mr. Mohamed El-Shazly (`slug: 'shazly'`)
  -- Brand Identity: THE COMPASS IN ENGLISH (Alexandria & Online Egypt)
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
    'THE COMPASS IN ENGLISH - مستر محمد الشاذلي',
    NULL,
    '#C2A673',
    '#DCC496',
    'shazly',
    '{
      "teacher_name": "مستر محمد الشاذلي",
      "teacher_title": "خبير اللغة الإنجليزية للثانوية العامة والبكالوريا المصرية — الإسكندرية وأونلاين",
      "teacher_photo_url": "",
      "headline": "لا تبحث عن الطريق.. اجعل البوصلة تقودك للدرجة النهائية",
      "bio": "مع مستر محمد الشاذلي (THE COMPASS IN ENGLISH) بالإسكندرية وأونلاين لجميع محافظات مصر، تتحول اللغة الإنجليزية من مادة حفظٍ مشتتة إلى خريطة ذهنية دقيقة الإحداثيات — فهم عميق للقواعد (Grammar)، إتقان الكلمات والقطعة والترجمة والمقال، وتدريب منهجي نحو الـ 50/50.",
      "whatsapp_number": "201000000000",
      "facebook_url": "https://www.facebook.com/p/%D9%85%D8%AD%D9%85%D8%AF-%D8%A7%D9%84%D8%B4%D8%A7%D8%B0%D9%84%D9%8A-Mohamed-Elshazly-100076625887024/",
      "youtube_url": "https://www.youtube.com/@thecompassinenglish504",
      "highlights": [
        "خرائط القواعد المنطقية (Grammar) بدل الحفظ الصمّ ومخططات بصرية مركّزة لكل وحدة",
        "تصحيح مسار فوري بالاختبارات الدورية وتصحيح الأسئلة المقالية بملاحظات مستر محمد الشاذلي",
        "إتقان مهارات القطعة (Comprehension) والترجمة (Translation) وكتابة المقال (Essay) والقصة وفق أحدث مواصفات الوزارة",
        "متابعة مجموعات سناتر الإسكندرية (العجمي، البيطاش، الهانوفيل، الدخيلة، أبو يوسف) ونظام الأونلاين لجميع طلاب مصر"
      ]
    }'::jsonb,
    '{
      "default_max_devices": 1,
      "default_max_exam_attempts": 1,
      "is_multi_teacher": false,
      "academic_tracks": [
        { "id": "sci_bio", "label": "علمي علوم", "grades": ["2sec", "3sec"], "active": true },
        { "id": "sci_math", "label": "علمي رياضة", "grades": ["2sec", "3sec"], "active": true },
        { "id": "lit", "label": "أدبي", "grades": ["2sec", "3sec"], "active": true },
        { "id": "bacc_med", "label": "بكالوريا - الطب وعلوم الحياة", "grades": ["2sec", "3sec"], "active": true },
        { "id": "bacc_eng", "label": "بكالوريا - الهندسة وعلوم الحاسب", "grades": ["2sec", "3sec"], "active": true },
        { "id": "bacc_bus", "label": "بكالوريا - الأعمال", "grades": ["2sec", "3sec"], "active": true },
        { "id": "bacc_art", "label": "بكالوريا - الآداب والفنون", "grades": ["2sec", "3sec"], "active": true }
      ],
      "seo": {
        "site_url": "https://elshazly.pages.dev",
        "og_image_url": "https://elshazly.pages.dev/og-shazly.png",
        "google_site_verification": "MwZ2qFtOgoBxp1xmpcAoRINDRaRZM_mEnuWxGU0pdzI",
        "subject_name": "اللغة الإنجليزية",
        "meta_title": "THE COMPASS IN ENGLISH | منصة مستر محمد الشاذلي للغة الإنجليزية — الثانوية العامة بالإسكندرية وأونلاين",
        "meta_description": "المنصة الرسمية لمستر محمد الشاذلي (THE COMPASS IN ENGLISH) لشرح اللغة الإنجليزية للثانوية العامة والبكالوريا المصرية (أولى وتانية وتالتة ثانوي) بالإسكندرية (العجمي، البيطاش، الهانوفيل، الدخيلة، أبو يوسف — سنتر أطلس وكاسيل) وأونلاين لجميع محافظات مصر: شرح جرامر، كلمات، قطعة، ترجمة، مقال، قصة، مذكرات PDF، وامتحانات إلكترونية.",
        "alternate_names": "مستر محمد الشاذلي, محمد الشاذلي إنجليزي, مستر الشاذلي, مستر محمد الشاذلي الإسكندرية, Mohamed Elshazly, Mr Mohamed El-Shazly, THE COMPASS IN ENGLISH, The Compass in English, البوصلة في اللغة الإنجليزية, البوصلة في الإنجليزي",
        "city": "الإسكندرية",
        "areas": "العجمي، البيطاش، الهانوفيل، الدخيلة، أبو يوسف، غرب الإسكندرية، أونلاين لجميع محافظات مصر",
        "centers": "سنتر أطلس التعليمي (الهانوفيل / العجمي)، سنتر كاسيل (الدخيلة)",
        "topics": "قواعد اللغة الإنجليزية (Grammar)، الكلمات والمفردات (Vocabulary)، المتلازمات اللفظية (Collocations)، حروف الجر والمشتقات (Prepositions & Derivatives)، قطعة الفهم (Reading Comprehension)، الترجمة الاختيارية والمقالية (Translation)، كتابة المقال (Essay Writing)، علامات الترقيم (Punctuation)، القصة المقررة (Novel & Great Expectations)، الأزمنة (Tenses)، الأفعال الناقصة (Modal Verbs & Deduction)، المبني للمجهول (Passive Voice)، الكلام المباشر وغير المباشر (Reported Speech)، ضمائر الوصل (Relative Clauses)، قاعدة If والجمل الشرطية (Conditionals)، الصفات والظروف (Adjectives & Adverbs)، السببية (Causative)، المراجعة النهائية وليلة الامتحان، حل امتحانات السنين السابقة والنماذج الاسترشادية",
        "keywords": "انجليزي, إنجليزي, لغة إنجليزية, English, جرامر, Grammar, كلمات, Vocabulary, ترجمة, Translation, مقال, Essay, قصة, Novel, قطعة, Comprehension, الشاذلي, مستر الشاذلي, محمد الشاذلي, مستر محمد الشاذلي, محمد الشاذلي انجليزي, مستر محمد الشاذلي انجليزي, مستر محمد الشاذلي الإسكندرية, Mohamed Elshazly, Mr Mohamed El-Shazly, THE COMPASS IN ENGLISH, The Compass in English, ذا كومباس ان انجلش, البوصلة في الانجليزي, البوصلة في اللغة الإنجليزية, منصة البوصلة, منصة مستر الشاذلي, منصة مستر محمد الشاذلي, انجليزي ثانوي, انجليزي اولى ثانوي, انجليزي تانية ثانوي, انجليزي تالتة ثانوي, انجليزي 1ث, انجليزي 2ث, انجليزي 3ث, انجليزي ثانوية عامة, انجليزي البكالوريا المصرية, شرح انجليزي ثانوية عامة, شرح جرامر ثانوية عامة, شرح قواعد اللغة الإنجليزية للثانوية العامة, شرح الازمنة بالانجليزي, شرح Tenses, شرح الافعال الناقصة Modal Verbs, شرح Deduction و Advice و Blame, شرح المبني للمجهول Passive Voice, شرح الكلام غير المباشر Reported Speech, شرح ضمائر الوصل Relative Clauses, شرح قاعدة If Conditionals, شرح علامات الترقيم Punctuation, شرح كتابة المقال Essay Writing تالتة ثانوي, حل قطعة الفهم Reading Comprehension, شرح الترجمة للثانوية العامة, شرح قصة Great Expectations تالتة ثانوي, مراجعة انجليزي تالتة ثانوي, المراجعة النهائية انجليزي ثانوية عامة, ليلة الامتحان انجليزي تالتة ثانوي, حل امتحانات انجليزي ثانوية عامة, بنك اسئلة انجليزي ثانوي, مذكرات انجليزي PDF ثانوية عامة, امتحانات الكترونية انجليزي, تقفيل الانجليزي ثانوية عامة, الدرجة النهائية في الانجليزي 50 من 50, مدرس انجليزي الإسكندرية, أفضل مدرس انجليزي ثانوي في الإسكندرية, مدرس انجليزي العجمي, مدرس انجليزي البيطاش, مدرس انجليزي الهانوفيل, مدرس انجليزي الدخيلة, مدرس انجليزي ابو يوسف, سنتر اطلس التعليمي الهانوفيل, سنتر اطلس العجمي, سنتر كاسيل الدخيلة, حجز دروس انجليزي ثانوي الإسكندرية, دروس انجليزي اونلاين ثانوية عامة مصر, كورس انجليزي تالتة ثانوي اونلاين, تاسيس انجليزي للثانوية العامة, شرح منهج الانجليزي الجديد اولى وتانية وتالتة ثانوي عربي ولغات, افضل منصة انجليزي للثانوية العامة في مصر"
      }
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
