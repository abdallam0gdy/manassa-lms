-- =============================================================================
-- Manassa LMS - Non-Destructive SEO & Official Identity Update for `shazly`
-- Safely merges Mr. Mohamed El-Shazly's real Alexandria centers, Facebook,
-- YouTube, and comprehensive English SEO/AI metadata WITHOUT erasing any
-- existing WhatsApp number, photo URL, max_devices, or custom tracks!
-- =============================================================================

UPDATE public.tenants
SET
  brand_name = 'THE COMPASS IN ENGLISH - مستر محمد الشاذلي',
  hero_config = COALESCE(hero_config, '{}'::jsonb) || jsonb_build_object(
    'teacher_name', 'مستر محمد الشاذلي',
    'teacher_title', 'خبير اللغة الإنجليزية للثانوية العامة والبكالوريا المصرية — الإسكندرية وأونلاين',
    'facebook_url', 'https://www.facebook.com/p/%D9%85%D8%AD%D9%85%D8%AF-%D8%A7%D9%84%D8%B4%D8%A7%D8%B0%D9%84%D9%8A-Mohamed-Elshazly-100076625887024/',
    'youtube_url', 'https://www.youtube.com/@thecompassinenglish504'
  ),
  settings = jsonb_set(
    COALESCE(settings, '{}'::jsonb),
    '{seo}',
    '{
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
    }'::jsonb,
    true
  )
WHERE slug = 'shazly';

