# منصة منَصّة التعليمية — Manassa Multi-Tenant White-Label LMS

منصة تعليمية متكاملة (**Zero-Cost MVP**) مصممة خصيصاً للسوق المصري (**الثانوية العامة، نظام البكالوريا المصرية، والسناتر التعليمية**)، مبنية ببنية **Multi-Tenant White-Label** بحيث يعمل **كود مصدري واحد** و**قاعدة بيانات Supabase واحدة** على تشغيل منصات معلمين مستقلة (لكل معلم هويته ودومينه الخاص) أو منصة مجمعة متعددة المعلمين مع عزل تام للبيانات.

- **واجهة مستخدم عربية 100%:** اتجاه كامل من اليمين لليسار (`dir="rtl"`)، خط **Cairo**، وضع ليلي/نهاري (**Light / Dark Mode**) محفوظ في `localStorage`، وتصميم متجاوب بالكامل للموبايل والديسكتوب.
- **تكلفة تشغيل مبدئية صفرية (Zero-Cost MVP):** الواجهة مستضافة كـ Static SPA على **Cloudflare Pages**، والخلفية بالكامل على **Supabase** (PostgreSQL + Auth + RLS + Storage + Realtime).

---

## المكدس التقني (Tech Stack)

| الطبقة | التقنيات المستخدمة |
| :--- | :--- |
| **الواجهة الأمامية (Frontend)** | React 18، Vite 5، TypeScript (وضع `strict`)، Tailwind CSS 3 (RTL + Cairo Font)، Lucide Icons |
| **التوجيه وإدارة الحالة** | React Router v6، TanStack Query v5 |
| **قاعدة البيانات والمصادقة** | Supabase (PostgreSQL، Supabase Auth، Row Level Security، Supabase Storage، Supabase Realtime) |
| **الاستضافة والتوجيه (Hosting)** | Cloudflare Pages (`public/_redirects` لتوجيه تطبيقات الصفحة الواحدة SPA) |

---

## المعمارية متعددة المستأجرين (Multi-Tenant & White-Label Architecture)

### 1. نظام التعرف على المنصة بثلاث أولويات (`TenantProvider`)
يقوم المزود `src/core/tenant/TenantProvider.tsx` بتحديد المنصة النشطة عند تشغيل التطبيق وفق الترتيب الصارم التالي:
1. **معامل الرابط `?tenant=<slug>`:** مثالي لبيئة التطوير والمعاينة (يُحفظ في `sessionStorage` تحت المفتاح `manassa_preview_tenant_slug` للاستمرار أثناء التنقل بين الصفحات).
2. **متغير البيئة `VITE_TENANT_SLUG`:** لتثبيت منصة معلم محدد عند نشر نسخة مستقلة له.
3. **الدومين المخصص `window.location.hostname`:** يُطابق تلقائياً مع العمود `tenants.custom_domain` في قاعدة البيانات.

- **صفحة الاحتياط (Fallback):** إذا لم يطابق أي مستأجر مفعّل، تظهر صفحة عربية معزولة (`"المنصة غير موجودة أو غير مفعّلة"`) مع زر تواصل مع الدعم الفني دون تسريب أي بيانات لمنصة أخرى.
- **الهوية والألوان الديناميكية:** تُحقن قيم `primary_color` و`secondary_color` من جدول `tenants` مباشرة كمتغيرات CSS (`--color-primary`، `--color-primary-rgb`، `--color-secondary`، `--color-secondary-rgb`) وتتفاعل معها ألوان Tailwind فورياً، مع تحميل بيانات الصفحة الرئيسية من `hero_config` (JSONB).

### 2. نظام القوالب المحمّلة كسولياً (Lazy-Loaded Theme Registry)
- يتم تحميل قالب المنصة (`LandingPage.tsx` و`ThemeShell.tsx`) ديناميكياً عبر `React.lazy` داخل `src/core/tenant/ThemeRegistry.tsx` استناداً إلى `tenants.theme_key`.
- الثيم الافتراضي موجود تحت `src/themes/default/` ويُفصل في حزم JS مستقلة تماماً أثناء البناء.
- لإضافة ثيم مخصص بمؤثرات متقدمة (مثل GSAP لمعلمي الـ VIP) دون زيادة حجم الحزمة لباقي المنصات: أنشئ مجلداً جديداً تحت `src/themes/<theme_key>/` يحتوي على `LandingPage.tsx` و`ThemeShell.tsx` وسجّله داخل `THEME_REGISTRY` في `src/core/tenant/ThemeRegistry.tsx`.

