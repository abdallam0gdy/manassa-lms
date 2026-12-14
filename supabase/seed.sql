-- =============================================================================
-- Manassa LMS - Ready-to-Test Demo Tenant Seed (`slug: 'demo'`)
-- Idempotent seed script for Egyptian High School & Baccalaureate tracks
-- =============================================================================

DO $$
DECLARE
  v_tenant_id uuid := '11111111-1111-4111-8111-111111111111';
  v_course_phys_3sec uuid := '22222222-2222-4222-8222-222222222201';
  v_course_phys_2sec uuid := '22222222-2222-4222-8222-222222222202';
  v_course_phys_1sec uuid := '22222222-2222-4222-8222-222222222203';
  v_lesson_1 uuid := '33333333-3333-4333-8333-333333333301';
  v_lesson_2 uuid := '33333333-3333-4333-8333-333333333302';
  v_lesson_3 uuid := '33333333-3333-4333-8333-333333333303';
  v_exam_1 uuid := '44444444-4444-4444-8444-444444444401';
  v_hw_1 uuid := '44444444-4444-4444-8444-444444444402';
BEGIN
  -- 1. Insert / Update Demo Tenant (`slug: 'demo'`)
  INSERT INTO public.tenants (
    id,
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
    v_tenant_id,
    'demo',
    NULL,
    'أكاديمية المستر للفيزياء',
    NULL,
    '#0284c7',
    '#0f172a',
    'default',
    '{
      "teacher_name": "أ/ محمود عبد الرحمن",
      "teacher_title": "خبير تدريس الفيزياء للثانوية العامة والبكالوريا المصرية",
      "teacher_photo_url": "https://images.unsplash.com/photo-1568602471122-7832951cc4c5?auto=format&fit=crop&w=800&q=80",
      "headline": "افهم الفيزياء بعمق.. واضمن الدرجة النهائية في الثانوية العامة",
      "bio": "شرح مبسط وتطبيقي لجميع فصول المنهج، تدريبات على أحدث أفكار النظام الجديد، امتحانات إلكترونية دورية بتصحيح فوري ومتابعة مستمرة مع ولي الأمر.",
      "whatsapp_number": "201012345678",
      "facebook_url": "https://facebook.com",
      "youtube_url": "https://youtube.com",
      "highlights": [
        "شرح تفصيلي لكل جزئية في المنهج بأحدث وسائل التوضيح",
        "امتحانات أسبوعية إلكترونية ومقالية لقياس المستوى الفعلي",
        "مذكرات PDF منظمة شاملة القوانين وأهم أفكار المسائل",
        "متابعة دورية لمستوى الطالب وتقارير درجات مفصلة"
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
    hero_config = EXCLUDED.hero_config,
    settings = EXCLUDED.settings,
    features = EXCLUDED.features,
    is_active = true
  RETURNING id INTO v_tenant_id;

  -- 2. Demo Courses
  INSERT INTO public.courses (
    id, tenant_id, title, description, thumbnail_url,
    grade_level, education_type, academic_track, price, is_published, order_index
  ) VALUES
  (
    v_course_phys_3sec,
    v_tenant_id,
    'الفصل الأول: التيار الكهربي وقانون أوم وكيرشوف (3 ثانوي)',
    'كورس تأسيسي وشرح متكامل للفصل الأول في الكهربية التيارية مع حل أكثر من 250 سؤالاً من امتحانات الأعوام السابقة والنظام الجديد.',
    'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=900&q=80',
    '3sec',
    'arabic',
    NULL,
    180,
    true,
    1
  ),
  (
    v_course_phys_2sec,
    v_tenant_id,
    'الحركة الموجية والضوء - فيزياء الصف الثاني الثانوي',
    'شرح شامل للحركة الاهتزازية والموجية وخصائص الضوء مع تطبيقات عملية واختبارات دورية على كل محاضرة.',
    'https://images.unsplash.com/photo-1507413245164-6160d8298b31?auto=format&fit=crop&w=900&q=80',
    '2sec',
    NULL,
    NULL,
    140,
    true,
    2
  ),
  (
    v_course_phys_1sec,
    v_tenant_id,
    'القياس الفيزيائي ومعادلات الحركة - أولى ثانوي',
    'تأسيس قوي في القياس الفيزيائي، صيغة الأبعاد، المتجهات، ومعادلات الحركة بعجلة منتظمة.',
    'https://images.unsplash.com/photo-1532094349884-543bc11b234d?auto=format&fit=crop&w=900&q=80',
    '1sec',
    NULL,
    NULL,
    120,
    true,
    3
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    price = EXCLUDED.price,
    is_published = EXCLUDED.is_published;

  -- 3. Lessons (Initial insert without prerequisite, updated after assessments)
  INSERT INTO public.lessons (
    id, tenant_id, course_id, section_title, title, description,
    order_index, video_provider, video_id, pdf_source_type, pdf_url,
    prerequisite_assessment_id, min_pass_percentage, is_free_preview
  ) VALUES
  (
    v_lesson_1,
    v_tenant_id,
    v_course_phys_3sec,
    'الأسبوع الأول: أساسيات التيار الكهربي',
    'المحاضرة الأولى (مجانية): شدة التيار وفرق الجهد والمقاومة الكهربية',
    'مقدمة شاملة لمفاهيم التيار الكهربي، اتجاه التيار التقليدي والفعلي، حساب شدة التيار وفرق الجهد وقانون أوم الأساسي.',
    1,
    'youtube',
    'M7lc1UVf-VE',
    'external_link',
    'https://drive.google.com/',
    NULL,
    0,
    true
  ),
  (
    v_lesson_2,
    v_tenant_id,
    v_course_phys_3sec,
    'الأسبوع الأول: أساسيات التيار الكهربي',
    'المحاضرة الثانية: توصيل المقاومات على التوالي والتوازي',
    'طرق اختزال المقاومات، طريقة النقاط لحل الدوائر المعقدة، وحالات إلغاء المقاومة.',
    2,
    'youtube',
    'M7lc1UVf-VE',
    'external_link',
    'https://drive.google.com/',
    NULL,
    0,
    false
  ),
  (
    v_lesson_3,
    v_tenant_id,
    v_course_phys_3sec,
    'الأسبوع الثاني: قانون أوم للدائرة المغلقة وكيرشوف',
    'المحاضرة الثالثة: قانون أوم للدائرة المغلقة وقوانين كيرشوف',
    'تتطلب هذه المحاضرة اجتياز كويز المحاضرة الثانية بنسبة 50% على الأقل لفتح الشرح.',
    3,
    'youtube',
    'M7lc1UVf-VE',
    'external_link',
    'https://drive.google.com/',
    NULL,
    50,
    false
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description,
    is_free_preview = EXCLUDED.is_free_preview;

  -- 4. Assessments (Exam & Homework)
  INSERT INTO public.assessments (
    id, tenant_id, course_id, lesson_id, type, title, description,
    duration_minutes, max_attempts, show_correct_answers, order_index
  ) VALUES
  (
    v_exam_1,
    v_tenant_id,
    v_course_phys_3sec,
    v_lesson_2,
    'exam',
    'كويز المحاضرة الثانية: توصيل المقاومات',
    'اختبار قصير مكون من أسئلة اختيار من متعدد؛ يجب الحصول على 50% على الأقل لفتح المحاضرة الثالثة.',
    15,
    3,
    true,
    1
  ),
  (
    v_hw_1,
    v_tenant_id,
    v_course_phys_3sec,
    v_lesson_2,
    'homework',
    'واجب المحاضرة الثانية (اختياري + مقالي بالخطوات)',
    'قم بحل الأسئلة التالية ويمكنك تصوير خطوات الحل بخط يدك ورفعها ليقوم المعلم بتصحيحها.',
    NULL,
    2,
    true,
    2
  )
  ON CONFLICT (id) DO UPDATE SET
    title = EXCLUDED.title,
    description = EXCLUDED.description;

  -- Link Lesson 3 prerequisite to Exam 1 (50% min pass percentage)
  UPDATE public.lessons
  SET prerequisite_assessment_id = v_exam_1,
      min_pass_percentage = 50
  WHERE id = v_lesson_3;

  -- 5. Questions for Exam 1 & Homework 1
  INSERT INTO public.questions (
    id, tenant_id, assessment_id, type, question_text,
    options, correct_option_id, model_answer_text, points, order_index
  ) VALUES
  (
    '55555555-5555-4555-8555-555555555501',
    v_tenant_id,
    v_exam_1,
    'mcq',
    'إذا زادت شدة التيار المار في موصل أومي ثابت درجة الحرارة إلى الضعف، فإن مقاومة الموصل:',
    '[
      {"id": "opt_a", "text": "تزداد إلى الضعف", "image_url": null},
      {"id": "opt_b", "text": "تقل إلى النصف", "image_url": null},
      {"id": "opt_c", "text": "تظل ثابتة لا تتغير", "image_url": null},
      {"id": "opt_d", "text": "تزداد أربعة أمثالها", "image_url": null}
    ]'::jsonb,
    'opt_c',
    NULL,
    2,
    1
  ),
  (
    '55555555-5555-4555-8555-555555555502',
    v_tenant_id,
    v_exam_1,
    'mcq',
    'ثلاث مقاومات متساوية قيمة كل منها 12 أوم متصلة معاً على التوازي، تكون المقاومة المكافئة لها:',
    '[
      {"id": "opt_a", "text": "36 أوم", "image_url": null},
      {"id": "opt_b", "text": "4 أوم", "image_url": null},
      {"id": "opt_c", "text": "3 أوم", "image_url": null},
      {"id": "opt_d", "text": "6 أوم", "image_url": null}
    ]'::jsonb,
    'opt_b',
    NULL,
    2,
    2
  ),
  (
    '55555555-5555-4555-8555-555555555503',
    v_tenant_id,
    v_hw_1,
    'mcq',
    'وحدة قياس المقاومة النوعية لمادة الموصل هي:',
    '[
      {"id": "opt_a", "text": "أوم . متر", "image_url": null},
      {"id": "opt_b", "text": "أوم / متر", "image_url": null},
      {"id": "opt_c", "text": "أوم⁻¹ . متر⁻¹", "image_url": null},
      {"id": "opt_d", "text": "فولت . أمبير", "image_url": null}
    ]'::jsonb,
    'opt_a',
    NULL,
    2,
    1
  ),
  (
    '55555555-5555-4555-8555-555555555504',
    v_tenant_id,
    v_hw_1,
    'essay',
    'علل مع كتابة العلاقة الرياضية: سحب سلك معدني بانتظام حتى زاد طوله للضعف يؤدي إلى زيادة مقاومته إلى أربعة أمثالها.',
    '[]'::jsonb,
    NULL,
    'لأن حجم السلك ثابت قبل وبعد السحب (Vol = A1.L1 = A2.L2)، فعند زيادة الطول للضعف تقل مساحة المقطع للنصف، وبما أن R = ρe.L/A فإن المقاومة تزداد إلى 4 أمثال قيمتها الأصلية.',
    4,
    2
  )
  ON CONFLICT (id) DO UPDATE SET
    question_text = EXCLUDED.question_text,
    options = EXCLUDED.options,
    correct_option_id = EXCLUDED.correct_option_id,
    model_answer_text = EXCLUDED.model_answer_text;

  -- 6. Ready-to-Test Access Codes for Demo Tenant
  INSERT INTO public.access_codes (
    tenant_id, course_id, code, batch_label, is_used
  ) VALUES
  (v_tenant_id, v_course_phys_3sec, 'DEMO-3SEC-1001', 'دفعة تجريبية - 3ث', false),
  (v_tenant_id, v_course_phys_3sec, 'DEMO-3SEC-1002', 'دفعة تجريبية - 3ث', false),
  (v_tenant_id, v_course_phys_3sec, 'DEMO-3SEC-1003', 'دفعة تجريبية - 3ث', false),
  (v_tenant_id, v_course_phys_2sec, 'DEMO-2SEC-2001', 'دفعة تجريبية - 2ث', false),
  (v_tenant_id, v_course_phys_1sec, 'DEMO-1SEC-3001', 'دفعة تجريبية - 1ث', false)
  ON CONFLICT (tenant_id, code) DO NOTHING;
END
$$;

