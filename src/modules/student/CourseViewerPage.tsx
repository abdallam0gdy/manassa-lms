import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileCheck2,
  FileText,
  KeyRound,
  Lock,
  PlayCircle,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type {
  Assessment,
  AssessmentSubmission,
  Course,
  CurriculumLesson,
} from '@/core/types/database';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { Modal } from '@/core/components/Modal';
import { useToast } from '@/core/components/ToastProvider';
import { SmartVideoPlayer } from '@/modules/courses/components/SmartVideoPlayer';
import { RedeemCodeCard } from '@/modules/student/components/RedeemCodeCard';

function isSafeExternalUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

export const CourseViewerPage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const { tenant } = useTenant();
  const { profile, isStaff } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [redeemModalOpen, setRedeemModalOpen] = useState(false);
  const [checkingUnlock, setCheckingUnlock] = useState(false);
  const recordedViewsRef = useRef<Set<string>>(new Set());
  const prevUnlockStateRef = useRef<{ lessonId: string; unlocked: boolean } | null>(null);

  const { data: course, isLoading: courseLoading } = useQuery<Course | null>({
    queryKey: ['course-detail', courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('courses')
        .select('*')
        .eq('id', courseId!)
        .maybeSingle();
      if (error || !data) return null;
      return data as Course;
    },
  });

  const { data: isEnrolled = false } = useQuery<boolean>({
    queryKey: ['student-enrollments', profile?.id, courseId],
    enabled: Boolean(profile?.id && courseId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      if (isStaff) return true;
      const { data } = await supabase
        .from('enrollments')
        .select('id')
        .eq('user_id', profile!.id)
        .eq('course_id', courseId!)
        .maybeSingle();
      return Boolean(data);
    },
  });

  const {
    data: lessons = [],
    isLoading: curriculumLoading,
    refetch: refetchCurriculum,
  } = useQuery<CurriculumLesson[]>({
    queryKey: ['course-curriculum', courseId, profile?.id, isEnrolled],
    enabled: Boolean(courseId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_course_curriculum', {
        p_course_id: courseId!,
      });
      if (error || !data) return [];
      return data as CurriculumLesson[];
    },
  });

  const { data: assessments = [] } = useQuery<Assessment[]>({
    queryKey: ['course-assessments', courseId, isEnrolled],
    enabled: Boolean(courseId && (isEnrolled || isStaff)),
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessments')
        .select('*')
        .eq('course_id', courseId!)
        .order('order_index', { ascending: true });
      if (error || !data) return [];
      return data as Assessment[];
    },
  });

  const { data: mySubmissions = [], refetch: refetchSubmissions } = useQuery<
    AssessmentSubmission[]
  >({
    queryKey: ['student-submissions', profile?.id, courseId],
    enabled: Boolean(profile?.id && (isEnrolled || isStaff)),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_submissions')
        .select('*')
        .eq('user_id', profile!.id)
        .order('started_at', { ascending: false });
      if (error || !data) return [];
      return data as AssessmentSubmission[];
    },
  });

  // Auto-select first unlocked lesson (or first lesson if all locked)
  useEffect(() => {
    if (lessons.length === 0) return;
    if (selectedLessonId && lessons.some((l) => l.id === selectedLessonId)) return;
    const firstUnlocked = lessons.find((l) => l.is_unlocked);
    setSelectedLessonId(firstUnlocked ? firstUnlocked.id : lessons[0].id);
  }, [lessons, selectedLessonId]);

  const activeLesson = useMemo(
    () => lessons.find((l) => l.id === selectedLessonId) || null,
    [lessons, selectedLessonId]
  );

  // Track best graded percentage + latest submission per assessment
  const submissionStatsByAssessment = useMemo(() => {
    const map = new Map<
      string,
      {
        latest: AssessmentSubmission;
        bestGradedPercentage: number | null;
        hasPendingReview: boolean;
        hasInProgress: boolean;
        attemptsCount: number;
      }
    >();

    mySubmissions.forEach((sub) => {
      const existing = map.get(sub.assessment_id);
      const isGraded = sub.status === 'graded';
      const isPending = sub.status === 'pending_review';
      const isInProgress = sub.status === 'in_progress';

      if (!existing) {
        map.set(sub.assessment_id, {
          latest: sub,
          bestGradedPercentage: isGraded ? Number(sub.percentage) : null,
          hasPendingReview: isPending,
          hasInProgress: isInProgress,
          attemptsCount: 1,
        });
      } else {
        existing.attemptsCount += 1;
        if (isPending) existing.hasPendingReview = true;
        if (isInProgress) existing.hasInProgress = true;
        if (isGraded) {
          existing.bestGradedPercentage =
            existing.bestGradedPercentage === null
              ? Number(sub.percentage)
              : Math.max(existing.bestGradedPercentage, Number(sub.percentage));
        }
      }
    });

    return map;
  }, [mySubmissions]);

  const activePrereqStats = activeLesson?.prerequisite_assessment_id
    ? submissionStatsByAssessment.get(activeLesson.prerequisite_assessment_id)
    : undefined;

  // Auto-poll every 15s ONLY while student views a lesson waiting on teacher essay grading
  const isWaitingForEssayGrade = Boolean(
    activeLesson &&
      !activeLesson.is_unlocked &&
      isEnrolled &&
      activeLesson.prerequisite_assessment_id &&
      activeLesson.min_pass_percentage > 0 &&
      activePrereqStats?.hasPendingReview
  );

  useEffect(() => {
    if (!isWaitingForEssayGrade) return;
    const interval = window.setInterval(() => {
      void Promise.all([refetchCurriculum(), refetchSubmissions()]);
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [isWaitingForEssayGrade, refetchCurriculum, refetchSubmissions]);

  // Notify student immediately when a previously locked lesson unlocks live (e.g. after essay grading!)
  useEffect(() => {
    if (!activeLesson) return;
    const prev = prevUnlockStateRef.current;
    if (prev && prev.lessonId === activeLesson.id && !prev.unlocked && activeLesson.is_unlocked) {
      toast.success('تم فتح المحاضرة بنجاح! يمكنك المشاهدة الآن.');
    }
    prevUnlockStateRef.current = {
      lessonId: activeLesson.id,
      unlocked: activeLesson.is_unlocked,
    };
  }, [activeLesson, toast]);

  // Group lessons by section_title for clean syllabus navigation
  const groupedSections = useMemo(() => {
    const groups: { title: string; items: CurriculumLesson[] }[] = [];
    lessons.forEach((lesson) => {
      const sectionName = lesson.section_title?.trim() || 'محاضرات الكورس';
      const existing = groups.find((g) => g.title === sectionName);
      if (existing) {
        existing.items.push(lesson);
      } else {
        groups.push({ title: sectionName, items: [lesson] });
      }
    });
    return groups;
  }, [lessons]);

  const assessmentsByLesson = useMemo(() => {
    const map = new Map<string, Assessment[]>();
    assessments.forEach((a) => {
      const key = a.lesson_id || '__course__';
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    });
    return map;
  }, [assessments]);

  // Passive view recording in `lesson_views` (MVP schema ready for future view-limiting)
  const recordPassiveLessonView = useCallback(async () => {
    if (!profile || !activeLesson || !activeLesson.is_unlocked) return;
    if (recordedViewsRef.current.has(activeLesson.id)) return;
    recordedViewsRef.current.add(activeLesson.id);

    await supabase.from('lesson_views').insert({
      tenant_id: tenant.id,
      user_id: profile.id,
      lesson_id: activeLesson.id,
    });
  }, [profile, activeLesson, tenant.id]);

  const handleManualUnlockRefresh = async () => {
    setCheckingUnlock(true);
    try {
      await Promise.all([refetchCurriculum(), refetchSubmissions()]);
    } finally {
      setCheckingUnlock(false);
    }
  };

  if (courseLoading || curriculumLoading) {
    return <LoadingScreen fullScreen={false} message="جاري تحميل محتوى الكورس..." />;
  }

  if (!course) {
    return (
      <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-4">
        <p className="text-lg font-extrabold text-slate-800 dark:text-slate-100">
          الكورس المطلوب غير موجود أو غير متاح حالياً
        </p>
        <Link
          to="/student"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-primary text-white text-sm font-bold"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى كورساتي</span>
        </Link>
      </div>
    );
  }

  const watermarkLabel = profile
    ? `${profile.phone} • ${profile.full_name}`
    : tenant.brand_name;

  const activeLessonAssessments = activeLesson
    ? assessmentsByLesson.get(activeLesson.id) || []
    : [];
  const generalCourseAssessments = assessmentsByLesson.get('__course__') || [];

  const activePrereqAssessment = activeLesson?.prerequisite_assessment_id
    ? assessments.find((a) => a.id === activeLesson.prerequisite_assessment_id)
    : undefined;

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Course Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Link
            to="/student"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-brand-primary mb-1"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة إلى كورساتي</span>
          </Link>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            {course.title}
          </h1>
        </div>

        {!isEnrolled && !isStaff && (
          <button
            type="button"
            onClick={() => setRedeemModalOpen(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md hover:opacity-95 transition-opacity"
          >
            <KeyRound className="w-4 h-4" />
            <span>تفعيل الكورس بكود الاشتراك</span>
          </button>
        )}
      </div>

      {/* Responsive Course Viewer Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Player & Lesson Details Column */}
        <div className="lg:col-span-8 space-y-5">
          {!activeLesson ? (
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center">
              <p className="font-bold text-slate-600 dark:text-slate-300">
                لم يتم إضافة محاضرات لهذا الكورس بعد.
              </p>
            </div>
          ) : activeLesson.is_unlocked && activeLesson.video_id ? (
            <>
              {/* Protected Video Player */}
              <SmartVideoPlayer
                videoProvider={activeLesson.video_provider}
                videoId={activeLesson.video_id}
                watermarkText={watermarkLabel}
                onFirstPlay={recordPassiveLessonView}
              />

              {/* Lesson Info & External PDF Bar */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div>
                    {activeLesson.section_title && (
                      <span className="text-xs font-bold text-brand-primary">
                        {activeLesson.section_title}
                      </span>
                    )}
                    <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-white mt-0.5">
                      {activeLesson.title}
                    </h2>
                  </div>

                  {isSafeExternalUrl(activeLesson.pdf_url) && (
                    <a
                      href={activeLesson.pdf_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="فتح أو تحميل المذكرة في نافذة جديدة"
                      className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white border border-brand-primary/25 font-extrabold text-xs sm:text-sm transition-colors shrink-0"
                    >
                      <FileText className="w-4 h-4" />
                      <span>تحميل / فتح المذكرة</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>

                {activeLesson.description && (
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap pt-3 border-t border-slate-100 dark:border-slate-800">
                    {activeLesson.description}
                  </p>
                )}

                {/* Linked Assessments for Active Lesson */}
                {activeLessonAssessments.length > 0 && (
                  <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                    <h3 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                      التكليفات والاختبارات المرتبطة بهذه المحاضرة:
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeLessonAssessments.map((exam) => {
                        const stats = submissionStatsByAssessment.get(exam.id);
                        return (
                          <div
                            key={exam.id}
                            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/50 p-3.5 flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <span className="text-[11px] font-bold text-brand-primary">
                                {exam.type === 'exam' ? 'امتحان' : 'واجب'}
                                {exam.duration_minutes ? ` • ${exam.duration_minutes} د` : ''}
                              </span>
                              <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                                {exam.title}
                              </p>
                              {stats && stats.latest.status !== 'in_progress' && (
                                <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                                  {stats.bestGradedPercentage !== null
                                    ? `أعلى درجة: ${stats.bestGradedPercentage}%`
                                    : `آخر محاولة: ${stats.latest.percentage}%`}{' '}
                                  (
                                  {stats.hasPendingReview
                                    ? 'بانتظار تصحيح المقالي'
                                    : 'تم التصحيح'}
                                  )
                                </p>
                              )}
                            </div>
                            <Link
                              to={`/student/assessments/${exam.id}`}
                              className="px-3.5 py-2 rounded-xl bg-brand-primary text-white text-xs font-extrabold shrink-0 hover:opacity-95"
                            >
                              {stats?.hasInProgress
                                ? 'استكمال'
                                : stats
                                ? 'إعادة / عرض'
                                : 'ابدأ الآن'}
                            </Link>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            /* Locked Lesson State (Enforced both in UI & PostgreSQL RLS!) */
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-7 sm:p-12 text-center shadow-sm space-y-5">
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-xs font-extrabold">
                <Lock className="w-3.5 h-3.5" />
                <span>محاضرة مغلقة</span>
              </div>

              <div className="w-16 h-16 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                <Lock className="w-8 h-8" />
              </div>

              <div className="space-y-2 max-w-lg mx-auto">
                <h2 className="text-xl font-black text-slate-900 dark:text-white">
                  {activeLesson.title}
                </h2>
                <p className="text-sm font-semibold text-amber-700 dark:text-amber-300 leading-relaxed">
                  {activeLesson.lock_reason || 'هذه المحاضرة مغلقة حالياً'}
                </p>
              </div>

              {!isEnrolled && !isStaff ? (
                <button
                  type="button"
                  onClick={() => setRedeemModalOpen(true)}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-md hover:opacity-95 transition-opacity"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>تفعيل الاشتراك في الكورس لفتح المحاضرة</span>
                </button>
              ) : activeLesson.prerequisite_assessment_id ? (
                <div className="space-y-4 max-w-md mx-auto">
                  {/* Structured Prerequisite Requirements Card */}
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4 text-right space-y-2 text-xs sm:text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 font-bold">
                        {activePrereqAssessment?.type === 'homework'
                          ? 'الواجب المطلوب:'
                          : 'الاختبار المطلوب:'}
                      </span>
                      <span className="font-extrabold text-slate-900 dark:text-white">
                        {activeLesson.prerequisite_assessment_title || 'الاختبار السابق'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400 font-bold">
                        شرط الفتح:
                      </span>
                      <span className="font-extrabold text-brand-primary">
                        {activeLesson.min_pass_percentage > 0
                          ? `تحقيق نسبة ${activeLesson.min_pass_percentage}% على الأقل`
                          : 'إتمام وتسليم الاختبار'}
                      </span>
                    </div>

                    {activePrereqStats && activePrereqStats.bestGradedPercentage !== null && (
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700">
                        <span className="text-slate-500 dark:text-slate-400 font-bold">
                          أعلى نسبة حققتها حتى الآن:
                        </span>
                        <span className="font-black text-rose-600 dark:text-rose-400">
                          {activePrereqStats.bestGradedPercentage}%
                        </span>
                      </div>
                    )}
                  </div>

                  {isWaitingForEssayGrade && (
                    <div className="rounded-xl bg-sky-50 dark:bg-sky-950/50 border border-sky-200 dark:border-sky-800 p-3.5 text-xs font-bold text-sky-900 dark:text-sky-200 space-y-2">
                      <div className="flex items-center justify-center gap-2">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>
                          لقد سلمت الاختبار وبانتظار تصحيح المعلم للأسئلة المقالية — ستُفتح
                          المحاضرة تلقائياً فور اعتماد النتيجة بنسبة {activeLesson.min_pass_percentage}
                          % أو أعلى.
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={checkingUnlock}
                        onClick={() => void handleManualUnlockRefresh()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-sky-300 dark:border-sky-700 text-sky-700 dark:text-sky-300 text-xs font-extrabold hover:opacity-90"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${checkingUnlock ? 'animate-spin' : ''}`}
                        />
                        <span>تحديث حالة القفل الآن</span>
                      </button>
                    </div>
                  )}

                  <div>
                    <Link
                      to={`/student/assessments/${activeLesson.prerequisite_assessment_id}`}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-brand-primary text-white font-extrabold text-sm shadow-md hover:opacity-95 transition-opacity"
                    >
                      <FileCheck2 className="w-4 h-4" />
                      <span>
                        {activePrereqStats?.hasInProgress
                          ? 'استكمال الاختبار الآن'
                          : activePrereqStats
                          ? 'الذهاب لإعادة الاختبار المطلوب'
                          : `الذهاب لأداء: ${
                              activeLesson.prerequisite_assessment_title || 'الاختبار المطلوب'
                            }`}
                      </span>
                    </Link>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        {/* Curriculum & Assessments Sidebar */}
        <aside className="lg:col-span-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              منهج ومحتوى الكورس
            </h3>
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              {lessons.length} محاضرة
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[75vh] overflow-y-auto">
            {groupedSections.map((group) => (
              <div key={group.title} className="p-3 space-y-1.5">
                <p className="px-2 py-1 text-xs font-extrabold text-slate-500 dark:text-slate-400">
                  {group.title}
                </p>

                {group.items.map((lesson, idx) => {
                  const isSelected = lesson.id === activeLesson?.id;
                  const linkedExams = assessmentsByLesson.get(lesson.id) || [];

                  return (
                    <div key={lesson.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setSelectedLessonId(lesson.id)}
                        className={`w-full text-right rounded-xl p-3 transition-all flex items-start gap-3 ${
                          isSelected
                            ? 'bg-brand-primary/10 border border-brand-primary/30 text-brand-primary'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 border border-transparent'
                        }`}
                      >
                        <span className="mt-0.5 shrink-0">
                          {lesson.is_unlocked ? (
                            <PlayCircle
                              className={`w-5 h-5 ${
                                isSelected ? 'text-brand-primary' : 'text-emerald-600'
                              }`}
                            />
                          ) : (
                            <Lock className="w-4 h-4 text-amber-500 mt-0.5" />
                          )}
                        </span>

                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white leading-snug">
                              {idx + 1}. {lesson.title}
                            </span>
                            {lesson.is_free_preview && (
                              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>مجانية</span>
                              </span>
                            )}
                            {!lesson.is_unlocked && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold">
                                <span>مغلقة</span>
                              </span>
                            )}
                          </div>

                          {!lesson.is_unlocked && lesson.prerequisite_assessment_title && (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-1">
                              تتطلب: {lesson.prerequisite_assessment_title}
                              {lesson.min_pass_percentage > 0
                                ? ` (${lesson.min_pass_percentage}% فأكثر)`
                                : ' (تسليم فقط)'}
                            </p>
                          )}
                        </div>
                      </button>

                      {/* Nested Lesson Exams/Homework in Sidebar */}
                      {linkedExams.map((exam) => {
                        const stats = submissionStatsByAssessment.get(exam.id);
                        return (
                          <Link
                            key={exam.id}
                            to={`/student/assessments/${exam.id}`}
                            className="mr-6 flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800/50 hover:bg-brand-primary/10 border border-slate-200/70 dark:border-slate-800 text-xs transition-colors"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileCheck2 className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                              <span className="font-bold truncate">{exam.title}</span>
                            </div>
                            {stats && stats.bestGradedPercentage !== null ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>{stats.bestGradedPercentage}%</span>
                              </span>
                            ) : stats?.hasPendingReview ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-600 dark:text-amber-400 shrink-0">
                                <Clock className="w-3 h-3" />
                                <span>بانتظار التصحيح</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-brand-primary shrink-0">
                                {exam.type === 'exam' ? 'امتحان' : 'واجب'}
                              </span>
                            )}
                          </Link>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            ))}

            {/* Course-Level General Exams / Homework */}
            {generalCourseAssessments.length > 0 && (
              <div className="p-3 space-y-1.5">
                <p className="px-2 py-1 text-xs font-extrabold text-slate-500 dark:text-slate-400">
                  امتحانات شاملة على الكورس
                </p>
                {generalCourseAssessments.map((exam) => {
                  const stats = submissionStatsByAssessment.get(exam.id);
                  return (
                    <Link
                      key={exam.id}
                      to={`/student/assessments/${exam.id}`}
                      className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 bg-slate-50 dark:bg-slate-800/50 hover:bg-brand-primary/10 border border-slate-200/70 dark:border-slate-800 text-xs transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <FileCheck2 className="w-4 h-4 text-brand-primary shrink-0" />
                        <span className="font-bold truncate">{exam.title}</span>
                      </div>
                      {stats && stats.bestGradedPercentage !== null ? (
                        <span className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                          {stats.bestGradedPercentage}%
                        </span>
                      ) : stats?.hasPendingReview ? (
                        <span className="text-[11px] font-extrabold text-amber-600 dark:text-amber-400">
                          بانتظار التصحيح
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-brand-primary">ابدأ</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>

      <Modal
        open={redeemModalOpen}
        onClose={() => setRedeemModalOpen(false)}
        title="تفعيل الاشتراك في الكورس"
        maxWidthClass="max-w-md"
      >
        <RedeemCodeCard
          compact
          onRedeemed={(redeemedCourseId) => {
            setRedeemModalOpen(false);
            if (redeemedCourseId && redeemedCourseId !== courseId) {
              navigate(`/student/courses/${redeemedCourseId}`);
            } else {
              void Promise.all([
                queryClient.invalidateQueries({ queryKey: ['student-enrollments'] }),
                refetchCurriculum(),
                refetchSubmissions(),
              ]);
            }
          }}
        />
      </Modal>
    </div>
  );
};
