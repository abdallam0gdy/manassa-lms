import React, { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  Phone,
  ShieldCheck,
  Sparkles,
  User,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '@/core/security/AuthProvider';
import { useTenant } from '@/core/tenant/TenantProvider';
import { LazyThemeShell } from '@/core/tenant/ThemeRegistry';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import { ElmourakhMonogramBadge } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';
import type { EducationType, GradeLevel, StudyMode } from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  getTenantGradeOptions,
  gradeSupportsTracks,
  isValidEgyptianPhone,
  isValidThreePartName,
  normalizeEgyptianPhone,
  STUDY_MODE_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { useToast } from '@/core/components/ToastProvider';
import {
  isTurnstileEnabled,
  TurnstileWidget,
  verifyTurnstileTokenOnEdge,
} from '@/core/components/TurnstileWidget';

export const RegisterPage: React.FC = () => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff, registerStudent } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const tenantGradeOptions = useMemo(
    () => getTenantGradeOptions(tenant.settings.grade_levels),
    [tenant.settings.grade_levels]
  );

  const defaultGrade: GradeLevel = useMemo(() => {
    if (tenantGradeOptions.some((g) => g.value === '3sec')) return '3sec';
    if (tenantGradeOptions.some((g) => g.value === '3prep')) return '3prep';
    return tenantGradeOptions[tenantGradeOptions.length - 1]?.value || '3sec';
  }, [tenantGradeOptions]);

  const [gradeLevel, setGradeLevel] = useState<GradeLevel>(defaultGrade);
  const [educationType, setEducationType] = useState<EducationType>('arabic');
  const [studyMode, setStudyMode] = useState<StudyMode>('online');
  const [academicTrack, setAcademicTrack] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  // Sync gradeLevel if tenant switches or options change
  useEffect(() => {
    if (!tenantGradeOptions.some((g) => g.value === gradeLevel)) {
      setGradeLevel(defaultGrade);
    }
  }, [tenantGradeOptions, gradeLevel, defaultGrade]);

  // Dynamic Academic Tracks: Shown ONLY for grades that support tracks (2sec & 3sec)
  const availableTracks = useMemo(() => {
    if (!gradeSupportsTracks(gradeLevel)) return [];
    return (tenant.settings.academic_tracks || []).filter(
      (track) =>
        track.active &&
        Array.isArray(track.grades) &&
        track.grades.includes(gradeLevel)
    );
  }, [tenant.settings.academic_tracks, gradeLevel]);

  // Keep selected track consistent if tenant tracks or grade change dynamically
  useEffect(() => {
    if (!gradeSupportsTracks(gradeLevel)) {
      if (academicTrack !== '') setAcademicTrack('');
      return;
    }
    if (academicTrack && !availableTracks.some((t) => t.id === academicTrack)) {
      setAcademicTrack('');
    }
  }, [gradeLevel, availableTracks, academicTrack]);

  if (isAuthenticated) {
    return <Navigate to={isStaff ? '/teacher' : '/student'} replace />;
  }

  const handleGradeChange = (nextGrade: GradeLevel) => {
    setGradeLevel(nextGrade);
    if (!gradeSupportsTracks(nextGrade)) {
      setAcademicTrack('');
    } else {
      const validForNext = (tenant.settings.academic_tracks || []).some(
        (t) => t.active && t.grades.includes(nextGrade) && t.id === academicTrack
      );
      if (!validForNext) {
        setAcademicTrack('');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isValidThreePartName(fullName)) {
      setErrorMsg('يرجى كتابة اسم الطالب ثلاثياً على الأقل باللغة العربية أو الإنجليزية');
      return;
    }

    const cleanPhone = normalizeEgyptianPhone(phone);
    if (!isValidEgyptianPhone(cleanPhone)) {
      setErrorMsg('رقم موبايل الطالب غير صحيح؛ يجب أن يتكون من 11 رقماً ويبدأ بـ 010 أو 011 أو 012 أو 015');
      return;
    }

    const cleanParentPhone = normalizeEgyptianPhone(parentPhone);
    if (!isValidEgyptianPhone(cleanParentPhone)) {
      setErrorMsg('رقم موبايل ولي الأمر غير صحيح؛ يجب أن يتكون من 11 رقماً مصرياً صحيحاً');
      return;
    }

    if (cleanPhone === cleanParentPhone) {
      setErrorMsg('يجب أن يكون رقم هاتف ولي الأمر مختلفاً عن رقم هاتف الطالب');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMsg('كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام');
      return;
    }

    if (gradeSupportsTracks(gradeLevel) && availableTracks.length > 0 && !academicTrack) {
      setErrorMsg('يرجى اختيار الشعبة الدراسية / المسار الأكاديمي');
      return;
    }

    setSubmitting(true);
    try {
      if (isTurnstileEnabled) {
        const turnstileCheck = await verifyTurnstileTokenOnEdge(turnstileToken);
        if (!turnstileCheck.ok) {
          setErrorMsg(turnstileCheck.error || 'فشل التحقق الأمني، يرجى إعادة المحاولة');
          setTurnstileReset((n) => n + 1);
          return;
        }
      }

      const result = await registerStudent({
        fullName,
        phone: cleanPhone,
        parentPhone: cleanParentPhone,
        password,
        gradeLevel,
        educationType,
        studyMode,
        academicTrack: gradeSupportsTracks(gradeLevel) ? academicTrack || null : null,
      });

      if (!result.success) {
        setErrorMsg(result.error || 'تعذر إنشاء الحساب');
        if (isTurnstileEnabled) setTurnstileReset((n) => n + 1);
        return;
      }

      toast.success('تم إنشاء حسابك بنجاح! مرحباً بك في المنصة');
      navigate('/student', { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  const brandPoints = [
    'تسجيل سريع برقم الهاتف دون تعقيدات البريد الإلكتروني',
    'تخصيص تلقائي للمحتوى حسب صفك الدراسي وشعبتك',
    'متابعة نتائج الامتحانات وخطوات التصحيح المقالي أولاً بأول',
  ];

  return (
    <LazyThemeShell themeKey={tenant.theme_key}>
      <div className="min-h-[calc(100vh-10rem)] bg-dot-grid bg-brand-glow py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-6xl mx-auto surface-card rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Desktop Brand Showcase Sidebar */}
          <div className="hidden lg:flex lg:col-span-4 relative flex-col justify-between bg-[#09090b] text-white p-9 overflow-hidden border-l border-white/[0.08]">
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 20% 15%, rgb(var(--color-primary-rgb) / 0.28), transparent 60%), radial-gradient(circle at 80% 85%, rgb(var(--color-primary-rgb) / 0.14), transparent 55%)',
              }}
            />

            <div className="relative z-10 space-y-6">
              <div className="flex items-center gap-3">
                {tenant.logo_url ? (
                  <img
                    src={tenant.logo_url}
                    alt={tenant.brand_name}
                    className="w-11 h-11 rounded-xl object-cover border border-white/15"
                  />
                ) : tenant.theme_key === 'shazly' ? (
                  <div className="w-14 h-14 shrink-0 flex items-center justify-center">
                    <CompassLogoSVG className="w-full h-auto" inkColor="#F5F2EB" />
                  </div>
                ) : tenant.theme_key === 'elmourakh' ? (
                  <ElmourakhMonogramBadge className="w-12 h-12 shrink-0" />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-brand-primary text-white flex items-center justify-center shadow-lg shadow-brand-primary/30">
                    <GraduationCap className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <p className="font-extrabold tracking-tight text-base text-white">
                    {tenant.brand_name}
                  </p>
                  {tenant.hero_config.teacher_name && (
                    <p className="text-xs text-zinc-400">{tenant.hero_config.teacher_name}</p>
                  )}
                </div>
              </div>

              <div className="space-y-3 pt-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/10 text-[11px] font-bold text-zinc-200">
                  <Sparkles className="w-3.5 h-3.5 text-brand-primary" />
                  <span>انضم لطلابنا الآن</span>
                </span>
                <h2 className="text-2xl font-extrabold tracking-tight leading-snug text-white">
                  أنشئ حسابك الدراسي في أقل من دقيقة
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  اكتب بياناتك بدقة ليتم توجيهك مباشرة إلى محاضرات صفك واختباراتك.
                </p>
              </div>

              <ul className="space-y-3.5 pt-2">
                {brandPoints.map((pt, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-zinc-300">
                    <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{pt}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative z-10 pt-6 mt-8 border-t border-white/10 flex items-center gap-2 text-[11px] text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>بياناتك مؤمنة ولا تُشارك خارج المنصة</span>
            </div>
          </div>

          {/* Registration Form Panel */}
          <div className="lg:col-span-8 p-6 sm:p-10 bg-white dark:bg-[#111114]">
            <div className="mb-7">
              <div className="lg:hidden mb-4">
                {tenant.theme_key === 'shazly' && !tenant.logo_url ? (
                  <div className="w-14 h-14">
                    <CompassLogoSVG className="w-full h-auto" />
                  </div>
                ) : tenant.theme_key === 'elmourakh' && !tenant.logo_url ? (
                  <ElmourakhMonogramBadge className="w-12 h-12" />
                ) : (
                  <div className="w-12 h-12 rounded-2xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center">
                    <UserPlus className="w-6 h-6" />
                  </div>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
                إنشاء حساب طالب جديد
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
                سجل بياناتك بدقة لمتابعة المحاضرات والامتحانات على {tenant.brand_name}
              </p>
            </div>

            {errorMsg && (
              <div className="mb-6 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40 p-4 flex items-start gap-2.5 text-rose-900 dark:text-rose-100">
                <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <p className="text-xs sm:text-sm font-semibold leading-relaxed">{errorMsg}</p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Full 3-Part Name */}
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  اسم الطالب رباعياً (أو ثلاثياً على الأقل) *
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder="مثال: محمد أحمد محمود علي"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                    required
                  />
                </div>
              </div>

              {/* Student & Parent Phones */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    رقم موبايل الطالب (لتسجيل الدخول) *
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="01012345678"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-4 text-right text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    رقم موبايل ولي الأمر (للمتابعة) *
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="tel"
                      dir="ltr"
                      inputMode="numeric"
                      placeholder="01123456789"
                      value={parentPhone}
                      onChange={(e) => setParentPhone(e.target.value)}
                      className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-4 text-right text-sm font-semibold tabular-nums text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                      required
                    />
                  </div>
                </div>
              </div>

              {/* Grade Selection Segmented Control */}
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                  الصف الدراسي *
                </label>
                <div
                  className={`grid gap-2 p-1.5 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-white/[0.06] ${
                    tenantGradeOptions.length > 3 ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-3'
                  }`}
                >
                  {tenantGradeOptions.map((item) => {
                    const active = gradeLevel === item.value;
                    return (
                      <button
                        key={item.value}
                        type="button"
                        onClick={() => handleGradeChange(item.value)}
                        className={`py-2.5 px-2 rounded-xl text-center transition-all ${
                          active
                            ? 'bg-white dark:bg-[#18181b] text-brand-primary font-extrabold shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                            : 'text-zinc-600 dark:text-zinc-400 font-semibold hover:text-zinc-900 dark:hover:text-zinc-200'
                        }`}
                      >
                        <span className="block text-sm sm:text-base">{item.shortLabel}</span>
                        <span className="block text-[11px] opacity-80 mt-0.5">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dynamic Academic Track (ONLY for grades that support tracks) */}
              {gradeSupportsTracks(gradeLevel) && availableTracks.length > 0 && (
                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                    الشعبة الدراسية / مسار البكالوريا *
                  </label>
                  <select
                    value={academicTrack}
                    onChange={(e) => setAcademicTrack(e.target.value)}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 px-4 text-sm font-semibold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                    required
                  >
                    <option value="">— اختر الشعبة الدراسية —</option>
                    {availableTracks.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Education Type & Study Mode Segmented Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                    نظام الدراسة *
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-white/[0.06]">
                    {EDUCATION_TYPE_OPTIONS.map((item) => {
                      const active = educationType === item.value;
                      return (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => setEducationType(item.value)}
                          className={`h-9 px-3 rounded-lg text-xs sm:text-sm transition-all ${
                            active
                              ? 'bg-white dark:bg-[#18181b] text-brand-primary font-extrabold shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                              : 'text-zinc-600 dark:text-zinc-400 font-semibold hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                    نظام الحضور *
                  </label>
                  <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-white/[0.06]">
                    {STUDY_MODE_OPTIONS.map((item) => {
                      const active = studyMode === item.value;
                      return (
                        <button
                          key={item.value}
                          type="button"
                          onClick={() => setStudyMode(item.value)}
                          className={`h-9 px-3 rounded-lg text-xs sm:text-sm transition-all ${
                            active
                              ? 'bg-white dark:bg-[#18181b] text-brand-primary font-extrabold shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                              : 'text-zinc-600 dark:text-zinc-400 font-semibold hover:text-zinc-900 dark:hover:text-zinc-200'
                          }`}
                        >
                          {item.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Password */}
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  كلمة المرور (6 أحرف أو أرقام على الأقل) *
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="اكتب كلمة مرور قوية وسهلة التذكر"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-10 text-sm font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors"
                    aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <TurnstileWidget
                onToken={setTurnstileToken}
                resetTrigger={turnstileReset}
              />

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-6 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري إنشاء حسابك وربط الجهاز...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-4 h-4" />
                    <span>إنشاء الحساب والدخول للمنصة</span>
                  </>
                )}
              </button>
            </form>

            <p className="mt-7 pt-5 border-t border-zinc-100 dark:border-white/[0.08] text-center text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              لديك حساب بالفعل؟{' '}
              <Link to="/login" className="text-brand-primary font-extrabold hover:underline">
                تسجيل الدخول
              </Link>
            </p>
          </div>
        </div>
      </div>
    </LazyThemeShell>
  );
};