### 3. الإعدادات الديناميكية وعلامات المزايا (`settings` & `features` JSONB)
- **`settings`:**
  - `default_max_devices` (الافتراضي `1`): الحد الأقصى للأجهزة المسموحة لكل طالب على مستوى المنصة.
  - `is_multi_teacher` (`boolean`): جاهز لتفعيل وضع تعدد المعلمين مستقبلاً.
  - `academic_tracks`: مصفوفة قابلة للتعديل من لوحة المعلم دون لمس الكود، ومزروعة مسبقاً بالمسارات المصرية الـ 7:
    - الثانوية العامة: علمي علوم (`sci_bio`)، علمي رياضة (`sci_math`)، أدبي (`lit`).
    - البكالوريا المصرية: الطب وعلوم الحياة (`bacc_med`)، الهندسة وعلوم الحاسب (`bacc_eng`)، الأعمال (`bacc_bus`)، الآداب والفنون (`bacc_art`).
- **`features`:**
  - `enable_pdf_upload` (`false` في الـ MVP): يحتفظ بمنطق الرفع إلى Supabase Storage (`src/core/utils/pdfStorage.ts`) مخفياً خلف هذا العلم بينما تُدار المذكرات بروابط خارجية (Google Drive).
  - `allow_essay_image_upload` (`true`): يسمح للطلاب برفع صور أوراق الحل اليدوي في الأسئلة المقالية.
  - `enable_qr_attendance` (`false`): عنصر معماري جاهز لوحدة حضور السناتر بالـ QR والعمل دون إنترنت (`src/modules/attendance/`).

---

## المميزات الوظيفية الكاملة

### 1. الصفحة الرئيسية العامة (`/`)
- شريط علوي يحمل شعار واسم المنصة مع زر تبديل الوضع الليلي/النهاري وأزرار تسجيل الدخول وإنشاء الحساب.
- قسم تعريفي (Hero Section) يعتمد كلياً على `tenant.hero_config` (صورة المعلم، اللقب، العنوان الرئيسي، النبذة، المميزات، وروابط فيسبوك ويوتيوب).
- كتالوج كورسات قابل للتصفية حسب الصف الدراسي، نوع التعليم (عربي / لغات)، والشعبة/المسار، مع إظهار عدد المحاضرات والاختبارات والحصص التجريبية المجانية.
- زر واتساب عائم مرتبط مباشرة برقم `hero_config.whatsapp_number`.

### 2. المصادقة وحماية الأجهزة والجلسات ذات الطبقتين (`/login`, `/register`)
- **استراتيجية البريد التوليدي (Synthetic Email):** تحويل رقم الموبايل المصري (`010 / 011 / 012 / 015` — 11 رقماً) داخلياً إلى `<phone>@<tenant_slug>.lms.local` في Supabase Auth، مما يسمح لنفس رقم الطالب بالتسجيل في أكثر من منصة تعليمية دون تعارض.
- **نموذج تسجيل الطالب:** الاسم الثلاثي، هاتف الطالب، هاتف ولي الأمر (يُمنع تطابقه مع هاتف الطالب)، كلمة المرور، الصف الدراسي (`1ث` / `2ث` / `3ث`)، نوع التعليم (`عربي` / `لغات`)، نظام الدراسة (`أونلاين` / `سنتر`)، مع ظهور حقل **الشعبة/المسار** ديناميكياً لطلاب `2ث` و`3ث` فقط من `tenant.settings.academic_tracks`.
- **الطبقة الأولى — بصمة الجهاز المستمرة (`src/core/security/deviceId.ts`):**
  - توليد UUID مشفّر وحفظه بشكل مزدوج في كلٍ من `localStorage` و`IndexedDB` مع استشفاء تلقائي إذا تم مسح أحد المخزنين.
  - استخراج وصف واضح للجهاز (`device_label` مثل `Chrome - Android`)، والالتزام بالحد الأقصى للأجهزة عبر `COALESCE(profiles.max_devices_override, default_max_devices, 1)`.
