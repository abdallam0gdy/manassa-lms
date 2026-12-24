import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileText,
  Filter,
  GraduationCap,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { resolveTenantCanonicalOrigin, usePageSeo } from '@/core/hooks/usePageSeo';
import type {
  EducationType,
  GradeLevel,
  PublicCourseCatalogItem,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTrackLabel,
  GRADE_LEVEL_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { CardSkeletonGrid } from '@/core/components/Skeleton';
import ThemeShell from '@/themes/default/ThemeShell';

export const LandingPage: React.FC = () => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff } = useAuth();

  usePageSeo({
    title:
      tenant.settings.seo?.meta_title?.trim() ||
      (tenant.hero_config.teacher_title
        ? `${tenant.brand_name} | ${tenant.hero_config.teacher_title}`
        : tenant.brand_name),
    description:
      tenant.settings.seo?.meta_description?.trim() ||
      tenant.hero_config.bio?.trim() ||
      tenant.hero_config.headline?.trim(),
    canonicalOrigin: resolveTenantCanonicalOrigin(tenant),
    canonicalPath: '/',
    noindex: false,
  });

  const [selectedGrade, setSelectedGrade] = useState<GradeLevel | 'all'>('all');
  const [selectedEduType, setSelectedEduType] = useState<EducationType | 'all'>('all');
  const [selectedTrack, setSelectedTrack] = useState<string>('all');

  const { data: courses = [], isLoading } = useQuery<PublicCourseCatalogItem[]>({
    queryKey: ['public-courses-catalog', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_courses_catalog', {
        p_tenant_id: tenant.id,
      });
      if (error || !data) return [];
      return (data as PublicCourseCatalogItem[]).map((item) => ({
        ...item,
        price: Number(item.price || 0),
        lessons_count: Number(item.lessons_count || 0),
        assessments_count: Number(item.assessments_count || 0),
      }));
    },
  });

  const activeTracks = useMemo(() => {
    return (tenant.settings.academic_tracks || []).filter((track) => {
      if (!track.active) return false;
      if (selectedGrade === 'all') return true;
      if (selectedGrade === '1sec') return false;
      return track.grades.includes(selectedGrade);
    });
  }, [tenant.settings.academic_tracks, selectedGrade]);

  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      if (selectedGrade !== 'all' && course.grade_level !== selectedGrade) {
        return false;
      }
      if (
        selectedEduType !== 'all' &&
        course.education_type &&
        course.education_type !== selectedEduType
      ) {
        return false;
      }
      if (
        selectedTrack !== 'all' &&
        course.academic_track &&
        course.academic_track !== selectedTrack
      ) {
        return false;
      }
      return true;
    });
  }, [courses, selectedGrade, selectedEduType, selectedTrack]);

  const totalLessonsCount = useMemo(
    () => courses.reduce((sum, c) => sum + c.lessons_count, 0),
    [courses]
  );

  const totalAssessmentsCount = useMemo(
    () => courses.reduce((sum, c) => sum + c.assessments_count, 0),
    [courses]
  );

  const hero = tenant.hero_config;
  const highlights =
    Array.isArray(hero.highlights) && hero.highlights.length > 0
      ? hero.highlights
      : [
          'شرح مبسط وتفصيلي يغطي كافة نواتج التعلم للنظام الجديد',
          'امتحانات إلكترونية وتصحيح مقالي دقيق مع ملاحظات المعلم',
          'مذكرات PDF منظمة ومتابعة مستمرة لمستوى الطالب',
        ];

  const bentoFeatures = [
    {
      icon: ShieldCheck,
      title: 'حماية ذكية للمحاضرات',
      description: 'مشغل فيديو مخصص بعلامة مائية متحركة برقم الطالب لمنع التسريب.',
      span: 'lg:col-span-6',
    },
    {
      icon: ClipboardCheck,
      title: 'امتحانات وتصحيح فوري',
      description: 'تصحيح تلقائي للاختياري ومراجعة مقالية بالخطوات المصورة.',
      span: 'lg:col-span-6',
    },
    {
      icon: FileText,
      title: 'مذكرات وملخصات منظمة',
      description: 'روابط مباشرة لمذكرات كل حصة وأهم مسائل النظام الجديد.',
      span: 'lg:col-span-4',
    },
    {
      icon: TrendingUp,
      title: 'تدرج تعليمي مشروط',
      description: 'فتح المحاضرات الجديدة بعد اجتياز واجب أو امتحان الحصة السابقة.',
      span: 'lg:col-span-4',
    },
    {
      icon: Sparkles,
      title: 'تدعم كل الشُعب والمسارات',
      description: 'الثانوية العامة ومسارات البكالوريا المصرية من أولى حتى ثالثة ثانوي.',
      span: 'lg:col-span-4',
    },
  ];

  return (
    <ThemeShell>
      {/* Asymmetric Modern Hero Section */}
      <section className="relative overflow-hidden bg-dot-grid bg-brand-glow border-b border-zinc-200/80 dark:border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 lg:py-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-14 items-center">
            {/* Right Content Column */}
            <div className="lg:col-span-7 space-y-7">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-xs sm:text-sm font-bold">
                <span className="relative flex h-2 w-2">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-brand-primary opacity-75" />
                  <span className="relative inline-flex rounded-full h-2 w-2 bg-brand-primary" />
                </span>
                <span>
                  {hero.teacher_title || 'منصة تعليمية متخصصة للثانوية العامة والبكالوريا المصرية'}
                </span>
              </div>

              <h1 className="text-3xl sm:text-5xl lg:text-[3.25rem] font-extrabold tracking-tight text-zinc-950 dark:text-white leading-[1.18]">
                {hero.headline || `مرحباً بك في ${tenant.brand_name}`}
              </h1>

              <p className="text-base sm:text-lg text-zinc-600 dark:text-zinc-400 leading-relaxed max-w-2xl">
                {hero.bio ||
                  'منصة تعليمية متكاملة تجمع بين الشرح العميق، المذكرات المنظمة، والاختبارات الدورية لضمان تفوقك الدراسي خطوة بخطوة.'}
              </p>

              <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                {highlights.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-2.5 text-sm font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    <span className="w-5 h-5 rounded-full bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0 mt-0.5">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    </span>
                    <span className="leading-relaxed">{point}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center gap-3.5 pt-2">
                {isAuthenticated ? (
                  <Link
                    to={isStaff ? '/teacher' : '/student'}
                    className="inline-flex items-center gap-2 px-7 h-12 rounded-full bg-brand-primary text-white font-extrabold text-sm sm:text-base shadow-lg shadow-brand-primary/25 hover:opacity-95 transition-all hover:-translate-y-0.5"
                  >
                    <span>{isStaff ? 'الذهاب للوحة المعلم' : 'الذهاب إلى كورساتي'}</span>
                    <ArrowLeft className="w-4 h-4" />
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/register"
                      className="inline-flex items-center gap-2 px-7 h-12 rounded-full bg-brand-primary text-white font-extrabold text-sm sm:text-base shadow-lg shadow-brand-primary/25 hover:opacity-95 transition-all hover:-translate-y-0.5"
                    >
                      <span>ابدأ الآن وأنشئ حسابك</span>
                      <ArrowLeft className="w-4 h-4" />
                    </Link>
                    <Link
                      to="/login"
                      className="inline-flex items-center gap-2 px-6 h-12 rounded-full bg-white dark:bg-[#111114] border border-zinc-200/80 dark:border-white/10 hover:border-brand-primary/50 text-zinc-800 dark:text-zinc-100 font-bold text-sm sm:text-base transition-colors"
                    >
                      <span>لدي حساب بالفعل</span>
                    </Link>
                  </>
                )}
                <a
                  href="#courses-catalog"
                  className="inline-flex items-center gap-1.5 px-4 h-12 rounded-full text-zinc-600 dark:text-zinc-400 hover:text-brand-primary dark:hover:text-brand-primary font-bold text-sm transition-colors"
                >
                  <span>تصفح الكورسات المتاحة</span>
                </a>
              </div>

              {/* Compact Trust Metrics Strip */}
              <div className="pt-6 border-t border-zinc-200/70 dark:border-white/[0.08] grid grid-cols-3 gap-4 max-w-lg">
                <div>
                  <p className="text-2xl font-extrabold tracking-tight tabular-nums text-zinc-900 dark:text-white">
                    {courses.length}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">كورس متاح</p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold tracking-tight tabular-nums text-zinc-900 dark:text-white">
                    {totalLessonsCount}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                    محاضرة شرح
                  </p>
                </div>
                <div>
                  <p className="text-2xl font-extrabold tracking-tight tabular-nums text-brand-primary">
                    {totalAssessmentsCount > 0 ? totalAssessmentsCount : '100%'}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 font-medium">
                    {totalAssessmentsCount > 0 ? 'امتحان وتدريب' : 'تصحيح فوري'}
                  </p>
                </div>
              </div>
            </div>

            {/* Left Teacher Showcase Card with Floating Stat Badges */}
            <div className="lg:col-span-5">
              <div className="relative max-w-md mx-auto">
                <div className="absolute -inset-4 rounded-[2rem] bg-brand-primary/20 dark:bg-brand-primary/25 blur-3xl opacity-60 pointer-events-none" />

                <div className="relative surface-card rounded-3xl overflow-hidden p-2">
                  <div className="relative rounded-2xl overflow-hidden bg-zinc-100 dark:bg-zinc-900">
                    {hero.teacher_photo_url ? (
                      <img
                        src={hero.teacher_photo_url}
                        alt={hero.teacher_name || tenant.brand_name}
                        className="w-full h-80 sm:h-96 object-cover object-top"
                      />
                    ) : (
                      <div className="w-full h-80 sm:h-96 bg-gradient-to-br from-brand-primary/90 via-brand-primary to-zinc-950 flex flex-col items-center justify-center p-8 text-white text-center">
                        <div className="w-16 h-16 rounded-2xl bg-white/15 backdrop-blur-md flex items-center justify-center mb-4">
                          <GraduationCap className="w-9 h-9" />
                        </div>
                        <p className="text-2xl font-extrabold tracking-tight">
                          {tenant.brand_name}
                        </p>
                      </div>
                    )}
                    <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 via-black/20 to-transparent pointer-events-none" />
                  </div>

                  <div className="px-4 pt-4 pb-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 truncate">
                        {hero.teacher_name || tenant.brand_name}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                        {hero.teacher_title || 'منصة التعلم الإلكتروني المعتمدة'}
                      </p>
                    </div>
                    <span className="shrink-0 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-bold">
                      معتمد للثانوية
                    </span>
                  </div>
                </div>

                {/* Floating Stat Badge 1 */}
                <div className="hidden sm:flex items-center gap-2.5 absolute -right-5 top-8 rounded-2xl bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md border border-zinc-200/80 dark:border-white/10 px-3.5 py-2.5 shadow-xl">
                  <span className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                    <PlayCircle className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-extrabold tabular-nums text-zinc-900 dark:text-white">
                      {totalLessonsCount} محاضرة
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400">جودة HD محمية</p>
                  </div>
                </div>

                {/* Floating Stat Badge 2 */}
                <div className="hidden sm:flex items-center gap-2.5 absolute -left-5 bottom-24 rounded-2xl bg-white/95 dark:bg-[#18181b]/95 backdrop-blur-md border border-zinc-200/80 dark:border-white/10 px-3.5 py-2.5 shadow-xl">
                  <span className="w-8 h-8 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <FileCheck2 className="w-4 h-4" />
                  </span>
                  <div>
                    <p className="text-xs font-extrabold tabular-nums text-zinc-900 dark:text-white">
                      {totalAssessmentsCount} اختبار
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                      تقييم مستمر
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Bento Features Strip */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-4">
          {bentoFeatures.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={idx}
                className={`${item.span} surface-card rounded-2xl p-5 sm:p-6 flex items-start gap-4 hover:border-brand-primary/30 transition-colors`}
              >
                <div className="w-11 h-11 rounded-2xl bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                    {item.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Course Catalog Section */}
      <section id="courses-catalog" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-primary mb-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>المنهج الدراسي الكامل</span>
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-zinc-950 dark:text-white">
              الكورسات والمحاضرات المتاحة
            </h2>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              اختر صفك الدراسي والشعبة لاستعراض الكورسات المخصصة لك
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full surface-card text-xs font-bold text-zinc-600 dark:text-zinc-300 self-start md:self-auto">
            <Filter className="w-3.5 h-3.5 text-brand-primary" />
            <span className="tabular-nums">المعروض حالياً: {filteredCourses.length} كورس</span>
          </div>
        </div>

        {/* Modern Pill Filters */}
        <div className="surface-card rounded-2xl p-4 sm:p-5 mb-8 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            {/* Grade Filter Pills */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400 ml-1">
                الصف الدراسي:
              </span>
              <button
                type="button"
                onClick={() => setSelectedGrade('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                  selectedGrade === 'all'
                    ? 'bg-brand-primary text-white shadow-sm shadow-brand-primary/25'
                    : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/10'
                }`}
              >
                جميع الصفوف
              </button>
              {GRADE_LEVEL_OPTIONS.map((g) => {
                const active = selectedGrade === g.value;
                return (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => {
                      setSelectedGrade(g.value);
                      if (g.value === '1sec') setSelectedTrack('all');
                    }}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                      active
                        ? 'bg-brand-primary text-white shadow-sm shadow-brand-primary/25'
                        : 'bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-white/10'
                    }`}
                  >
                    {g.label}
                  </button>
                );
              })}
            </div>

            {/* Education Type Segmented Pills */}
            <div className="inline-flex items-center p-1 rounded-full bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/70 dark:border-white/[0.06] self-start">
              <button
                type="button"
                onClick={() => setSelectedEduType('all')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                  selectedEduType === 'all'
                    ? 'bg-white dark:bg-[#18181b] text-zinc-950 dark:text-white shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                }`}
              >
                الكل
              </button>
              {EDUCATION_TYPE_OPTIONS.map((edu) => (
                <button
                  key={edu.value}
                  type="button"
                  onClick={() => setSelectedEduType(edu.value)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-all ${
                    selectedEduType === edu.value
                      ? 'bg-white dark:bg-[#18181b] text-zinc-950 dark:text-white shadow-sm'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  {edu.label}
                </button>
              ))}
            </div>
          </div>

          {/* Academic Tracks Pills (shown when tracks apply) */}
          {selectedGrade !== '1sec' && activeTracks.length > 0 && (
            <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400 ml-1">
                الشعبة / المسار:
              </span>
              <button
                type="button"
                onClick={() => setSelectedTrack('all')}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                  selectedTrack === 'all'
                    ? 'bg-brand-primary/[0.12] text-brand-primary ring-1 ring-inset ring-brand-primary/30'
                    : 'bg-zinc-100/80 dark:bg-white/[0.04] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                جميع الشُعب
              </button>
              {activeTracks.map((track) => {
                const active = selectedTrack === track.id;
                return (
                  <button
                    key={track.id}
                    type="button"
                    onClick={() => setSelectedTrack(track.id)}
                    className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                      active
                        ? 'bg-brand-primary/[0.12] text-brand-primary ring-1 ring-inset ring-brand-primary/30'
                        : 'bg-zinc-100/80 dark:bg-white/[0.04] text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {track.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Courses Grid */}
        {isLoading ? (
          <CardSkeletonGrid count={3} columns={3} />
        ) : filteredCourses.length === 0 ? (
          <div className="surface-card rounded-3xl p-12 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
              <BookOpen className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
              لا توجد كورسات مطابقة لمعايير البحث الحالية
            </h3>
            <p className="text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              جرب تغيير فلتر الصف الدراسي أو الشعبة لعرض كافة الكورسات المتاحة.
            </p>
            {(selectedGrade !== 'all' ||
              selectedEduType !== 'all' ||
              selectedTrack !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSelectedGrade('all');
                  setSelectedEduType('all');
                  setSelectedTrack('all');
                }}
                className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-bold hover:bg-brand-primary/15 transition-colors"
              >
                إعادة ضبط الفلاتر
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredCourses.map((course) => (
              <article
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
                    <div className="w-full h-full bg-gradient-to-br from-brand-primary/85 to-zinc-950 flex items-center justify-center text-white">
                      <BookOpen className="w-12 h-12 opacity-80" />
                    </div>
                  )}

                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent pointer-events-none" />

                  <div className="absolute top-3 right-3 flex flex-wrap gap-1.5">
                    <span className="px-2.5 py-1 rounded-full bg-black/70 backdrop-blur-md text-white text-[11px] font-bold border border-white/10">
                      {getGradeLabel(course.grade_level)}
                    </span>
                    {course.has_free_preview && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/90 backdrop-blur-md text-white text-[11px] font-bold flex items-center gap-1">
                        <PlayCircle className="w-3 h-3" />
                        <span>حصة مجانية</span>
                      </span>
                    )}
                  </div>

                  <div className="absolute bottom-3 left-3">
                    <span className="px-3 py-1 rounded-full bg-white/95 dark:bg-[#111114]/95 text-brand-primary font-extrabold text-xs shadow-sm tabular-nums ring-1 ring-black/5 dark:ring-white/10">
                      {formatEgyptianCurrency(course.price)}
                    </span>
                  </div>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300">
                        {getEducationTypeLabel(course.education_type)}
                      </span>
                      {course.academic_track && (
                        <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20">
                          {getTrackLabel(course.academic_track, tenant.settings.academic_tracks)}
                        </span>
                      )}
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 line-clamp-2 leading-snug">
                      {course.title}
                    </h3>
                    {course.description && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-2 line-clamp-2 leading-relaxed">
                        {course.description}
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
                        <span>{course.assessments_count} امتحان / واجب</span>
                      </span>
                    </div>

                    <Link
                      to={
                        isStaff
                          ? `/teacher/courses/${course.id}`
                          : isAuthenticated
                          ? `/student/courses/${course.id}`
                          : `/course/${course.id}`
                      }
                      className="w-full inline-flex items-center justify-center gap-2 px-4 h-10 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-bold hover:opacity-95 transition-opacity"
                    >
                      <span>
                        {isStaff
                          ? 'إدارة محتوى الكورس'
                          : isAuthenticated
                          ? 'عرض محتوى الكورس'
                          : 'استعرض تفاصيل الكورس'}
                      </span>
                      <ArrowLeft className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </ThemeShell>
  );
};

export default LandingPage;
