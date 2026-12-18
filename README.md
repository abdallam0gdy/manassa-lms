# منصة منَصّة التعليمية — Manassa Multi-Tenant White-Label LMS

منصة تعليمية متكاملة (**Zero-Cost MVP**) مصممة خصيصاً للسوق المصري (**الثانوية العامة، نظام البكالوريا المصرية، والسناتر التعليمية**)، مبنية ببنية **Multi-Tenant White-Label** بحيث يعمل **كود مصدري واحد** و**قاعدة بيانات Supabase واحدة** على تشغيل منصات معلمين مستقلة (لكل معلم هويته اللونية، ثيمه المعزول، ودومينه الخاص) أو منصة مجمعة متعددة المعلمين مع عزل تام للبيانات.

- **واجهة مستخدم عربية 100%:** اتجاه كامل من اليمين لليسار (`dir="rtl"`)، خط **Cairo** + **JetBrains Mono** لقراءات الإحداثيات والأرقام، وضع ليلي/نهاري (**Light / Dark Mode**) محفوظ في `localStorage` عند اختيار المستخدم، وتصميم متجاوب بالكامل للموبايل والديسكتوب.
- **تكلفة تشغيل مبدئية صفرية (Zero-Cost MVP):** الواجهة مستضافة كـ Static SPA على **Cloudflare Pages**، والخلفية بالكامل على **Supabase** (PostgreSQL + Auth + RLS + Storage + Realtime).

---

## المكدس التقني (Tech Stack)

| الطبقة | التقنيات المستخدمة |
| :--- | :--- |
| **الواجهة الأمامية (Frontend)** | React 18، Vite 5، TypeScript (وضع `strict`)، Tailwind CSS 3 (RTL + Cairo + JetBrains Mono)، Lucide Icons |
| **الحركة والهوية المخصصة (VIP Themes)** | GSAP 3 + ScrollTrigger (محصورة ومحمّلة كسولياً داخل ثيم `shazly` فقط دون التأثير على حجم حزمة `default`) |
| **التوجيه وإدارة الحالة** | React Router v6، TanStack Query v5 |
| **قاعدة البيانات والمصادقة** | Supabase (PostgreSQL، Supabase Auth، Row Level Security، Supabase Storage، Supabase Realtime) |
| **الاستضافة والتوجيه (Hosting)** | Cloudflare Pages (`public/_redirects` لتوجيه تطبيقات الصفحة الواحدة SPA) |

---

## المعمارية متعددة المستأجرين (Multi-Tenant & White-Label Architecture)

### 1. نظام التعرف على المنصة بأربع أولويات (`TenantProvider`)
يقوم المزود `src/core/tenant/TenantProvider.tsx` بتحديد المنصة النشطة عند تشغيل التطبيق وفق الترتيب الصارم التالي:
1. **معامل الرابط `?tenant=<slug>`:** مثالي لبيئة التطوير والمعاينة (يُحفظ فوراً في `sessionStorage` تحت المفتاح `active_tenant_slug` للاستمرار تلقائياً أثناء التنقل بين المسارات وإعادة التحميل).
2. **النطاق الفرعي المحلي (`*.localhost`):** عند فتح `http://shazly.localhost:5173` أو `http://demo.localhost:5173` يتم استخراج الـ slug تلقائياً (مدعوم في `vite.config.ts` بدون أخطاء فحص Host).
3. **متغير البيئة `VITE_TENANT_SLUG`:** لتثبيت منصة معلم محدد عند نشر نسخة مستقلة على Cloudflare Pages.
4. **الدومين المخصص `window.location.hostname`:** يُطابق تلقائياً مع العمود `tenants.custom_domain` في قاعدة البيانات.

- **صفحة الاحتياط (Fallback):** إذا لم يطابق أي مستأجر مفعّل، تظهر صفحة عربية معزولة (`"المنصة غير موجودة أو غير مفعّلة"`) مع زر تواصل مع الدعم الفني دون تسريب أي بيانات لمنصة أخرى.
- **الهوية والألوان والـ Skin الديناميكي:** تُحقن قيم `primary_color` و`secondary_color` من جدول `tenants` مباشرة كمتغيرات CSS، وتُعيّن السمة `data-theme-skin="<theme_key>"` على `<html>` لعزل مظهر كل ثيم بالكامل.

