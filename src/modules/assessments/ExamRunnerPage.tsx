import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cloud,
  Eye,
  FileCheck2,
  Flag,
  Loader2,
  Send,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type {
  Assessment,
  AssessmentPassage,
  SanitizedQuestion,
} from '@/core/types/database';
import { LazyThemeShell } from '@/core/tenant/ThemeRegistry';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { Modal } from '@/core/components/Modal';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { ImageLightbox } from '@/core/components/ImageLightbox';
import { useToast } from '@/core/components/ToastProvider';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';
import { prepareExamQuestionsForStudent } from '@/modules/assessments/utils/examUtils';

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
  available_from?: string | null;
  available_until?: string | null;
  submission?: {
    id: string;
    assessment_id: string;
    status: string;
    started_at: string;
    expires_at?: string | null;
    server_now?: string;
    remaining_seconds: number | null;
    attempt_number?: number;
    draft_answers?: Record<
      string,
      {
        selected_option_id?: string | null;
        essay_text?: string | null;
        essay_image_url?: string | null;
      }
    >;
    focus_lost_count?: number;
  };
  assessment?: Assessment;
  passages?: AssessmentPassage[];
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
  const [searchParams] = useSearchParams();
  const returnCourseIdParam = searchParams.get('fromCourse');
  const { tenant } = useTenant();
  const { profile, isStaff } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [loading, setLoading] = useState(true);
  const [initError, setInitError] = useState<string | null>(null);
  const [initErrorCode, setInitErrorCode] = useState<string | null>(null);
  const [initCourseId, setInitCourseId] = useState<string | null>(null);
  const [initScheduleTime, setInitScheduleTime] = useState<string | null>(null);
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [attemptNumber, setAttemptNumber] = useState<number>(1);
  const [assessment, setAssessment] = useState<Assessment | null>(null);
  const [passages, setPassages] = useState<AssessmentPassage[]>([]);
  const [questions, setQuestions] = useState<SanitizedQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [answers, setAnswers] = useState<Record<string, DraftAnswerState>>({});
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(() => new Set());
  const [navFilter, setNavFilter] = useState<'all' | 'unanswered' | 'flagged'>('all');
  const [passageCollapsedMobile, setPassageCollapsedMobile] = useState(false);
  const [passageFontScale, setPassageFontScale] = useState<'sm' | 'base' | 'lg'>('base');
  const [cloudSavedState, setCloudSavedState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [focusLostCount, setFocusLostCount] = useState<number>(0);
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
  const focusLostRef = useRef(focusLostCount);
  focusLostRef.current = focusLostCount;
  const pendingFocusWarnRef = useRef(false);
  const draftDirtyRef = useRef(false);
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
      setInitScheduleTime(null);
      setSubmissionId(null);
      setAssessment(null);
      setPassages([]);
      setQuestions([]);
      setAnswers({});
      setFlaggedIds(new Set());
      setNavFilter('all');
      setFocusLostCount(0);
      setCloudSavedState('idle');
      setCurrentIdx(0);
      setDeadlineMs(null);
      setRemainingSeconds(null);
      setResultSummary(null);
      setAutoSubmitFailed(false);
      draftDirtyRef.current = false;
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
        setInitScheduleTime(payload.available_from || payload.available_until || null);
        setInitError(payload.message || 'غير مسموح بدخول هذا الاختبار حالياً');
        setLoading(false);
        return;
      }

      const subId = payload.submission.id;
      setSubmissionId(subId);
      setAttemptNumber(payload.submission.attempt_number || 1);
      setAssessment(payload.assessment);
      setPassages(payload.passages || []);
      setFocusLostCount(Number(payload.submission.focus_lost_count || 0));

      // Deterministic shuffle keyed by submissionId (keeps passage questions grouped together!)
      const preparedQuestions = prepareExamQuestionsForStudent(
        payload.questions || [],
        subId,
        Boolean(payload.assessment.shuffle_questions),
        Boolean(payload.assessment.shuffle_options)
      );
      setQuestions(preparedQuestions);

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

      // Restore draft answers (merges DB cloud draft + localStorage draft so no answer is ever lost!)
      const mergedDraft: Record<string, DraftAnswerState> = {};
      const serverDraft = payload.submission.draft_answers;
      if (serverDraft && typeof serverDraft === 'object') {
        Object.entries(serverDraft).forEach(([qId, entry]) => {
          if (!entry || typeof entry !== 'object') return;
          mergedDraft[qId] = {
            selected_option_id: entry.selected_option_id || null,
            essay_text: entry.essay_text || '',
            essay_image_url: entry.essay_image_url || null,
          };
        });
      }

      try {
        const cached =
          localStorage.getItem(`manassa_exam_draft_${subId}`) ||
          sessionStorage.getItem(`manassa_exam_draft_${subId}`);
        if (cached) {
          const localParsed = JSON.parse(cached) as Record<string, DraftAnswerState>;
          Object.entries(localParsed).forEach(([qId, entry]) => {
            if (!entry) return;
            mergedDraft[qId] = {
              selected_option_id:
                entry.selected_option_id ?? mergedDraft[qId]?.selected_option_id ?? null,
              essay_text: entry.essay_text || mergedDraft[qId]?.essay_text || '',
              essay_image_url:
                entry.essay_image_url ?? mergedDraft[qId]?.essay_image_url ?? null,
            };
          });
        }
      } catch {
        // Ignore parse errors
      }

      if (Object.keys(mergedDraft).length > 0) {
        setAnswers(mergedDraft);
        toast.info('تم استعادة إجاباتك المحفوظة تلقائياً — يمكنك الاستكمال من حيث توقفت');
      }

      setLoading(false);
    };

    void bootAssessment();
    return () => {
      mounted = false;
    };
  }, [assessmentId]);

  // Persist draft answers in localStorage & mark dirty for cloud auto-save
  useEffect(() => {
    if (!submissionId || resultSummary) return;
    try {
      localStorage.setItem(`manassa_exam_draft_${submissionId}`, JSON.stringify(answers));
    } catch {
      // Ignore storage quota errors
    }
    if (Object.keys(answers).length > 0) {
      draftDirtyRef.current = true;
    }
  }, [answers, submissionId, resultSummary]);

  // Debounced cloud auto-save every 10s so answers survive device switches or crashes
  const syncDraftToCloud = useCallback(
    async (explicitFocusCount?: number) => {
      if (!submissionId || resultSummary) return;
      setCloudSavedState('saving');
      const { error } = await supabase.rpc('save_assessment_draft', {
        p_submission_id: submissionId,
        p_draft_answers: answersRef.current,
        p_focus_lost_count: explicitFocusCount ?? focusLostRef.current,
      });
      if (!error) {
        draftDirtyRef.current = false;
        setCloudSavedState('saved');
      } else {
        setCloudSavedState('idle');
      }
    },
    [submissionId, resultSummary]
  );

  useEffect(() => {
    if (!submissionId || resultSummary) return;
    const timer = window.setInterval(() => {
      if (draftDirtyRef.current) {
        void syncDraftToCloud();
      }
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [submissionId, resultSummary, syncDraftToCloud]);

  // Anti-cheat Tab-Switch / Focus-Loss Detection (persists monotonically to DB)
  useEffect(() => {
    if (!submissionId || resultSummary) return;

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        const nextCount = focusLostRef.current + 1;
        focusLostRef.current = nextCount;
        setFocusLostCount(nextCount);
        pendingFocusWarnRef.current = true;
        void syncDraftToCloud(nextCount);
      } else if (document.visibilityState === 'visible' && pendingFocusWarnRef.current) {
        pendingFocusWarnRef.current = false;
        toast.info(
          `تنبيه: تم رصد مغادرتك نافذة الامتحان (${focusLostRef.current} مرة) ويظهر هذا السجل للمعلم.`
        );
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [submissionId, resultSummary, syncDraftToCloud, toast]);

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

  const isQuestionAnswered = useCallback(
    (q: SanitizedQuestion): boolean => {
      const entry = answers[q.id];
      if (!entry) return false;
      if (q.type === 'mcq' || q.type === 'true_false') return Boolean(entry.selected_option_id);
      return Boolean(entry.essay_text?.trim() || entry.essay_image_url);
    },
    [answers]
  );

  const toggleFlagQuestion = useCallback((questionId: string) => {
    setFlaggedIds((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) {
        next.delete(questionId);
      } else {
        next.add(questionId);
      }
      return next;
    });
  }, []);

  const passagesById = useMemo(() => {
    const map = new Map<string, AssessmentPassage>();
    passages.forEach((p) => map.set(p.id, p));
    return map;
  }, [passages]);

  // Keyboard shortcuts during active exam (RTL ArrowLeft=next, ArrowRight=prev, 1-6=options, F=flag)
  useEffect(() => {
    if (loading || !assessment || resultSummary || confirmOpen || questions.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;

      const currentQ = questions[currentIdx];
      if (!currentQ) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentIdx((i) => Math.min(questions.length - 1, i + 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFlagQuestion(currentQ.id);
      } else if (
        (currentQ.type === 'mcq' || currentQ.type === 'true_false') &&
        /^[1-6]$/.test(e.key)
      ) {
        const idx = Number(e.key) - 1;
        const opt = (currentQ.options || [])[idx];
        if (opt) {
          e.preventDefault();
          setAnswers((prev) => ({
            ...prev,
            [currentQ.id]: {
              selected_option_id: opt.id,
              essay_text: prev[currentQ.id]?.essay_text || '',
              essay_image_url: prev[currentQ.id]?.essay_image_url || null,
            },
          }));
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [loading, assessment, resultSummary, confirmOpen, questions, currentIdx, toggleFlagQuestion]);

  const answeredCount = useMemo(
    () => questions.filter((q) => isQuestionAnswered(q)).length,
    [questions, isQuestionAnswered]
  );

  const progressPercentage = useMemo(
    () => (questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0),
    [answeredCount, questions.length]
  );

  if (loading) {
    return <LoadingScreen message="جاري تجهيز أسئلة الاختبار..." />;
  }

  if (initError || !assessment) {
    return (
      <LazyThemeShell themeKey={tenant.theme_key}>
        <div className="max-w-lg mx-auto px-4 py-16">
          <div className="surface-card rounded-3xl p-8 sm:p-10 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              {initErrorCode === 'MAX_ATTEMPTS_REACHED'
                ? 'تم استنفاد المحاولات المتاحة'
                : initErrorCode === 'TIME_EXPIRED'
                ? 'انتهى وقت الاختبار'
                : initErrorCode === 'NOT_YET_OPEN'
                ? 'لم يحن موعد بدء الاختبار بعد'
                : initErrorCode === 'EXAM_CLOSED'
                ? 'تم إغلاق الاختبار'
                : initErrorCode === 'PREREQUISITE_LOCKED'
                ? 'الاختبار مقفل بشروط مسبقة'
                : 'لا يمكن بدء الاختبار'}
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {initError}
            </p>
            {initScheduleTime && (
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-extrabold tabular-nums">
                <CalendarClock className="w-4 h-4" />
                <span>
                  {initErrorCode === 'NOT_YET_OPEN' ? 'يفتح في: ' : 'أُغلق في: '}
                  {formatArabicDate(initScheduleTime, true)}
                </span>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {returnCourseIdParam || initCourseId ? (
                <Link
                  to={
                    isStaff
                      ? `/teacher/courses/${returnCourseIdParam || initCourseId}/preview`
                      : `/student/courses/${returnCourseIdParam || initCourseId}`
                  }
                  className="px-6 h-10 inline-flex items-center rounded-full bg-brand-primary text-white font-bold text-sm shadow-md shadow-brand-primary/20"
                >
                  العودة إلى الكورس
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate(-1)}
                  className="px-6 h-10 rounded-full bg-brand-primary text-white font-bold text-sm shadow-md shadow-brand-primary/20"
                >
                  العودة للخلف
                </button>
              )}
              <Link
                to="/student/results"
                className="px-5 h-10 inline-flex items-center rounded-full border border-zinc-200 dark:border-white/10 font-bold text-sm hover:border-brand-primary/50"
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
        <div className="max-w-xl mx-auto px-4 py-14 bg-brand-glow">
          <div className="surface-card rounded-3xl p-8 sm:p-10 text-center space-y-6">
            <div
              className={`w-16 h-16 rounded-2xl flex items-center justify-center mx-auto ring-1 ring-inset ${
                isPendingEssay
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-amber-500/20'
                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-500/20'
              }`}
            >
              {isPendingEssay ? (
                <Clock className="w-8 h-8" />
              ) : (
                <CheckCircle2 className="w-8 h-8" />
              )}
            </div>

            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
                تم تسليم {assessment.type === 'exam' ? 'الامتحان' : 'الواجب'} بنجاح!
              </h1>
              <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">{assessment.title}</p>
            </div>

            {isPendingEssay ? (
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-xs sm:text-sm font-extrabold">
                <Clock className="w-4 h-4" />
                <span>بانتظار تصحيح الأسئلة المقالية</span>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs sm:text-sm font-extrabold">
                <CheckCircle2 className="w-4 h-4" />
                <span>تم التصحيح الفوري</span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-4 rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-5 tabular-nums">
              <div>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                  {isPendingEssay ? 'درجة الاختياري حتى الآن' : 'الدرجة النهائية'}
                </p>
                <p className="text-2xl font-extrabold text-zinc-950 dark:text-zinc-50 mt-1">
                  {resultSummary.total_score} / {resultSummary.max_possible_score}
                </p>
              </div>
              <div>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">النسبة المئوية</p>
                <p className="text-2xl font-extrabold text-brand-primary mt-1">
                  {resultSummary.percentage}%
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              {resultSummary.submission_id && (
                <button
                  type="button"
                  onClick={() => setReviewSubmissionId(resultSummary.submission_id || null)}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 h-11 rounded-full border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 font-bold text-sm transition-colors"
                >
                  <Eye className="w-4 h-4 text-brand-primary" />
                  <span>مراجعة إجاباتي</span>
                </button>
              )}
              <Link
                to={
                  isStaff
                    ? `/teacher/courses/${returnCourseIdParam || assessment.course_id}/preview`
                    : `/student/courses/${returnCourseIdParam || assessment.course_id}`
                }
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white font-extrabold text-sm shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity"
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
  const activePassage = activeQuestion?.passage_id
    ? passagesById.get(activeQuestion.passage_id) || null
    : null;
  const isActiveFlagged = Boolean(activeQuestion && flaggedIds.has(activeQuestion.id));

  const visibleNavItems = questions
    .map((q, index) => ({ q, index }))
    .filter(({ q }) => {
      if (navFilter === 'unanswered') return !isQuestionAnswered(q);
      if (navFilter === 'flagged') return flaggedIds.has(q.id);
      return true;
    });

  return (
    <LazyThemeShell themeKey={tenant.theme_key}>
      <div className="max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-8">
        {/* Sticky Distraction-Free Exam Header Bar + Live Progress Track */}
        <div className="sticky top-[66px] sm:top-20 z-30 rounded-2xl bg-white/95 dark:bg-[#111114]/95 backdrop-blur-xl border border-zinc-200/80 dark:border-white/[0.08] shadow-sm overflow-hidden mb-5 sm:mb-6">
          <div className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] sm:text-xs font-bold text-brand-primary">
                  {assessment.type === 'exam' ? 'امتحان إلكتروني' : 'واجب تطبيقي'}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-[10px] sm:text-[11px] font-bold tabular-nums text-zinc-600 dark:text-zinc-300">
                  المحاولة {attemptNumber} من {assessment.max_attempts}
                </span>
                {cloudSavedState !== 'idle' && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-bold">
                    {cloudSavedState === 'saving' ? (
                      <>
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        <span>جاري الحفظ...</span>
                      </>
                    ) : (
                      <>
                        <Cloud className="w-3 h-3" />
                        <span>محفوظ تلقائياً</span>
                      </>
                    )}
                  </span>
                )}
              </div>
              <h1 className="text-sm sm:text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 mt-0.5 truncate">
                {assessment.title}
              </h1>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-2 sm:gap-3 w-full sm:w-auto">
              {remainingSeconds !== null && (
                <div
                  className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-3.5 h-9 sm:h-10 rounded-full font-mono tabular-nums text-xs sm:text-sm font-extrabold border shrink-0 ${
                    remainingSeconds <= 60
                      ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400 animate-pulse'
                      : remainingSeconds <= 180
                      ? 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                      : 'bg-zinc-100 dark:bg-white/[0.06] border-zinc-200/80 dark:border-white/10 text-zinc-800 dark:text-zinc-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                  <span>{formatCountdown(remainingSeconds)}</span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={submitting || questions.length === 0}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-4 sm:px-5 h-9 sm:h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs sm:text-sm shadow-md shadow-emerald-600/20 transition-colors disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                <span>تسليم الإجابات</span>
              </button>
            </div>
          </div>

          {/* Slim Interactive Progress Bar */}
          {questions.length > 0 && (
            <div className="h-1 w-full bg-zinc-100 dark:bg-white/[0.06]">
              <div
                className="h-full bg-brand-primary transition-all duration-300"
                style={{ width: `${progressPercentage}%` }}
              />
            </div>
          )}
        </div>

        {autoSubmitFailed && (
          <div className="mb-6 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-extrabold text-rose-700 dark:text-rose-200">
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
              className="inline-flex items-center gap-2 px-4 h-10 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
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
          <div className="surface-card rounded-2xl p-10 text-center">
            <FileCheck2 className="w-10 h-10 text-zinc-400 mx-auto mb-2" />
            <p className="font-bold text-zinc-700 dark:text-zinc-200">
              لم يضف المعلم أسئلة لهذا الاختبار بعد.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start">
            {/* Active Question Stage (+ Split-Screen Reading Comprehension Passage when linked!) */}
            <div
              className={`${
                activePassage
                  ? 'lg:col-span-9 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start'
                  : 'lg:col-span-8'
              }`}
            >
              {/* Split-Screen Reading Passage Reader */}
              {activePassage && (
                <div className="lg:col-span-6 lg:sticky lg:top-40 surface-card rounded-2xl overflow-hidden border border-brand-primary/25">
                  <div className="px-4 py-3 bg-brand-primary/[0.06] border-b border-brand-primary/15 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setPassageCollapsedMobile((prev) => !prev)}
                      className="flex items-center gap-2 text-right min-w-0 lg:pointer-events-none"
                    >
                      <BookOpenText className="w-4 h-4 text-brand-primary shrink-0" />
                      <span className="text-xs sm:text-sm font-extrabold text-brand-primary truncate">
                        {activePassage.title}
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-brand-primary lg:hidden transition-transform ${
                          passageCollapsedMobile ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {(['sm', 'base', 'lg'] as const).map((sz, i) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setPassageFontScale(sz)}
                          className={`w-6 h-6 rounded-md text-[10px] font-extrabold transition-colors ${
                            passageFontScale === sz
                              ? 'bg-brand-primary text-white'
                              : 'bg-white/70 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                          }`}
                          title="حجم خط القطعة"
                        >
                          {i === 0 ? 'A-' : i === 1 ? 'A' : 'A+'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div
                    className={`${
                      passageCollapsedMobile ? 'hidden lg:block' : 'block'
                    } p-4 sm:p-5 max-h-[55vh] lg:max-h-[65vh] overflow-y-auto space-y-3`}
                  >
                    <p
                      dir="auto"
                      className={`text-zinc-800 dark:text-zinc-100 whitespace-pre-wrap leading-loose font-medium ${
                        passageFontScale === 'sm'
                          ? 'text-xs sm:text-sm'
                          : passageFontScale === 'lg'
                          ? 'text-base sm:text-lg'
                          : 'text-sm sm:text-[15px]'
                      }`}
                    >
                      {activePassage.passage_text}
                    </p>
                    {activePassage.passage_image_url && (
                      <img
                        src={activePassage.passage_image_url}
                        alt={activePassage.title}
                        onClick={() => setZoomImage(activePassage.passage_image_url)}
                        className="max-h-52 rounded-xl border border-zinc-200 dark:border-white/10 bg-white cursor-zoom-in"
                      />
                    )}
                  </div>
                </div>
              )}

              {/* Active Question Card */}
              <div
                className={`${
                  activePassage ? 'lg:col-span-6' : ''
                } surface-card rounded-2xl p-5 sm:p-7 space-y-6`}
              >
                {activeQuestion && (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-3 py-1 rounded-full bg-brand-primary text-white text-xs font-extrabold tabular-nums">
                          السؤال {currentIdx + 1} من {questions.length}
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-xs font-bold text-zinc-600 dark:text-zinc-300">
                          {activeQuestion.type === 'mcq'
                            ? 'اختيار من متعدد'
                            : activeQuestion.type === 'true_false'
                            ? 'صح أم خطأ'
                            : 'سؤال مقالي'}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleFlagQuestion(activeQuestion.id)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-extrabold border transition-colors ${
                            isActiveFlagged
                              ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                              : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400 hover:border-amber-500/40 hover:text-amber-600'
                          }`}
                          title="تحديد السؤال للمراجعة لاحقاً (اختصار F)"
                        >
                          <Flag className={`w-3.5 h-3.5 ${isActiveFlagged ? 'fill-current' : ''}`} />
                          <span>{isActiveFlagged ? 'محدد للمراجعة' : 'مراجعة'}</span>
                        </button>

                        <span className="px-2.5 py-1 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-xs font-extrabold tabular-nums">
                          {activeQuestion.points} {activeQuestion.points === 1 ? 'درجة' : 'درجات'}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-4">
                      <p
                        dir="auto"
                        className="text-base sm:text-lg font-bold text-zinc-950 dark:text-zinc-50 leading-relaxed whitespace-pre-wrap"
                      >
                        {activeQuestion.question_text}
                      </p>

                      {activeQuestion.question_image_url && (
                        <div>
                          <img
                            src={activeQuestion.question_image_url}
                            alt="رسم توضيحي للسؤال"
                            onClick={() => setZoomImage(activeQuestion.question_image_url)}
                            className="max-h-72 rounded-xl border border-zinc-200 dark:border-white/10 bg-white cursor-zoom-in"
                          />
                          <p className="text-[11px] text-zinc-400 mt-1.5">
                            اضغط على الصورة لتكبيرها بوضوح
                          </p>
                        </div>
                      )}
                    </div>

                    {/* Interactive Answer Cards (MCQ & True/False & Essay) */}
                    {activeQuestion.type === 'true_false' ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                        {(activeQuestion.options || []).map((opt) => {
                          const selected =
                            answers[activeQuestion.id]?.selected_option_id === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setAnswers((prev) => ({
                                  ...prev,
                                  [activeQuestion.id]: {
                                    selected_option_id: opt.id,
                                    essay_text: '',
                                    essay_image_url: null,
                                  },
                                }))
                              }
                              className={`h-16 rounded-2xl border-2 px-5 transition-all flex items-center justify-center gap-2.5 text-base font-extrabold ${
                                selected
                                  ? 'border-brand-primary bg-brand-primary/[0.08] text-brand-primary ring-2 ring-brand-primary/25 shadow-sm'
                                  : 'border-zinc-200/80 dark:border-white/[0.08] hover:border-brand-primary/40 bg-zinc-50/50 dark:bg-zinc-900/40 text-zinc-800 dark:text-zinc-100'
                              }`}
                            >
                              {selected && <CheckCircle2 className="w-5 h-5" />}
                              <span>{opt.text}</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : activeQuestion.type === 'mcq' ? (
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
                                  ? 'border-brand-primary bg-brand-primary/[0.06] ring-2 ring-brand-primary/25 shadow-sm'
                                  : 'border-zinc-200/80 dark:border-white/[0.08] hover:border-brand-primary/40 bg-zinc-50/50 dark:bg-zinc-900/40'
                              }`}
                            >
                              <span
                                className={`w-8 h-8 rounded-xl text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                                  selected
                                    ? 'bg-brand-primary text-white shadow-sm'
                                    : 'bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-300'
                                }`}
                              >
                                {arabicLetters[optIndex] || optIndex + 1}
                              </span>
                              <div className="flex-1 space-y-2">
                                <span
                                  dir="auto"
                                  className="block text-sm sm:text-base font-semibold text-zinc-900 dark:text-zinc-50 leading-relaxed"
                                >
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
                                    className="max-h-36 rounded-lg border bg-white cursor-zoom-in"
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
                          <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                            اكتب خطوات الإجابة هنا:
                          </label>
                          <textarea
                            rows={5}
                            dir="auto"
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
                            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 p-3.5 text-sm font-medium text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
                          />
                        </div>

                        {tenant.features.allow_essay_image_upload && profile && (
                          <div>
                            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                              أو ارفع صورة واضحة لخطوات الحل بخط يدك (اختياري):
                            </label>
                            <CompressedImageUploader
                              tenantId={tenant.id}
                              userId={profile.id}
                              category="essays"
                              label="تصوير / إرفاق ورقة الحل (تُضغط وتُشفّر تلقائياً)"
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
                    <div className="flex items-center justify-between gap-2.5 pt-5 border-t border-zinc-100 dark:border-white/[0.06]">
                      <button
                        type="button"
                        disabled={currentIdx === 0}
                        onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                        className="inline-flex items-center justify-center gap-1.5 px-4 h-11 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold disabled:opacity-40 hover:border-brand-primary/50 transition-colors"
                      >
                        <ArrowRight className="w-4 h-4" />
                        <span>السابق</span>
                      </button>

                      {currentIdx < questions.length - 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setCurrentIdx((i) => Math.min(questions.length - 1, i + 1))
                          }
                          className="inline-flex items-center justify-center gap-1.5 px-5 h-11 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
                        >
                          <span>السؤال التالي</span>
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmOpen(true)}
                          className="inline-flex items-center justify-center gap-1.5 px-5 h-11 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-emerald-600/20 transition-colors"
                        >
                          <Send className="w-4 h-4" />
                          <span>إنهاء وتسليم</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Question Navigator Grid with Filter Pills & Flag Indicators */}
            <aside
              className={`${
                activePassage ? 'lg:col-span-3' : 'lg:col-span-4'
              } lg:sticky lg:top-40 surface-card rounded-2xl p-4 sm:p-5 space-y-4`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                  خريطة الأسئلة
                </h3>
                <span className="text-xs font-bold tabular-nums text-zinc-500 dark:text-zinc-400">
                  {answeredCount} / {questions.length}
                </span>
              </div>

              {/* Filter Pills */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-[11px] font-extrabold">
                <button
                  type="button"
                  onClick={() => setNavFilter('all')}
                  className={`py-1.5 rounded-lg transition-colors ${
                    navFilter === 'all'
                      ? 'bg-white dark:bg-zinc-800 text-brand-primary shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  الكل ({questions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setNavFilter('unanswered')}
                  className={`py-1.5 rounded-lg transition-colors ${
                    navFilter === 'unanswered'
                      ? 'bg-white dark:bg-zinc-800 text-brand-primary shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  متبقي ({questions.length - answeredCount})
                </button>
                <button
                  type="button"
                  onClick={() => setNavFilter('flagged')}
                  className={`py-1.5 rounded-lg transition-colors ${
                    navFilter === 'flagged'
                      ? 'bg-white dark:bg-zinc-800 text-amber-600 dark:text-amber-400 shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  مراجعة ({flaggedIds.size})
                </button>
              </div>

              {visibleNavItems.length === 0 ? (
                <p className="text-center text-xs text-zinc-500 py-4">
                  لا توجد أسئلة ضمن هذا الفلتر حالياً.
                </p>
              ) : (
                <div className="grid grid-cols-5 gap-2 tabular-nums">
                  {visibleNavItems.map(({ q, index }) => {
                    const answered = isQuestionAnswered(q);
                    const flagged = flaggedIds.has(q.id);
                    const isCurrent = index === currentIdx;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setCurrentIdx(index)}
                        className={`relative h-10 rounded-xl text-xs font-extrabold transition-all border ${
                          isCurrent
                            ? 'ring-2 ring-brand-primary/30 border-brand-primary bg-brand-primary text-white shadow-sm'
                            : answered
                            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50 dark:bg-zinc-900/60 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 dark:hover:border-white/20'
                        }`}
                      >
                        {index + 1}
                        {flagged && (
                          <span
                            aria-hidden="true"
                            className="absolute -top-1 -left-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white dark:ring-zinc-900"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex flex-wrap gap-3 text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-brand-primary inline-block" />
                  <span>الحالي</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                  <span>محلول</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 inline-block" />
                  <span>للمراجعة</span>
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
          <p className="text-sm text-zinc-700 dark:text-zinc-200 leading-relaxed tabular-nums">
            لقد قمت بالإجابة على <strong className="text-brand-primary">{answeredCount}</strong> من
            إجمالي <strong>{questions.length}</strong> سؤال.
          </p>

          {flaggedIds.size > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2 tabular-nums">
              <Flag className="w-4 h-4 shrink-0" />
              <span>لديك ({flaggedIds.size}) سؤال محدد للمراجعة لاحقاً.</span>
            </div>
          )}

          {answeredCount < questions.length && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3.5 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-start gap-2 tabular-nums">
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
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
            >
              مراجعة الأسئلة
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void executeSubmit(false)}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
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
