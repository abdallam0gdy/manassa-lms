import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  FileCheck2,
  KeyRound,
  PlayCircle,
  Search,
  Smartphone,
  Sparkles,
  TrendingUp,
  User,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type {
  AssessmentSubmission,
  Enrollment,
  PublicCourseCatalogItem,
} from '@/core/types/database';
import {
  formatArabicDate,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getStudyModeLabel,
  getTrackLabel,
} from '@/core/utils/egyptianAcademic';
import { CardSkeletonGrid } from '@/core/components/Skeleton';
import { RedeemCodeCard } from '@/modules/student/components/RedeemCodeCard';
import { Modal } from '@/core/components/Modal';
import { AttendancePlaceholderCard } from '@/modules/attendance/AttendancePlaceholderCard';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';

interface RecentSubmissionRow extends AssessmentSubmission {
  assessments: {
    id: string;
    title: string;
    type: 'exam' | 'homework';
    courses: { id: string; title: string } | null;
  } | null;
}

export const StudentDashboardPage: React.FC = () => {
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const navigate = useNavigate();

  const [showAllGrades, setShowAllGrades] = useState(false);
  const [courseSearch, setCourseSearch] = useState('');
  const [redeemModalOpen, setRedeemModalOpen] = useState(false);
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);

  const { data: catalog = [], isLoading: catalogLoading } = useQuery<PublicCourseCatalogItem[]>({
    queryKey: ['public-courses-catalog', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_courses_catalog', {
        p_tenant_id: tenant.id,
      });
      if (error || !data) return [];
      return (data as PublicCourseCatalogItem[]).map((c) => ({
        ...c,
        price: Number(c.price || 0),
        lessons_count: Number(c.lessons_count || 0),
        assessments_count: Number(c.assessments_count || 0),
      }));
    },
  });

  const { data: enrollments = [], isLoading: enrollmentsLoading } = useQuery<Enrollment[]>({
    queryKey: ['student-enrollments', profile?.id],
    enabled: Boolean(profile?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('enrollments')
        .select('*')
        .eq('user_id', profile!.id)
        .order('enrolled_at', { ascending: false });
      if (error || !data) return [];
      return data as Enrollment[];
    },
  });

  const { data: submissions = [] } = useQuery<RecentSubmissionRow[]>({
    queryKey: ['student-submissions-history', profile?.id],
    enabled: Boolean(profile?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_submissions')
        .select(
          `
          *,
          assessments (
            id,
            title,
            type,
            courses ( id, title )
          )
        `
        )
        .eq('user_id', profile!.id)
        .order('started_at', { ascending: false });
      if (error || !data) return [];
      return data as unknown as RecentSubmissionRow[];
    },
  });

  const { data: myDevicesCount = 0 } = useQuery<number>({
    queryKey: ['my-registered-devices-count', profile?.id],
    enabled: Boolean(profile?.id),
    queryFn: async () => {
      const { count } = await supabase
        .from('user_devices')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profile!.id)
        .eq('tenant_id', tenant.id);
      return count || 0;
    },
  });

  const enrolledMap = useMemo(() => {
    const map = new Map<string, Enrollment>();
    enrollments.forEach((e) => map.set(e.course_id, e));
    return map;
  }, [enrollments]);

  const myEnrolledCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return catalog.filter((c) => {
      if (!enrolledMap.has(c.id)) return false;
      if (q && !c.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalog, enrolledMap, courseSearch]);

  const availableCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return catalog.filter((c) => {
      if (enrolledMap.has(c.id)) return false;
      if (!showAllGrades && profile?.grade_level && c.grade_level !== profile.grade_level) {
        return false;
      }
      if (q && !c.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [catalog, enrolledMap, showAllGrades, profile?.grade_level, courseSearch]);

  const examStats = useMemo(() => {
    const graded = submissions.filter((s) => s.status === 'graded');
    const pending = submissions.filter((s) => s.status === 'pending_review');
    const avg =
      graded.length > 0
        ? Math.round(graded.reduce((sum, s) => sum + Number(s.percentage || 0), 0) / graded.length)
        : 0;
    return {
      total: submissions.length,
      gradedCount: graded.length,
      pendingCount: pending.length,
      avgPercentage: avg,
      recent: submissions.slice(0, 3),
    };
  }, [submissions]);

  const firstName = (profile?.full_name || 'بطل').trim().split(/\s+/)[0];
  const effectiveMaxDevices =
    profile?.max_devices_override ?? tenant.settings.default_max_devices ?? 1;

  return (
    <div className="space-y-8">
      {/* Personalized Student Welcome Banner */}
      <section className="relative overflow-hidden surface-card rounded-3xl p-5 sm:p-7">
        <div
          className="absolute inset-0 pointer-events-none opacity-70"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 65% 85% at 12% 20%, rgb(var(--color-primary-rgb) / 0.16), transparent 72%)',
          }}
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-[11px] font-extrabold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>بوابة الطالب الذكية</span>
              </span>
              {profile?.grade_level && (
                <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 text-[11px] font-bold">
                  {getGradeLabel(profile.grade_level)}
                </span>
              )}
              {profile?.education_type && (
                <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                  {getEducationTypeLabel(profile.education_type)}
                </span>
              )}
              {profile?.academic_track && (
                <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                  {getTrackLabel(profile.academic_track, tenant.settings.academic_tracks)}
                </span>
              )}
              {profile?.study_mode && (
                <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                  {getStudyModeLabel(profile.study_mode)}
                </span>
              )}
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-zinc-950 dark:text-zinc-50">
              أهلاً بعودتك يا {firstName}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-xl leading-relaxed">
              واصل التقدّم في محاضراتك، راجع نتائج اختباراتك لحظياً، وحافظ على مسارك نحو التفوق.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/student/results"
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141418] text-xs sm:text-sm font-bold hover:border-brand-primary transition-colors"
            >
              <Award className="w-4 h-4 text-brand-primary" />
              <span>سجل نتائجي</span>
            </Link>
            <Link
              to="/student/profile"
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <User className="w-4 h-4" />
              <span>ملفي الشخصي</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 4 Live Student Progress KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-5">
        <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-bold text-zinc-500 dark:text-zinc-400">
              كورساتك المفعلة
            </span>
            <span className="w-9 h-9 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center">
              <BookOpen className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
            {enrollments.length}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            من أصل {catalog.length} كورس على المنصة
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-bold text-zinc-500 dark:text-zinc-400">
              الامتحانات المكتملة
            </span>
            <span className="w-9 h-9 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center">
              <ClipboardCheck className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
            {examStats.total}
          </p>
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
            {examStats.pendingCount > 0 ? (
              <span className="text-amber-600 dark:text-amber-400 font-bold">
                {examStats.pendingCount} بانتظار تصحيح المقالي
              </span>
            ) : (
              `${examStats.gradedCount} تم تصحيحه بالكامل`
            )}
          </p>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-bold text-zinc-500 dark:text-zinc-400">
              متوسط درجاتك
            </span>
            <span className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-black tabular-nums text-brand-primary">
            {examStats.gradedCount > 0 ? `${examStats.avgPercentage}%` : '—'}
          </p>
          <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
            <div
              className="h-full rounded-full bg-brand-primary transition-all duration-500"
              style={{ width: `${examStats.avgPercentage}%` }}
            />
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 sm:p-5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] sm:text-xs font-bold text-zinc-500 dark:text-zinc-400">
              الأجهزة المرتبطة
            </span>
            <span className="w-9 h-9 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 ring-1 ring-inset ring-sky-500/20 flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </span>
          </div>
          <p className="text-2xl sm:text-3xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
            {myDevicesCount}
            <span className="text-sm font-bold text-zinc-400 mr-1">/ {effectiveMaxDevices}</span>
          </p>
          <Link
            to="/student/profile"
            className="inline-flex items-center gap-1 text-[11px] font-bold text-brand-primary hover:underline"
          >
            <span>تفاصيل الأجهزة والحساب</span>
            <ArrowLeft className="w-3 h-3" />
          </Link>
        </div>
      </div>

      {/* Prominent Redeem Access Code Bar */}
      <RedeemCodeCard />

      {/* Optional QR Attendance Architectural Stub (only renders if enable_qr_attendance = true) */}
      <AttendancePlaceholderCard />

      {/* Recent Exam Submissions Strip (if any) */}
      {examStats.recent.length > 0 && (
        <section className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-zinc-950 dark:text-zinc-50">
                أحدث نتائجك واختباراتك
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                تُحدّث درجاتك تلقائياً فور تصحيح المعلم للأسئلة المقالية
              </p>
            </div>
            <Link
              to="/student/results"
              className="text-xs font-extrabold text-brand-primary hover:underline inline-flex items-center gap-1"
            >
              <span>عرض السجل الكامل</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {examStats.recent.map((sub) => (
              <div
                key={sub.id}
                className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/50 p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary">
                      {sub.assessments?.type === 'homework' ? 'واجب' : 'امتحان'}
                    </span>
                    {sub.status === 'graded' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>مصحّح</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-amber-600 dark:text-amber-400">
                        <Clock className="w-3 h-3" />
                        <span>بانتظار المقالي</span>
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50 line-clamp-1">
                    {sub.assessments?.title || 'اختبار'}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {sub.assessments?.courses?.title || '—'}
                  </p>
                </div>

                <div className="pt-2.5 border-t border-zinc-200/70 dark:border-white/[0.06] flex items-center justify-between gap-2">
                  <span className="text-sm font-black tabular-nums text-brand-primary">
                    {sub.percentage}%{' '}
                    <span className="text-[11px] font-bold text-zinc-400">
                      ({sub.total_score}/{sub.max_possible_score})
                    </span>
                  </span>
                  {sub.status !== 'in_progress' && (
                    <button
                      type="button"
                      onClick={() => setReviewSubmissionId(sub.id)}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-zinc-700 dark:text-zinc-200 hover:text-brand-primary transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>مراجعة</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Search Bar when catalog has multiple courses */}
      {catalog.length > 3 && (
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="ابحث عن كورس بالاسم..."
            value={courseSearch}
            onChange={(e) => setCourseSearch(e.target.value)}
            className="w-full h-11 rounded-2xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141418] text-zinc-900 dark:text-zinc-50 pr-10 pl-4 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          />
        </div>
      )}

      {/* Section 1: My Enrolled Courses */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50 tabular-nums">
              كورساتي المشترك بها ({myEnrolledCourses.length})
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              تابع محاضراتك وقم بحل الواجبات والامتحانات في مواعيدها
            </p>
          </div>
        </div>

        {catalogLoading || enrollmentsLoading ? (
          <CardSkeletonGrid count={3} columns={3} />
        ) : myEnrolledCourses.length === 0 ? (
          <div className="surface-card rounded-3xl p-10 sm:p-12 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
                {courseSearch.trim()
                  ? 'لا توجد كورسات مشترك بها مطابقة للبحث'
                  : 'لم تشترك في أي كورس حتى الآن'}
              </h3>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                أدخل كود التفعيل بالأعلى لفتح الكورس الخاص بك، أو استكشف الحصص التجريبية المجانية
                في الكورسات المتاحة بالأسفل.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setRedeemModalOpen(true)}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <KeyRound className="w-4 h-4" />
              <span>تفعيل كورس بكود الآن</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {myEnrolledCourses.map((course) => {
              const enrollment = enrolledMap.get(course.id);
              return (
                <div
                  key={course.id}
                  className="group surface-card flex flex-col rounded-2xl overflow-hidden hover:-translate-y-1 hover:shadow-xl hover:border-brand-primary/35 transition-all duration-300"
                >
                  <div className="relative aspect-video bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                    {course.thumbnail_url ? (
                      <img
                        src={course.thumbnail_url}
                        alt={course.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-brand-primary/90 to-zinc-950 flex items-center justify-center text-white">
                        <BookOpen className="w-10 h-10 opacity-80" />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent pointer-events-none" />
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/90 backdrop-blur-md text-white text-[11px] font-bold shadow-sm">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>مشترك ومفعل</span>
                    </span>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                    <div>
                      <span className="inline-block text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20">
                        {getGradeLabel(course.grade_level)}
                      </span>
                      <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 mt-2 line-clamp-2 leading-snug">
                        {course.title}
                      </h3>
                      {enrollment && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1.5">
                          تاريخ التفعيل: {formatArabicDate(enrollment.enrolled_at)}
                        </p>
                      )}
                    </div>

                    <div className="space-y-3.5 pt-3.5 border-t border-zinc-100 dark:border-white/[0.06]">
                      <div className="flex items-center justify-between text-xs font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <PlayCircle className="w-4 h-4 text-brand-primary" />
                          <span>{course.lessons_count} محاضرة</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <FileCheck2 className="w-4 h-4 text-brand-primary" />
                          <span>{course.assessments_count} اختبار</span>
                        </span>
                      </div>

                      <Link
                        to={`/student/courses/${course.id}`}
                        className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold hover:opacity-95 transition-opacity"
                      >
                        <span>متابعة المذاكرة</span>
                        <ArrowLeft className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Discover Other Available Courses */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              كورسات متاحة للاشتراك
            </h2>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
              يمكنك مشاهدة الحصص التجريبية المجانية أو تفعيل الكورس بكود الاشتراك
            </p>
          </div>

          {profile?.grade_level && (
            <button
              type="button"
              onClick={() => setShowAllGrades((s) => !s)}
              className="px-3.5 py-1.5 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-xs font-bold hover:bg-brand-primary/[0.14] transition-colors"
            >
              {showAllGrades
                ? `عرض كورسات صفي فقط (${getGradeLabel(profile.grade_level, true)})`
                : 'عرض كورسات جميع الصفوف'}
            </button>
          )}
        </div>

        {availableCourses.length === 0 ? (
          <div className="surface-card rounded-2xl p-8 text-center space-y-2">
            <Sparkles className="w-6 h-6 text-zinc-400 mx-auto" />
            <p className="text-xs sm:text-sm font-semibold text-zinc-500 dark:text-zinc-400">
              لا توجد كورسات إضافية غير مشترك بها في هذا التصنيف حالياً.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {availableCourses.map((course) => (
              <div
                key={course.id}
                className="group surface-card flex flex-col rounded-2xl overflow-hidden hover:-translate-y-1 hover:shadow-xl hover:border-brand-primary/35 transition-all duration-300"
              >
                <div className="relative aspect-video bg-zinc-100 dark:bg-zinc-900 overflow-hidden">
                  {course.thumbnail_url ? (
                    <img
                      src={course.thumbnail_url}
                      alt={course.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-zinc-700 to-zinc-950 flex items-center justify-center text-white">
                      <BookOpen className="w-10 h-10 opacity-75" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent pointer-events-none" />
                  <div className="absolute top-3 right-3 flex gap-1.5">
                    <span className="px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-white text-[11px] font-bold border border-white/10">
                      {getGradeLabel(course.grade_level)}
                    </span>
                    {course.has_free_preview && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/90 backdrop-blur-md text-white text-[11px] font-bold">
                        حصة مجانية
                      </span>
                    )}
                  </div>
                  <span className="absolute bottom-3 left-3 px-3 py-1 rounded-full bg-white/95 dark:bg-[#111114]/95 text-brand-primary font-extrabold text-xs shadow-sm tabular-nums">
                    {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
                  </span>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h3 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 line-clamp-2 leading-snug">
                      {course.title}
                    </h3>
                    {course.description && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1.5 line-clamp-2 leading-relaxed">
                        {course.description}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 pt-3.5 border-t border-zinc-100 dark:border-white/[0.06]">
                    <Link
                      to={`/student/courses/${course.id}`}
                      className="h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl border border-zinc-200 dark:border-white/10 hover:border-brand-primary text-xs font-bold transition-colors"
                    >
                      <PlayCircle className="w-4 h-4 text-brand-primary" />
                      <span>استعراض المحتوى</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => setRedeemModalOpen(true)}
                      className="h-10 inline-flex items-center justify-center gap-1.5 px-3 rounded-xl bg-brand-primary text-white text-xs font-extrabold hover:opacity-95 transition-opacity"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>تفعيل بكود</span>
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={redeemModalOpen}
        onClose={() => setRedeemModalOpen(false)}
        title="تفعيل كورس بكود الاشتراك"
        maxWidthClass="max-w-md"
      >
        <RedeemCodeCard
          compact
          onRedeemed={(courseId) => {
            setRedeemModalOpen(false);
            navigate(`/student/courses/${courseId}`);
          }}
        />
      </Modal>

      <SubmissionReviewModal
        submissionId={reviewSubmissionId}
        onClose={() => setReviewSubmissionId(null)}
      />
    </div>
  );
};
