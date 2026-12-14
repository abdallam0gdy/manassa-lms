import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  Loader2,
  Send,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type { Assessment, SanitizedQuestion } from '@/core/types/database';
import { LazyThemeShell } from '@/core/tenant/ThemeRegistry';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { Modal } from '@/core/components/Modal';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { ImageLightbox } from '@/core/components/ImageLightbox';
import { useToast } from '@/core/components/ToastProvider';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';

interface DraftAnswerState {
  selected_option_id: string | null;
  essay_text: string;
  essay_image_url: string | null;
}

interface StartAssessmentRpcResponse {
  success: boolean;
  code: string;
  message?: string;
  course_id?: string;
  attempts_used?: number;
  max_attempts?: number;
  submission?: {
    id: string;
    assessment_id: string;
    status: string;
    started_at: string;
    expires_at?: string | null;
    server_now?: string;
    remaining_seconds: number | null;
    attempt_number?: number;
  };
  assessment?: Assessment;
  questions?: SanitizedQuestion[];
}

interface SubmitRpcResponse {
  success: boolean;
  code: string;
  message?: string;
  submission_id?: string;
  status?: 'graded' | 'pending_review';
  auto_score?: number;
  total_score?: number;
  max_possible_score?: number;
  percentage?: number;
  has_essay?: boolean;
}

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(
      secs
    ).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const ExamRunnerPage: React.FC = () => {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [initErrorCode, setInitErrorCode] = useState<string | null>(null);
  const [initCourseId, setInitCourseId] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [attemptNumber, setAttemptNumber] = useState<number>(1);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [questions, setQuestions] = useState<SanitizedQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, DraftAnswerState>>({});
  const [deadlineMs, setDeadlineMs] = useState<number | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [autoSubmitFailed, setAutoSubmitFailed] = useState(false);
  const [resultSummary, setResultSummary] = useState<SubmitRpcResponse | null>(null);
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  const answersRef = useRef(answers);
  answersRef.current = answers;
  const autoSubmittedRef = useRef(false);
  const executeSubmitRef = useRef<(isAutoTimerSubmit?: boolean) => Promise<void>>(async () => {});

  // Start or resume assessment session (timer strictly anchored to DB started_at + duration_minutes!)
  useEffect(() => {
    if (!assessmentId) return;
    let mounted = true;

    const bootAssessment = async () => {
      setLoading(true);
      setInitError(null);
      setInitErrorCode(null);
      setInitCourseId(null);
      setSubmissionId(null);
      setAssessment(null);
      setQuestions([]);
      setAnswers({});
      setCurrentIdx(0);
      setDeadlineMs(null);
      setRemainingSeconds(null);
      setResultSummary(null);
      setAutoSubmitFailed(false);
      autoSubmittedRef.current = false;

      const { data, error } = await supabase.rpc('start_or_resume_assessment', {
        p_assessment_id: assessmentId,
      });

      if (!mounted) return;

      if (error || !data) {
        setInitError('تعذر بدء الاختبار حالياً، يرجى المحاولة مرة أخرى');
        setLoading(false);
        return;
      }

      const payload = data as StartAssessmentRpcResponse;
      if (!payload.success || !payload.submission || !payload.assessment) {
        setInitErrorCode(payload.code || null);
        setInitCourseId(payload.course_id || null);
        setInitError(payload.message || 'غير مسموح بدخول هذا الاختبار حالياً');
        setLoading(false);
        return;
      }

      const subId = payload.submission.id;
      setSubmissionId(subId);
      setAttemptNumber(payload.submission.attempt_number || 1);
      setAssessment(payload.assessment);
      setQuestions(payload.questions || []);

      // Anchor live countdown strictly to DB (started_at + duration_minutes - server_now)
      if (payload.assessment.duration_minutes !== null) {
        let initialRemaining: number;
        if (typeof payload.submission.remaining_seconds === 'number') {
          initialRemaining = Math.max(0, payload.submission.remaining_seconds);
        } else {
          const startedMs = new Date(payload.submission.started_at).getTime();
          const endMs = startedMs + payload.assessment.duration_minutes * 60_000;
          initialRemaining = Math.max(0, Math.ceil((endMs - Date.now()) / 1000));
        }
        setRemainingSeconds(initialRemaining);
        setDeadlineMs(Date.now() + initialRemaining * 1000);
      } else {
        setRemainingSeconds(null);
        setDeadlineMs(null);
      }

      // Restore draft answers from localStorage (survives page refresh & mobile tab reload)
      try {
        const cached =
          localStorage.getItem(`manassa_exam_draft_${subId}`) ||
          sessionStorage.getItem(`manassa_exam_draft_${subId}`);
        if (cached) {
          setAnswers(JSON.parse(cached) as Record<string, DraftAnswerState>);
        }
      } catch {
        // Ignore parse errors
      }

      setLoading(false);
    };

    void bootAssessment();
    return () => {
      mounted = false;
    };
  }, [assessmentId]);

  // Persist draft answers in localStorage keyed by submissionId
  useEffect(() => {
    if (!submissionId) return;
    try {
      localStorage.setItem(`manassa_exam_draft_${submissionId}`, JSON.stringify(answers));
    } catch {
      // Ignore storage quota errors
    }
  }, [answers, submissionId]);

  const executeSubmit = useCallback(
    async (isAutoTimerSubmit = false) => {
      if (!submissionId || submitting) return;
      setSubmitting(true);
      setConfirmOpen(false);
      setAutoSubmitFailed(false);

      try {
        const currentAnswers = answersRef.current;
        const formattedAnswers = questions.map((q) => {
          const entry = currentAnswers[q.id];
          return {
            question_id: q.id,
            selected_option_id: entry?.selected_option_id || null,
            essay_text: entry?.essay_text || null,
            essay_image_url: entry?.essay_image_url || null,
          };
        });

        const { data, error } = await supabase.rpc('submit_assessment', {
          p_submission_id: submissionId,
          p_answers: formattedAnswers,
        });

        if (error || !data) {
          if (isAutoTimerSubmit) {
            setAutoSubmitFailed(true);
          }
          toast.error('تعذر تسليم الإجابات، تحقق من اتصالك بالإنترنت وحاول فوراً');
          return;
        }

        const resp = data as SubmitRpcResponse;
        if (!resp.success) {
          if (resp.code === 'TIME_EXPIRED' || resp.code === 'ALREADY_SUBMITTED') {
            try {
              localStorage.removeItem(`manassa_exam_draft_${submissionId}`);
              sessionStorage.removeItem(`manassa_exam_draft_${submissionId}`);
            } catch {
              // Ignore
            }
            void queryClient.invalidateQueries({ queryKey: ['course-curriculum'] });
            void queryClient.invalidateQueries({ queryKey: ['student-submissions'] });
            void queryClient.invalidateQueries({ queryKey: ['student-submissions-history'] });
            setInitErrorCode(resp.code);
            setInitCourseId(assessment?.course_id || null);
            setInitError(resp.message || 'تم إغلاق محاولة الاختبار');
            return;
          }
          if (isAutoTimerSubmit) {
            setAutoSubmitFailed(true);
          }
          toast.error(resp.message || 'حدث خطأ أثناء تسليم الاختبار');
          return;
        }

        try {
          localStorage.removeItem(`manassa_exam_draft_${submissionId}`);
          sessionStorage.removeItem(`manassa_exam_draft_${submissionId}`);
        } catch {
          // Ignore
        }

        // Invalidate curriculum & results caches so prerequisite-gated lessons unlock immediately!
        void queryClient.invalidateQueries({ queryKey: ['course-curriculum'] });
        void queryClient.invalidateQueries({ queryKey: ['student-submissions'] });
        void queryClient.invalidateQueries({ queryKey: ['student-submissions-history'] });

        setResultSummary(resp);
        if (isAutoTimerSubmit) {
          toast.info('انتهى وقت الاختبار وتم تسليم إجاباتك تلقائياً');
        } else {
          toast.success('تم تسليم إجاباتك بنجاح!');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [submissionId, submitting, questions, assessment?.course_id, toast, queryClient]
  );

  executeSubmitRef.current = executeSubmit;

  // Drift-free Wall-Clock Countdown Timer anchored to DB deadline (survives tab switch, phone lock & refresh!)
  useEffect(() => {
    if (deadlineMs === null || resultSummary) return;

    const syncClock = () => {
      const nextRemaining = Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000));
      setRemainingSeconds(nextRemaining);
      if (nextRemaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true;
        void executeSubmitRef.current(true);
      }
    };

    syncClock();
    const timer = window.setInterval(syncClock, 250);
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        syncClock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', syncClock);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', syncClock);
    };
  }, [deadlineMs, resultSummary]);

  const isQuestionAnswered = useCallback((q: SanitizedQuestion): boolean => {
    const entry = answers[q.id];
    if (!entry) return false;
    if (q.type === 'mcq') return Boolean(entry.selected_option_id);
    return Boolean(entry.essay_text?.trim() || entry.essay_image_url);
  }, [answers]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q)).length,
    [questions, isQuestionAnswered]
  );

  if (loading) {
    return <LoadingScreen message="جاري تجهيز أسئلة الاختبار..." />;
  }

  if (initError || !assessment) {
    return (
      <LazyThemeShell themeKey={tenant.theme_key}>
        <div className="max-w-lg mx-auto px-4 py-16">
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center shadow-lg space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
              {initErrorCode === 'MAX_ATTEMPTS_REACHED'
                ? 'تم استنفاد المحاولات المتاحة'
                : initErrorCode === 'TIME_EXPIRED'
                ? 'انتهى وقت الاختبار'
                : 'لا يمكن بدء الاختبار'}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {initError}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {initCourseId ? (
                <Link
                  to={`/student/courses/${initCourseId}`}
                  className="px-5 py-2.5 rounded-xl bg-brand-primary text-white font-bold text-sm"
                >
                  العودة إلى الكورس
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  className="px-5 py-2.5 rounded-xl bg-brand-primary text-white font-bold text-sm"
                >
                  العودة للخلف
                </button>
              )}
              <Link
                to="/student/results"
                className="px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-sm"
              >
                عرض نتائجي السابقة
              </Link>
            </div>
          </div>
        </div>
      </LazyThemeShell>
    );
  }

  // Instant Score Summary View after submission
  if (resultSummary) {
    const isPendingEssay = resultSummary.status === 'pending_review';
    return (
      <LazyThemeShell themeKey={tenant.theme_key}>
        <div className="max-w-xl mx-auto px-4 py-12">
          <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center shadow-xl space-y-6">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto ${
                isPendingEssay
                  ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600'
                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600'
              }`}
            >
              {isPendingEssay ? (
                <Clock className="w-8 h-8" />
              ) : (
                <CheckCircle2 className="w-8 h-8" />
              )}
            </div>

            <div>
              <h1 className="text-2xl font-black text-slate-900 dark:text-white">
                تم تسليم {assessment.type === 'exam' ? 'الامتحان' : 'الواجب'} بنجاح!
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{assessment.title}</p>
            </div>

            {isPendingEssay ? (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-200 text-xs sm:text-sm font-extrabold">
                <Clock className="w-4 h-4" />
                <span>بانتظار تصحيح الأسئلة المقالية</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-200 text-xs sm:text-sm font-extrabold">
                <CheckCircle2 className="w-4 h-4" />
                <span>تم التصحيح الفوري</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-5">
              <div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  {isPendingEssay ? 'درجة الاختياري حتى الآن' : 'الدرجة النهائية'}
                </p>
                <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">
                  {resultSummary.total_score} / {resultSummary.max_possible_score}
                </p>
              </div>
              <div>
                <p className="text-xs font-bold text-slate-500 dark:text-slate-400">النسبة المئوية</p>
                <p className="text-2xl font-black text-brand-primary mt-1">
                  {resultSummary.percentage}%
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              {resultSummary.submission_id && (
                <button
                  type="button"
                  onClick={() => setReviewSubmissionId(resultSummary.submission_id || null)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-brand-primary font-bold text-sm"
                >
                  <Eye className="w-4 h-4 text-brand-primary" />
                  <span>مراجعة إجاباتي</span>
                </button>
              )}
              <Link
                to={`/student/courses/${assessment.course_id}`}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-md"
              >
                <span>العودة إلى محاضرات الكورس</span>
                <ArrowLeft className="w-4 h-4" />
              </Link>
            </div>
          </div>
        </div>

        <SubmissionReviewModal
          submissionId={reviewSubmissionId}
          onClose={() => setReviewSubmissionId(null)}
        />
      </LazyThemeShell>
    );
  }

  const activeQuestion = questions[currentIdx];

  return (
    <LazyThemeShell themeKey={tenant.theme_key}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Sticky Exam Header Bar */}
        <div className="sticky top-16 sm:top-20 z-30 rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-800 p-4 mb-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-brand-primary">
                {assessment.type === 'exam' ? 'امتحان إلكتروني' : 'واجب تطبيقي'}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                المحاولة {attemptNumber} من {assessment.max_attempts}
              </span>
            </div>
            <h1 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
              {assessment.title}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {remainingSeconds !== null && (
              <div
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl font-mono text-sm font-black border ${
                  remainingSeconds <= 60
                    ? 'bg-rose-100 dark:bg-rose-950/80 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 animate-pulse'
                    : remainingSeconds <= 180
                    ? 'bg-amber-100 dark:bg-amber-950/70 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
                }`}
              >
                <Clock className="w-4 h-4" />
                <span>{formatCountdown(remainingSeconds)}</span>
              </div>
            )}

            <button
              type="button"
              onClick={() => setConfirmOpen(true)}
              disabled={submitting || questions.length === 0}
              className="inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs sm:text-sm shadow-sm transition-colors disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>تسليم الإجابات</span>
            </button>
          </div>
        </div>

        {autoSubmitFailed && (
          <div className="mb-6 rounded-2xl border-2 border-rose-400 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/60 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-extrabold text-rose-800 dark:text-rose-200">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <span>
                انتهى وقت الاختبار وتعذر التسليم التلقائي بسبب الاتصال! اضغط الآن لإرسال إجاباتك
                قبل انتهاء مهلة الشبكة.
              </span>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void executeSubmit(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>إعادة محاولة التسليم الآن</span>
            </button>
          </div>
        )}

        {questions.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center">
            <FileCheck2 className="w-10 h-10 text-slate-400 mx-auto mb-2" />
            <p className="font-bold text-slate-700 dark:text-slate-200">
              لم يضف المعلم أسئلة لهذا الاختبار بعد.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Active Question Card */}
            <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-7 shadow-sm space-y-6">
              {activeQuestion && (
                <>
                  <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="px-3 py-1 rounded-lg bg-brand-primary text-white text-xs font-extrabold">
                        السؤال {currentIdx + 1} من {questions.length}
                      </span>
                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300">
                        {activeQuestion.type === 'mcq' ? 'اختيار من متعدد' : 'سؤال مقالي'}
                      </span>
                    </div>
                    <span className="text-xs font-extrabold text-brand-primary">
                      {activeQuestion.points} {activeQuestion.points === 1 ? 'درجة' : 'درجات'}
                    </span>
                  </div>

                  <div className="space-y-4">
                    <p className="text-base sm:text-lg font-bold text-slate-900 dark:text-white leading-relaxed whitespace-pre-wrap">
                      {activeQuestion.question_text}
                    </p>

                    {activeQuestion.question_image_url && (
                      <div>
                        <img
                          src={activeQuestion.question_image_url}
                          alt="رسم توضيحي للسؤال"
                          onClick={() => setZoomImage(activeQuestion.question_image_url)}
                          className="max-h-72 rounded-xl border border-slate-200 dark:border-slate-700 bg-white cursor-zoom-in"
                        />
                        <p className="text-[11px] text-slate-400 mt-1">
                          اضغط على الصورة لتكبيرها بوضوح
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Answer Input Area */}
                  {activeQuestion.type === 'mcq' ? (
                    <div className="space-y-3 pt-2">
                      {(activeQuestion.options || []).map((opt, optIndex) => {
                        const selected =
                          answers[activeQuestion.id]?.selected_option_id === opt.id;
                        const arabicLetters = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setAnswers((prev) => ({
                                ...prev,
                                [activeQuestion.id]: {
                                  selected_option_id: opt.id,
                                  essay_text: prev[activeQuestion.id]?.essay_text || '',
                                  essay_image_url:
                                    prev[activeQuestion.id]?.essay_image_url || null,
                                },
                              }))
                            }
                            className={`w-full text-right rounded-2xl border p-4 transition-all flex items-start gap-3.5 ${
                              selected
                                ? 'border-brand-primary bg-brand-primary/10 ring-2 ring-brand-primary/30'
                                : 'border-slate-200 dark:border-slate-800 hover:border-brand-primary/50 bg-slate-50/50 dark:bg-slate-800/40'
                            }`}
                          >
                            <span
                              className={`w-7 h-7 rounded-lg text-xs font-black flex items-center justify-center shrink-0 mt-0.5 ${
                                selected
                                  ? 'bg-brand-primary text-white'
                                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {arabicLetters[optIndex] || optIndex + 1}
                            </span>
                            <div className="flex-1 space-y-2">
                              <span className="block text-sm sm:text-base font-semibold text-slate-900 dark:text-white">
                                {opt.text}
                              </span>
                              {opt.image_url && (
                                <img
                                  src={opt.image_url}
                                  alt={opt.text}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setZoomImage(opt.image_url);
                                  }}
                                  className="max-h-36 rounded-lg border border-slate-200 bg-white cursor-zoom-in"
                                />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-4 pt-2">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                          اكتب خطوات الإجابة هنا:
                        </label>
                        <textarea
                          rows={5}
                          placeholder="اكتب إجابتك بالتفصيل... أو قم بتصوير ورقة الحل وإرفاقها بالأسفل"
                          value={answers[activeQuestion.id]?.essay_text || ''}
                          onChange={(e) =>
                            setAnswers((prev) => ({
                              ...prev,
                              [activeQuestion.id]: {
                                selected_option_id: null,
                                essay_text: e.target.value,
                                essay_image_url:
                                  prev[activeQuestion.id]?.essay_image_url || null,
                              },
                            }))
                          }
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-3.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-brand-primary"
                        />
                      </div>

                      {tenant.features.allow_essay_image_upload && profile && (
                        <div>
                          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                            أو ارفع صورة واضحة لخطوات الحل بخط يدك (اختياري):
                          </label>
                          <CompressedImageUploader
                            tenantId={tenant.id}
                            userId={profile.id}
                            category="essays"
                            label="تصوير / إرفاق ورقة الحل (تُضغط تلقائياً إلى WebP)"
                            value={answers[activeQuestion.id]?.essay_image_url || null}
                            onChange={(url) =>
                              setAnswers((prev) => ({
                                ...prev,
                                [activeQuestion.id]: {
                                  selected_option_id: null,
                                  essay_text: prev[activeQuestion.id]?.essay_text || '',
                                  essay_image_url: url,
                                },
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Next / Prev Navigation */}
                  <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={currentIdx === 0}
                      onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold disabled:opacity-40 hover:border-brand-primary transition-colors"
                    >
                      <ArrowRight className="w-4 h-4" />
                      <span>السؤال السابق</span>
                    </button>

                    {currentIdx < questions.length - 1 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))
                        }
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-bold hover:opacity-95 transition-opacity"
                      >
                        <span>السؤال التالي</span>
                        <ArrowLeft className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmOpen(true)}
                        className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold transition-colors"
                      >
                        <Send className="w-4 h-4" />
                        <span>إنهاء وتسليم</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Question Navigator Grid */}
            <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  خريطة الأسئلة
                </h3>
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                  تم حل {answeredCount} من {questions.length}
                </span>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-6 lg:grid-cols-5 gap-2">
                {questions.map((q, index) => {
                  const answered = isQuestionAnswered(q);
                  const isCurrent = index === currentIdx;
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => setCurrentIdx(index)}
                      className={`h-10 rounded-xl text-xs font-extrabold transition-all border ${
                        isCurrent
                          ? 'ring-2 ring-brand-primary border-brand-primary bg-brand-primary text-white'
                          : answered
                          ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {index + 1}
                    </button>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-brand-primary inline-block" />
                  <span>السؤال الحالي</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-emerald-500 inline-block" />
                  <span>تمت الإجابة</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded bg-slate-300 dark:bg-slate-700 inline-block" />
                  <span>بدون إجابة</span>
                </span>
              </div>
            </aside>
          </div>
        )}
      </div>

      {/* Confirmation Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="تأكيد تسليم الاختبار"
        maxWidthClass="max-w-md"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
            لقد قمت بالإجابة على <strong className="text-brand-primary">{answeredCount}</strong> من
            إجمالي <strong>{questions.length}</strong> سؤال.
          </p>

          {answeredCount < questions.length && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3.5 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                يوجد لديك ({questions.length - answeredCount}) سؤال بدون إجابة! هل أنت متأكد من
                رغبتك في التسليم الآن؟
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
            >
              مراجعة الأسئلة
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void executeSubmit(false)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>جاري التسليم...</span>
                </>
              ) : (
                <>
                  <Send className="w-4 h-4" />
                  <span>تأكيد التسليم النهائي</span>
                </>
              )}
            </button>
          </div>
        </div>
      </Modal>

      <ImageLightbox
        imageUrl={zoomImage}
        alt="تكبير صورة السؤال"
        onClose={() => setZoomImage(null)}
      />
    </LazyThemeShell>
  );
};

