import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2, Lock, LogOut, ShieldCheck } from 'lucide-react';
import { useTenant } from '@/core/tenant/TenantProvider';

interface ForcePasswordChangeGateProps {
  studentName: string;
  studentPhone: string;
  onSubmitNewPassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  onSignOut: () => Promise<void>;
}

/**
 * Non-dismissible full-screen security gate shown to students who logged in using
 * a temporary password issued by their teacher. Blocks access to courses/exams
 * until they set a private new password of their own.
 */
export const ForcePasswordChangeGate: React.FC<ForcePasswordChangeGateProps> = ({
  studentName,
  studentPhone,
  onSubmitNewPassword,
  onSignOut,
}) => {
  const { tenant } = useTenant();
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword.length < 6) {
      setError('كلمة المرور الجديدة يجب أن تتكون من 6 أحرف أو أرقام على الأقل');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('كلمتا المرور غير متطابقتين، يرجى التأكد من كتابتهما بشكل مطابق');
      return;
    }

    setSubmitting(true);
    try {
      const result = await onSubmitNewPassword(newPassword);
      if (!result.success) {
        setError(result.error || 'تعذر حفظ كلمة المرور الجديدة، يرجى المحاولة مرة أخرى');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-zinc-950/85 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="force-pwd-title"
    >
      <div className="surface-card w-full max-w-md rounded-3xl p-6 sm:p-8 space-y-6 my-auto shadow-2xl">
        <div className="text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-brand-primary/15 text-brand-primary ring-1 ring-inset ring-brand-primary/30 flex items-center justify-center mx-auto">
            <KeyRound className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-extrabold text-brand-primary">
              {tenant.brand_name}
            </p>
            <h2
              id="force-pwd-title"
              className="text-xl sm:text-2xl font-black text-zinc-950 dark:text-zinc-50 tracking-tight"
            >
              تعيين كلمة مرور جديدة
            </h2>
            <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
              أهلاً بك يا <strong className="text-zinc-900 dark:text-zinc-100">{studentName}</strong>.
              لقد سجّلت الدخول بكلمة مرور مؤقتة من المعلم. يرجى اختيار كلمة مرور جديدة خاصة بك الآن للمتابعة.
            </p>
          </div>
        </div>

        <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.04] border border-zinc-200/80 dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between text-xs">
          <span className="font-bold text-zinc-500 dark:text-zinc-400">رقم الهاتف المسجّل</span>
          <span dir="ltr" className="font-mono font-extrabold text-zinc-900 dark:text-zinc-100">
            {studentPhone}
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-3.5 py-2.5 text-xs font-bold text-rose-700 dark:text-rose-300 leading-relaxed">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="force-new-password"
              className="block text-xs font-extrabold text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              كلمة المرور الجديدة (6 أحرف أو أرقام على الأقل) *
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="force-new-password"
                type={showNew ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="اكتب كلمة مرور قوية وسهلة التذكر"
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-10 pl-10 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
                minLength={6}
              />
              <button
                type="button"
                onClick={() => setShowNew((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label={showNew ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="force-confirm-password"
              className="block text-xs font-extrabold text-zinc-700 dark:text-zinc-300 mb-1.5"
            >
              تأكيد كلمة المرور الجديدة *
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="force-confirm-password"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة المرور الجديدة"
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-10 pl-10 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
                minLength={6}
              />
              <button
                type="button"
                onClick={() => setShowConfirm((v) => !v)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                aria-label={showConfirm ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-xl bg-brand-primary text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity disabled:opacity-60"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <ShieldCheck className="w-4 h-4" />
            )}
            <span>{submitting ? 'جاري حفظ كلمة المرور...' : 'حفظ كلمة المرور والدخول للمنصة'}</span>
          </button>
        </form>

        <div className="pt-2 border-t border-zinc-100 dark:border-white/[0.06] text-center">
          <button
            type="button"
            onClick={() => void onSignOut()}
            disabled={submitting}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-500 dark:text-zinc-400 hover:text-rose-500 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </div>
    </div>
  );
};

