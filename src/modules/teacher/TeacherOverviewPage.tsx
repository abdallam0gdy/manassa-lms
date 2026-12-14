import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  Plus,
  Settings,
  Users,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { Profile } from '@/core/types/database';
import { formatArabicDate, getGradeLabel } from '@/core/utils/egyptianAcademic';
import { SkeletonBlock, StatsSkeletonGrid } from '@/core/components/Skeleton';

interface OverviewStats {
  totalStudents: number;
  activeEnrollments: number;
  unusedCodes: number;
  usedCodes: number;
  pendingEssays: number;
  totalCourses: number;
  recentStudents: Profile[];
}

export const TeacherOverviewPage: React.FC = () => {
  const { tenant } = useTenant();

  const { data: stats, isLoading } = useQuery<OverviewStats>({
    queryKey: ['teacher-overview-stats', tenant.id],
    queryFn: async () => {
      const [
        studentsRes,
        enrollmentsRes,
        unusedCodesRes,
        usedCodesRes,
        coursesRes,
        pendingEssaysRes,
        recentStudentsRes,
      ] = await Promise.all([
        supabase
          .from('profiles')
          .select('id', { count: 'exact', head: true })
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
        supabase.rpc('get_pending_essay_reviews'),
        supabase
          .from('profiles')
          .select('*')
          .eq('tenant_id', tenant.id)
          .eq('role', 'student')
          .order('created_at', { ascending: false })
          .limit(5),
      ]);

      return {
        totalStudents: studentsRes.count || 0,
        activeEnrollments: enrollmentsRes.count || 0,
        unusedCodes: unusedCodesRes.count || 0,
        usedCodes: usedCodesRes.count || 0,
        totalCourses: coursesRes.count || 0,
        pendingEssays: Array.isArray(pendingEssaysRes.data)
          ? pendingEssaysRes.data.length
          : 0,
        recentStudents: (recentStudentsRes.data || []) as Profile[],
      };
    },
  });

  if (isLoading || !stats) {
    return (
      <div className="space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            <SkeletonBlock className="h-7 w-72" />
            <SkeletonBlock className="h-4 w-96" />
          </div>
          <div className="flex gap-2.5">
            <SkeletonBlock className="h-10 w-40 rounded-full" />
            <SkeletonBlock className="h-10 w-32 rounded-full" />
          </div>
        </div>
        <StatsSkeletonGrid count={4} />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SkeletonBlock className="lg:col-span-7 h-72 rounded-2xl" />
          <SkeletonBlock className="lg:col-span-5 h-72 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            مرحباً بك في لوحة إدارة {tenant.brand_name}
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            ملخص شامل لأداء المنصة، اشتراكات الطلاب، والأكواد والتصحيحات المعلقة
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/teacher/courses"
            className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة كورس / محاضرة</span>
          </Link>
          <Link
            to="/teacher/codes"
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-xs sm:text-sm font-bold hover:border-brand-primary/50 transition-colors"
          >
            <KeyRound className="w-4 h-4 text-brand-primary" />
            <span>توليد أكواد</span>
          </Link>
        </div>
      </div>

      {/* Bento KPI Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="surface-card rounded-2xl p-5 hover:border-brand-primary/30 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              إجمالي الطلاب المسجلين
            </span>
            <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50 mt-3.5">
            {stats.totalStudents}
          </p>
          <Link
            to="/teacher/students"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand-primary hover:underline"
          >
            <span>إدارة الطلاب والأجهزة</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="surface-card rounded-2xl p-5 hover:border-emerald-500/30 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              الاشتراكات الفعالة
            </span>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50 mt-3.5">
            {stats.activeEnrollments}
          </p>
          <p className="mt-3 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
            موزعة على {stats.totalCourses} كورس تعليمي
          </p>
        </div>

        <div className="surface-card rounded-2xl p-5 hover:border-violet-500/30 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              أكواد التفعيل (متاح / مستخدم)
            </span>
            <div className="w-10 h-10 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 ring-1 ring-inset ring-violet-500/20 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-3.5 tabular-nums">
            <span className="text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              {stats.unusedCodes}
            </span>
            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">متاح</span>
            <span className="text-zinc-300 dark:text-zinc-700">/</span>
            <span className="text-sm font-extrabold text-zinc-500 dark:text-zinc-400">
              {stats.usedCodes} مستخدم
            </span>
          </div>
          <Link
            to="/teacher/codes"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand-primary hover:underline"
          >
            <span>طباعة وتصدير الأكواد</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="surface-card rounded-2xl p-5 hover:border-amber-500/30 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
              إجابات مقالية بانتظار التصحيح
            </span>
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-extrabold tracking-tight tabular-nums text-amber-600 dark:text-amber-400 mt-3.5">
            {stats.pendingEssays}
          </p>
          <Link
            to="/teacher/assessments?tab=grading"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline"
          >
            <span>الذهاب لطابور التصحيح المقالي</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Recent Students & Quick Management Shortcuts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 surface-card rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              أحدث الطلاب المسجلين
            </h2>
            <Link
              to="/teacher/students"
              className="text-xs font-bold text-brand-primary hover:underline"
            >
              عرض الكل
            </Link>
          </div>

          {stats.recentStudents.length === 0 ? (
            <div className="py-10 text-center space-y-2">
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
                  className="py-3.5 flex items-center justify-between gap-3 rounded-xl px-2 hover:bg-zinc-50 dark:hover:bg-white/[0.02] transition-colors"
                >
                  <div>
                    <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                      {st.full_name}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                      هاتف: {st.phone} • {getGradeLabel(st.grade_level)}
                    </p>
                  </div>
                  <span className="text-[11px] font-medium text-zinc-400 dark:text-zinc-500 shrink-0">
                    {formatArabicDate(st.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 surface-card rounded-2xl p-6 space-y-4">
          <h2 className="text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
            روابط الإدارة السريعة
          </h2>
          <div className="grid grid-cols-1 gap-3">
            <Link
              to="/teacher/courses"
              className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
            >
              <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                <BookOpen className="w-5 h-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                  إدارة المنهج والمحاضرات
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  روابط يوتيوب، مذكرات Google Drive، وشروط فتح الحصص
                </p>
              </div>
            </Link>
            <Link
              to="/teacher/assessments"
              className="flex items-center gap-3.5 p-3.5 rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/50 dark:bg-zinc-900/40 hover:border-brand-primary/50 transition-colors"
            >
              <span className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                <ClipboardCheck className="w-5 h-5" />
              </span>
              <div>
                <p className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                  بناء الاختبارات والواجبات
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  أسئلة اختيارية ومقالية مع ضغط الصور التلقائي وتصحيح فوري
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
                  تخصيص الهوية والشُعب الدراسية
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  الألوان، صورة المعلم، حد الأجهزة، ومسارات الثانوية والبكالوريا
                </p>
              </div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
