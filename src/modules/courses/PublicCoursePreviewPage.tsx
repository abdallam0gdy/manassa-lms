import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileCheck2,
  FileText,
  GraduationCap,
  ListVideo,
  Lock,
  LogIn,
  MessageCircle,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { LazyThemeShell } from '@/core/tenant/ThemeRegistry';
import { resolveTenantCanonicalOrigin, usePageSeo } from '@/core/hooks/usePageSeo';
import { SkeletonBlock } from '@/core/components/Skeleton';
import type {
  PublicCoursePreviewAssessment,
  PublicCoursePreviewData,
  PublicCoursePreviewLesson,
} from '@/core/types/database';
import {
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTrackLabel,
} from '@/core/utils/egyptianAcademic';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const PublicCoursePreviewPage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff } = useAuth();
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const isValidCourseId = Boolean(courseId && UUID_REGEX.test(courseId));

  const { data: preview, isLoading } = useQuery<PublicCoursePreviewData | null>({
    queryKey: ['public-course-preview', tenant.id, courseId],
    enabled: isValidCourseId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_course_preview', {
        p_course_id: courseId!,
      });
      if (error || !data) return null;
      const parsed = data as PublicCoursePreviewData;
      if (!parsed || !parsed.course) return null;
      return parsed;
    },
  });

  const course = preview?.course ?? null;
  const lessons = preview?.lessons ?? [];
  const assessments = preview?.assessments ?? [];

  const gradeLabel = course ? getGradeLabel(course.grade_level) : '';
  const eduLabel = course ? getEducationTypeLabel(course.education_type) : '';
  const trackLabel =
    course?.academic_track
      ? getTrackLabel(course.academic_track, tenant.settings.academic_tracks)
      : null;

  usePageSeo({
    title: course
      ? `${course.title} — ${gradeLabel} | ${tenant.brand_name}`
      : isLoading
      ? tenant.brand_name
      : `الكورس غير متاح | ${tenant.brand_name}`,
    description: course
      ? course.description?.trim() ||
        `اشترك في كورس ${course.title} لطلاب ${gradeLabel} على ${tenant.brand_name} — ${lessons.length} محاضرة و${assessments.length} اختبار وواجب.`
      : undefined,
    canonicalOrigin: resolveTenantCanonicalOrigin(tenant),
    canonicalPath: course ? `/course/${course.id}` : '/',
    noindex: !isLoading && !course,
  });

  const groupedSections = useMemo(() => {
    const groups: { title: string; items: PublicCoursePreviewLesson[] }[] = [];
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

  const globalLessonNumbers = useMemo(() => {
    const map = new Map<string, number>();
    lessons.forEach((lesson, idx) => map.set(lesson.id, idx + 1));
    return map;
  }, [lessons]);

  const assessmentsByLesson = useMemo(() => {
    const map = new Map<string, PublicCoursePreviewAssessment[]>();
    assessments.forEach((a) => {
      const key = a.lesson_id || '__course__';
      const list = map.get(key) || [];
      list.push(a);
      map.set(key, list);
    });
    return map;
  }, [assessments]);

  const generalCourseAssessments = assessmentsByLesson.get('__course__') || [];
  const freePreviewCount = useMemo(
    () => lessons.filter((l) => l.is_free_preview).length,
    [lessons]
  );

  const whatsappRaw = (tenant.hero_config.whatsapp_number || '').replace(/\D/g, '');
  const whatsappLink = whatsappRaw
    ? `https://wa.me/${whatsappRaw.startsWith('0') ? `2${whatsappRaw}` : whatsappRaw}?text=${encodeURIComponent(
        course
          ? `السلام عليكم، أرغب في الاستفسار عن كورس "${course.title}" على ${tenant.brand_name}`
          : `السلام عليكم، أرغب في الاستفسار عن الاشتراك في ${tenant.brand_name}`
      )}`
    : null;

  const toggleSection = (title: string) => {
    setCollapsedSections((prev) => ({ ...prev, [title]: !prev[title] }));
  };

  return (
    <LazyThemeShell themeKey={tenant.theme_key}>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
        {/* Top Breadcrumb */}
        <nav
          aria-label="مسار التصفح"
          className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-zinc-500 dark:text-zinc-400"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 hover:text-brand-primary transition-colors shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>الرئيسية</span>
            </Link>
            <span>/</span>
            <span className="truncate text-zinc-800 dark:text-zinc-200">
              {course ? course.title : 'تفاصيل الكورس'}
            </span>
          </div>

          <Link
            to="/"
            className="text-brand-primary hover:underline shrink-0"
          >
            تصفح جميع الكورسات
          </Link>
        </nav>

        {isLoading ? (
          <div className="space-y-6">
            <SkeletonBlock className="h-64 sm:h-72 rounded-3xl" />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 space-y-3">
                <SkeletonBlock className="h-16 rounded-2xl" />
                <SkeletonBlock className="h-16 rounded-2xl" />
                <SkeletonBlock className="h-16 rounded-2xl" />
              </div>
              <div className="lg:col-span-4">
                <SkeletonBlock className="h-56 rounded-2xl" />
              </div>
            </div>
          </div>
        ) : !course ? (
          <div className="surface-card rounded-3xl p-10 sm:p-14 text-center space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center mx-auto">
              <BookOpen className="w-8 h-8" />
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              الكورس المطلوب غير موجود أو غير منشور حالياً
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
              تأكد من صحة الرابط أو تصفح قائمة الكورسات المتاحة حالياً على {tenant.brand_name}.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <ArrowRight className="w-4 h-4" />
              <span>العودة للصفحة الرئيسية</span>
            </Link>
          </div>
        ) : (
          <>
            {/* Course Hero Summary Card */}
            <section className="surface-card rounded-3xl overflow-hidden">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-0">
                {/* Right Column (RTL Primary): Course Info & CTAs */}
                <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
                  <div className="space-y-4">
                    {/* Academic Badges */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-3 py-1 rounded-full bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-xs font-extrabold">
                        {gradeLabel}
                      </span>
                      <span className="px-3 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 text-xs font-bold">
                        {eduLabel}
                      </span>
                      {trackLabel && (
                        <span className="px-3 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-200 text-xs font-bold">
                          {trackLabel}
                        </span>
                      )}
                      {freePreviewCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-extrabold">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {freePreviewCount === 1
                              ? 'حصة مجانية متاحة'
                              : `${freePreviewCount} حصص مجانية متاحة`}
                          </span>
                        </span>
                      )}
                    </div>

                    <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug">
                      {course.title}
                    </h1>

                    {course.description && (
                      <p className="text-sm sm:text-base text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                        {course.description}
                      </p>
                    )}

                    {/* Quick Stats Row */}
                    <div className="flex flex-wrap items-center gap-4 pt-1 text-xs sm:text-sm font-bold text-zinc-600 dark:text-zinc-300 tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <PlayCircle className="w-4 h-4 text-brand-primary" />
                        <span>{lessons.length} محاضرة</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <FileCheck2 className="w-4 h-4 text-brand-primary" />
                        <span>{assessments.length} اختبار وواجب</span>
                      </span>
                      {(tenant.hero_config.teacher_name || tenant.brand_name) && (
                        <span className="inline-flex items-center gap-1.5">
                          <GraduationCap className="w-4 h-4 text-brand-primary" />
                          <span>{tenant.hero_config.teacher_name || tenant.brand_name}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Price & Action Buttons */}
                  <div className="pt-5 border-t border-zinc-100 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <span className="block text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                        قيمة الاشتراك في الكورس
                      </span>
                      <span className="text-2xl font-black text-brand-primary tabular-nums">
                        {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5">
                      {isAuthenticated ? (
                        <Link
                          to={isStaff ? '/teacher/courses' : `/student/courses/${course.id}`}
                          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/25 hover:opacity-95 transition-opacity"
                        >
                          <PlayCircle className="w-4 h-4" />
                          <span>{isStaff ? 'إدارة محتوى الكورس' : 'الدخول لمشاهدة الكورس'}</span>
                          <ArrowLeft className="w-4 h-4" />
                        </Link>
                      ) : (
                        <>
                          <Link
                            to="/register"
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/25 hover:opacity-95 transition-opacity"
                          >
                            <UserPlus className="w-4 h-4" />
                            <span>سجّل حسابك واشترك الآن</span>
                          </Link>
                          <Link
                            to="/login"
                            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 px-5 h-11 rounded-full border border-zinc-200 dark:border-white/15 text-zinc-800 dark:text-zinc-100 hover:border-brand-primary/50 text-sm font-extrabold transition-colors"
                          >
                            <LogIn className="w-4 h-4 text-brand-primary" />
                            <span>تسجيل الدخول</span>
                          </Link>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Left Column: Course Thumbnail Showcase */}
                <div className="lg:col-span-5 relative min-h-[220px] sm:min-h-[280px] bg-zinc-950 flex items-center justify-center overflow-hidden">
                  {course.thumbnail_url ? (
                    <img
                      src={course.thumbnail_url}
                      alt={course.title}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full p-8 bg-gradient-to-br from-brand-primary/85 via-zinc-900 to-zinc-950 flex flex-col items-center justify-center text-center text-white space-y-3">
                      <BookOpen className="w-14 h-14 opacity-85" />
                      <p className="text-sm font-extrabold opacity-90 max-w-xs">{course.title}</p>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                </div>
              </div>
            </section>

            {/* Main Grid: Public Syllabus + Highlights Sidebar */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Public Syllabus Accordion (Metadata ONLY — ZERO video_id or pdf_url!) */}
              <section className="lg:col-span-8 surface-card rounded-3xl overflow-hidden">
                <div className="px-5 sm:px-6 py-4 sm:py-5 border-b border-zinc-100 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="w-9 h-9 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                      <ListVideo className="w-4 h-4" />
                    </span>
                    <div>
                      <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
                        منهج ومحتوى الكورس
                      </h2>
                      <p className="text-[11px] sm:text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {lessons.length} محاضرة • {assessments.length} اختبار وواجب
                      </p>
                    </div>
                  </div>
                </div>

                {lessons.length === 0 && generalCourseAssessments.length === 0 ? (
                  <div className="p-10 text-center text-sm font-bold text-zinc-500 dark:text-zinc-400">
                    جاري تجهيز وإضافة محاضرات هذا الكورس قريباً.
                  </div>
                ) : (
                  <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {groupedSections.map((group) => {
                      const isCollapsed = Boolean(collapsedSections[group.title]);
                      return (
                        <div key={group.title}>
                          <button
                            type="button"
                            onClick={() => toggleSection(group.title)}
                            className="w-full px-5 sm:px-6 py-3.5 flex items-center justify-between gap-3 bg-zinc-50/70 dark:bg-white/[0.02] hover:bg-zinc-100/70 dark:hover:bg-white/[0.04] transition-colors text-right"
                          >
                            <div>
                              <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                                {group.title}
                              </h3>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                                {group.items.length}{' '}
                                {group.items.length === 1 ? 'محاضرة' : 'محاضرات'}
                              </p>
                            </div>
                            <ChevronDown
                              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-200 ${
                                isCollapsed ? 'rotate-180' : ''
                              }`}
                            />
                          </button>

                          {!isCollapsed && (
                            <div className="p-3 sm:p-4 space-y-2">
                              {group.items.map((lesson) => {
                                const num = globalLessonNumbers.get(lesson.id) || 1;
                                const linkedExams = assessmentsByLesson.get(lesson.id) || [];

                                return (
                                  <div key={lesson.id} className="space-y-1.5">
                                    <div className="rounded-2xl border border-zinc-200/70 dark:border-white/[0.07] bg-white/70 dark:bg-white/[0.015] p-3.5 sm:p-4 flex items-start gap-3">
                                      <div
                                        className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 text-xs font-extrabold tabular-nums ${
                                          lesson.is_free_preview
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                                            : 'bg-zinc-100 dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300'
                                        }`}
                                      >
                                        {String(num).padStart(2, '0')}
                                      </div>

                                      <div className="flex-1 min-w-0">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100 leading-snug">
                                            {lesson.title}
                                          </p>
                                          <span className="shrink-0">
                                            {lesson.is_free_preview ? (
                                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-extrabold">
                                                <Sparkles className="w-3 h-3" />
                                                <span>معاينة مجانية</span>
                                              </span>
                                            ) : (
                                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400 text-[11px] font-bold">
                                                <Lock className="w-3 h-3" />
                                                <span>للمشتركين</span>
                                              </span>
                                            )}
                                          </span>
                                        </div>

                                        {lesson.description && (
                                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 leading-relaxed">
                                            {lesson.description}
                                          </p>
                                        )}

                                        {(lesson.has_pdf || lesson.has_prerequisite) && (
                                          <div className="flex flex-wrap items-center gap-2 mt-2">
                                            {lesson.has_pdf && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[10px] font-extrabold">
                                                <FileText className="w-3 h-3" />
                                                <span>مذكرة PDF مرفقة</span>
                                              </span>
                                            )}
                                            {lesson.has_prerequisite && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                                <CheckCircle2 className="w-3 h-3" />
                                                <span>تُفتح بعد اجتياز اختبار سابق</span>
                                              </span>
                                            )}
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {linkedExams.map((exam) => (
                                      <div
                                        key={exam.id}
                                        className="mr-6 rounded-xl border border-zinc-200/70 dark:border-white/[0.06] bg-zinc-50/80 dark:bg-zinc-900/50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <FileCheck2 className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                                          <span className="font-bold text-zinc-800 dark:text-zinc-200 truncate">
                                            {exam.title}
                                          </span>
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0 text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                                          {exam.duration_minutes && (
                                            <span className="inline-flex items-center gap-1">
                                              <Clock className="w-3 h-3" />
                                              <span>{exam.duration_minutes} د</span>
                                            </span>
                                          )}
                                          <span className="px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary font-extrabold">
                                            {exam.type === 'homework' ? 'واجب' : 'امتحان'}
                                          </span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {generalCourseAssessments.length > 0 && (
                      <div className="p-4 sm:p-5 space-y-2.5 bg-zinc-50/40 dark:bg-white/[0.01]">
                        <h3 className="text-xs font-extrabold text-zinc-500 dark:text-zinc-400">
                          امتحانات شاملة على الكورس
                        </h3>
                        {generalCourseAssessments.map((exam) => (
                          <div
                            key={exam.id}
                            className="rounded-xl border border-zinc-200/80 dark:border-white/[0.07] bg-white dark:bg-zinc-900/60 px-4 py-3 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <FileCheck2 className="w-4 h-4 text-brand-primary shrink-0" />
                              <span className="font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                                {exam.title}
                              </span>
                            </div>
                            <span className="px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary font-extrabold shrink-0">
                              {exam.type === 'homework' ? 'واجب شامل' : 'امتحان شامل'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Sidebar: How to Enroll & Platform Guarantees */}
              <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-4">
                <div className="surface-card rounded-3xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-base font-extrabold text-zinc-950 dark:text-zinc-50">
                    ماذا ستحصل عليه في هذا الكورس؟
                  </h2>
                  <ul className="space-y-3 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                    <li className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                      <span>شرح مفصل وعالي الجودة يغطي كافة أفكار المنهج المصري.</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <FileText className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                      <span>مذكرات وملخصات PDF منظمة جاهزة للطباعة والمراجعة.</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <FileCheck2 className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                      <span>امتحانات وواجبات إلكترونية بتصحيح فوري وتصحيح للأسئلة المقالية.</span>
                    </li>
                    <li className="flex items-start gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-brand-primary shrink-0 mt-0.5" />
                      <span>متابعة مستمرة وتفعيل فوري للكورس بأكواد الاشتراك.</span>
                    </li>
                  </ul>

                  <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.07] space-y-2.5">
                    {isAuthenticated ? (
                      <Link
                        to={isStaff ? '/teacher/courses' : `/student/courses/${course.id}`}
                        className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
                      >
                        <PlayCircle className="w-4 h-4" />
                        <span>{isStaff ? 'فتح الكورس في لوحة المعلم' : 'الانتقال لمحاضرات الكورس'}</span>
                      </Link>
                    ) : (
                      <Link
                        to="/register"
                        className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
                      >
                        <UserPlus className="w-4 h-4" />
                        <span>أنشئ حسابك الآن مجاناً</span>
                      </Link>
                    )}

                    {whatsappLink && (
                      <a
                        href={whatsappLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-full bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-400 hover:text-white ring-1 ring-inset ring-emerald-500/25 text-xs sm:text-sm font-extrabold transition-colors"
                      >
                        <MessageCircle className="w-4 h-4" />
                        <span>استفسر أو اطلب كود التفعيل عبر واتساب</span>
                      </a>
                    )}
                  </div>
                </div>
              </aside>
            </div>
          </>
        )}
      </div>
    </LazyThemeShell>
  );
};

