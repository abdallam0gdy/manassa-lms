import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  GraduationCap,
  KeyRound,
  Plus,
  Radio,
  Settings,
  User,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type { AssessmentSubmission, GradeLevel, Profile } from '@/core/types/database';
import {
  formatArabicDate,
  getGradeLabel,
  getTenantGradeOptions,
} from '@/core/utils/egyptianAcademic';
import { SkeletonBlock, StatsSkeletonGrid } from '@/core/components/Skeleton';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';

interface RecentTeacherSubmission extends AssessmentSubmission {
  profiles: {
    id: string;
    full_name: string;
    phone: string;
  } | null;
  assessments: {
    id: string;
    title: string;
    type: 'exam' | 'homework';
  } | null;
}

interface OverviewStats {
  totalStudents: number;
  activeEnrollments: number;
  unusedCodes: number;
  usedCodes: number;
  pendingEssays: number;
  totalCourses: number;
  totalLessons: number;
  gradeBreakdown: Record<GradeLevel, number>;
  recentStudents: Profile[];
  recentSubmissions: RecentTeacherSubmission[];
}

export const TeacherOverviewPage: React.FC = () => {
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);

  const { data: stats, isLoading } = useQuery<OverviewStats>({
    queryKey: ['teacher-overview-stats', tenant.id],
    queryFn: async () => {
      const [
        studentsRes,
        enrollmentsRes,
        unusedCodesRes,
        usedCodesRes,
        coursesRes,
        lessonsRes,
        pendingEssaysRes,
        recentStudentsRes,
        recentSubmissionsRes,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id, grade_level')
          .eq('tenant_id', tenant.id)
          .eq('role', 'student'),
        supabase
          .from('enrollments')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenant.id),
        supabase
          .from('access_codes')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenant.id)
          .eq('is_used', false),
        supabase
          .from('access_codes')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenant.id)
          .eq('is_used', true),
        supabase
          .from('courses')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenant.id),
        supabase
          .from('lessons')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenant.id),
        supabase.rpc('get_pending_essay_reviews'),
        supabase
          .from('profiles')
          .select('*')
          .eq('tenant_id', tenant.id)
          .eq('role', 'student')
          .order('created_at', { ascending: false })
          .limit(5),
        supabase
          .from('assessment_submissions')
          .select(
            `
            *,
            profiles:user_id ( id, full_name, phone ),
            assessments ( id, title, type )
          `
          )
          .eq('tenant_id', tenant.id)
          .order('started_at', { ascending: false })
          .limit(6),
      ]);

      const allStudents = (studentsRes.data || []) as Array<{
        id: string;
        grade_level: GradeLevel | null;
      }>;
      const gradeBreakdown: Record<GradeLevel, number> = {
        '1prep': 0,
        '2prep': 0,
        '3prep': 0,
        '1sec': 0,
        '2sec': 0,
        '3sec': 0,
      };
      allStudents.forEach((s) => {
        if (s.grade_level && gradeBreakdown[s.grade_level] !== undefined) {
          gradeBreakdown[s.grade_level] += 1;
        }
      });

      return {
        totalStudents: allStudents.length,
        activeEnrollments: enrollmentsRes.count || 0,
        unusedCodes: unusedCodesRes.count || 0,
        usedCodes: usedCodesRes.count || 0,
        totalCourses: coursesRes.count || 0,
        totalLessons: lessonsRes.count || 0,
        pendingEssays: Array.isArray(pendingEssaysRes.data)
          ? pendingEssaysRes.data.length
          : 0,
        gradeBreakdown,
        recentStudents: (recentStudentsRes.data || []) as Profile[],
        recentSubmissions: (recentSubmissionsRes.data || []) as unknown as RecentTeacherSubmission[],
      };
    },
  });

  if (isLoading || !stats) {
    return (
      <div className="space-y-8">
        <SkeletonBlock className="h-36 rounded-3xl" />
        <StatsSkeletonGrid count={4} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SkeletonBlock className="lg:col-span-7 h-80 rounded-2xl" />
          <SkeletonBlock className="lg:col-span-5 h-80 rounded-2xl" />
        </div>
      </div>
    );
  }

  const totalCodes = stats.unusedCodes + stats.usedCodes;
  const usedCodesPct = totalCodes > 0 ? Math.round((stats.usedCodes / totalCodes) * 100) : 0;

  return (
    <div className="space-y-7">
      {/* Command Center Welcome Banner */}
      <section className="relative overflow-hidden surface-card rounded-3xl p-5 sm:p-7">
        <div
          className="absolute inset-0 pointer-events-none opacity-75"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 60% 90% at 15% 15%, rgb(var(--color-primary-rgb) / 0.16), transparent 70%)',
          }}
        />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/25 text-[11px] font-extrabold">
                <Radio className="w-3.5 h-3.5 animate-pulse" />
                <span>المتابعة اللحظية للطلاب مفعّلة</span>
              </span>
              <span className="px-2.5 py-1 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold">
                {tenant.brand_name}
              </span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-zinc-950 dark:text-zinc-50">
              أهلاً بك، {profile?.full_name || tenant.hero_config.teacher_name || 'المعلم'}
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-xl leading-relaxed">
              غرفة قيادة منصتك — تابع نشاط الطلاب، تسليمات الامتحانات، الأكواد، وأجهزتهم لحظياً من مكان واحد.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              to="/teacher/courses"
              className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
              <span>إدارة الكورسات</span>
            </Link>
            <Link
              to="/teacher/codes"
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141418] text-xs sm:text-sm font-bold hover:border-brand-primary/50 transition-colors"
            >
              <KeyRound className="w-4 h-4 text-brand-primary" />
              <span>توليد أكواد</span>
            </Link>
            <Link
              to="/teacher/profile"
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#141418] text-xs sm:text-sm font-bold hover:border-brand-primary/50 transition-colors"
            >
              <User className="w-4 h-4 text-brand-primary" />
              <span>ملفي الشخصي</span>
            </Link>
          </div>
        </div>
      </section>

      {/* 4 Enhanced Bento KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="surface-card rounded-2xl p-5 hover:border-brand-primary/35 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              إجمالي الطلاب المسجلين
            </span>
            <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50 mt-3.5">
            {stats.totalStudents}
          </p>
          <Link
            to="/teacher/students"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand-primary hover:underline"
          >
            <span>إدارة الطلاب والأجهزة والمحاولات</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="surface-card rounded-2xl p-5 hover:border-emerald-500/35 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              الاشتراكات الفعالة والمحتوى
            </span>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50 mt-3.5">
            {stats.activeEnrollments}
          </p>
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums flex items-center gap-2">
            <span>{stats.totalCourses} كورس</span>
            <span>•</span>
            <span className="inline-flex items-center gap-1">
              <Video className="w-3.5 h-3.5 text-brand-primary" />
              {stats.totalLessons} محاضرة
            </span>
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5 hover:border-violet-500/35 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              أكواد التفعيل (متاح / مستخدم)
            </span>
            <div className="w-10 h-10 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 ring-1 ring-inset ring-violet-500/20 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-3.5 tabular-nums">
            <span className="text-3xl font-black tracking-tight text-zinc-950 dark:text-zinc-50">
              {stats.unusedCodes}
            </span>
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">متاح</span>
            <span className="text-zinc-300 dark:text-zinc-700">/</span>
            <span className="text-sm font-extrabold text-zinc-500 dark:text-zinc-400">
              {stats.usedCodes} مستخدم
            </span>
          </div>
          <div className="mt-3 space-y-1">
            <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full bg-violet-500 transition-all"
                style={{ width: `${usedCodesPct}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold">
              <span className="text-zinc-500 dark:text-zinc-400 tabular-nums">
                استهلاك {usedCodesPct}%
              </span>
              <Link to="/teacher/codes" className="text-brand-primary hover:underline">
                إدارة الأكواد ←
              </Link>
            </div>
          </div>
        </div>

        <div
          className={`surface-card rounded-2xl p-5 transition-colors ${
            stats.pendingEssays > 0
              ? 'ring-1 ring-amber-500/35 hover:border-amber-500/50'
              : 'hover:border-emerald-500/35'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              أسئلة مقالية بانتظار التصحيح
            </span>
            <div
              className={`w-10 h-10 rounded-xl ring-1 ring-inset flex items-center justify-center ${
                stats.pendingEssays > 0
                  ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-amber-500/20'
                  : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-emerald-500/20'
              }`}
            >
              <ClipboardCheck className="w-5 h-5" />
            </div>
          </div>
          <p
            className={`text-3xl font-black tracking-tight tabular-nums mt-3.5 ${
              stats.pendingEssays > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {stats.pendingEssays}
          </p>
          <Link
            to="/teacher/assessments?tab=grading"
            className={`mt-3 inline-flex items-center gap-1 text-xs font-bold hover:underline ${
              stats.pendingEssays > 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            <span>
              {stats.pendingEssays > 0
                ? 'بدء التصحيح المقالي الآن'
                : 'جميع الإجابات المقالية مصححة'}
            </span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Live Operations Split Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Primary Column: Latest Exam Submissions (Live Review Right From Dashboard!) */}
        <div className="lg:col-span-7 space-y-6">
          <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                  <Award className="w-4 h-4 text-brand-primary" />
                  <span>أحدث تسليمات امتحانات الطلاب</span>
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  تظهر حلول الطلاب هنا لحظياً مع إمكانية مراجعة أي إجابة فوراً
                </p>
              </div>
              <Link
                to="/teacher/assessments?tab=submissions"
                className="text-xs font-extrabold text-brand-primary hover:underline shrink-0"
              >
                كل الحلول ←
              </Link>
            </div>

            {stats.recentSubmissions.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <Award className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                  لم يُسلّم أي طالب امتحاناً أو واجباً بعد.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {stats.recentSubmissions.map((sub) => (
                  <div
                    key={sub.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                          {sub.profiles?.full_name || 'طالب'}
                        </p>
                        {sub.status === 'graded' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[10px] font-extrabold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>تم التصحيح</span>
                          </span>
                        ) : sub.status === 'pending_review' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold">
                            <Clock className="w-3 h-3" />
                            <span>بانتظار المقالي</span>
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-300 text-[10px] font-extrabold">
                            قيد الحل
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                        {sub.assessments?.title || 'امتحان'} •{' '}
                        {sub.submitted_at
                          ? formatArabicDate(sub.submitted_at, true)
                          : formatArabicDate(sub.started_at, true)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                      <div className="text-left tabular-nums">
                        <p className="text-sm font-black text-brand-primary">{sub.percentage}%</p>
                        <p className="text-[10px] font-bold text-zinc-400">
                          {sub.total_score}/{sub.max_possible_score}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReviewSubmissionId(sub.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white text-xs font-extrabold transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>عرض الحل</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Latest Registered Students */}
          <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                <Users className="w-4 h-4 text-brand-primary" />
                <span>أحدث الطلاب المسجلين</span>
              </h2>
              <Link
                to="/teacher/students"
                className="text-xs font-extrabold text-brand-primary hover:underline"
              >
                عرض الكل ←
              </Link>
            </div>

            {stats.recentStudents.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <Users className="w-8 h-8 text-zinc-400 mx-auto" />
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  لا يوجد طلاب مسجلون بعد على هذه المنصة.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {stats.recentStudents.map((st) => (
                  <div
                    key={st.id}
                    className="py-3 flex items-center justify-between gap-3 rounded-xl px-2 hover:bg-zinc-50 dark:hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-9 h-9 rounded-full bg-brand-primary/10 text-brand-primary font-black text-xs flex items-center justify-center shrink-0">
                        {st.full_name.trim().charAt(0)}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                          {st.full_name}
                        </p>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                          {st.phone} • {getGradeLabel(st.grade_level, true)}
                        </p>
                      </div>
                    </div>
                    <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 shrink-0">
                      {formatArabicDate(st.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Secondary Column: Grade Distribution + Quick Shortcuts */}
        <div className="lg:col-span-5 space-y-6">
          {/* Students Distribution by Grade */}
          <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
              <GraduationCap className="w-4 h-4 text-brand-primary" />
              <span>توزيع الطلاب حسب الصف الدراسي</span>
            </h2>

            <div className="space-y-3.5">
              {getTenantGradeOptions(tenant.settings.grade_levels)
                .slice()
                .reverse()
                .map((opt) => {
                  const g = opt.value;
                  const count = stats.gradeBreakdown[g] || 0;
                  const pct =
                    stats.totalStudents > 0 ? Math.round((count / stats.totalStudents) * 100) : 0;
                  return (
                    <div key={g} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold tabular-nums">
                        <span className="text-zinc-800 dark:text-zinc-200">{getGradeLabel(g)}</span>
                        <span className="text-zinc-500 dark:text-zinc-400">
                          {count} طالب ({pct}%)
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-zinc-100 dark:bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-brand-primary transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Quick Management Shortcuts */}
          <div className="surface-card rounded-2xl p-5 sm:p-6 space-y-3.5">
            <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              اختصارات الإدارة السريعة
            </h2>
            <div className="grid grid-cols-1 gap-2.5">
              <Link
                to="/teacher/courses"
                className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
              >
                <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                  <BookOpen className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                    استوديو الكورسات والمناهج
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    الأبواب، المحاضرات، المذكرات، وشروط الفتح
                  </p>
                </div>
              </Link>
              <Link
                to="/teacher/assessments?tab=submissions"
                className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
              >
                <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                  <ClipboardCheck className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                    الامتحانات وحلول الطلاب
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    بناء الأسئلة، تصحيح المقالي، ومراجعة إجابات الطلاب
                  </p>
                </div>
              </Link>
              <Link
                to="/teacher/settings"
                className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
              >
                <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                  <Settings className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                    تخصيص المنصة والشُعب
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    الهوية، الألوان، حد الأجهزة والمحاولات، والمسارات
                  </p>
                </div>
              </Link>
              <Link
                to="/teacher/profile"
                className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
              >
                <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                  <User className="w-5 h-5" />
                </span>
                <div>
                  <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                    حسابي وكلمة المرور
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    تعديل الاسم الظاهر وتحديث كلمة المرور بأمان
                  </p>
                </div>
              </Link>
            </div>
          </div>
        </div>
      </div>

      <SubmissionReviewModal
        submissionId={reviewSubmissionId}
        onClose={() => setReviewSubmissionId(null)}
      />
    </div>
  );
};
