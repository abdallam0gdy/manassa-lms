import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Calendar,
  Check,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  Phone,
  Save,
  Settings,
  ShieldCheck,
  Smartphone,
  User,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type { EducationType, GradeLevel, StudyMode, UserDevice } from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatArabicDate,
  getGradeLabel,
  getTenantGradeOptions,
  getTrackLabel,
  gradeSupportsTracks,
  isValidEgyptianPhone,
  isValidThreePartName,
  normalizeEgyptianPhone,
  STUDY_MODE_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { useToast } from '@/core/components/ToastProvider';

function getRoleArabicLabel(role: string): string {
  if (role === 'teacher') return 'معلم / مدير المنصة';
  if (role === 'assistant') return 'مساعد معلم';
  if (role === 'super_admin') return 'مشرف عام';
  return 'طالب';
}

export const ProfilePage: React.FC = () => {
  const { tenant } = useTenant();
  const { profile, isStudent, isStaff, refreshProfile } = useAuth();
  const toast = useToast();

  const [fullName, setFullName] = useState(profile?.full_name || '');
  const [parentPhone, setParentPhone] = useState(profile?.parent_phone || '');
  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(profile?.grade_level || '3sec');
  const [educationType, setEducationType] = useState<EducationType>(
    profile?.education_type || 'arabic'
  );
  const [studyMode, setStudyMode] = useState<StudyMode>(profile?.study_mode || 'online');
  const [academicTrack, setAcademicTrack] = useState(profile?.academic_track || '');

  const [savingProfile, setSavingProfile] = useState(false);
  const [copiedPhone, setCopiedPhone] = useState(false);

  // Change password state
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name || '');
    setParentPhone(profile.parent_phone || '');
    setGradeLevel(profile.grade_level || '3sec');
    setEducationType(profile.education_type || 'arabic');
    setStudyMode(profile.study_mode || 'online');
    setAcademicTrack(profile.academic_track || '');
  }, [profile]);

  const availableTracks = useMemo(() => {
    if (gradeLevel === '1sec') return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(gradeLevel)
    );
  }, [tenant.settings.academic_tracks, gradeLevel]);

  const { data: myDevices = [], isLoading: devicesLoading } = useQuery<UserDevice[]>({
    queryKey: ['my-registered-devices', profile?.id],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_devices')
        .select('*')
        .eq('user_id', profile!.id)
        .eq('tenant_id', tenant.id)
        .order('last_active_at', { ascending: false });
      if (error || !data) return [];
      return data as UserDevice[];
    },
  });

  if (!profile) return null;

  const initials = profile.full_name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('');

  const effectiveMaxDevices =
    profile.max_devices_override ?? tenant.settings.default_max_devices ?? 1;
  const effectiveMaxAttempts =
    profile.max_attempts_override ?? tenant.settings.default_max_exam_attempts ?? 1;

  const handleCopyPhone = async () => {
    try {
      await navigator.clipboard.writeText(profile.phone);
      setCopiedPhone(true);
      toast.success('تم نسخ رقم الهاتف');
      window.setTimeout(() => setCopiedPhone(false), 1800);
    } catch {
      toast.error('تعذر النسخ');
    }
  };

  const handleGradeChange = (nextGrade: GradeLevel) => {
    setGradeLevel(nextGrade);
    if (nextGrade === '1sec') {
      setAcademicTrack('');
    } else {
      const stillValid = (tenant.settings.academic_tracks || []).some(
        (t) => t.active && t.grades.includes(nextGrade) && t.id === academicTrack
      );
      if (!stillValid) setAcademicTrack('');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = fullName.trim();
    if (isStudent && !isValidThreePartName(trimmedName)) {
      toast.error('يرجى كتابة الاسم ثلاثياً على الأقل');
      return;
    }
    if (!isStudent && trimmedName.length < 3) {
      toast.error('يرجى إدخال اسم صحيح (3 أحرف على الأقل)');
      return;
    }

    let cleanParent: string | null = null;
    if (isStudent) {
      cleanParent = normalizeEgyptianPhone(parentPhone);
      if (cleanParent && !isValidEgyptianPhone(cleanParent)) {
        toast.error('رقم موبايل ولي الأمر غير صحيح (11 رقماً يبدأ بـ 010/011/012/015)');
        return;
      }
      if (cleanParent && cleanParent === profile.phone) {
        toast.error('يجب أن يكون رقم ولي الأمر مختلفاً عن رقم الطالب');
        return;
      }
      if (gradeLevel !== '1sec' && availableTracks.length > 0 && !academicTrack) {
        toast.error('يرجى اختيار الشعبة / المسار الدراسي');
        return;
      }
    }

    setSavingProfile(true);
    try {
      const { data, error } = await supabase.rpc('update_my_profile', {
        p_full_name: trimmedName,
        p_parent_phone: isStudent ? cleanParent : null,
        p_grade_level: isStudent ? gradeLevel : null,
        p_education_type: isStudent ? educationType : null,
        p_academic_track: isStudent && gradeLevel !== '1sec' ? academicTrack || null : null,
        p_study_mode: isStudent ? studyMode : null,
      });

      if (error || !data) {
        toast.error('تعذر حفظ البيانات — تأكد من تحديث قاعدة البيانات عبر supabase/schema.sql');
        return;
      }

      const result = data as { success: boolean; message?: string };
      if (!result.success) {
        toast.error(result.message || 'تعذر تحديث الملف الشخصي');
        return;
      }

      await refreshProfile();
      toast.success(result.message || 'تم تحديث بيانات ملفك الشخصي بنجاح');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      toast.error('يجب أن تتكون كلمة المرور الجديدة من 6 أحرف أو أرقام على الأقل');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('كلمتا المرور غير متطابقتين');
      return;
    }

    setSavingPassword(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        toast.error(error.message || 'تعذر تغيير كلمة المرور');
        return;
      }
      setNewPassword('');
      setConfirmPassword('');
      toast.success('تم تغيير كلمة المرور بنجاح');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-7 max-w-5xl mx-auto">
      {/* Identity Hero Banner */}
      <div className="relative overflow-hidden surface-card rounded-3xl p-6 sm:p-8">
        <div
          className="absolute inset-0 pointer-events-none opacity-60"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 65% 85% at 15% 15%, rgb(var(--color-primary-rgb) / 0.16), transparent 70%)',
          }}
        />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-brand-primary text-white flex items-center justify-center text-2xl sm:text-3xl font-black shadow-lg shadow-brand-primary/25 shrink-0">
              {initials || <User className="w-8 h-8" />}
            </div>
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-[11px] font-extrabold">
                  {getRoleArabicLabel(profile.role)}
                </span>
                {isStudent && profile.grade_level && (
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 text-[11px] font-bold">
                    {getGradeLabel(profile.grade_level, true)}
                    {profile.academic_track
                      ? ` • ${getTrackLabel(profile.academic_track, tenant.settings.academic_tracks)}`
                      : ''}
                  </span>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight text-zinc-950 dark:text-zinc-50 truncate">
                {profile.full_name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                <button
                  type="button"
                  onClick={() => void handleCopyPhone()}
                  className="inline-flex items-center gap-1.5 font-mono font-bold hover:text-brand-primary transition-colors tabular-nums"
                  title="نسخ رقم الهاتف"
                >
                  <Phone className="w-3.5 h-3.5 text-brand-primary" />
                  <span dir="ltr">{profile.phone}</span>
                  {copiedPhone ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-60" />
                  )}
                </button>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-brand-primary" />
                  <span>انضم في {formatArabicDate(profile.created_at)}</span>
                </span>
              </div>
            </div>
          </div>

          {isStaff && (
            <Link
              to="/teacher/settings"
              className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141418] text-xs sm:text-sm font-bold hover:border-brand-primary transition-colors shrink-0"
            >
              <Settings className="w-4 h-4 text-brand-primary" />
              <span>تعديل إعدادات وهوية المنصة</span>
            </Link>
          )}
        </div>
      </div>

      {/* Main Split Grid: Editable Details + Security & Devices */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Right Primary: Personal & Academic Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 surface-card rounded-2xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex items-center gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
            <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
              <User className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                البيانات الشخصية والدراسية
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                عدّل بياناتك ليتم عرضها وتخصيص المحتوى الدراسي بدقة
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                {isStudent ? 'الاسم الكامل (ثلاثي على الأقل) *' : 'الاسم الظاهر في المنصة *'}
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  رقم الهاتف المسجل به (ثابت للدخول)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={profile.phone}
                  disabled
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-100 dark:bg-white/[0.04] text-zinc-500 dark:text-zinc-400 px-3.5 text-left text-sm font-mono font-bold cursor-not-allowed"
                />
              </div>

              {isStudent && (
                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    رقم موبايل ولي الأمر
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    placeholder="010XXXXXXXX"
                    value={parentPhone}
                    onChange={(e) => setParentPhone(e.target.value)}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                </div>
              )}
            </div>

            {isStudent && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      الصف الدراسي
                    </label>
                    <select
                      value={gradeLevel}
                      onChange={(e) => handleGradeChange(e.target.value as GradeLevel)}
                      className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                    >
                      {getTenantGradeOptions(tenant.settings.grade_levels).map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {gradeSupportsTracks(gradeLevel) && availableTracks.length > 0 && (
                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                        الشعبة / المسار الدراسي
                      </label>
                      <select
                        value={academicTrack}
                        onChange={(e) => setAcademicTrack(e.target.value)}
                        className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                      >
                        <option value="">اختر الشعبة...</option>
                        {availableTracks.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      نوع التعليم
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {EDUCATION_TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setEducationType(opt.value)}
                          className={`h-10 rounded-xl border text-xs font-extrabold transition-all ${
                            educationType === opt.value
                              ? 'bg-brand-primary/10 border-brand-primary text-brand-primary'
                              : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-brand-primary/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                      نظام الدراسة
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {STUDY_MODE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setStudyMode(opt.value)}
                          className={`h-10 rounded-xl border text-xs font-extrabold transition-all ${
                            studyMode === opt.value
                              ? 'bg-brand-primary/10 border-brand-primary text-brand-primary'
                              : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-400 hover:border-brand-primary/40'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>

          <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex justify-end">
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 disabled:opacity-60 transition-opacity"
            >
              {savingProfile ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>حفظ التعديلات</span>
            </button>
          </div>
        </form>

        {/* Secondary Column: Password Security + Limits & Devices */}
        <div className="lg:col-span-5 space-y-6">
          {/* Change Password Card */}
          <form
            onSubmit={handleChangePassword}
            className="surface-card rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-3 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
              <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5" />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                  تغيير كلمة المرور
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  اختر كلمة مرور قوية لحماية حسابك
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  كلمة المرور الجديدة
                </label>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    dir="ltr"
                    placeholder="6 أحرف أو أرقام على الأقل"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    minLength={6}
                    required
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pl-10 pr-3.5 text-left text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                    aria-label="إظهار أو إخفاء كلمة المرور"
                  >
                    {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  تأكيد كلمة المرور الجديدة
                </label>
                <input
                  type={showPass ? 'text' : 'password'}
                  dir="ltr"
                  placeholder="أعد كتابة كلمة المرور"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  minLength={6}
                  required
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingPassword}
              className="w-full h-10 rounded-xl bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-extrabold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-60 transition-opacity"
            >
              {savingPassword ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>تحديث كلمة المرور</span>
            </button>
          </form>

          {/* Student Account Limits & Registered Devices Card */}
          {isStudent && (
            <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-3 pb-3 border-b border-zinc-100 dark:border-white/[0.06]">
                <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-zinc-900 dark:text-zinc-50">
                    أجهزتي وصلاحيات الحساب
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    حالة ربط الأجهزة وحد محاولات الامتحان
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 tabular-nums">
                <div className="rounded-xl p-3 bg-zinc-50/80 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.08]">
                  <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                    <Smartphone className="w-3.5 h-3.5 text-brand-primary" />
                    <span>الأجهزة المسجلة</span>
                  </p>
                  <p className="text-base font-black text-zinc-900 dark:text-zinc-50 mt-1">
                    {myDevices.length} / {effectiveMaxDevices} جهاز
                  </p>
                </div>

                <div className="rounded-xl p-3 bg-zinc-50/80 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.08]">
                  <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                    <ClipboardCheck className="w-3.5 h-3.5 text-brand-primary" />
                    <span>محاولات الامتحان</span>
                  </p>
                  <p className="text-base font-black text-zinc-900 dark:text-zinc-50 mt-1">
                    {effectiveMaxAttempts} محاولة
                  </p>
                </div>
              </div>

              {devicesLoading ? (
                <p className="text-xs text-zinc-400">جاري تحميل الأجهزة...</p>
              ) : myDevices.length > 0 ? (
                <div className="space-y-2">
                  {myDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="rounded-xl px-3.5 py-2.5 bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/70 dark:border-white/[0.08] flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                          {dev.device_label}
                        </p>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          آخر نشاط: {formatArabicDate(dev.last_active_at, true)}
                        </p>
                      </div>
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-brand-primary/10 text-brand-primary shrink-0"
                      >
                        #{dev.device_id.slice(-4)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}

              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed flex items-start gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-brand-primary shrink-0 mt-0.5" />
                <span>
                  لتغيير جهازك أو طلب محاولة إضافية في أحد الامتحانات، يرجى التواصل مع إدارة المنصة.
                </span>
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

