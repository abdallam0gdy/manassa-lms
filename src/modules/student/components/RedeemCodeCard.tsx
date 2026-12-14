import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useToast } from '@/core/components/ToastProvider';

interface RedeemCodeCardProps {
  onRedeemed?: (courseId: string) => void;
  compact?: boolean;
}

const REDEEM_ERROR_MESSAGES: Record<string, string> = {
  UNAUTHENTICATED: 'يرجى تسجيل الدخول أولاً لتفعيل الكود',
  EMPTY_CODE: 'يرجى كتابة كود التفعيل أولاً',
  INVALID_CODE: 'كود التفعيل غير صحيح، تأكد من كتابة الحروف والأرقام كما هي مطبوعة على الكارت',
  CODE_ALREADY_USED: 'هذا الكود تم استخدامه مسبقاً ولا يمكن استخدامه مرة أخرى',
  ALREADY_ENROLLED: 'أنت مشترك بالفعل في هذا الكورس! لم يتم استهلاك الكود ويمكنك الاحتفاظ به.',
  ACCOUNT_BANNED: 'تم إيقاف حسابك حالياً، يرجى التواصل مع إدارة المنصة',
  INVALID_COURSE: 'الكورس المرتبط بهذا الكود غير متاح حالياً على هذه المنصة',
};

export const RedeemCodeCard: React.FC<RedeemCodeCardProps> = ({
  onRedeemed,
  compact = false,
}) => {
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    text: string;
  } | null>(null);

  const { tenant } = useTenant();
  const toast = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const codePlaceholder = `${tenant.slug.toUpperCase().slice(0, 6)}-XXXX-XXXX`;

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleaned = code.trim().replace(/\s+/g, '').toUpperCase();
    if (!cleaned) {
      const msg = REDEEM_ERROR_MESSAGES.EMPTY_CODE;
      setFeedback({ type: 'error', text: msg });
      toast.error(msg);
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.rpc('redeem_access_code', {
        p_code: cleaned,
      });

      if (error || !data) {
        const fallback = 'تعذر التحقق من الكود حالياً، يرجى التأكد من الاتصال والمحاولة مجدداً';
        setFeedback({ type: 'error', text: fallback });
        toast.error(fallback);
        return;
      }

      const result = data as {
        success: boolean;
        code: string;
        message?: string;
        course_id?: string;
        course_title?: string;
      };

      if (!result.success) {
        const arabicMsg =
          REDEEM_ERROR_MESSAGES[result.code] || result.message || 'كود التفعيل غير صالح';
        setFeedback({ type: 'error', text: arabicMsg });
        toast.error(arabicMsg);
        return;
      }

      setCode('');
      const successMsg = result.message || 'تم تفعيل اشتراكك في الكورس بنجاح!';
      setFeedback({ type: 'success', text: successMsg });
      toast.success(successMsg);

      // Immediately refresh enrollments, curriculum, assessments & catalog caches
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['student-enrollments'] }),
        queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
        queryClient.invalidateQueries({ queryKey: ['course-assessments'] }),
        queryClient.invalidateQueries({ queryKey: ['student-submissions'] }),
        queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
      ]);

      if (result.course_id) {
        if (onRedeemed) {
          onRedeemed(result.course_id);
        } else {
          navigate(`/student/courses/${result.course_id}`);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  if (compact) {
    return (
      <form onSubmit={handleRedeem} className="space-y-3.5">
        <div>
          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
            أدخل كود التفعيل المطبوع على الكارت:
          </label>
          <input
            type="text"
            dir="ltr"
            placeholder={codePlaceholder}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              if (feedback) setFeedback(null);
            }}
            className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-4 text-center font-mono text-base font-bold tracking-wider uppercase focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
            required
          />
        </div>

        {feedback && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-start gap-2 ${
              feedback.type === 'error'
                ? 'border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-200'
                : 'border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
            }`}
          >
            {feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="w-full h-11 inline-flex items-center justify-center gap-2 px-5 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity disabled:opacity-60"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جاري تفعيل الكود...</span>
            </>
          ) : (
            <>
              <KeyRound className="w-4 h-4" />
              <span>تفعيل الكورس الآن</span>
            </>
          )}
        </button>
      </form>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-3xl bg-[#09090b] text-white border border-zinc-800 dark:border-white/10 p-6 sm:p-8 shadow-xl space-y-4">
      <div
        className="absolute inset-0 pointer-events-none"
        style={{
          backgroundImage:
            'radial-gradient(ellipse 65% 80% at 15% 20%, rgb(var(--color-primary-rgb) / 0.28), transparent 70%)',
        }}
      />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
        <div className="lg:col-span-6 space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/[0.08] border border-white/10 text-xs font-bold text-zinc-200">
            <Sparkles className="w-3.5 h-3.5 text-brand-primary" />
            <span>شحن وتفعيل الكورسات الفوري</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
            معاك كود تفعيل من السنتر أو فوري؟
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
            اكتب الكود هنا لتفعيل اشتراكك في الكورس وفتح جميع المحاضرات والامتحانات فوراً.
          </p>
        </div>

        <form
          onSubmit={handleRedeem}
          className="lg:col-span-6 flex flex-col sm:flex-row items-stretch gap-2.5"
        >
          <div className="relative flex-1">
            <KeyRound className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              dir="ltr"
              placeholder={`مثال: ${codePlaceholder}`}
              value={code}
              onChange={(e) => {
                setCode(e.target.value.toUpperCase());
                if (feedback) setFeedback(null);
              }}
              className="w-full h-12 rounded-xl bg-white/[0.07] border border-white/15 text-white pr-10 pl-4 text-center sm:text-left font-mono text-sm sm:text-base font-extrabold tracking-wider uppercase placeholder:font-cairo placeholder:text-zinc-500 placeholder:text-xs placeholder:tracking-normal focus:outline-none focus:ring-2 focus:ring-brand-primary/50 focus:border-brand-primary transition-all"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="h-12 px-6 rounded-xl bg-brand-primary hover:opacity-95 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-brand-primary/25 transition-opacity shrink-0 disabled:opacity-60"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جاري التفعيل...</span>
              </>
            ) : (
              <span>تفعيل الكود</span>
            )}
          </button>
        </form>
      </div>

      {feedback && (
        <div
          className={`relative z-10 rounded-xl px-4 py-2.5 text-xs sm:text-sm font-bold flex items-center gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-500/15 border border-rose-500/30 text-rose-200'
              : 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
};