### 2. نظام القوالب المحمّلة كسولياً (Lazy-Loaded Theme Registry)
تتم إدارة القوالب عبر سجل `src/themes/registry.ts` و`src/core/tenant/ThemeRegistry.tsx` عبر `React.lazy`:
- **ثيم `default` (`src/themes/default/`):** التصميم النظيف الافتراضي بالـ Tailwind بدون أي مكتبات حركة خارجية.
- **ثيم `shazly` — THE COMPASS IN ENGLISH (`src/themes/shazly/`):**
  - مظهر فخم بدرجات الفحمي والذهبي (`#0B0B0D` + `#C2A673` في الوضع الداكن الافتراضي، وعاجي أكاديمي `#FAF8F4` في الوضع الفاتح) معزول تماماً تحت `html[data-theme-skin="shazly"]` عبر [shazly-skin.css](file:///home/abdalla/projects/manassa-lms/src/themes/shazly/shazly-skin.css) ويشمل الصفحة الرئيسية + الدخول والتسجيل + بوابة الطالب + لوحة المعلم + الامتحانات.
  - شعار متجه متعدد الطبقات `<CompassLogoSVG />` مع `useId()` لمنع تعارض الـ SVG IDs.
  - أنترو كشف للشعار (`CompassIntroOverlay.tsx`) يعمل تلقائياً مرة واحدة لكل جلسة متصفح، وإبرة بوصلة تتبع مؤشر الماوس في الهيرو (`gsap.quickTo`) وبوصلة مصغرة تفاعلية تتزامن مع التمرير (`ScrollTrigger`) مع كتالوج كورسات حي مربوط بـ Supabase.
  - حزمة `gsap` محمّلة كسولياً داخل `shazly` chunks فقط — **صفر بايت GSAP** في حزم `default` أو الحزمة الأساسية.

### 3. الإعدادات الديناميكية وعلامات المزايا (`settings` & `features` JSONB)
- **`settings`:**
  - `default_max_devices` (الافتراضي `1`): الحد الأقصى للأجهزة المسموحة لكل طالب على مستوى المنصة.
  - `is_multi_teacher` (`boolean`): جاهز لتفعيل وضع تعدد المعلمين مستقبلاً.
  - `academic_tracks`: مصفوفة قابلة للتعديل من لوحة المعلم دون لمس الكود، ومزروعة مسبقاً بالمسارات المصرية الـ 7 (`sci_bio`, `sci_math`, `lit`, `bacc_med`, `bacc_eng`, `bacc_bus`, `bacc_art`).
- **`features`:**
  - `enable_pdf_upload` (`false` في الـ MVP): يحتفظ بمنطق الرفع إلى Supabase Storage (`src/core/utils/pdfStorage.ts`) مخفياً خلف هذا العلم بينما تُدار المذكرات بروابط خارجية (Google Drive).
  - `allow_essay_image_upload` (`true`): يسمح للطلاب برفع صور أوراق الحل اليدوي في الأسئلة المقالية.
  - `enable_qr_attendance` (`false`): عنصر معماري جاهز لوحدة حضور السناتر بالـ QR والعمل دون إنترنت (`src/modules/attendance/`).

---

## المزامنة اللحظية (Full Real-Time Sync via Supabase Realtime)

يعمل التزامن اللحظي عبر `src/core/hooks/useRealtimeSync.ts` و`src/core/security/AuthProvider.tsx` وإعدادات Realtime المدمجة داخل `supabase/schema.sql`:

| الطرف | الجدول المراقَب | ما يحدث لحظياً بدون إعادة تحميل الصفحة (Refresh) |
| :--- | :--- | :--- |
| **لوحة المعلم (`useTeacherRealtime`)** | `user_devices` | فور دخول طالب من جهاز جديد: تحديث عداد الأجهزة في جدول الطلاب وداخل ملف الطالب + إشعار Toast فوري للمعلم. |
| **لوحة المعلم** | `assessment_submissions` | فور إنهاء الطالب لامتحان أو واجب: تحديث شارة عدد المقالي المعلّق في القائمة الجانبية، إحصائيات النظرة العامة، وطابور تصحيح المقالي + إشعار Toast للمعلم. |
| **لوحة المعلم** | `profiles` / `enrollments` / `access_codes` | فور تسجيل طالب جديد أو استخدام كود تفعيل: تحديث الإحصائيات وقائمة الطلاب والأكواد المستخدمة لحظياً. |
| **بوابة الطالب (`useStudentRealtime`)** | `assessment_submissions` | فور قيام المعلم برصد درجة الأسئلة المقالية: تحديث سجل نتائج الطالب + فتح الحصص المشروطة بالامتحان تلقائياً + إشعار Toast للطالب. |
| **بوابة الطالب** | `enrollments` | فور قيام المعلم بمنح أو سحب كورس يدوياً: ظهور أو اختفاء الكورس في بوابة الطالب لحظياً. |
| **أمان الجلسة والأجهزة (`AuthProvider`)** | `profiles` & `user_devices` | فور دخول الطالب من جهاز ثانٍ (تغيير `active_session_id`) أو حظره أو قيام المعلم بحذف جهازه الحالي من `user_devices`: إنهاء الجلسة القديمة وطرده فوراً مع رسالة عربية توضيحية. |

---

## المميزات الوظيفية الكاملة

### 1. الصفحة الرئيسية العامة (`/`)
- تختلف تلقائياً حسب `theme_key` (`default` أو `shazly`).
- تعرض الهوية، النبذة، روابط المعلم من `tenant.hero_config`، كتالوج الكورسات الحي القابل للتصفية حسب الصف ونوع التعليم والشعبة، وزر واتساب عائم (في `shazly` في أسفل اليمين لعدم التداخل مع البوصلة المصغرة أسفل اليسار).

### 2. المصادقة وحماية الأجهزة والجلسات ذات الطبقتين (`/login`, `/register`)
- **استراتيجية البريد التوليدي (Synthetic Email):** `<phone>@<tenant_slug>.lms.local` مما يسمح لنفس رقم الهاتف المصري (`010 / 011 / 012 / 015` — 11 رقماً) بالتسجيل في أكثر من منصة دون تعارض.
- **نموذج تسجيل الطالب:** الاسم الثلاثي، هاتف الطالب، هاتف ولي الأمر (ممنوع تطابقه مع هاتف الطالب)، كلمة المرور، الصف الدراسي، نوع التعليم، نظام الدراسة، والشعبة ديناميكياً لطلاب `2ث` و`3ث` فقط.
- **حماية الأجهزة:** حفظ مزدوج لبصمة الجهاز (`localStorage` + `IndexedDB`)، قيد الحد الأقصى للأجهزة، ومنع مشاركة الجلسة النشطة في وقت واحد.

### 3. بوابة الطالب ومشغل الفيديو المحمي والفتح المشروط (`/student`)
- **تفعيل الأكواد (`RedeemCodeCard.tsx`):** رسائل خطأ واضحة ومضمّنة (`INVALID_CODE`, `CODE_ALREADY_USED`, `ALREADY_ENROLLED`, `ACCOUNT_BANNED`) وتحديث فوري للكورسات.
- **مشغل الفيديو الذكي (`SmartVideoPlayer.tsx`):** YouTube IFrame API بدون أزرار يوتيوب الأصلية، تحكم عربي كامل (`±10ث`، سرعات `0.75x–2x`، اختصارات لوحة المفاتيح)، منع الكليك يمين وشاشة نهاية يوتيوب، وعلامة مائية متحركة برقم واسم الطالب تبقى ظاهرة حتى في Fullscreen (مع بديل iOS Safari).
- **المذكرات والفتح المشروط (`CourseViewerPage.tsx`):** روابط المذكرات الخارجية (Google Drive)، وحجب `video_id` و`pdf_url` من قاعدة البيانات للحصص المقفولة لحين اجتياز الاختبار الشرطي.

### 4. محرك الاختبارات وضغط الصور (`WebP`) وتصحيح المقالي
- **ضغط الصور تلقائياً (`imageCompression.ts`):** تحجيم لحد أقصى `1000px` وتحويل إلى `image/webp` بجودة `~0.75` (مستهدف `< 95 KB`) لصور أسئلة المعلم وأوراق حل الطلاب.
- **مشغل الاختبار (`ExamRunnerPage.tsx`):** مؤقت مرتبط بتوقيت السيرفر (`started_at + duration_minutes`) يقاوم التحديث، حفظ محلي تلقائي، وتسليم وتصحيح MCQ بالكامل على السيرفر.
- **طابور تصحيح المقالي (`TeacherAssessmentsPage.tsx` + `ImageLightbox.tsx`):** عرض الحل المكتوب والصورة المرفوعة بعارض مكبّر حتى `350%` مع التدوير `90°`، مقارنة بالإجابة النموذجية، ورصد الدرجات لإعادة حساب النتيجة آلياً.

### 5. لوحة تحكم المعلم (`/teacher`)
1. **نظرة عامة (`/teacher`):** إحصائيات حية (الطلاب، الاشتراكات، الأكواد، المقالي المعلّق).
2. **الكورسات والمحاضرات (`/teacher/courses`):** إدارة الكورسات والمحاضرات والترتيب والشروط المسبقة بدون تبعيات دائرية.
3. **الامتحانات والتصحيح (`/teacher/assessments`):** بناء الأسئلة وتصحيح المقالي.
4. **أكواد التفعيل والطباعة (`/teacher/codes`):** توليد جماعي للأكواد، تصدير CSV بترميز `UTF-8 BOM`، وطباعة A4 أحادية اللون (18 كوداً بالصفحة).
5. **الطلاب وإدارة الأجهزة (`/teacher/students`):** عرض **العدد الحي للأجهزة المسجلة / الحد المسموح** في الجدول، حذف جهاز منفرد (يطرد الجلسة فوراً إن كان نشطاً)، تعديل `max_devices_override`، منح/سحب الكورسات، والحظر، وروابط واتساب الطالب وولي الأمر.
6. **إعدادات المنصة والشُعب (`/teacher/settings`):** تعديل الاسم، الألوان، بيانات الـ Hero وواتساب، الحد الافتراضي للأجهزة، ومحرر الشُعب الديناميكي.
- *(ملاحظة تقنية: `Modal` و`ImageLightbox` يعملان عبر React `createPortal(..., document.body)` لمنع أي إزاحة علوية من هوامش الصفحات الداخلية).*

---

## قاعدة البيانات والأمان (`supabase/`)

| الملف | الوظيفة |
| :--- | :--- |
| `supabase/schema.sql` | **الملف الرئيسي الشامل (Idempotent):** كل الجداول (16 جدولاً)، الفهارس، `SECURITY DEFINER` RLS غير المتداخلة، الـ Triggers، كل الـ RPCs (الأجهزة، الأكواد + Rate Limiting، تحليلات المشاهدة، الامتحانات v2، سجل تحميلات PDF)، وإعداد Realtime الكامل |
| `supabase/seed.sql` | المنصة التجريبية الجاهزة للاختبار (`slug: 'demo'`, `theme_key: 'default'`) مع كورسات وامتحانات وأكواد |
| `supabase/seed_shazly.sql` | منصة مستر محمد الشاذلي (`slug: 'shazly'`, `theme_key: 'shazly'`, هوية `THE COMPASS IN ENGLISH` + إعدادات SEO) |

---

## هيكل مجلدات المشروع

```text
manassa-lms/
├── public/                                     # _redirects, _routes.json, _headers, favicons, OG image
├── functions/                                  # Cloudflare Pages Functions (SEO Edge, R2 Stream/Upload/Delete, Turnstile)
├── supabase/
│   ├── schema.sql                              # الهيكل الكامل الموحّد (الجداول + RLS + Realtime + كل الـ RPCs)
│   ├── seed.sql                                # منصة demo الافتراضية
│   └── seed_shazly.sql                         # منصة مستر محمد الشاذلي (THE COMPASS IN ENGLISH)
├── .env.example
├── wrangler.local.toml.example                 # قالب اختياري للتشغيل المحلي بـ Wrangler فقط
├── package.json
├── vite.config.ts                              # يدعم *.localhost تلقائياً
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── index.css
    ├── core/
    │   ├── components/                         # Modal, ImageLightbox, PrivateImage, TurnstileWidget, ToastProvider, Skeleton, CompressedImageUploader
    │   ├── hooks/                              # useColorMode.tsx, usePageSeo.ts, useRealtimeSync.ts
    │   ├── security/                           # AuthProvider.tsx, ProtectedRoute.tsx, deviceId.ts
    │   ├── storage/                            # r2Client.ts (Cloudflare R2 upload & zero-URL authenticated stream)
    │   ├── tenant/                             # TenantProvider.tsx, ThemeRegistry.tsx
    │   ├── types/database.ts
    │   └── utils/                              # egyptianAcademic.ts, imageCompression.ts, pdfCompression.ts, pdfWatermark.ts
    ├── themes/
    │   ├── registry.ts                         # سجل الثيمات المحمّلة بـ React.lazy
    │   ├── default/                            # LandingPage.tsx, ThemeShell.tsx
    │   └── shazly/                             # THE COMPASS IN ENGLISH (LandingPage, ThemeShell, shazly-skin.css, components/)
    └── modules/
        ├── auth/                               # LoginPage.tsx, RegisterPage.tsx
        ├── courses/                            # PublicCoursePreviewPage.tsx, SmartVideoPlayer.tsx, ProtectedPdfViewerModal.tsx
        ├── assessments/                        # ExamRunnerPage.tsx, SubmissionReviewModal.tsx
        ├── profile/                            # ProfilePage.tsx
        ├── student/                            # StudentLayout, StudentDashboardPage, CourseViewerPage, StudentResultsPage, RedeemCodeCard
        ├── teacher/                            # TeacherLayout, TeacherOverviewPage, TeacherCoursesPage, TeacherAssessmentsPage, TeacherAccessCodesPage, TeacherStudentsPage, TeacherSettingsPage, PdfLeakInspectorModal
        └── attendance/                         # عنصر جاهز لوحدة الحضور بالـ QR مستقبلاً
```

---

## دليل الإعداد والتشغيل على Supabase وCloudflare

1. نفّذ في **Supabase → SQL Editor** بالترتيب:
   - `supabase/schema.sql` *(ملف واحد شامل آمن لإعادة التشغيل على قاعدة جديدة أو قائمة)*
   - `supabase/seed.sql` *(لمنصة `demo`)* و/أو `supabase/seed_shazly.sql` *(لمنصة `shazly`)*
2. من **Supabase → Authentication → Providers → Email**: عطّل **Confirm email** (`OFF`).
3. انسخ `.env.example` إلى `.env` وضع `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY`.
4. للترقية إلى حساب معلم بعد التسجيل من `/register`:

```sql
UPDATE public.profiles
SET role = 'teacher'
WHERE phone = '010XXXXXXXX'
  AND tenant_id = (SELECT id FROM public.tenants WHERE slug = 'shazly');
```

5. للنشر المستقل على **Cloudflare Pages** (لمنصة الشاذلي مثلاً):
   - Build command: `npm run build` | Output directory: `dist`
   - أضف في Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, و`VITE_TENANT_SLUG=shazly`

---

## خطة الاختبار الشاملة للمنصة (End-to-End Test Checklist)

للاختبار الدقيق قبل التسليم الفعلي، يفضّل فتح متصفحين مختلفين بالتوازي (مثل **Chrome العادي للمعلم** + **نافذة Incognito أو Firefox للطالب**):

### 1. عزل المنصات والثيمات (Multi-Tenancy & Theme Isolation)
- [ ] افتح `http://shazly.localhost:5173`: تأكد من ظهور أنترو البوصلة مرة واحدة في الجلسة، الوضع الداكن افتراضياً، تتبع الإبرة للماوس، وكتالوج الكورسات.
- [ ] افتح `/login` ثم ارجع `/` — تأكد أن الأنترو لا يتكرر تلقائياً في نفس الجلسة، وجرّب التبديل للوضع الفاتح والتأكد من حفظه عند التحديث.
- [ ] افتح `http://demo.localhost:5173` وتأكد أنه يظهر بالثيم الأزرق الافتراضي بدون أي عناصر ذهبية أو تأثيرات من ثيم الشاذلي.

### 2. إدارة المعلم والوسائط (`/teacher`)
- [ ] ادخل بحساب المعلم وتأكد أن لوحة `/teacher` تفتح، وأن نوافذ التعديل (`Modal`) والصور (`ImageLightbox`) تغطي الشاشة بالكامل بدون أي شريط علوي مكشوف.
- [ ] أنشئ كورساً، وأضف **محاضرة 1** (رابط YouTube أو Bunny + رابط Google Drive + `حصة تجريبية مجانية`) ثم **محاضرة 2**.
- [ ] أنشئ **امتحاناً/واجباً** مرتبطاً بالمحاضرة 1 ويحتوي على سؤال **اختيار من متعدد** + سؤال **مقالي** (ارفع صورة مع السؤال وتأكد من ضغطها لـ WebP)، ثم اجعله **شرطاً مسبقاً** لفتح المحاضرة 2 (مثلاً `50%`).
- [ ] أنشئ باقة من 10 **أكواد تفعيل** وجرّب زر **تصدير CSV** (افتحه بـ Excel للتأكد من صحة العربية) وزر **طباعة A4**.

### 3. تسجيل الطالب، تفعيل الكود، والفيديو المحمي (`/student`)
- [ ] في المتصفح الآخر افتح `/register` وسجّل طالباً جديداً بنفس صف الكورس؛ **لاحظ في متصفح المعلم وصول إشعار وتحديث عدد الطلاب لحظياً دون عمل Refresh**.
- [ ] فعّل أحد الأكواد داخل `/student`؛ **لاحظ تحول الكود إلى "مستخدم" واشتراك الطالب في لوحة المعلم لحظياً**.
- [ ] افتح الكورس في `/student`:
  - شاهد المحاضرة 1 وتأكد من عمل Fullscreen مع استمرار تحرك العلامة المائية (الاسم + رقم الموبايل)، وعمل رابط المذكرة في تبويب جديد.
  - تأكد أن المحاضرة 2 مقفولة وتعرض سبب القفل وزر الامتحان.

### 4. الامتحان والمقالي والمزامنة اللحظية (Realtime)
- [ ] ابدأ الامتحان كطالب، أجب عن سؤال MCQ وأرفق صورة في السؤال المقالي، ثم سلّم الامتحان.
- [ ] **التحقق اللحظي عند المعلم:** دون تحديث صفحة المعلم، تأكد من ظهور إشعار وصول تسليم جديد وارتفاع شارة **"الامتحانات وتصحيح المقالي"** تلقائياً، وظهور الإجابة في تبويب التصحيح.
- [ ] اضغط على صورة حل الطالب لتجربة التكبير والتدوير، ثم ضع درجة الطالب واحفظ التصحيح.
- [ ] **التحقق اللحظي عند الطالب:** دون تحديث صفحة الطالب (إذا كان في `/student/results` أو `/student/courses/...`)، تأكد من ظهور إشعار التصحيح، تحديث الحالة إلى **"تم التصحيح"**، **وانفتاح المحاضرة 2 تلقائياً** إذا اجتاز النسبة المطلوبة.

### 5. قفل الأجهزة والجلسة الواحدة (Device Lock & Session Kick Realtime)
- [ ] مع بقاء الطالب مسجلاً في المتصفح الأول، افتح **متصفحاً ثالثاً / وضع ضيف مختلف** وحاول الدخول بنفس حساب الطالب:
  - عند حد أجهزة `1`: يجب أن يظهر خطأ **"تم الوصول للحد الأقصى للأجهزة"** باللون الواضح.
- [ ] اذهب إلى لوحة المعلم → **الطلاب وإدارة الأجهزة**، عدّل حد الأجهزة لهذا الطالب إلى **`2` جهاز**، ثم أعد الدخول من الجهاز الثاني:
  - يجب أن يدخل الجهاز الثاني بنجاح.
  - **في نفس اللحظة في الجهاز الأول:** يجب أن يُطرد المتصفح الأول تلقائياً برسالة **"تم تسجيل الدخول من جهاز آخر، تم إنهاء جلستك الحالية"**.
  - **في صفحة المعلم:** يتحدث عداد الأجهزة من `1 / 2 جهاز` إلى `2 / 2 جهاز` لحظياً ويظهر الجهازان داخل ملف الطالب.
- [ ] احذف الجهاز النشط حالياً من لوحة المعلم داخل ملف الطالب، وتأكد من تسجيل خروج الطالب فوراً من ذلك الجهاز.
