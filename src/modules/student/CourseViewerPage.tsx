import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  KeyRound,
  ListVideo,
  Lock,
  Maximize2,
  MessageCircle,
  Minimize2,
  Play,
  PlayCircle,
  RefreshCw,
  Search,
  ShieldCheck,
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
import { CourseViewerSkeleton } from '@/core/components/Skeleton';
import { Modal } from '@/core/components/Modal';
import { useToast } from '@/core/components/ToastProvider';
import {
  formatVideoTime,
  SmartVideoPlayer,
  type VideoProgressHeartbeatPayload,
} from '@/modules/courses/components/SmartVideoPlayer';
import { ProtectedPdfViewerModal } from '@/modules/courses/components/ProtectedPdfViewerModal';
import { RedeemCodeCard } from '@/modules/student/components/RedeemCodeCard';
import { isPrivateR2Key } from '@/core/storage/r2Client';
import { normalizeEgyptianPhone } from '@/core/utils/egyptianAcademic';

function isSafeExternalUrl(url: string | null | undefined): url is string {
  return Boolean(url && /^https?:\/\//i.test(url.trim()));
}

function hasAccessiblePdf(lesson: CurriculumLesson | null | undefined): boolean {
  if (!lesson?.pdf_url) return false;
  return isSafeExternalUrl(lesson.pdf_url) || isPrivateR2Key(lesson.pdf_url);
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
  const [pdfViewerLesson, setPdfViewerLesson] = useState<CurriculumLesson | null>(null);
  const [theaterMode, setTheaterMode] = useState(false);
  const [mobileTab, setMobileTab] = useState<'curriculum' | 'details'>('curriculum');
  const [curriculumSearch, setCurriculumSearch] = useState('');
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [liveProgressByLesson, setLiveProgressByLesson] = useState<
    Record<
      string,
      {
        watch_percentage: number;
        views_consumed: number;
        last_position_seconds: number;
        duration_seconds: number;
        limit_reached: boolean;
      }
    >
  >({});
  // Keeps active session video alive until student switches lessons if they just consumed their final view mid-watch
  const [activePlaybackSession, setActivePlaybackSession] = useState<{
    lessonId: string;
    videoProvider: CurriculumLesson['video_provider'];
    videoId: string;
  } | null>(null);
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

  const activeLessonIndex = useMemo(
    () => lessons.findIndex((l) => l.id === selectedLessonId),
    [lessons, selectedLessonId]
  );

  const activeLesson = activeLessonIndex >= 0 ? lessons[activeLessonIndex] : null;
  const prevLesson = activeLessonIndex > 0 ? lessons[activeLessonIndex - 1] : null;
  const nextLesson =
    activeLessonIndex >= 0 && activeLessonIndex < lessons.length - 1
      ? lessons[activeLessonIndex + 1]
      : null;

  // Remember unlocked video for current active lesson session so finishing the final view doesn't cut off mid-lecture
  useEffect(() => {
    if (activeLesson && activeLesson.is_unlocked && activeLesson.video_id) {
      setActivePlaybackSession((prev) => {
        if (prev?.lessonId === activeLesson.id && prev.videoId === activeLesson.video_id) {
          return prev;
        }
        return {
          lessonId: activeLesson.id,
          videoProvider: activeLesson.video_provider,
          videoId: activeLesson.video_id!,
        };
      });
    } else if (!activeLesson || activePlaybackSession?.lessonId !== activeLesson.id) {
      setActivePlaybackSession(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLesson?.id, activeLesson?.is_unlocked, activeLesson?.video_id]);

  const getLessonWatchMeta = useCallback(
    (lesson: CurriculumLesson) => {
      const live = liveProgressByLesson[lesson.id];
      const maxViews = lesson.max_views ?? null;
      const extraViews = lesson.extra_views_granted ?? 0;
      const effectiveMaxViews = maxViews !== null ? maxViews + extraViews : null;
      const viewsConsumed = live ? live.views_consumed : lesson.views_consumed ?? 0;
      const watchPercentage = Math.round(
        live ? live.watch_percentage : Number(lesson.watch_percentage ?? 0)
      );
      const lastPositionSeconds = live
        ? live.last_position_seconds
        : lesson.last_position_seconds ?? 0;
      const remainingViews =
        effectiveMaxViews !== null ? Math.max(0, effectiveMaxViews - viewsConsumed) : null;
      const isViewLimitReached = Boolean(
        lesson.is_view_limit_reached ||
          (live?.limit_reached && activePlaybackSession?.lessonId !== lesson.id)
      );

      return {
        maxViews,
        effectiveMaxViews,
        viewsConsumed,
        remainingViews,
        watchPercentage,
        lastPositionSeconds,
        isViewLimitReached,
      };
    },
    [liveProgressByLesson, activePlaybackSession?.lessonId]
  );

  const unlockedLessonsCount = useMemo(
    () => lessons.filter((l) => l.is_unlocked).length,
    [lessons]
  );

  const courseProgressPct = useMemo(() => {
    if (lessons.length === 0) return 0;
    return Math.round((unlockedLessonsCount / lessons.length) * 100);
  }, [lessons.length, unlockedLessonsCount]);

  // Global 1-based index map so lesson numbers never reset across sections
  const globalLessonNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    lessons.forEach((l, idx) => map.set(l.id, idx + 1));
    return map;
  }, [lessons]);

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

  // Group lessons by section_title for clean syllabus navigation (filtered by search when used)
  const groupedSections = useMemo(() => {
    const query = curriculumSearch.trim().toLowerCase();
    const groups: { title: string; items: CurriculumLesson[] }[] = [];
    lessons.forEach((lesson) => {
      const sectionName = lesson.section_title?.trim() || 'محاضرات الكورس';
      if (
        query &&
        !lesson.title.toLowerCase().includes(query) &&
        !sectionName.toLowerCase().includes(query)
      ) {
        return;
      }
      const existing = groups.find((g) => g.title === sectionName);
      if (existing) {
        existing.items.push(lesson);
      } else {
        groups.push({ title: sectionName, items: [lesson] });
      }
    });
    return groups;
  }, [lessons, curriculumSearch]);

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

  // Passive fallback view recording (legacy compatibility when video_watch_analytics.sql hasn't run yet)
  const recordPassiveLessonView = useCallback(async () => {
    if (!profile || !activeLesson || !activeLesson.is_unlocked) return;
    if (recordedViewsRef.current.has(activeLesson.id)) return;
    recordedViewsRef.current.add(activeLesson.id);
  }, [profile, activeLesson]);

  // Real-time Video Watch Analytics Heartbeat (Saves resume timestamp, anti-skip watched %, and fair view count)
  const handleVideoProgressHeartbeat = useCallback(
    async (payload: VideoProgressHeartbeatPayload) => {
      if (!profile || !activeLesson) return;

      const { data, error } = await supabase.rpc('sync_lesson_watch_progress', {
        p_lesson_id: activeLesson.id,
        p_current_second: payload.currentSecond,
        p_duration_seconds: payload.durationSeconds,
        p_bucket_indices: payload.newBuckets,
        p_session_token: payload.sessionToken,
      });

      if (error || !data) return;

      const resp = data as {
        success: boolean;
        code?: string;
        views_consumed?: number;
        effective_max_views?: number | null;
        watch_percentage?: number;
        last_position_seconds?: number;
        duration_seconds?: number;
        view_just_counted?: boolean;
        limit_reached?: boolean;
      };

      if (resp.success) {
        setLiveProgressByLesson((prev) => ({
          ...prev,
          [activeLesson.id]: {
            watch_percentage: Number(resp.watch_percentage ?? 0),
            views_consumed: Number(resp.views_consumed ?? 0),
            last_position_seconds: Number(resp.last_position_seconds ?? payload.currentSecond),
            duration_seconds: Number(resp.duration_seconds ?? payload.durationSeconds),
            limit_reached: Boolean(resp.limit_reached),
          },
        }));

        if (resp.view_just_counted && resp.effective_max_views !== null && resp.effective_max_views !== undefined) {
          const remaining = Math.max(0, resp.effective_max_views - (resp.views_consumed ?? 0));
          toast.info(
            remaining === 0
              ? `تم احتساب آخر مشاهدة متاحة لك (${resp.views_consumed} من ${resp.effective_max_views}) — يمكنك إكمال المحاضرة الآن.`
              : `تم احتساب مشاهدة (${resp.views_consumed} من ${resp.effective_max_views}) — متبقي لك ${remaining} مشاهدة.`
          );
        }
      } else if (resp.code === 'VIEW_LIMIT_REACHED') {
        setActivePlaybackSession(null);
        void refetchCurriculum();
      }
    },
    [profile, activeLesson, toast, refetchCurriculum]
  );

  const handleOpenLessonPdf = (lesson: CurriculumLesson) => {
    if (!lesson.pdf_url) return;

    const isProtectedR2 = lesson.pdf_source_type === 'r2' || isPrivateR2Key(lesson.pdf_url);
    if (!isProtectedR2) {
      if (isSafeExternalUrl(lesson.pdf_url)) {
        window.open(lesson.pdf_url, '_blank', 'noopener,noreferrer');
      }
      return;
    }

    // Open directly inside our protected in-app Canvas PDF viewer — ZERO shareable URLs!
    setPdfViewerLesson(lesson);
  };

  const handleManualUnlockRefresh = async () => {
    setCheckingUnlock(true);
    try {
      await Promise.all([refetchCurriculum(), refetchSubmissions()]);
    } finally {
      setCheckingUnlock(false);
    }
  };

  const handleSelectLesson = (lessonId: string, scrollTopOnMobile = false) => {
    setSelectedLessonId(lessonId);
    if (scrollTopOnMobile && window.innerWidth < 1024) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const toggleSection = (title: string) => {
    setCollapsedSections((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  if (courseLoading || curriculumLoading) {
    return <CourseViewerSkeleton />;
  }

  if (!course) {
    return (
      <div className="surface-card rounded-3xl p-10 sm:p-12 text-center space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
          <BookOpen className="w-7 h-7" />
        </div>
        <p className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
          الكورس المطلوب غير موجود أو غير متاح حالياً
        </p>
        <Link
          to="/student"
          className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-sm font-bold shadow-md shadow-brand-primary/20"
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

  const hasActiveDetails = Boolean(
    activeLesson &&
      (hasAccessiblePdf(activeLesson) ||
        activeLesson.description?.trim() ||
        activeLessonAssessments.length > 0)
  );

  /* Shared Curriculum Panel (Rendered in Mobile Tab + Desktop Sidebar / Theater Grid) */
  const renderCurriculumPanel = (compactForMobile = false) => (
    <div
      className={`surface-card rounded-2xl overflow-hidden flex flex-col ${
        compactForMobile ? '' : 'lg:sticky lg:top-20'
      }`}
    >
      {/* Header + Progress Bar */}
      <div className="px-4 sm:px-5 py-4 border-b border-zinc-100 dark:border-white/[0.06] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
              <ListVideo className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 truncate">
                منهج ومحتوى الكورس
              </h3>
              <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                {unlockedLessonsCount} مفتوحة من {lessons.length} محاضرة
                {assessments.length > 0 ? ` • ${assessments.length} اختبار` : ''}
              </p>
            </div>
          </div>

          <span className="shrink-0 px-2.5 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold tabular-nums">
            {courseProgressPct}%
          </span>
        </div>

        {/* Slim Visual Progress Track */}
        <div className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
          <div
            className="h-full rounded-full bg-brand-primary transition-all duration-500"
            style={{ width: `${courseProgressPct}%` }}
          />
        </div>

        {/* Quick Search when course has 5+ lessons */}
        {lessons.length >= 5 && (
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={curriculumSearch}
              onChange={(e) => setCurriculumSearch(e.target.value)}
              placeholder="ابحث داخل محاضرات الكورس..."
              className="w-full h-9 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/80 dark:bg-zinc-900/70 pr-8 pl-3 text-xs font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>
        )}
      </div>

      {/* Collapsible Sections & Lessons List */}
      <div
        className={`divide-y divide-zinc-100 dark:divide-white/[0.06] overflow-y-auto ${
          compactForMobile ? 'max-h-none' : 'max-h-[68vh]'
        }`}
      >
        {groupedSections.length === 0 ? (
          <div className="p-6 text-center text-xs font-semibold text-zinc-500 dark:text-zinc-400">
            لا توجد محاضرات مطابقة للبحث الحالي.
          </div>
        ) : (
          groupedSections.map((group) => {
            const isCollapsed = Boolean(collapsedSections[group.title]);
            const unlockedInSection = group.items.filter((i) => i.is_unlocked).length;

            return (
              <div key={group.title} className="bg-transparent">
                <button
                  type="button"
                  onClick={() => toggleSection(group.title)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-2 bg-zinc-50/70 dark:bg-white/[0.02] hover:bg-zinc-100/70 dark:hover:bg-white/[0.04] transition-colors text-right"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-zinc-800 dark:text-zinc-200 truncate">
                      {group.title}
                    </p>
                    <p className="text-[10px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                      {unlockedInSection} / {group.items.length} محاضرة متاحة
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                      isCollapsed ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {!isCollapsed && (
                  <div className="p-2.5 space-y-1.5">
                    {group.items.map((lesson) => {
                      const isSelected = lesson.id === activeLesson?.id;
                      const linkedExams = assessmentsByLesson.get(lesson.id) || [];
                      const globalNum = globalLessonNumberMap.get(lesson.id) || 1;
                      const watchMeta = getLessonWatchMeta(lesson);

                      return (
                        <div key={lesson.id} className="space-y-1.5">
                          <button
                            type="button"
                            onClick={() => handleSelectLesson(lesson.id, compactForMobile)}
                            className={`relative w-full text-right rounded-xl p-3 transition-all flex items-start gap-3 ${
                              isSelected
                                ? 'bg-brand-primary/[0.11] ring-1 ring-inset ring-brand-primary/35 shadow-sm'
                                : 'hover:bg-zinc-50 dark:hover:bg-white/[0.03] border border-transparent'
                            }`}
                          >
                            {/* Active Right Indicator Bar */}
                            {isSelected && (
                              <span
                                aria-hidden="true"
                                className="absolute right-0 top-2.5 bottom-2.5 w-1 rounded-l-full bg-brand-primary"
                              />
                            )}

                            {/* Number / State Badge */}
                            <div
                              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-xs font-extrabold tabular-nums transition-colors ${
                                isSelected
                                  ? 'bg-brand-primary text-white shadow-sm'
                                  : lesson.is_unlocked
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20'
                                  : 'bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20'
                              }`}
                            >
                              {!lesson.is_unlocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : isSelected ? (
                                <Play className="w-3.5 h-3.5 fill-current" />
                              ) : (
                                String(globalNum).padStart(2, '0')
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <p
                                className={`text-xs sm:text-[13px] leading-snug ${
                                  isSelected
                                    ? 'text-brand-primary font-extrabold'
                                    : 'text-zinc-900 dark:text-zinc-100 font-bold'
                                }`}
                              >
                                {lesson.title}
                              </p>

                              {/* Micro Meta Row */}
                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {isSelected && lesson.is_unlocked && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-primary/15 text-brand-primary text-[10px] font-extrabold">
                                    <span className="w-1.5 h-1.5 rounded-full bg-brand-primary animate-pulse" />
                                    <span>تُعرض الآن</span>
                                  </span>
                                )}
                                {lesson.is_free_preview && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/20 text-[10px] font-extrabold">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    <span>مجانية</span>
                                  </span>
                                )}
                                {hasAccessiblePdf(lesson) && lesson.is_unlocked && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[10px] font-bold">
                                    {lesson.pdf_source_type === 'r2' ||
                                    isPrivateR2Key(lesson.pdf_url) ? (
                                      <ShieldCheck className="w-2.5 h-2.5 text-brand-primary" />
                                    ) : (
                                      <FileText className="w-2.5 h-2.5" />
                                    )}
                                    <span>PDF</span>
                                  </span>
                                )}
                                {!lesson.is_unlocked && (
                                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-[10px] font-extrabold">
                                    <span>
                                      {lesson.is_view_limit_reached ? 'انتهت المشاهدات' : 'مغلقة'}
                                    </span>
                                  </span>
                                )}
                                {watchMeta.watchPercentage > 0 && (
                                  <span
                                    className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                                      watchMeta.watchPercentage >= 90
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                        : 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                                    }`}
                                  >
                                    {watchMeta.watchPercentage >= 90 && (
                                      <CheckCircle2 className="w-2.5 h-2.5" />
                                    )}
                                    <span>{watchMeta.watchPercentage}%</span>
                                  </span>
                                )}
                                {!isStaff &&
                                  !lesson.is_free_preview &&
                                  watchMeta.effectiveMaxViews !== null && (
                                    <span
                                      className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold tabular-nums ${
                                        (watchMeta.remainingViews ?? 0) === 0
                                          ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                                          : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300'
                                      }`}
                                    >
                                      <Eye className="w-2.5 h-2.5" />
                                      <span>
                                        {watchMeta.viewsConsumed}/{watchMeta.effectiveMaxViews}
                                      </span>
                                    </span>
                                  )}
                              </div>

                              {watchMeta.watchPercentage > 0 && (
                                <div className="mt-1.5 h-1 w-full rounded-full bg-zinc-200/70 dark:bg-white/[0.08] overflow-hidden">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${
                                      watchMeta.watchPercentage >= 90
                                        ? 'bg-emerald-500'
                                        : 'bg-brand-primary'
                                    }`}
                                    style={{ width: `${Math.min(100, watchMeta.watchPercentage)}%` }}
                                  />
                                </div>
                              )}

                              {!lesson.is_unlocked && lesson.prerequisite_assessment_title && (
                                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-1 tabular-nums leading-snug">
                                  تتطلب: {lesson.prerequisite_assessment_title}
                                  {lesson.min_pass_percentage > 0
                                    ? ` (${lesson.min_pass_percentage}% فأكثر)`
                                    : ' (تسليم فقط)'}
                                </p>
                              )}
                            </div>
                          </button>

                          {/* Nested Lesson Exams/Homework */}
                          {linkedExams.map((exam) => {
                            const stats = submissionStatsByAssessment.get(exam.id);
                            return (
                              <Link
                                key={exam.id}
                                to={`/student/assessments/${exam.id}`}
                                className="mr-5 flex items-center justify-between gap-2 rounded-xl px-3 py-2 bg-zinc-50/90 dark:bg-zinc-900/60 hover:bg-brand-primary/[0.08] border border-zinc-200/70 dark:border-white/[0.07] text-xs transition-colors group"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <FileCheck2 className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                                  <span className="font-bold truncate text-zinc-800 dark:text-zinc-200 group-hover:text-brand-primary transition-colors">
                                    {exam.title}
                                  </span>
                                </div>
                                {stats && stats.bestGradedPercentage !== null ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-[10px] font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>{stats.bestGradedPercentage}%</span>
                                  </span>
                                ) : stats?.hasPendingReview ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-[10px] font-extrabold text-amber-700 dark:text-amber-300 shrink-0">
                                    <Clock className="w-3 h-3" />
                                    <span>بانتظار التصحيح</span>
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-brand-primary/10 text-[10px] font-extrabold text-brand-primary shrink-0">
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
                )}
              </div>
            );
          })
        )}

        {/* Course-Level General Exams / Homework */}
        {generalCourseAssessments.length > 0 && (
          <div className="p-3 space-y-2 bg-zinc-50/40 dark:bg-white/[0.01]">
            <p className="px-2 text-[11px] font-extrabold text-zinc-500 dark:text-zinc-400">
              امتحانات شاملة على الكورس
            </p>
            {generalCourseAssessments.map((exam) => {
              const stats = submissionStatsByAssessment.get(exam.id);
              return (
                <Link
                  key={exam.id}
                  to={`/student/assessments/${exam.id}`}
                  className="flex items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 bg-white dark:bg-zinc-900/70 hover:bg-brand-primary/[0.08] border border-zinc-200/80 dark:border-white/[0.08] text-xs transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <FileCheck2 className="w-4 h-4 text-brand-primary shrink-0" />
                    <span className="font-bold truncate text-zinc-800 dark:text-zinc-200">
                      {exam.title}
                    </span>
                  </div>
                  {stats && stats.bestGradedPercentage !== null ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-[11px] font-extrabold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>{stats.bestGradedPercentage}%</span>
                    </span>
                  ) : stats?.hasPendingReview ? (
                    <span className="text-[11px] font-extrabold text-amber-600 dark:text-amber-400 shrink-0">
                      بانتظار التصحيح
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full bg-brand-primary text-white text-[10px] font-extrabold shrink-0">
                      ابدأ
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  /* Shared Active Lesson Details, PDF Notes & Linked Assessments Card */
  const renderLessonDetailsCard = () => {
    if (!activeLesson || (!activeLesson.is_unlocked && !activeLesson.is_view_limit_reached)) {
      return null;
    }
    const activeWatchMeta = getLessonWatchMeta(activeLesson);

    return (
      <div className="surface-card rounded-2xl p-4 sm:p-6 space-y-5">
        {/* Top Row: Lesson Meta + Prev/Next Quick Navigation */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 text-[11px] font-extrabold tabular-nums">
                  المحاضرة {activeLessonIndex + 1} من {lessons.length}
                </span>
                {activeLesson.section_title && (
                  <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-brand-primary/[0.1] text-brand-primary ring-1 ring-inset ring-brand-primary/20">
                    {activeLesson.section_title}
                  </span>
                )}
                {activeLesson.is_free_preview && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20">
                    <Sparkles className="w-3 h-3" />
                    <span>معاينة مجانية</span>
                  </span>
                )}
                {!isStaff &&
                  !activeLesson.is_free_preview &&
                  activeWatchMeta.effectiveMaxViews !== null && (
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full tabular-nums ${
                        (activeWatchMeta.remainingViews ?? 0) === 0
                          ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/20'
                          : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 ring-1 ring-inset ring-sky-500/20'
                      }`}
                    >
                      <Eye className="w-3 h-3" />
                      <span>
                        متبقي {activeWatchMeta.remainingViews} من {activeWatchMeta.effectiveMaxViews}{' '}
                        مشاهدة
                      </span>
                    </span>
                  )}
                {activeWatchMeta.watchPercentage > 0 && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 tabular-nums">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>شاهدت {activeWatchMeta.watchPercentage}%</span>
                    {activeWatchMeta.lastPositionSeconds > 5 && (
                      <span className="opacity-75">
                        ({formatVideoTime(activeWatchMeta.lastPositionSeconds)})
                      </span>
                    )}
                  </span>
                )}
              </div>

              <h2 className="text-base sm:text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug">
                {activeLesson.title}
              </h2>
            </div>

            {/* Protected R2 PDF (In-App Canvas Viewer) OR External PDF Notes Button */}
            {hasAccessiblePdf(activeLesson) &&
              (activeLesson.pdf_source_type === 'r2' || isPrivateR2Key(activeLesson.pdf_url) ? (
                <button
                  type="button"
                  onClick={() => handleOpenLessonPdf(activeLesson)}
                  title={
                    isStaff || activeLesson.allow_pdf_download
                      ? 'فتح المذكرة المحمية داخل المنصة (مع إمكانية التحميل بعلامة مائية)'
                      : 'فتح المذكرة للقراءة المحمية داخل المنصة فقط'
                  }
                  className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-full bg-brand-primary text-white hover:opacity-95 font-extrabold text-xs sm:text-sm shadow-md shadow-brand-primary/20 transition-opacity shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {isStaff || activeLesson.allow_pdf_download
                      ? 'قراءة / تحميل المذكرة'
                      : 'قراءة المذكرة المحمية'}
                  </span>
                </button>
              ) : (
                <a
                  href={activeLesson.pdf_url!}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="فتح أو تحميل المذكرة في نافذة جديدة"
                  className="inline-flex items-center justify-center gap-2 px-4 h-10 rounded-full bg-brand-primary text-white hover:opacity-95 font-extrabold text-xs sm:text-sm shadow-md shadow-brand-primary/20 transition-opacity shrink-0"
                >
                  <FileText className="w-4 h-4" />
                  <span>تحميل / فتح المذكرة</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              ))}
          </div>

          {/* Prev / Next Lesson Stepper Bar */}
          {lessons.length > 1 && (
            <div className="grid grid-cols-2 gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                disabled={!prevLesson}
                onClick={() => prevLesson && handleSelectLesson(prevLesson.id, true)}
                className="flex items-center justify-center sm:justify-start gap-2 px-3.5 h-10 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-white/[0.02] hover:border-brand-primary/50 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 disabled:opacity-40 transition-colors min-w-0"
              >
                <ArrowRight className="w-4 h-4 shrink-0 text-brand-primary" />
                <span className="truncate">
                  {prevLesson ? `السابقة: ${prevLesson.title}` : 'المحاضرة السابقة'}
                </span>
              </button>

              <button
                type="button"
                disabled={!nextLesson}
                onClick={() => nextLesson && handleSelectLesson(nextLesson.id, true)}
                className="flex items-center justify-center sm:justify-end gap-2 px-3.5 h-10 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-white/[0.02] hover:border-brand-primary/50 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 disabled:opacity-40 transition-colors min-w-0"
              >
                <span className="truncate">
                  {nextLesson ? `التالية: ${nextLesson.title}` : 'المحاضرة التالية'}
                </span>
                <ArrowLeft className="w-4 h-4 shrink-0 text-brand-primary" />
              </button>
            </div>
          )}
        </div>

        {/* Lesson Description */}
        {activeLesson.description && (
          <div className="pt-4 border-t border-zinc-100 dark:border-white/[0.06] space-y-1.5">
            <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
              ملاحظات وتفاصيل المحاضرة
            </h3>
            <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
              {activeLesson.description}
            </p>
          </div>
        )}

        {/* Linked Assessments for Active Lesson */}
        {activeLessonAssessments.length > 0 && (
          <div className="pt-4 border-t border-zinc-100 dark:border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                التكليفات والاختبارات المرتبطة بهذه المحاضرة
              </h3>
              <span className="text-[11px] font-bold text-brand-primary tabular-nums">
                {activeLessonAssessments.length}{' '}
                {activeLessonAssessments.length === 1 ? 'اختبار' : 'اختبارات'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {activeLessonAssessments.map((exam) => {
                const stats = submissionStatsByAssessment.get(exam.id);
                return (
                  <div
                    key={exam.id}
                    className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/80 dark:bg-zinc-900/60 p-4 flex items-center justify-between gap-3 hover:border-brand-primary/40 transition-colors"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 text-[11px] font-bold text-brand-primary tabular-nums">
                        <FileCheck2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {exam.type === 'exam' ? 'امتحان' : 'واجب'}
                          {exam.duration_minutes ? ` • ${exam.duration_minutes} د` : ''}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                        {exam.title}
                      </p>
                      {stats && stats.latest.status !== 'in_progress' && (
                        <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {stats.bestGradedPercentage !== null
                            ? `أعلى درجة: ${stats.bestGradedPercentage}%`
                            : `آخر محاولة: ${stats.latest.percentage}%`}{' '}
                          ({stats.hasPendingReview ? 'بانتظار التصحيح' : 'تم التصحيح'})
                        </p>
                      )}
                    </div>
                    <Link
                      to={`/student/assessments/${exam.id}`}
                      className="px-4 h-9 inline-flex items-center justify-center rounded-full bg-brand-primary text-white text-xs font-extrabold shrink-0 hover:opacity-95 shadow-sm transition-opacity"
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
    );
  };

  /* Video Stage OR Locked Lesson Cinema Screen */
  const renderPlayerStage = () => {
    if (!activeLesson) {
      return (
        <div className="surface-card rounded-3xl p-10 sm:p-12 text-center space-y-3">
          <PlayCircle className="w-10 h-10 text-zinc-400 mx-auto" />
          <p className="font-bold text-zinc-600 dark:text-zinc-300">
            لم يتم إضافة محاضرات لهذا الكورس بعد.
          </p>
        </div>
      );
    }

    const effectiveSessionVideo =
      activeLesson.is_unlocked && activeLesson.video_id
        ? {
            videoProvider: activeLesson.video_provider,
            videoId: activeLesson.video_id,
          }
        : activePlaybackSession && activePlaybackSession.lessonId === activeLesson.id
        ? {
            videoProvider: activePlaybackSession.videoProvider,
            videoId: activePlaybackSession.videoId,
          }
        : null;

    if (effectiveSessionVideo) {
      return (
        <SmartVideoPlayer
          videoProvider={effectiveSessionVideo.videoProvider}
          videoId={effectiveSessionVideo.videoId}
          watermarkText={watermarkLabel}
          initialStartSeconds={activeLesson.last_position_seconds || 0}
          onFirstPlay={recordPassiveLessonView}
          onProgressHeartbeat={handleVideoProgressHeartbeat}
        />
      );
    }

    const activeWatchMeta = getLessonWatchMeta(activeLesson);
    const whatsappDigits = normalizeEgyptianPhone(
      tenant.hero_config.whatsapp_number || ''
    ).replace(/\D/g, '');
    const whatsappHref = whatsappDigits
      ? `https://wa.me/${whatsappDigits.startsWith('0') ? `2${whatsappDigits}` : whatsappDigits}?text=${encodeURIComponent(
          `مرحباً، أطلب إضافة مشاهدة للمحاضرة "${activeLesson.title}" في كورس "${course.title}" — رقمي: ${profile?.phone || ''}`
        )}`
      : null;

    /* Dedicated View-Limit Exhausted Lock Screen */
    if (activeLesson.is_view_limit_reached) {
      return (
        <div className="surface-card rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-5 border border-rose-500/25">
          <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/20 text-xs font-extrabold">
            <Eye className="w-3.5 h-3.5" />
            <span>انتهى رصيد المشاهدات</span>
          </div>

          <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20 flex items-center justify-center mx-auto">
            <Lock className="w-7 h-7 sm:w-8 sm:h-8" />
          </div>

          <div className="space-y-2 max-w-lg mx-auto">
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              {activeLesson.title}
            </h2>
            <p className="text-xs sm:text-sm font-semibold text-rose-700 dark:text-rose-300 leading-relaxed tabular-nums">
              {activeLesson.lock_reason ||
                `لقد استنفدت الحد الأقصى لمشاهدات هذه المحاضرة (${activeWatchMeta.viewsConsumed} من ${activeWatchMeta.effectiveMaxViews}).`}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              لا تزال مذكرة المحاضرة والامتحانات المرتبطة بها متاحة لك بالأسفل.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {whatsappHref && (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm shadow-lg shadow-emerald-600/20 transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>طلب مشاهدة إضافية عبر واتساب</span>
              </a>
            )}
            <button
              type="button"
              disabled={checkingUnlock}
              onClick={() => void handleManualUnlockRefresh()}
              className="inline-flex items-center gap-1.5 px-4 h-11 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-extrabold hover:border-brand-primary transition-colors"
            >
              <RefreshCw className={`w-4 h-4 ${checkingUnlock ? 'animate-spin' : ''}`} />
              <span>تحديث الرصيد الآن</span>
            </button>
          </div>
        </div>
      );
    }

    /* Locked Lesson State (Enforced both in UI & PostgreSQL RLS!) */
    return (
      <div className="surface-card rounded-2xl sm:rounded-3xl p-6 sm:p-10 text-center space-y-5 border border-amber-500/20">
        <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-xs font-extrabold">
          <Lock className="w-3.5 h-3.5" />
          <span>محاضرة مغلقة</span>
        </div>

        <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7 sm:w-8 sm:h-8" />
        </div>

        <div className="space-y-2 max-w-lg mx-auto">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            {activeLesson.title}
          </h2>
          <p className="text-xs sm:text-sm font-semibold text-amber-700 dark:text-amber-300 leading-relaxed">
            {activeLesson.lock_reason || 'هذه المحاضرة مغلقة حالياً'}
          </p>
        </div>

        {!isEnrolled && !isStaff ? (
          <button
            type="button"
            onClick={() => setRedeemModalOpen(true)}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white font-extrabold text-sm shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity"
          >
            <KeyRound className="w-4 h-4" />
            <span>تفعيل الاشتراك في الكورس لفتح المحاضرة</span>
          </button>
        ) : activeLesson.prerequisite_assessment_id ? (
          <div className="space-y-4 max-w-md mx-auto">
            {/* Structured Prerequisite Requirements Card */}
            <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-4 text-right space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400 font-bold">
                  {activePrereqAssessment?.type === 'homework'
                    ? 'الواجب المطلوب:'
                    : 'الاختبار المطلوب:'}
                </span>
                <span className="font-extrabold text-zinc-900 dark:text-zinc-50">
                  {activeLesson.prerequisite_assessment_title || 'الاختبار السابق'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400 font-bold">شرط الفتح:</span>
                <span className="font-extrabold text-brand-primary tabular-nums">
                  {activeLesson.min_pass_percentage > 0
                    ? `تحقيق نسبة ${activeLesson.min_pass_percentage}% على الأقل`
                    : 'إتمام وتسليم الاختبار'}
                </span>
              </div>

              {activePrereqStats && activePrereqStats.bestGradedPercentage !== null && (
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/70 dark:border-white/[0.08]">
                  <span className="text-zinc-500 dark:text-zinc-400 font-bold">
                    أعلى نسبة حققتها حتى الآن:
                  </span>
                  <span className="font-extrabold tabular-nums text-rose-600 dark:text-rose-400">
                    {activePrereqStats.bestGradedPercentage}%
                  </span>
                </div>
              )}
            </div>

            {isWaitingForEssayGrade && (
              <div className="rounded-2xl bg-brand-primary/[0.07] border border-brand-primary/20 p-4 text-xs font-bold text-zinc-800 dark:text-zinc-100 space-y-2.5">
                <div className="flex items-center justify-center gap-2">
                  <Clock className="w-4 h-4 text-brand-primary shrink-0" />
                  <span className="leading-relaxed">
                    لقد سلمت الاختبار وبانتظار تصحيح المعلم للأسئلة المقالية — ستُفتح المحاضرة
                    تلقائياً فور اعتماد النتيجة بنسبة{' '}
                    <span className="tabular-nums">{activeLesson.min_pass_percentage}%</span> أو
                    أعلى.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={checkingUnlock}
                  onClick={() => void handleManualUnlockRefresh()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white dark:bg-zinc-900 border border-brand-primary/30 text-brand-primary text-xs font-extrabold hover:opacity-90 transition-opacity"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUnlock ? 'animate-spin' : ''}`} />
                  <span>تحديث حالة القفل الآن</span>
                </button>
              </div>
            )}

            <div>
              <Link
                to={`/student/assessments/${activeLesson.prerequisite_assessment_id}`}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white font-extrabold text-sm shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity"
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
    );
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Compact Course Command Header */}
      <div className="surface-card rounded-2xl p-3.5 sm:px-5 sm:py-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            to="/student"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.03] hover:border-brand-primary/50 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0 transition-colors"
            title="العودة إلى كورساتي"
            aria-label="العودة إلى كورساتي"
          >
            <ArrowRight className="w-4 h-4" />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
              <Link to="/student" className="hover:text-brand-primary transition-colors">
                كورساتي
              </Link>
              <span>/</span>
              <span className="tabular-nums text-brand-primary font-extrabold">
                {lessons.length} محاضرة
              </span>
            </div>
            <h1 className="text-base sm:text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 truncate">
              {course.title}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* PC Theater Mode Toggle */}
          <button
            type="button"
            onClick={() => setTheaterMode((prev) => !prev)}
            className="hidden lg:inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-zinc-200/80 dark:border-white/10 bg-zinc-50/80 dark:bg-white/[0.03] hover:border-brand-primary/50 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 transition-colors"
            title={theaterMode ? 'العودة للعرض الجانبي' : 'تكبير المشغل (وضع السينما)'}
          >
            {theaterMode ? (
              <>
                <Minimize2 className="w-3.5 h-3.5 text-brand-primary" />
                <span>العرض القياسي</span>
              </>
            ) : (
              <>
                <Maximize2 className="w-3.5 h-3.5 text-brand-primary" />
                <span>وضع السينما</span>
              </>
            )}
          </button>

          {!isEnrolled && !isStaff && (
            <button
              type="button"
              onClick={() => setRedeemModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 sm:px-5 h-9 sm:h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <KeyRound className="w-4 h-4" />
              <span>تفعيل الكورس</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Mount Responsive Grid (Player NEVER unmounts on resize or Theater Mode toggle!) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
        {/* Main Video Column */}
        <div
          className={`${theaterMode ? 'lg:col-span-12' : 'lg:col-span-8'} space-y-4 sm:space-y-5`}
        >
          <div className={theaterMode ? 'lg:max-w-5xl lg:mx-auto' : ''}>{renderPlayerStage()}</div>

          {/* Mobile Quick Active Lesson Bar (Always visible under video on phones/tablets) */}
          {activeLesson && activeLesson.is_unlocked && (
            <div className="lg:hidden surface-card rounded-2xl p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-extrabold text-brand-primary tabular-nums">
                    المحاضرة {activeLessonIndex + 1} من {lessons.length}
                    {activeLesson.section_title ? ` • ${activeLesson.section_title}` : ''}
                  </span>
                  <h2 className="text-sm font-extrabold text-zinc-950 dark:text-zinc-50 leading-snug mt-0.5">
                    {activeLesson.title}
                  </h2>
                </div>
                {hasAccessiblePdf(activeLesson) && (
                  <button
                    type="button"
                    onClick={() => handleOpenLessonPdf(activeLesson)}
                    className="inline-flex items-center gap-1 px-3 h-8 rounded-full bg-brand-primary text-white text-[11px] font-extrabold shrink-0"
                  >
                    {activeLesson.pdf_source_type === 'r2' ||
                    isPrivateR2Key(activeLesson.pdf_url) ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <FileText className="w-3.5 h-3.5" />
                    )}
                    <span>المذكرة</span>
                  </button>
                )}
              </div>

              {lessons.length > 1 && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={!prevLesson}
                    onClick={() => prevLesson && handleSelectLesson(prevLesson.id, true)}
                    className="inline-flex items-center justify-center gap-1.5 h-9 rounded-xl border border-zinc-200/80 dark:border-white/10 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
                  >
                    <ArrowRight className="w-3.5 h-3.5 text-brand-primary" />
                    <span>السابقة</span>
                  </button>
                  <button
                    type="button"
                    disabled={!nextLesson}
                    onClick={() => nextLesson && handleSelectLesson(nextLesson.id, true)}
                    className="inline-flex items-center justify-center gap-1.5 h-9 rounded-xl border border-zinc-200/80 dark:border-white/10 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 disabled:opacity-40"
                  >
                    <span>التالية</span>
                    <ArrowLeft className="w-3.5 h-3.5 text-brand-primary" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Mobile Segmented Tabs: Curriculum vs. Lesson Details & Attachments */}
          <div className="lg:hidden grid grid-cols-2 p-1 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setMobileTab('curriculum')}
              className={`inline-flex items-center justify-center gap-1.5 h-10 rounded-xl text-xs font-extrabold transition-all ${
                mobileTab === 'curriculum'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <ListVideo className="w-4 h-4" />
              <span>منهج الكورس ({lessons.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('details')}
              className={`inline-flex items-center justify-center gap-1.5 h-10 rounded-xl text-xs font-extrabold transition-all ${
                mobileTab === 'details'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400'
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>المرفقات والاختبارات</span>
              {hasActiveDetails && (
                <span className="w-1.5 h-1.5 rounded-full bg-brand-primary shrink-0" />
              )}
            </button>
          </div>

          {/* Mobile Curriculum Tab Content */}
          {mobileTab === 'curriculum' && (
            <div className="lg:hidden">{renderCurriculumPanel(true)}</div>
          )}

          {/* Mobile Details Tab Content */}
          {mobileTab === 'details' && (
            <div className="lg:hidden">
              {activeLesson && activeLesson.is_unlocked ? (
                hasActiveDetails ? (
                  renderLessonDetailsCard()
                ) : (
                  <div className="surface-card rounded-2xl p-8 text-center space-y-2">
                    <FileText className="w-7 h-7 text-zinc-400 mx-auto" />
                    <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                      لا توجد مرفقات أو اختبارات إضافية مرتبطة بهذه المحاضرة.
                    </p>
                  </div>
                )
              ) : (
                <div className="surface-card rounded-2xl p-6 text-center text-xs font-bold text-amber-600 dark:text-amber-400">
                  هذه المحاضرة مغلقة حالياً — استوفِ شروط الفتح أعلاه للوصول لمرفقاتها.
                </div>
              )}
            </div>
          )}

          {/* Desktop Standard-Mode Lesson Details (directly below player) */}
          {!theaterMode && <div className="hidden lg:block">{renderLessonDetailsCard()}</div>}
        </div>

        {/* Desktop Theater Mode Bottom Row OR Standard Sticky Sidebar */}
        {theaterMode ? (
          <>
            <div className="hidden lg:block lg:col-span-7">{renderLessonDetailsCard()}</div>
            <aside className="hidden lg:block lg:col-span-5">{renderCurriculumPanel(false)}</aside>
          </>
        ) : (
          <aside className="hidden lg:block lg:col-span-4">{renderCurriculumPanel(false)}</aside>
        )}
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

      {pdfViewerLesson && pdfViewerLesson.pdf_url && (
        <ProtectedPdfViewerModal
          open={Boolean(pdfViewerLesson)}
          onClose={() => setPdfViewerLesson(null)}
          r2Key={pdfViewerLesson.pdf_url}
          lessonId={pdfViewerLesson.id}
          lessonTitle={pdfViewerLesson.title}
          allowDownloadHint={Boolean(pdfViewerLesson.allow_pdf_download)}
          studentId={profile?.id || 'guest'}
          studentName={profile?.full_name || tenant.brand_name}
          studentPhone={profile?.phone || ''}
          tenantSlug={tenant.slug}
          isStaff={isStaff}
        />
      )}
    </div>
  );
};
