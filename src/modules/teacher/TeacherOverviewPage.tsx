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
import { LoadingScreen } from '@/core/components/LoadingScreen';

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
    return <LoadingScreen fullScreen={false} message="جاري تحميل إحصائيات المنصة..." />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">
            مرحباً بك في لوحة إدارة {tenant.brand_name}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            ملخص شامل لأداء المنصة، اشتراكات الطلاب، والأكواد والتصحيحات المعلقة
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/teacher/courses"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة كورس / محاضرة</span>
          </Link>
          <Link
            to="/teacher/codes"
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs sm:text-sm font-bold hover:border-brand-primary"
          >
            <KeyRound className="w-4 h-4 text-brand-primary" />
            <span>توليد أكواد</span>
          </Link>
        </div>
      </div>

      {/* Mandatory 4 Key Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              إجمالي الطلاب المسجلين
            </span>
            <div className="w-10 h-10 rounded-xl bg-sky-100 dark:bg-sky-950/70 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-slate-900 dark:text-white mt-3">
            {stats.totalStudents.toLocaleString('ar-EG')}
          </p>
          <Link
            to="/teacher/students"
            className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-brand-primary hover:underline"
          >
            <span>إدارة الطلاب والأجهزة</span>
            <ArrowLeft className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              الاشتراكات الفعالة
            </span>
            <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-slate-900 dark:text-white mt-3">
            {stats.activeEnrollments.toLocaleString('ar-EG')}
          </p>
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            موزعة على {stats.totalCourses} كورس تعليمي
          </p>
        </div>

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              أكواد التفعيل (متاح / مستخدم)
            </span>
            <div className="w-10 h-10 rounded-xl bg-violet-100 dark:bg-violet-950/70 text-violet-600 dark:text-violet-400 flex items-center justify-center">
              <KeyRound className="w-5 h-5" />
            </div>
          </div>
          <div className="flex items-baseline gap-2 mt-3">
            <span className="text-3xl font-black text-slate-900 dark:text-white">
              {stats.unusedCodes.toLocaleString('ar-EG')}
            </span>
            <span className="text-xs font-bold text-emerald-600">متاح</span>
            <span className="text-slate-300 dark:text-slate-700">/</span>
            <span className="text-sm font-extrabold text-slate-500">
              {stats.usedCodes.toLocaleString('ar-EG')} مستخدم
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

        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
              إجابات مقالية بانتظار التصحيح
            </span>
            <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </div>
          </div>
          <p className="text-3xl font-black text-amber-600 dark:text-amber-400 mt-3">
            {stats.pendingEssays.toLocaleString('ar-EG')}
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
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-black text-slate-900 dark:text-white">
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
            <p className="text-xs text-slate-500 py-6 text-center">
              لا يوجد طلاب مسجلون بعد على هذه المنصة.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {stats.recentStudents.map((st) => (
                <div key={st.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {st.full_name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      هاتف: {st.phone} • {getGradeLabel(st.grade_level)}
                    </p>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {formatArabicDate(st.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
          <h2 className="text-base font-black text-slate-900 dark:text-white">
            روابط الإدارة السريعة
          </h2>
          <div className="grid grid-cols-1 gap-3">
            <Link
              to="/teacher/courses"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-brand-primary transition-colors"
            >
              <BookOpen className="w-5 h-5 text-brand-primary shrink-0" />
              <div>
                <p className="text-sm font-extrabold">إدارة المنهج والمحاضرات</p>
                <p className="text-xs text-slate-500">
                  رفع روابط يوتيوب، مذكرات Google Drive، وشروط فتح الحصص
                </p>
              </div>
            </Link>
            <Link
              to="/teacher/assessments"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-brand-primary transition-colors"
            >
              <ClipboardCheck className="w-5 h-5 text-brand-primary shrink-0" />
              <div>
                <p className="text-sm font-extrabold">بناء الاختبارات والواجبات</p>
                <p className="text-xs text-slate-500">
                  أسئلة اختيارية ومقالية مع ضغط الصور التلقائي وتصحيح فوري
                </p>
              </div>
            </Link>
            <Link
              to="/teacher/settings"
              className="flex items-center gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-brand-primary transition-colors"
            >
              <Settings className="w-5 h-5 text-brand-primary shrink-0" />
              <div>
                <p className="text-sm font-extrabold">تخصيص الهوية والشُعب الدراسية</p>
                <p className="text-xs text-slate-500">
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