- **الطبقة الثانية — الجلسة النشطة الواحدة (`src/core/security/AuthProvider.tsx`):**
  - توليد `session_id` جديد عند كل تسجيل دخول وتسجيله عبر الدالة الذرية `register_or_verify_device`.
  - اشتراك لحظي عبر **Supabase Realtime** على جدول `profiles` (`active_session_id`) مع فحص احتياطي عند تغيير المسار؛ فور دخول الطالب من جهاز ثانٍ مسموح به يتم تسجيل خروج المتصفح الأول محلياً (`signOut({ scope: 'local' })`) مع رسالة: `"تم تسجيل الدخول من جهاز آخر، تم إنهاء جلستك الحالية"`.

### 3. بوابة الطالب ومشغل الفيديو المحمي والفتح المشروط (`/student`)
- **لوحة الطالب (`/student` — `StudentDashboardPage.tsx`):** عرض الكورسات المشترك بها، واستعراض باقي كورسات الصف مع إمكانية مشاهدة الحصص المجانية وتفعيل الأكواد.
- **تفعيل الأكواد (`RedeemCodeCard.tsx`):** واجهة تفعيل فورية مع رسائل خطأ عربية واضحة ومضمّنة (`INVALID_CODE`, `CODE_ALREADY_USED`, `ALREADY_ENROLLED`, `EMPTY_CODE`, `ACCOUNT_BANNED`, `INVALID_COURSE`) وتحديث فوري للكاش.
- **مشغل الفيديو الذكي المحمي (`SmartVideoPlayer.tsx`):**
  - يدعم **YouTube IFrame API** (`controls: 0`, `rel: 0`, `modestbranding: 1`, `fs: 0`, `disablekb: 1`, `playsinline: 1`) بواجهة تحكم عربية كاملة (تشغيل/إيقاف، تقديم/تأخير `±10ث`، شريط التقديم، سرعة التشغيل `0.75x - 2x`، الصوت، تفضيل الجودة، واختصارات لوحة المفاتيح)، بالإضافة لمحوّل جاهز لبث **Bunny Stream**.
  - طبقة حماية شفافة تمنع الكليك يمين وقائمة الضغط المطوّل على الموبايل (`WebkitTouchCallout: 'none'`)، وشاشة ختامية معتمة تخفي اقتراحات يوتيوب عند انتهاء المحاضرة، وتفاعل لمسي ذكي على الهواتف.
  - **العلامة المائية المتحركة في وضع ملء الشاشة:** يتم تفعيل Fullscreen على **الحاوية الخارجية (`wrapperRef`)** وليس على الـ `iframe` نفسه، مع وضع بديل لمتصفح iPhone Safari (`CSS Pseudo-Fullscreen`) لضمان بقاء رقم واسم الطالب متحركين داخل المشغل حتى في وضع ملء الشاشة.
- **المذكرات والفتح المشروط بالامتحانات (`CourseViewerPage.tsx`):**
  - فتح روابط المذكرات الخارجية (Google Drive) في تبويب جديد بأمان (`target="_blank" rel="noopener noreferrer"` بعد التحقق من الرابط).
  - الحصص المشروطة بامتحان أو واجب سابق محجوبة على مستوى قاعدة البيانات (`get_course_curriculum` يعيد `NULL` لـ `video_id` و`pdf_url`) وتعرض في الواجهة شارة القفل، اسم الاختبار المطلوب، نسبة النجاح المطلوبة، وزر انتقال مباشر، مع فحص دوري كل 15 ثانية لفتح الحصة تلقائياً بمجرد تصحيح المعلم للأسئلة المقالية.

### 4. محرك الاختبارات وضغط الصور التلقائي (`WebP`)
- **ضغط الصور من جهة العميل (`src/core/utils/imageCompression.ts` و`CompressedImageUploader.tsx`):**
  - يعمل إلزامياً على صور أسئلة واختيارات المعلم وصور أوراق الحل اليدوي للطلاب قبل الرفع إلى حاوية `assessment-images`.
  - يدعم `PNG / JPG / WebP / HEIC` (مع مراعاة اتجاه EXIF)، ويُحجّم الصورة على HTML5 Canvas بحد أقصى `1000px` ويحولها إلى `image/webp` بجودة `~0.75` مع مراحل ضغط تكيّفية للوصول لحجم مستهدف أقل من `~95 KB`، والتحقق الصارم من صيغة الإخراج وحجم الملف قبل الرفع وتنظيف روابط المعاينة المؤقتة لمنع تسريب الذاكرة.
