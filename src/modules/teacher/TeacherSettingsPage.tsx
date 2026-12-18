import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  ExternalLink,
  Globe,
  GraduationCap,
  Loader2,
  Palette,
  Plus,
  Save,
  Search,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { AcademicTrackItem, GradeLevel, TenantSeoConfig } from '@/core/types/database';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { useToast } from '@/core/components/ToastProvider';

const HEX_COLOR_REGEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

export const TeacherSettingsPage: React.FC = () => {
  const { tenant, updateTenantLocally, refreshTenant } = useTenant();
  const toast = useToast();

  const [brandName, setBrandName] = useState(tenant.brand_name);
  const [logoUrl, setLogoUrl] = useState(tenant.logo_url || '');
  const [primaryColor, setPrimaryColor] = useState(tenant.primary_color);
  const [secondaryColor, setSecondaryColor] = useState(tenant.secondary_color);
  const [defaultMaxDevices, setDefaultMaxDevices] = useState(
    tenant.settings.default_max_devices || 1
  );
  const [defaultMaxExamAttempts, setDefaultMaxExamAttempts] = useState(
    tenant.settings.default_max_exam_attempts || 1
  );

  // Hero Configuration
  const [teacherName, setTeacherName] = useState(tenant.hero_config.teacher_name || '');
  const [teacherTitle, setTeacherTitle] = useState(tenant.hero_config.teacher_title || '');
  const [teacherPhotoUrl, setTeacherPhotoUrl] = useState(
    tenant.hero_config.teacher_photo_url || ''
  );
  const [headline, setHeadline] = useState(tenant.hero_config.headline || '');
  const [bio, setBio] = useState(tenant.hero_config.bio || '');
  const [whatsappNumber, setWhatsappNumber] = useState(
    tenant.hero_config.whatsapp_number || ''
  );
  const [facebookUrl, setFacebookUrl] = useState(tenant.hero_config.facebook_url || '');
  const [youtubeUrl, setYoutubeUrl] = useState(tenant.hero_config.youtube_url || '');
  const [highlightsText, setHighlightsText] = useState(
    (tenant.hero_config.highlights || []).join('\n')
  );

  // Dynamic Academic Tracks Editor
  const [tracks, setTracks] = useState<AcademicTrackItem[]>(
    tenant.settings.academic_tracks || []
  );
  const [newTrackLabel, setNewTrackLabel] = useState('');

  // SEO & AI Discovery Configuration
  const [seoSiteUrl, setSeoSiteUrl] = useState(tenant.settings.seo?.site_url || '');
  const [seoMetaTitle, setSeoMetaTitle] = useState(tenant.settings.seo?.meta_title || '');
  const [seoMetaDescription, setSeoMetaDescription] = useState(
    tenant.settings.seo?.meta_description || ''
  );
  const [seoOgTitle, setSeoOgTitle] = useState(tenant.settings.seo?.og_title || '');
  const [seoOgDescription, setSeoOgDescription] = useState(
    tenant.settings.seo?.og_description || ''
  );
  const [seoSubjectName, setSeoSubjectName] = useState(tenant.settings.seo?.subject_name || '');
  const [seoAlternateNames, setSeoAlternateNames] = useState(
    tenant.settings.seo?.alternate_names || ''
  );
  const [seoCity, setSeoCity] = useState(tenant.settings.seo?.city || '');
  const [seoAreas, setSeoAreas] = useState(tenant.settings.seo?.areas || '');
  const [seoCenters, setSeoCenters] = useState(tenant.settings.seo?.centers || '');
  const [seoTopics, setSeoTopics] = useState(tenant.settings.seo?.topics || '');
  const [seoKeywords, setSeoKeywords] = useState(tenant.settings.seo?.keywords || '');
  const [seoOgImageUrl, setSeoOgImageUrl] = useState(tenant.settings.seo?.og_image_url || '');
  const [seoGoogleVerification, setSeoGoogleVerification] = useState(
    tenant.settings.seo?.google_site_verification || ''
  );
  const [seoClarityId, setSeoClarityId] = useState(
    tenant.settings.seo?.clarity_project_id || ''
  );

  const [saving, setSaving] = useState(false);

  // Sync local form if active tenant changes
  useEffect(() => {
    setBrandName(tenant.brand_name);
    setLogoUrl(tenant.logo_url || '');
    setPrimaryColor(tenant.primary_color);
    setSecondaryColor(tenant.secondary_color);
    setDefaultMaxDevices(tenant.settings.default_max_devices || 1);
    setDefaultMaxExamAttempts(tenant.settings.default_max_exam_attempts || 1);
    setTeacherName(tenant.hero_config.teacher_name || '');
    setTeacherTitle(tenant.hero_config.teacher_title || '');
    setTeacherPhotoUrl(tenant.hero_config.teacher_photo_url || '');
    setHeadline(tenant.hero_config.headline || '');
    setBio(tenant.hero_config.bio || '');
    setWhatsappNumber(tenant.hero_config.whatsapp_number || '');
    setFacebookUrl(tenant.hero_config.facebook_url || '');
    setYoutubeUrl(tenant.hero_config.youtube_url || '');
    setHighlightsText((tenant.hero_config.highlights || []).join('\n'));
    setTracks(tenant.settings.academic_tracks || []);
    setSeoSiteUrl(tenant.settings.seo?.site_url || '');
    setSeoMetaTitle(tenant.settings.seo?.meta_title || '');
    setSeoMetaDescription(tenant.settings.seo?.meta_description || '');
    setSeoOgTitle(tenant.settings.seo?.og_title || '');
    setSeoOgDescription(tenant.settings.seo?.og_description || '');
    setSeoSubjectName(tenant.settings.seo?.subject_name || '');
    setSeoAlternateNames(tenant.settings.seo?.alternate_names || '');
    setSeoCity(tenant.settings.seo?.city || '');
    setSeoAreas(tenant.settings.seo?.areas || '');
    setSeoCenters(tenant.settings.seo?.centers || '');
    setSeoTopics(tenant.settings.seo?.topics || '');
    setSeoKeywords(tenant.settings.seo?.keywords || '');
    setSeoOgImageUrl(tenant.settings.seo?.og_image_url || '');
    setSeoGoogleVerification(tenant.settings.seo?.google_site_verification || '');
    setSeoClarityId(tenant.settings.seo?.clarity_project_id || '');
  }, [tenant.id]);

  const handleAddTrack = () => {
    const label = newTrackLabel.trim();
    if (!label) {
      toast.error('يرجى كتابة اسم الشعبة الجديدة أولاً');
      return;
    }
    if (tracks.some((t) => t.label.trim() === label)) {
      toast.error('توجد شعبة بنفس هذا الاسم بالفعل');
      return;
    }
    const id = `track_${Date.now().toString(36)}`;
    setTracks((prev) => [
      ...prev,
      {
        id,
        label,
        grades: ['2sec', '3sec'],
        active: true,
      },
    ]);
    setNewTrackLabel('');
  };

  const toggleTrackGrade = (index: number, grade: GradeLevel) => {
    setTracks((prev) => {
      const next = [...prev];
      const item = next[index];
      const exists = item.grades.includes(grade);
      const updatedGrades = exists
        ? item.grades.filter((g) => g !== grade)
        : [...item.grades, grade];
      next[index] = { ...item, grades: updatedGrades };
      return next;
    });
  };

  const handleSaveAllSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) {
      toast.error('يرجى إدخال اسم المنصة');
      return;
    }

    if (!HEX_COLOR_REGEX.test(primaryColor.trim()) || !HEX_COLOR_REGEX.test(secondaryColor.trim())) {
      toast.error('يرجى إدخال أكواد ألوان صالحة بصيغة Hex مثل #0284c7');
      return;
    }

    const cleanedTracks: AcademicTrackItem[] = tracks.map((t) => ({
      ...t,
      label: t.label.trim(),
      grades: Array.isArray(t.grades) ? t.grades : [],
    }));

    if (cleanedTracks.some((t) => !t.label)) {
      toast.error('لا يمكن حفظ شعبة دراسية بدون اسم؛ يرجى كتابة اسم لكل شعبة أو حذفها');
      return;
    }

    if (cleanedTracks.some((t) => t.active && t.grades.length === 0)) {
      toast.error('يرجى تحديد صف دراسي واحد على الأقل (2ث أو 3ث) لكل شعبة مفعّلة');
      return;
    }

    const safeMaxDevices = Math.max(1, Math.min(10, Math.floor(Number(defaultMaxDevices || 1))));
    const safeMaxAttempts = Math.max(
      1,
      Math.min(20, Math.floor(Number(defaultMaxExamAttempts || 1)))
    );

    setSaving(true);
    try {
      const updatedHero = {
        ...tenant.hero_config,
        teacher_name: teacherName.trim(),
        teacher_title: teacherTitle.trim(),
        teacher_photo_url: teacherPhotoUrl.trim(),
        headline: headline.trim(),
        bio: bio.trim(),
        whatsapp_number: whatsappNumber.trim(),
        facebook_url: facebookUrl.trim(),
        youtube_url: youtubeUrl.trim(),
        highlights: highlightsText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      };

      // Extract raw verification token if teacher pasted the full <meta ... content="..."> tag
      const rawVerify = seoGoogleVerification.trim();
      const verifyMatch = rawVerify.match(/content=["']([^"']+)["']/i);
      const cleanVerifyToken = (verifyMatch ? verifyMatch[1] : rawVerify).trim();

      // Extract raw Clarity project ID if teacher pasted the full Microsoft Clarity <script> snippet
      const rawClarity = seoClarityId.trim();
      const clarityMatch = rawClarity.match(/["']script["']\s*,\s*["']([a-zA-Z0-9]{6,24})["']/);
      const cleanClarityId = (clarityMatch ? clarityMatch[1] : rawClarity).trim();

      const updatedSeo: TenantSeoConfig = {
        site_url: seoSiteUrl.trim().replace(/\/+$/, '') || undefined,
        meta_title: seoMetaTitle.trim() || undefined,
        meta_description: seoMetaDescription.trim() || undefined,
        og_title: seoOgTitle.trim() || undefined,
        og_description: seoOgDescription.trim() || undefined,
        subject_name: seoSubjectName.trim() || undefined,
        alternate_names: seoAlternateNames.trim() || undefined,
        city: seoCity.trim() || undefined,
        areas: seoAreas.trim() || undefined,
        centers: seoCenters.trim() || undefined,
        topics: seoTopics.trim() || undefined,
        keywords: seoKeywords.trim() || undefined,
        og_image_url: seoOgImageUrl.trim() || undefined,
        google_site_verification: cleanVerifyToken || undefined,
        clarity_project_id: cleanClarityId || undefined,
      };

      const updatedSettings = {
        ...tenant.settings,
        default_max_devices: safeMaxDevices,
        default_max_exam_attempts: safeMaxAttempts,
        academic_tracks: cleanedTracks,
        seo: updatedSeo,
      };

      const cleanPrimary = primaryColor.trim();
      const cleanSecondary = secondaryColor.trim();

      const { error } = await supabase
        .from('tenants')
        .update({
          brand_name: brandName.trim(),
          logo_url: logoUrl.trim() || null,
          primary_color: cleanPrimary,
          secondary_color: cleanSecondary,
          hero_config: updatedHero,
          settings: updatedSettings,
        })
        .eq('id', tenant.id);

      if (error) throw error;

      // Immediately update live branding CSS variables, document.title & context without unmounting UI
      updateTenantLocally({
        brand_name: brandName.trim(),
        logo_url: logoUrl.trim() || null,
        primary_color: cleanPrimary,
        secondary_color: cleanSecondary,
        hero_config: updatedHero,
        settings: updatedSettings,
      });

      setTracks(cleanedTracks);
      setDefaultMaxDevices(safeMaxDevices);
      setDefaultMaxExamAttempts(safeMaxAttempts);

      // Silent background sync with DB (never flashes full-screen loading spinner!)
      await refreshTenant(true);
      toast.success('تم حفظ إعدادات المنصة والهوية البصرية والشُعب وتحديث الواجهة فوراً!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الإعدادات');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSaveAllSettings} className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            إعدادات المنصة والهوية والشُعب الدراسية
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            خصص ألوان منصتك، بيانات الصفحة الرئيسية، حد الأجهزة، ومسارات الثانوية والبكالوريا
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/20 hover:opacity-95 disabled:opacity-60 transition-opacity"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>حفظ كافة الإعدادات</span>
        </button>
      </div>

      {/* 1. Brand Identity & Security Limit */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
            <Palette className="w-5 h-5" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            الهوية البصرية وحماية الأجهزة
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اسم المنصة / الأكاديمية *
            </label>
            <input
              type="text"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
              required
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
              شعار المنصة (رفع مباشر على R2 أو رابط URL)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://..."
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
            />
            <CompressedImageUploader
              category="branding"
              value={logoUrl || null}
              onChange={(url) => setLogoUrl(url || '')}
              label="رفع شعار المنصة (WebP عبر R2)"
              compact
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اللون الأساسي للمنصة
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={HEX_COLOR_REGEX.test(primaryColor) ? primaryColor : '#0284c7'}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-white/10 cursor-pointer bg-transparent shrink-0"
              />
              <input
                type="text"
                dir="ltr"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                className="flex-1 h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-left text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اللون الثانوي
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={HEX_COLOR_REGEX.test(secondaryColor) ? secondaryColor : '#0f172a'}
                onChange={(e) => setSecondaryColor(e.target.value)}
                className="w-11 h-11 rounded-xl border border-zinc-200 dark:border-white/10 cursor-pointer bg-transparent shrink-0"
              />
              <input
                type="text"
                dir="ltr"
                value={secondaryColor}
                onChange={(e) => setSecondaryColor(e.target.value)}
                className="flex-1 h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-left text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1">
              <Shield className="w-3.5 h-3.5 text-brand-primary" />
              <span>الحد الافتراضي للأجهزة لكل طالب</span>
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={defaultMaxDevices}
              onChange={(e) => setDefaultMaxDevices(Number(e.target.value))}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1">
              <ClipboardCheck className="w-3.5 h-3.5 text-brand-primary" />
              <span>محاولات الامتحان الافتراضية</span>
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={defaultMaxExamAttempts}
              onChange={(e) => setDefaultMaxExamAttempts(Number(e.target.value))}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        {/* Live Color Preview Bar */}
        <div className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-extrabold text-sm shadow-sm"
              style={{ backgroundColor: primaryColor }}
            >
              {brandName.trim().charAt(0) || 'م'}
            </span>
            <div>
              <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50">
                معاينة حية لهوية: {brandName || 'اسم المنصة'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                سيتم تطبيق الألوان والاسم تلقائياً على جميع صفحات المنصة فور الحفظ
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="px-3.5 py-1.5 rounded-full text-white text-xs font-extrabold shadow-sm"
              style={{ backgroundColor: primaryColor }}
            >
              زر أساسي
            </span>
            <span
              className="px-3.5 py-1.5 rounded-full text-white text-xs font-extrabold shadow-sm"
              style={{ backgroundColor: secondaryColor }}
            >
              لون ثانوي
            </span>
          </div>
        </div>
      </section>

      {/* 2. Public Landing Page Hero Section */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5" />
          </span>
          <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            محتوى الصفحة الرئيسية وبيانات التواصل
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اسم المعلم
            </label>
            <input
              type="text"
              placeholder="مثال: أ/ محمود عبد الرحمن"
              value={teacherName}
              onChange={(e) => setTeacherName(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اللقب التعريفي / المادة
            </label>
            <input
              type="text"
              placeholder="خبير الفيزياء للثانوية العامة"
              value={teacherTitle}
              onChange={(e) => setTeacherTitle(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
              صورة المعلم (Hero Photo — رفع R2 أو رابط)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://..."
              value={teacherPhotoUrl}
              onChange={(e) => setTeacherPhotoUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
            <CompressedImageUploader
              category="branding"
              value={teacherPhotoUrl || null}
              onChange={(url) => setTeacherPhotoUrl(url || '')}
              label="رفع صورة المعلم (WebP عبر R2)"
              compact
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            العنوان الترحيبي الرئيسي (Headline)
          </label>
          <input
            type="text"
            value={headline}
            onChange={(e) => setHeadline(e.target.value)}
            className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            النبذة التعريفية (Bio)
          </label>
          <textarea
            rows={2}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رقم واتساب الدعم الفني (يظهر كزر عائم)
            </label>
            <input
              type="tel"
              dir="ltr"
              placeholder="201012345678"
              value={whatsappNumber}
              onChange={(e) => setWhatsappNumber(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رابط صفحة فيسبوك
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://facebook.com/..."
              value={facebookUrl}
              onChange={(e) => setFacebookUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رابط قناة يوتيوب
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://youtube.com/..."
              value={youtubeUrl}
              onChange={(e) => setYoutubeUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            مميزات المنصة (اكتب كل ميزة في سطر مستقل)
          </label>
          <textarea
            rows={4}
            value={highlightsText}
            onChange={(e) => setHighlightsText(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>
      </section>

      {/* 3. Dynamic Academic Tracks Editor */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0 mt-0.5">
            <GraduationCap className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              محرر الشُعب والمسارات الأكاديمية الديناميكي (2ث و 3ث)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              تحكم في الشُعب التي تظهر للطلاب أثناء إنشاء الحساب وفي فلاتر الكورسات (علمي، أدبي،
              ومسارات البكالوريا المصرية) بدون تعديل أي كود.
            </p>
          </div>
        </div>

        {/* Add New Track */}
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            placeholder="اسم شعبة أو مسار جديد (مثال: الأزهر - علمي)"
            value={newTrackLabel}
            onChange={(e) => setNewTrackLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddTrack();
              }
            }}
            className="flex-1 h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
          <button
            type="button"
            onClick={handleAddTrack}
            className="inline-flex items-center justify-center gap-1.5 px-5 h-11 rounded-xl bg-brand-primary/[0.09] text-brand-primary ring-1 ring-inset ring-brand-primary/25 font-extrabold text-xs sm:text-sm hover:bg-brand-primary/[0.15] transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة الشعبة</span>
          </button>
        </div>

        {/* Tracks List */}
        <div className="space-y-2.5">
          {tracks.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 text-center py-4">
              لا توجد شُعب مضافة حالياً. أضف شعبة جديدة من الحقل بالأعلى.
            </p>
          ) : (
            tracks.map((track, idx) => (
              <div
                key={track.id}
                className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-all ${
                  track.active
                    ? 'border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/60 dark:bg-zinc-900/40'
                    : 'border-zinc-200/40 dark:border-white/[0.04] opacity-60'
                }`}
              >
                <div className="flex items-center gap-3 flex-1">
                  <input
                    type="checkbox"
                    checked={track.active}
                    onChange={(e) => {
                      const next = [...tracks];
                      next[idx] = { ...track, active: e.target.checked };
                      setTracks(next);
                    }}
                    className="w-4 h-4 rounded accent-brand-primary shrink-0 cursor-pointer"
                    title="تفعيل / تعطيل الشعبة"
                  />
                  <input
                    type="text"
                    value={track.label}
                    onChange={(e) => {
                      const next = [...tracks];
                      next[idx] = { ...track, label: e.target.value };
                      setTracks(next);
                    }}
                    className="flex-1 h-10 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-50 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                </div>

                <div className="flex items-center gap-4 self-end sm:self-center">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={track.grades.includes('2sec')}
                      onChange={() => toggleTrackGrade(idx, '2sec')}
                      className="w-4 h-4 rounded accent-brand-primary"
                    />
                    <span>2ث</span>
                  </label>

                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-700 dark:text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={track.grades.includes('3sec')}
                      onChange={() => toggleTrackGrade(idx, '3sec')}
                      className="w-4 h-4 rounded accent-brand-primary"
                    />
                    <span>3ث</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setTracks((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="حذف الشعبة"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </section>

      {/* 4. SEO & AI Search Discovery Settings (Google, Gemini, ChatGPT, WhatsApp Previews) */}
      <section className="surface-card rounded-2xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0 mt-0.5">
            <Globe className="w-5 h-5" />
          </span>
          <div>
            <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              محركات البحث والذكاء الاصطناعي (SEO & AI Discovery)
            </h2>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1">
              تحكم في كيفية ظهور منصتك في نتائج بحث جوجل، معاينات روابط واتساب وفيسبوك، وإجابات
              ChatGPT وGemini (يتم تحديث ملفات sitemap.xml وllms.txt تلقائياً).
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              الرابط الرسمي للمنصة (Site URL لـ Sitemap و Google)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://elshazly.pages.dev"
              value={seoSiteUrl}
              onChange={(e) => setSeoSiteUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left font-mono text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              عنوان الظهور في جوجل (SEO Title - اختياري)
            </label>
            <input
              type="text"
              placeholder={brandName || 'منصة مستر ... للثانوية العامة'}
              value={seoMetaTitle}
              onChange={(e) => setSeoMetaTitle(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اسم المادة الدراسية (لـ Schema & AI)
            </label>
            <input
              type="text"
              placeholder="مثال: اللغة الإنجليزية أو الفيزياء"
              value={seoSubjectName}
              onChange={(e) => setSeoSubjectName(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            الوصف التعريفي لمحركات البحث وواتساب (Meta Description)
          </label>
          <textarea
            rows={2}
            placeholder={
              bio ||
              'المنصة التعليمية الرسمية لطلاب الثانوية العامة والبكالوريا المصرية — محاضرات، مذكرات، وامتحانات إلكترونية.'
            }
            value={seoMetaDescription}
            onChange={(e) => setSeoMetaDescription(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
          <p className="text-[11px] text-zinc-400 mt-1 tabular-nums">
            الطول المثالي للوصف بين 110 و 160 حرفاً (الحالي:{' '}
            {(seoMetaDescription.trim() || bio.trim()).length} حرف)
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              عنوان كارت واتساب وفيسبوك المختصر (OG Title — يفضّل سطر واحد)
            </label>
            <input
              type="text"
              placeholder="مثال: مستر محمد الشاذلي | THE COMPASS"
              value={seoOgTitle}
              onChange={(e) => setSeoOgTitle(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              وصف كارت واتساب المختصر (OG Description — 70 إلى 90 حرفاً)
            </label>
            <input
              type="text"
              placeholder="بوصلتك للدرجة النهائية في الإنجليزية — الثانوية العامة والبكالوريا المصرية."
              value={seoOgDescription}
              onChange={(e) => setSeoOgDescription(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              الأسماء البديلة للمعلم / المنصة (للتمييز في الذكاء الاصطناعي)
            </label>
            <input
              type="text"
              placeholder="مستر محمد الشاذلي، Mohamed Elshazly، البوصلة..."
              value={seoAlternateNames}
              onChange={(e) => setSeoAlternateNames(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              المحافظة / المدينة الرئيسية
            </label>
            <input
              type="text"
              placeholder="مثال: الإسكندرية"
              value={seoCity}
              onChange={(e) => setSeoCity(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
              صورة المشاركة (OG Image لواتساب وفيسبوك)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://.../banner-1200x630.webp"
              value={seoOgImageUrl}
              onChange={(e) => setSeoOgImageUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
            <CompressedImageUploader
              category="branding"
              value={seoOgImageUrl || null}
              onChange={(url) => setSeoOgImageUrl(url || '')}
              label="رفع صورة المشاركة (WebP عبر R2)"
              compact
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              المناطق المخدومة (مفصولة بفاصلة)
            </label>
            <input
              type="text"
              placeholder="العجمي، البيطاش، الهانوفيل، الدخيلة، أبو يوسف، أونلاين لمصر كلها"
              value={seoAreas}
              onChange={(e) => setSeoAreas(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              السناتر التعليمية (اختياري)
            </label>
            <input
              type="text"
              placeholder="سنتر أطلس التعليمي (الهانوفيل)، سنتر كاسيل (الدخيلة)"
              value={seoCenters}
              onChange={(e) => setSeoCenters(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            موضوعات ومهارات المنهج (تُحقن في Schema و llms.txt لموديلات الذكاء الاصطناعي)
          </label>
          <textarea
            rows={2}
            placeholder="قواعد اللغة الإنجليزية Grammar، الكلمات Vocabulary، قطعة الفهم، الترجمة، كتابة المقال، القصة، الأزمنة، الأفعال الناقصة Modal Verbs..."
            value={seoTopics}
            onChange={(e) => setSeoTopics(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            كلمات البحث والمفاتيح المستهدفة (Keywords — من أبسط كلمة لأطول عبارة، مفصولة بفاصلة)
          </label>
          <textarea
            rows={3}
            placeholder="انجليزي، مستر محمد الشاذلي، THE COMPASS IN ENGLISH، شرح انجليزي تالتة ثانوي الإسكندرية..."
            value={seoKeywords}
            onChange={(e) => setSeoKeywords(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              كود توثيق Google Search Console (اختياري)
            </label>
            <input
              type="text"
              dir="ltr"
              placeholder="قيمة content أو وسم <meta name='google-site-verification' ...>"
              value={seoGoogleVerification}
              onChange={(e) => setSeoGoogleVerification(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left font-mono text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              معرّف Microsoft Clarity (لتحليلات الزوار وخرائط التفاعل - اختياري)
            </label>
            <input
              type="text"
              dir="ltr"
              placeholder="مثال: zuscn2ofi0 (أو الصق كود Clarity الكامل)"
              value={seoClarityId}
              onChange={(e) => setSeoClarityId(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left font-mono text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        </div>

        {/* Live Google Snippet Preview & Discovery Endpoints */}
        <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-zinc-500 dark:text-zinc-400">
            <Search className="w-3.5 h-3.5 text-brand-primary" />
            <span>معاينة نتيجة البحث في Google:</span>
          </div>
          <div className="space-y-1">
            <p dir="ltr" className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 text-right truncate">
              {tenant.custom_domain
                ? `https://${tenant.custom_domain}/`
                : seoSiteUrl.trim()
                ? `${seoSiteUrl.trim().replace(/\/+$/, '')}/`
                : `${window.location.origin}/`}
            </p>
            <p className="text-sm sm:text-base font-extrabold text-sky-700 dark:text-sky-400 leading-snug">
              {seoMetaTitle.trim() ||
                (teacherTitle.trim()
                  ? `${brandName || 'اسم المنصة'} | ${teacherTitle.trim()}`
                  : brandName || 'اسم المنصة')}
            </p>
            <p className="text-xs text-zinc-600 dark:text-zinc-300 line-clamp-2 leading-relaxed">
              {seoMetaDescription.trim() ||
                bio.trim() ||
                headline.trim() ||
                'المنصة التعليمية الرسمية لطلاب الثانوية العامة والبكالوريا المصرية.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-zinc-200/70 dark:border-white/[0.06]">
            <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
              روابط الفهرسة التلقائية:
            </span>
            {['/sitemap.xml', '/robots.txt', '/llms.txt', '/.well-known/ard.json'].map((path) => {
              const isBareLocalhost =
                window.location.hostname === 'localhost' ||
                window.location.hostname === '127.0.0.1';
              const href = isBareLocalhost
                ? `${path}?tenant=${encodeURIComponent(tenant.slug)}`
                : path;
              return (
                <a
                  key={path}
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 font-mono text-[11px] font-bold text-zinc-700 dark:text-zinc-200 transition-colors"
                >
                  <span>{path}</span>
                  <ExternalLink className="w-3 h-3 text-brand-primary" />
                </a>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom Save Button for Long Forms */}
      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 px-7 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/20 hover:opacity-95 disabled:opacity-60 transition-opacity"
        >
          {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          <span>حفظ كافة الإعدادات</span>
        </button>
      </div>
    </form>
  );
};
