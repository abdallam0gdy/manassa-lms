import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  KeyRound,
  PlayCircle,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type { Enrollment, PublicCourseCatalogItem } from '@/core/types/database';
import {
  formatArabicDate,
  formatEgyptianCurrency,
  getGradeLabel,
} from '@/core/utils/egyptianAcademic';
import { CardSkeletonGrid } from '@/core/components/Skeleton';
import { RedeemCodeCard } from '@/modules/student/components/RedeemCodeCard';
import { Modal } from '@/core/components/Modal';
import { AttendancePlaceholderCard } from '@/modules/attendance/AttendancePlaceholderCard';

export const StudentDashboardPage: React.FC = () => {
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [showAllGrades, setShowAllGrades] = useState(false);
  const [redeemModalOpen, setRedeemModalOpen] = useState(false);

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

  const enrolledMap = useMemo(() => {
    const map = new Map<string, Enrollment>();
    enrollments.forEach((e) => map.set(e.course_id, e));
    return map;
  }, [enrollments]);

  const myEnrolledCourses = useMemo(
    () => catalog.filter((c) => enrolledMap.has(c.id)),
    [catalog, enrolledMap]
  );

  const availableCourses = useMemo(() => {
    return catalog.filter((c) => {
      if (enrolledMap.has(c.id)) return false;
      if (!showAllGrades && profile?.grade_level && c.grade_level !== profile.grade_level) {
        return false;
      }
      return true;
    });
  }, [catalog, enrolledMap, showAllGrades, profile?.grade_level]);

  return (
    <div className="space-y-10">
      {/* Prominent Redeem Access Code Bar */}
      <RedeemCodeCard />

      {/* Optional QR Attendance Architectural Stub (only renders if enable_qr_attendance = true) */}
      <AttendancePlaceholderCard />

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
                لم تشترك في أي كورس حتى الآن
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
                    {formatEgyptianCurrency(course.price)}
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
    </div>
  );
};