- **مشغل الاختبار (`ExamRunnerPage.tsx`):**
  - مؤقت عد تنازلي دقيق مرتبط مباشرة بتوقيت قاعدة البيانات (`started_at + duration_minutes`) يظل صحيحاً بعد تحديث الصفحة أو إغلاق الشاشة.
  - حفظ تلقائي للمسودات في `localStorage`، خريطة أسئلة تفاعلية، تأكيد قبل التسليم، وتسليم تلقائي عند `00:00` مع شريط إعادة محاولة في حال انقطاع الإنترنت.
  - تصحيح الاختيار من متعدد يتم كلياً على السيرفر (`submit_assessment`) دون إرسال `correct_option_id` أو `model_answer_text` لمتصفح الطالب أثناء الامتحان.
- **سجل النتائج والمراجعة (`StudentResultsPage.tsx` و`SubmissionReviewModal.tsx`):** عرض كل المحاولات وحالتها (`تم التصحيح` / `بانتظار التصحيح` / `قيد الحل`) ومراجعة الإجابات النموذجية وملاحظات المعلم عند السماح بذلك (`show_correct_answers`).

### 5. لوحة تحكم المعلم (`/teacher`)
1. **نظرة عامة (`/teacher`):** إجمالي الطلاب، الاشتراكات الفعالة، الأكواد المتاحة والمستخدمة، وعدد الإجابات المقالية المعلقة.
2. **إدارة الكورسات والمحاضرات (`/teacher/courses`):** إنشاء/تعديل/نشر الكورسات، ترتيب المحاضرات، روابط يوتيوب أو Bunny، روابط Google Drive للمذكرات، واختيار الامتحان الشرطي لكل محاضرة مع منع التبعيات الدائرية والأمامية.
3. **الامتحانات وطابور تصحيح المقالي (`/teacher/assessments`):**
   - بناء امتحانات وواجبات بأسئلة اختيار من متعدد ومقالية مع صور مضغوطة.
   - تبويب مخصص **"تصحيح الأسئلة المقالية"** يعرض إجابات `'pending_review'` مع البحث والتصفية، عارض صور متكامل (`ImageLightbox.tsx`) للتكبير حتى `350%` والتدوير `90°`، نموذج الإجابة الاسترشادي، ورصد الدرجة مع إعادة حساب المجموع الكلي والنسبة المئوية والتحويل التلقائي إلى `'graded'`.
4. **مولد أكواد التفعيل (`/teacher/codes`):** توليد جماعي لأكواد فريدة لكل منصة، البحث والتصفية، تصدير **CSV بترميز UTF-8 BOM** متوافق مع Excel العربي، وعرض **طباعة A4 أحادي اللون** عبر `@media print` بمعدل 18 بطاقة منظمة في الصفحة الواحدة.
5. **إدارة الطلاب والأجهزة (`/teacher/students`):** بحث وتصفية حسب الصف ونوع التعليم والشعبة، عرض وحذف جهاز واحد منفرد أو تعديل `max_devices_override` للطالب، المنح أو السحب اليدوي للكورسات، وحظر/إلغاء حظر الحساب.
6. **إعدادات المنصة والشُعب (`/teacher/settings`):** تعديل اسم المنصة، الشعار، الألوان، بيانات الـ Hero وواتساب، الحد الافتراضي للأجهزة، ومحرر **الشُعب والمسارات الدراسية الديناميكي** (إضافة، تعديل، تفعيل/تعطيل، وربط بالصفوف).

---

## قاعدة البيانات والأمان (`Supabase PostgreSQL + RLS + RPCs`)

### الجداول الأساسية (`supabase/schema.sql`)
جميع الجداول المرتبطة بالمنصات تحتوي على `tenant_id` مع فهارس مخصصة وسياسات **RLS** صارمة لمنع أي تسريب بيانات بين المستأجرين:

