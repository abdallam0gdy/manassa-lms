import React, { useEffect, useState } from 'react';
import {
  ClipboardCheck,
  GraduationCap,
  Loader2,
  Palette,
  Plus,
  Save,
  Shield,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { AcademicTrackItem, GradeLevel } from '@/core/types/database';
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

      const updatedSettings = {
        ...tenant.settings,
        default_max_devices: safeMaxDevices,
        default_max_exam_attempts: safeMaxAttempts,
        academic_tracks: cleanedTracks,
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

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رابط الشعار (Logo URL - اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://..."
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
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

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رابط صورة المعلم (Hero Photo)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://..."
              value={teacherPhotoUrl}
              onChange={(e) => setTeacherPhotoUrl(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
