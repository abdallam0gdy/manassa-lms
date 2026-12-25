import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  Loader2,
  Lock,
  LogIn,
  MessageCircle,
  Phone,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useAuth } from '@/core/security/AuthProvider';
import { useTenant } from '@/core/tenant/TenantProvider';
import { LazyThemeShell } from '@/core/tenant/ThemeRegistry';
import { isValidEgyptianPhone, normalizeEgyptianPhone } from '@/core/utils/egyptianAcademic';
import { useToast } from '@/core/components/ToastProvider';
import {
  isTurnstileEnabled,
  TurnstileWidget,
  verifyTurnstileTokenOnEdge,
} from '@/core/components/TurnstileWidget';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import { ElmourakhMonogramBadge } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';

export const LoginPage: React.FC = () => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff, signInWithPhone } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);

  if (isAuthenticated) {
    return <Navigate to={isStaff ? '/teacher' : '/student'} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setErrorCode(null);

    const normalizedPhone = normalizeEgyptianPhone(phone);
    if (!isValidEgyptianPhone(normalizedPhone)) {
      setErrorMsg('يرجى إدخال رقم موبايل مصري صحيح مكون من 11 رقماً (010 / 011 / 012 / 015)');
      return;
    }

    if (!password || password.length < 6) {
      setErrorMsg('يرجى إدخال كلمة المرور (6 أحرف أو أرقام على الأقل)');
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

      const result = await signInWithPhone(normalizedPhone, password);
      if (!result.success) {
        setErrorCode(result.code || null);
        setErrorMsg(result.error || 'تعذر تسجيل الدخول');
        if (isTurnstileEnabled) setTurnstileReset((n) => n + 1);
        return;
      }

      toast.success('تم تسجيل الدخول بنجاح! أهلاً بك');
      const stateFrom = (location.state as { from?: string } | null)?.from;
      if (result.role && ['teacher', 'assistant', 'super_admin'].includes(result.role)) {
        navigate('/teacher', { replace: true });
      } else if (stateFrom && stateFrom.startsWith('/student')) {
        navigate(stateFrom, { replace: true });
      } else {
        navigate('/student', { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappRaw = (tenant.hero_config.whatsapp_number || '').replace(/\D/g, '');
  const whatsappHelpUrl = whatsappRaw
    ? `https://wa.me/${
        whatsappRaw.startsWith('0') ? `2${whatsappRaw}` : whatsappRaw
      }?text=${encodeURIComponent(
        `مرحباً، أحتاج مساعدة في إعادة ضبط الجهاز المسجل لرقم الهاتف: ${normalizeEgyptianPhone(
          phone
        )}`
      )}`
    : null;

  const brandHighlights =
    Array.isArray(tenant.hero_config.highlights) && tenant.hero_config.highlights.length > 0
      ? tenant.hero_config.highlights.slice(0, 3)
      : [
          'محاضرات عالية الجودة محمية بعلامة مائية باسمك ورقمك',
          'امتحانات إلكترونية وتصحيح مقالي سريع بملاحظات المعلم',
          'حفظ آمن لحسابك بنظام ربط الجهاز والجلسة النشطة الواحدة',
        ];

  return (
    <LazyThemeShell themeKey={tenant.theme_key}>
      <div className="min-h-[calc(100vh-10rem)] bg-dot-grid bg-brand-glow flex items-center py-8 sm:py-12 px-4 sm:px-6 lg:px-8">
        <div className="max-w-5xl w-full mx-auto surface-card rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Desktop Brand Showcase Panel */}
          <div className="hidden lg:flex lg:col-span-5 relative flex-col justify-between bg-[#09090b] text-white p-9 overflow-hidden border-l border-white/[0.08]">
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage:
                  'radial-gradient(circle at 20% 20%, rgb(var(--color-primary-rgb) / 0.28), transparent 60%), radial-gradient(circle at 80% 85%, rgb(var(--color-primary-rgb) / 0.14), transparent 55%)',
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
                  <span>بوابة التعلم الذكية</span>
                </span>
                <h2 className="text-2xl font-extrabold tracking-tight leading-snug text-white">
                  مرحباً بعودتك، واصل تفوقك الدراسي بثقة
                </h2>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  {tenant.hero_config.teacher_title ||
                    'ادخل إلى حسابك لمتابعة المحاضرات، تحميل المذكرات، وحل الاختبارات الدورية.'}
                </p>
              </div>

              <ul className="space-y-3 pt-2">
                {brandHighlights.map((text, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-xs text-zinc-300">
                    <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{text}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative z-10 pt-6 mt-8 border-t border-white/10 flex items-center gap-2 text-[11px] text-zinc-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>حسابك محمي ومرتبط بجهازك الشخصي</span>
            </div>
          </div>

          {/* Login Form Panel */}
          <div className="lg:col-span-7 p-6 sm:p-10 bg-white dark:bg-[#111114]">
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
                    <LogIn className="w-6 h-6" />
                  </div>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
                تسجيل الدخول
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1.5">
                ادخل رقم هاتفك المسجل على {tenant.brand_name}
              </p>
            </div>

            {errorMsg && (
              <div className="mb-5 rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/40 p-4 text-rose-900 dark:text-rose-100">
                <div className="flex items-start gap-2.5">
                  <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                  <div className="text-xs sm:text-sm font-semibold leading-relaxed">
                    <p>{errorMsg}</p>
                    {errorCode === 'DEVICE_LIMIT_EXCEEDED' && whatsappHelpUrl && (
                      <a
                        href={whatsappHelpUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-2.5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition-colors"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>تواصل مع الدعم لإعادة ضبط الجهاز</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  رقم الهاتف (الموبايل)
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
                  كلمة المرور
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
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
                className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جاري التحقق وتسجيل الدخول...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" />
                    <span>دخول إلى المنصة</span>
                  </>
                )}
              </button>
            </form>

            <div className="mt-7 pt-6 border-t border-zinc-100 dark:border-white/[0.08] flex flex-col sm:flex-row items-center justify-between gap-3 text-center sm:text-right">
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                طالب جديد وليس لديك حساب؟{' '}
                <Link to="/register" className="text-brand-primary font-extrabold hover:underline">
                  إنشاء حساب طالب جديد
                </Link>
              </p>

              <div className="lg:hidden inline-flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                <span>الحساب محمي بنظام ربط الجهاز</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </LazyThemeShell>
  );
};