| الجدول | الوظيفة الأساسية |
| :--- | :--- |
| `tenants` | بيانات كل منصة (Slug، الدومين المخصص، الألوان، الثيم، `hero_config`، `settings`، `features`) |
| `profiles` | ملفات المستخدمين المرتبطة بـ `auth.users` مع الأدوار (`student`, `teacher`, `assistant`, `super_admin`) و`active_session_id` |
| `user_devices` | سجل أجهزة الطالب وبصماتها (`device_id`, `device_label`, `last_active_at`) |
| `courses` | الكورسات المصنفة حسب الصف ونوع التعليم والشعبة وحالة النشر |
| `lessons` | المحاضرات، مزود الفيديو، رابط الـ PDF، والحصة المجانية أو الشرط المسبق |
| `access_codes` | أكواد التفعيل الفريدة لكل منصة وتفاصيل الدفعة وحالة الاستخدام |
| `enrollments` | اشتراكات الطلاب في الكورسات مع منع التكرار |
| `assessments` | الامتحانات (بمؤقت) والواجبات المنزلية وإعدادات المحاولات وإظهار الإجابات |
| `questions` | بنوك الأسئلة (MCQ / Essay) ونماذج الإجابة والدرجات |
| `assessment_submissions` | محاولات الطلاب (`in_progress` / `pending_review` / `graded`) والدرجات المحسوبة |
| `submission_answers` | إجابات كل سؤال مع صورة الحل المقالي وملاحظات المعلم |
| `lesson_views` | سجل تتبع مشاهدات المحاضرات (جاهز لتقييد عدد المشاهدات مستقبلاً) |

### طبقات الحماية والدوال الذرية (`SECURITY DEFINER`)
- **دوال RLS غير متداخلة:** `current_tenant_id()`, `current_user_role()`, `is_tenant_staff()`, `is_user_not_banned()`, `is_enrolled_in_course()`, `has_met_lesson_prerequisite()` لتفادي أي حلقات لا نهائية (Infinite Recursion) عند فحص جدول `profiles`.
- **حماية الأعمدة الحساسة (Triggers):** `protect_profile_immutable_fields` يمنع الطالب من تغيير دوره أو منصته أو `max_devices_override` أو فك الحظر، و`protect_tenant_immutable_fields` يحمي معرف المنصة وثوابتها، مع سحب صلاحيات `PUBLIC` (`REVOKE ALL FROM PUBLIC`) من جميع الدوال وتخصيص الصلاحيات لكل دالة.
- **تفعيل Realtime:** إضافة جدول `profiles` إلى منشور `supabase_realtime` مع `REPLICA IDENTITY FULL`.
- **أهم الدوال البرمجية (RPCs):**
  - `resolve_tenant`, `get_public_courses_catalog`, `get_course_curriculum`
  - `register_or_verify_device` (قفل `FOR UPDATE` وفحص حد الأجهزة وتحديث `active_session_id`)
  - `redeem_access_code` (قفل `FOR UPDATE` لمنع استخدام الكود مرتين بالتوازي)
  - `start_or_resume_assessment` (حجب `correct_option_id` و`model_answer_text` وحساب الوقت المتبقي من السيرفر)
  - `submit_assessment` (تصحيح MCQ بالكامل على السيرفر وتحديد حالة `graded` أو `pending_review`)
  - `grade_essay_answer`, `get_submission_review`, `get_pending_essay_reviews`
- **تخزين الملفات (`supabase/storage.sql`):** تهيئة حاويتي `assessment-images` (سقف `2 MB`) و`course-pdfs` (سقف `25 MB`) مع سياسات RLS تعزل مجلدات كل منصة وكل طالب.

---

## هيكل مجلدات المشروع

```text
manassa-lms/
├── public/
│   └── _redirects                              # توجيه Cloudflare Pages SPA (/* /index.html 200)
├── supabase/
│   ├── schema.sql                              # الجداول، الفهارس، سياسات RLS، الـ Triggers، والـ RPCs
│   ├── storage.sql                             # حاويات Storage وسياسات العزل لكل منصة
│   └── seed.sql                                # بيانات المنصة التجريبية جاهزة الاختبار (slug: 'demo')
├── .env.example                                # نموذج متغيرات البيئة المطلوبة
├── package.json
├── vite.config.ts
└── src/
    ├── App.tsx                                 # المسارات وإعداد TanStack Query والمزودات
    ├── index.css                               # تنسيقات RTL، خط Cairo، وأنماط الطباعة A4
    ├── core/
    │   ├── supabase.ts                         # تهيئة Supabase Client وحقن ترويسة x-tenant-id
    │   ├── components/                         # LoadingScreen, Modal, ToastProvider, ImageLightbox, CompressedImageUploader
    │   ├── hooks/useColorMode.tsx              # إدارة Light / Dark Mode
    │   ├── security/                           # AuthProvider, ProtectedRoute, deviceId.ts
    │   ├── tenant/                             # TenantProvider.tsx, ThemeRegistry.tsx
    │   ├── types/database.ts                   # تعريفات TypeScript لكامل قاعدة البيانات
    │   └── utils/                              # egyptianAcademic.ts, imageCompression.ts, pdfStorage.ts
    ├── themes/
    │   └── default/                            # LandingPage.tsx, ThemeShell.tsx (محملان بـ React.lazy)
    └── modules/
        ├── auth/                               # LoginPage.tsx, RegisterPage.tsx
        ├── courses/components/                 # SmartVideoPlayer.tsx
        ├── assessments/                        # ExamRunnerPage.tsx, SubmissionReviewModal.tsx
        ├── student/                            # StudentLayout, StudentDashboardPage, CourseViewerPage, StudentResultsPage, RedeemCodeCard
        ├── teacher/                            # TeacherLayout, TeacherOverviewPage, TeacherCoursesPage, TeacherAssessmentsPage, TeacherAccessCodesPage, TeacherStudentsPage, TeacherSettingsPage
        └── attendance/                         # AttendancePlaceholderCard.tsx & README.md (عنصر جاهز للـ QR المستقبلي)
```

---

## دليل الإعداد والتشغيل خطوة بخطوة

### 1. المتطلبات المسبقة
- **Node.js** الإصدار 18 أو 20+ مع `npm`.
- مشروع مجاني على [Supabase](https://supabase.com).

### 2. إعداد ملفات قاعدة البيانات في Supabase
افتح **SQL Editor** في لوحة تحكم مشروعك على Supabase ونفذ الملفات بالترتيب التالي تماماً (جميع الملفات idempotent وآمنة لإعادة التشغيل):
1. انسخ والصق محتوى `supabase/schema.sql` ثم اضغط **Run**.
2. انسخ والصق محتوى `supabase/storage.sql` ثم اضغط **Run**.
3. انسخ والصق محتوى `supabase/seed.sql` ثم اضغط **Run** (يزرع المنصة التجريبية `demo` وكورساتها وامتحاناتها وأكوادها).

> **التحقق من Supabase Realtime و Auth:**
> - يقوم `schema.sql` بإضافة `profiles` إلى `supabase_realtime` تلقائياً؛ للتأكد من الواجهة انتقل في Supabase إلى **Database → Replication** وتأكد أن جدول `profiles` مفعّل تحت `supabase_realtime`.
> - من **Authentication → Providers → Email**، تأكد أن خيار **Confirm email** معطّل (OFF) حتى يدخل الطالب مباشرة برقم الموبايل وكلمة المرور دون انتظار رسالة بريد إلكتروني (لأن النظام يستخدم إيميلات توليدية محلية `<phone>@<slug>.lms.local`).

### 3. إعداد متغيرات البيئة (`.env`)
انسخ `.env.example` إلى `.env` وأدخل بيانات مشروعك من **Project Settings → API**:

```bash
cp .env.example .env
```

| المتغير | الوصف | القيمة النموذجية |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | رابط مشروع Supabase الخاص بك | `https://<your-project-ref>.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | المفتاح العام (Anon / Publishable Key) | `<your-supabase-anon-key>` |
| `VITE_TENANT_SLUG` | *(اختياري)* تثبيت slug منصة واحدة عند النشر المستقل | `demo` أو اتركه فارغاً |
| `VITE_PLATFORM_SUPPORT_URL` | *(اختياري)* رابط دعم واتساب لصفحة عدم وجود المنصة | `https://wa.me/201000000000` |

### 4. التشغيل المحلي والتجربة السريعة
```bash
npm install
npm run dev
```

ثم افتح المتصفح على المنصة التجريبية المزروعة:
```text
http://localhost:5173/?tenant=demo
```

- **أكواد التفعيل الجاهزة للاختبار (من `supabase/seed.sql`):**
  - الصف الثالث الثانوي: `DEMO-3SEC-1001`، `DEMO-3SEC-1002`، `DEMO-3SEC-1003`
  - الصف الثاني الثانوي: `DEMO-2SEC-2001`
  - الصف الأول الثانوي: `DEMO-1SEC-3001`

### 5. إنشاء أول حساب معلم (Teacher Account)
1. افتح صفحة إنشاء الحساب: `http://localhost:5173/register?tenant=demo`.
2. سجّل حساباً عادياً برقم موبايل مصري صالح (مثلاً `01000000001`).
3. نفّذ الاستعلام التالي مرة واحدة في **Supabase SQL Editor** لترقية الحساب إلى معلم:

```sql
UPDATE public.profiles
SET role = 'teacher'
WHERE phone = '01000000001'
  AND tenant_id = (SELECT id FROM public.tenants WHERE slug = 'demo');
```

4. أعد تحميل الصفحة أو أعد تسجيل الدخول، وستظهر لك لوحة تحكم المعلم على `/teacher?tenant=demo`.

### أوامر المشروع (`npm scripts`)
- `npm run dev` — تشغيل خادم التطوير المحلي عبر Vite.
- `npm run typecheck` — تشغيل فحص TypeScript الصارم (`tsc --noEmit`).
- `npm run build` — تشغيل `tsc --noEmit` ثم بناء نسخة الإنتاج في مجلد `dist/`.
- `npm run preview` — معاينة نسخة الإنتاج المبنية محلياً.

---

## النشر على Cloudflare Pages وإضافة منصات جديدة

### النشر على Cloudflare Pages
1. اربط مستودع Git الخاص بالمشروع من لوحة تحكم **Cloudflare Pages**.
2. استخدم إعدادات البناء التالية:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. أضف متغيرات البيئة (`VITE_SUPABASE_URL`، `VITE_SUPABASE_ANON_KEY`، واختيارياً `VITE_TENANT_SLUG` و`VITE_PLATFORM_SUPPORT_URL`) في إعدادات Cloudflare Pages.
4. الملف `public/_redirects` يُنسخ تلقائياً إلى `dist/_redirects` ويضمن عمل جميع مسارات React Router (`/student`, `/teacher`, `/login`) دون أخطاء `404`.

### إضافة منصة معلم جديدة (White-Label Onboarding)
لإطلاق معلم جديد بدومين مخصص دون أي تعديل في الكود، أضف صفاً جديداً في جدول `tenants` عبر Supabase SQL Editor:

```sql
INSERT INTO public.tenants (
  slug,
  custom_domain,
  brand_name,
  primary_color,
  secondary_color,
  theme_key,
  is_active
) VALUES (
  'mr-ahmed',
  'academy.mrahmed.com',
  'منصة أ/ أحمد للرياضيات',
  '#0f766e',
  '#0f172a',
  'default',
  true
);
```

---

## ملخص المراجعات والتحقق من الجاهزية (Production Audits)

خضع المشروع لـ 5 مراجعات هندسية وأمنية شاملة مع إصلاح كل الملاحظات قبل التسليم:
1. **تدقيق الأمان وقاعدة البيانات (`SQL & RLS`):** التحقق من عزل كل الجداول والحاويات بالـ `tenant_id`، استخدام `SECURITY DEFINER` غير المتداخل، حجب `video_id` و`pdf_url` عن الحصص المغلقة، حجب `correct_option_id` و`model_answer_text` أثناء الامتحان، واستخدام `FOR UPDATE` في تفعيل الأكواد.
2. **تدقيق المصادقة وحماية الأجهزة:** التحقق من البريد التوليدي، الحفظ المزدوج للبصمة (`localStorage` + `IndexedDB`)، فحص حد الأجهزة، والإنهاء الفوري للجلسة القديمة عبر Realtime بـ `signOut({ scope: 'local' })`.
3. **تدقيق لوحة المعلم:** التحقق من تصدير CSV العربي بـ `UTF-8 BOM`، طباعة A4 بـ 18 كوداً في الصفحة، إدارة أجهزة الطلاب منفردة، حفظ الإعدادات دون وميض، ومنع التبعيات الدائرية بين المحاضرات والاختبارات.
4. **تدقيق بوابة الطالب ومشغل الفيديو:** تثبيت `SmartVideoPlayer` ضد إعادة التحميل، حماية الكليك يمين وشاشة نهاية يوتيوب، الحفاظ على العلامة المائية المتحركة في وضع Fullscreen (بما فيها بديل iOS Safari)، وفتح الحصص المشروطة تلقائياً فور تصحيح المقالي.
5. **تدقيق الامتحانات، ضغط الصور WebP، وبناء الإنتاج:** التحقق من التحويل الإلزامي إلى `image/webp` بحد أقصى `1000px`، المؤقت المقاوم لتحديث الصفحة والمربوط بتوقيت السيرفر، طابور تصحيح المقالي مع `ImageLightbox`، اجتياز `tsc --noEmit && vite build` بصفر أخطاء، وتأكيد تقسيم `React.lazy` لملفات `src/themes/default/` ووجود `_redirects` داخل `dist/`.
# manassa-lms
