import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpen,
  ClipboardCheck,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Loader2,
  PlayCircle,
  Plus,
  ScanSearch,
  Search,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { Course, EducationType, GradeLevel } from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTenantGradeOptions,
  getTrackLabel,
  gradeSupportsTracks,
} from '@/core/utils/egyptianAcademic';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { PdfLeakInspectorModal } from '@/modules/teacher/components/PdfLeakInspectorModal';
import { Modal } from '@/core/components/Modal';
import { SkeletonBlock } from '@/core/components/Skeleton';
import { useToast } from '@/core/components/ToastProvider';

interface CourseFormState {
  id?: string;
  title: string;
  description: string;
  thumbnail_url: string;
  grade_level: GradeLevel;
  education_type: EducationType | '';
  academic_track: string;
  price: number;
  is_published: boolean;
  order_index: number;
}

interface CourseAggregateMetrics {
  sectionsByCourse: Record<string, number>;
  videosByCourse: Record<string, number>;
  pdfsByCourse: Record<string, number>;
  examsByCourse: Record<string, number>;
  enrollmentsByCourse: Record<string, number>;
  totalItems: number;
  totalEnrollments: number;
}

const INITIAL_COURSE_FORM: CourseFormState = {
  title: '',
  description: '',
  thumbnail_url: '',
  grade_level: '3sec',
  education_type: '',
  academic_track: '',
  price: 0,
  is_published: true,
  order_index: 1,
};

export const TeacherCoursesPage: React.FC = () => {
  const { tenant } = useTenant();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [courseSearch, setCourseSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<GradeLevel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');

  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseForm, setCourseForm] = useState<CourseFormState>(INITIAL_COURSE_FORM);
  const [savingCourse, setSavingCourse] = useState(false);
  const [leakInspectorOpen, setLeakInspectorOpen] = useState(false);

  const { data: courses = [], isLoading: coursesLoading } = useQuery<Course[]>({
    queryKey: ['teacher-courses', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('courses')
        .select('*')
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: false });
      if (error || !data) return [];
      return data as Course[];
    },
  });

  const { data: metrics } = useQuery<CourseAggregateMetrics>({
    queryKey: ['teacher-courses-metrics', tenant.id],
    queryFn: async () => {
      const [sectionsRes, lessonsRes, enrollmentsRes] = await Promise.all([
        supabase.from('course_sections').select('course_id').eq('tenant_id', tenant.id),
        supabase.from('lessons').select('course_id, item_type').eq('tenant_id', tenant.id),
        supabase.from('enrollments').select('course_id').eq('tenant_id', tenant.id),
      ]);

      const sectionsByCourse: Record<string, number> = {};
      const videosByCourse: Record<string, number> = {};
      const pdfsByCourse: Record<string, number> = {};
      const examsByCourse: Record<string, number> = {};
      const enrollmentsByCourse: Record<string, number> = {};

      (sectionsRes.data || []).forEach((r: { course_id: string }) => {
        sectionsByCourse[r.course_id] = (sectionsByCourse[r.course_id] || 0) + 1;
      });

      const lessonRows = (lessonsRes.data || []) as Array<{
        course_id: string;
        item_type?: string | null;
      }>;
      lessonRows.forEach((r) => {
        const t = r.item_type || 'video';
        if (t === 'pdf') pdfsByCourse[r.course_id] = (pdfsByCourse[r.course_id] || 0) + 1;
        else if (t === 'assessment')
          examsByCourse[r.course_id] = (examsByCourse[r.course_id] || 0) + 1;
        else videosByCourse[r.course_id] = (videosByCourse[r.course_id] || 0) + 1;
      });

      (enrollmentsRes.data || []).forEach((r: { course_id: string }) => {
        enrollmentsByCourse[r.course_id] = (enrollmentsByCourse[r.course_id] || 0) + 1;
      });

      return {
        sectionsByCourse,
        videosByCourse,
        pdfsByCourse,
        examsByCourse,
        enrollmentsByCourse,
        totalItems: lessonRows.length,
        totalEnrollments: (enrollmentsRes.data || []).length,
      };
    },
  });

  const filteredCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    return courses.filter((c) => {
      if (gradeFilter !== 'all' && c.grade_level !== gradeFilter) return false;
      if (statusFilter === 'published' && !c.is_published) return false;
      if (statusFilter === 'draft' && c.is_published) return false;
      if (q) {
        const hitTitle = c.title.toLowerCase().includes(q);
        const hitDesc = (c.description || '').toLowerCase().includes(q);
        if (!hitTitle && !hitDesc) return false;
      }
      return true;
    });
  }, [courses, courseSearch, gradeFilter, statusFilter]);

  const publishedCoursesCount = useMemo(
    () => courses.filter((c) => c.is_published).length,
    [courses]
  );

  const availableTracksForCourse = useMemo(() => {
    if (!gradeSupportsTracks(courseForm.grade_level)) return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(courseForm.grade_level)
    );
  }, [tenant.settings.academic_tracks, courseForm.grade_level]);

  const openNewCourseModal = () => {
    const allowedGrades = getTenantGradeOptions(tenant.settings.grade_levels);
    const defaultGrade: GradeLevel =
      allowedGrades.find((g) => g.value === '3sec')?.value ||
      allowedGrades.find((g) => g.value === '3prep')?.value ||
      allowedGrades[0]?.value ||
      '3sec';
    setCourseForm({
      ...INITIAL_COURSE_FORM,
      grade_level: defaultGrade,
      order_index: courses.length + 1,
    });
    setCourseModalOpen(true);
  };

  const openEditCourseModal = (course: Course) => {
    setCourseForm({
      id: course.id,
      title: course.title,
      description: course.description || '',
      thumbnail_url: course.thumbnail_url || '',
      grade_level: course.grade_level,
      education_type: course.education_type || '',
      academic_track: course.academic_track || '',
      price: Number(course.price || 0),
      is_published: course.is_published,
      order_index: course.order_index,
    });
    setCourseModalOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseForm.title.trim()) {
      toast.error('يرجى إدخال عنوان الكورس');
      return;
    }

    setSavingCourse(true);
    try {
      const payload = {
        tenant_id: tenant.id,
        title: courseForm.title.trim(),
        description: courseForm.description.trim() || null,
        thumbnail_url: courseForm.thumbnail_url.trim() || null,
        grade_level: courseForm.grade_level,
        education_type: courseForm.education_type || null,
        academic_track: !gradeSupportsTracks(courseForm.grade_level)
          ? null
          : courseForm.academic_track || null,
        price: Number(courseForm.price || 0),
        is_published: courseForm.is_published,
        order_index: Number(courseForm.order_index || 0),
      };

      if (courseForm.id) {
        const { error } = await supabase
          .from('courses')
          .update(payload)
          .eq('id', courseForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث بيانات الكورس بنجاح');
        setCourseModalOpen(false);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
          queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
          queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
        ]);
      } else {
        const { data, error } = await supabase
          .from('courses')
          .insert(payload)
          .select('*')
          .single();
        if (error) throw error;
        toast.success('تم إنشاء الكورس الجديد — جاري فتح استوديو الكورس');
        setCourseModalOpen(false);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
          queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
          queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
        ]);
        if (data) {
          navigate(`/teacher/courses/${(data as Course).id}`);
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الكورس');
    } finally {
      setSavingCourse(false);
    }
  };

  const toggleCoursePublish = async (course: Course) => {
    const { error } = await supabase
      .from('courses')
      .update({ is_published: !course.is_published })
      .eq('id', course.id)
      .eq('tenant_id', tenant.id);

    if (error) {
      toast.error('تعذر تحديث حالة النشر');
      return;
    }

    toast.success(course.is_published ? 'تم إخفاء الكورس (مسودة)' : 'تم نشر الكورس للطلاب');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
    ]);
  };

  const handleDeleteCourse = async (course: Course) => {
    if (
      !window.confirm(
        `هل أنت متأكد من حذف الكورس "${course.title}" وجميع أقسامه ومحتوياته؟ هذا الإجراء نهائي.`
      )
    ) {
      return;
    }

    const { error } = await supabase
      .from('courses')
      .delete()
      .eq('id', course.id)
      .eq('tenant_id', tenant.id);

    if (error) {
      toast.error('تعذر حذف الكورس');
      return;
    }

    toast.success('تم حذف الكورس');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
    ]);
  };

  if (coursesLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <div className="space-y-2">
            <SkeletonBlock className="h-7 w-60" />
            <SkeletonBlock className="h-4 w-80" />
          </div>
          <SkeletonBlock className="h-10 w-36 rounded-full" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          <SkeletonBlock className="h-80 rounded-3xl" />
          <SkeletonBlock className="h-80 rounded-3xl" />
          <SkeletonBlock className="h-80 rounded-3xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            الكورسات والمناهج الدراسية
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            اضغط على أي كورس لفتح صفحة الاستوديو الكاملة وإدارة أقسامه وحصصه وملفاته وامتحاناته
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLeakInspectorOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-extrabold hover:bg-emerald-500/15 transition-colors"
          >
            <ScanSearch className="w-4 h-4" />
            <span>فحص مصدر المذكرة</span>
          </button>
          <Link
            to="/teacher/assessments"
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 text-xs sm:text-sm font-bold hover:border-brand-primary transition-colors"
          >
            <ClipboardCheck className="w-4 h-4 text-brand-primary" />
            <span>الامتحانات والواجبات</span>
          </Link>
          <button
            type="button"
            onClick={openNewCourseModal}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
          >
            <Plus className="w-4 h-4" />
            <span>إنشاء كورس جديد</span>
          </button>
        </div>
      </div>

      {/* Bento KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
        <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center shrink-0">
            <BookOpen className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">إجمالي الكورسات</p>
            <p className="text-xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {courses.length}
            </p>
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">كورسات منشورة</p>
            <p className="text-xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {publishedCoursesCount}
              <span className="text-xs font-bold text-zinc-400 mr-1">/ {courses.length}</span>
            </p>
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 ring-1 ring-inset ring-sky-500/20 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
              إجمالي المحتوى
            </p>
            <p className="text-xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {metrics?.totalItems ?? 0}
            </p>
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">اشتراكات الطلاب</p>
            <p className="text-xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {metrics?.totalEnrollments ?? 0}
            </p>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      {courses.length > 0 && (
        <div className="surface-card rounded-2xl p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث باسم الكورس أو الوصف..."
              value={courseSearch}
              onChange={(e) => setCourseSearch(e.target.value)}
              className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-10 pl-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex items-center gap-2.5 shrink-0">
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value as GradeLevel | 'all')}
              className="h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-xs sm:text-sm font-bold"
            >
              <option value="all">كل الصفوف</option>
              {getTenantGradeOptions(tenant.settings.grade_levels).map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'published' | 'draft')}
              className="h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-xs sm:text-sm font-bold"
            >
              <option value="all">كل الحالات</option>
              <option value="published">منشور فقط</option>
              <option value="draft">مسودة فقط</option>
            </select>
          </div>
        </div>
      )}

      {/* Courses Visual Cards Grid */}
      {courses.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center mx-auto">
            <BookOpen className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            ابدأ ببناء أول كورس على منصتك
          </h3>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
            أنشئ كورساً وحدّد الصف والشعبة والسعر، ثم افتح استوديو الكورس لتقسيمه إلى أقسام وإضافة
            الحصص والملفات والامتحانات.
          </p>
          <button
            type="button"
            onClick={openNewCourseModal}
            className="inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-md shadow-brand-primary/20"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة أول كورس</span>
          </button>
        </div>
      ) : filteredCourses.length === 0 ? (
        <div className="surface-card rounded-3xl p-10 text-center space-y-2">
          <p className="text-sm font-extrabold text-zinc-700 dark:text-zinc-200">
            لا توجد كورسات مطابقة للبحث أو الفلتر المحدد.
          </p>
          <button
            type="button"
            onClick={() => {
              setCourseSearch('');
              setGradeFilter('all');
              setStatusFilter('all');
            }}
            className="text-xs font-extrabold text-brand-primary hover:underline"
          >
            إعادة ضبط الفلاتر
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filteredCourses.map((course) => {
            const secCount = metrics?.sectionsByCourse[course.id] || 0;
            const vidCount = metrics?.videosByCourse[course.id] || 0;
            const pdfCount = metrics?.pdfsByCourse[course.id] || 0;
            const examCount = metrics?.examsByCourse[course.id] || 0;
            const stuCount = metrics?.enrollmentsByCourse[course.id] || 0;

            return (
              <div
                key={course.id}
                className="surface-card rounded-3xl overflow-hidden flex flex-col hover:-translate-y-0.5 hover:border-brand-primary/40 transition-all group"
              >
                {/* Clickable Cover -> Full Course Studio */}
                <Link
                  to={`/teacher/courses/${course.id}`}
                  className="relative aspect-video bg-zinc-900 overflow-hidden block"
                >
                  {course.thumbnail_url ? (
                    <img
                      src={course.thumbnail_url}
                      alt={course.title}
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-brand-primary/80 via-zinc-900 to-zinc-950 flex flex-col items-center justify-center text-white/85 gap-2 p-4">
                      <BookOpen className="w-10 h-10" />
                      <span className="text-xs font-extrabold text-center line-clamp-1">
                        {course.title}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                  <div className="absolute top-3 right-3 flex items-center gap-1.5">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold backdrop-blur-md ${
                        course.is_published
                          ? 'bg-emerald-500/90 text-white'
                          : 'bg-zinc-900/80 text-zinc-200 border border-white/15'
                      }`}
                    >
                      {course.is_published ? 'منشور' : 'مسودة'}
                    </span>
                  </div>

                  <div className="absolute top-3 left-3">
                    <span className="px-2.5 py-0.5 rounded-full bg-black/70 backdrop-blur-md text-white text-[11px] font-extrabold tabular-nums">
                      {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
                    </span>
                  </div>

                  <div className="absolute bottom-3 right-3 left-3 flex flex-wrap items-center gap-1.5 text-[10px] font-extrabold text-white/95">
                    <span className="px-2 py-0.5 rounded-md bg-white/15 backdrop-blur-md">
                      {getGradeLabel(course.grade_level)}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-white/15 backdrop-blur-md">
                      {getEducationTypeLabel(course.education_type)}
                    </span>
                    {course.academic_track && (
                      <span className="px-2 py-0.5 rounded-md bg-white/15 backdrop-blur-md">
                        {getTrackLabel(course.academic_track, tenant.settings.academic_tracks)}
                      </span>
                    )}
                  </div>
                </Link>

                {/* Card Body */}
                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <Link
                      to={`/teacher/courses/${course.id}`}
                      className="block text-base sm:text-lg font-black text-zinc-950 dark:text-zinc-50 group-hover:text-brand-primary transition-colors line-clamp-2 leading-snug"
                    >
                      {course.title}
                    </Link>
                    {course.description && (
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                        {course.description}
                      </p>
                    )}
                  </div>

                  <div className="space-y-3.5">
                    {/* Compact Content Stats Row */}
                    <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 tabular-nums pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
                      <span className="inline-flex items-center gap-1">
                        <FolderOpen className="w-3.5 h-3.5 text-brand-primary" />
                        <span>{secCount} قسم</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Video className="w-3.5 h-3.5 text-sky-500" />
                        <span>{vidCount}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <FileText className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{pdfCount}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ClipboardCheck className="w-3.5 h-3.5 text-violet-500" />
                        <span>{examCount}</span>
                      </span>
                      <span className="inline-flex items-center gap-1 mr-auto">
                        <Users className="w-3.5 h-3.5 text-amber-500" />
                        <span>{stuCount} طالب</span>
                      </span>
                    </div>

                    {/* Primary Enter Studio CTA + Quick Controls */}
                    <div className="flex items-center gap-2">
                      <Link
                        to={`/teacher/courses/${course.id}`}
                        className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95 transition-opacity"
                      >
                        <span>فتح استوديو الكورس</span>
                        <ArrowLeft className="w-4 h-4" />
                      </Link>

                      <Link
                        to={`/teacher/courses/${course.id}/preview`}
                        className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-brand-primary"
                        title="معاينة كطالب"
                      >
                        <PlayCircle className="w-4 h-4" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => openEditCourseModal(course)}
                        className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-brand-primary"
                        title="تعديل بيانات الكورس"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleCoursePublish(course)}
                        className="p-2.5 rounded-xl border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-brand-primary"
                        title={course.is_published ? 'إخفاء الكورس' : 'نشر الكورس'}
                      >
                        {course.is_published ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4 text-emerald-500" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCourse(course)}
                        className="p-2.5 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        title="حذف الكورس"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Course Create/Edit Modal */}
      <Modal
        open={courseModalOpen}
        onClose={() => setCourseModalOpen(false)}
        title={courseForm.id ? 'تعديل بيانات الكورس' : 'إنشاء كورس تعليمي جديد'}
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleSaveCourse} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              عنوان الكورس *
            </label>
            <input
              type="text"
              placeholder="مثال: Unit 1 — القواعد والمفردات والمهارات الكاملة"
              value={courseForm.title}
              onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              وصف الكورس
            </label>
            <textarea
              rows={3}
              placeholder="اكتب نبذة مختصرة عن محتويات الكورس..."
              value={courseForm.description}
              onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
              className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm"
            />
          </div>

          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
              صورة غلاف الكورس
            </label>
            <CompressedImageUploader
              category="course"
              value={courseForm.thumbnail_url || null}
              onChange={(url) => setCourseForm({ ...courseForm, thumbnail_url: url || '' })}
              label="رفع غلاف الكورس"
            />
            <input
              type="url"
              dir="ltr"
              placeholder="أو الصق رابط صورة خارجي: https://..."
              value={courseForm.thumbnail_url}
              onChange={(e) => setCourseForm({ ...courseForm, thumbnail_url: e.target.value })}
              className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-xs sm:text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                الصف الدراسي *
              </label>
              <select
                value={courseForm.grade_level}
                onChange={(e) => {
                  const next = e.target.value as GradeLevel;
                  setCourseForm({
                    ...courseForm,
                    grade_level: next,
                    academic_track: !gradeSupportsTracks(next) ? '' : courseForm.academic_track,
                  });
                }}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold"
              >
                {getTenantGradeOptions(tenant.settings.grade_levels).map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                نظام الدراسة
              </label>
              <select
                value={courseForm.education_type}
                onChange={(e) =>
                  setCourseForm({
                    ...courseForm,
                    education_type: e.target.value as EducationType | '',
                  })
                }
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold"
              >
                <option value="">الكل (عربي ولغات)</option>
                {EDUCATION_TYPE_OPTIONS.map((edu) => (
                  <option key={edu.value} value={edu.value}>
                    {edu.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                السعر المعروض (ج.م)
              </label>
              <input
                type="number"
                min={0}
                value={courseForm.price}
                onChange={(e) => setCourseForm({ ...courseForm, price: Number(e.target.value) })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold tabular-nums"
              />
            </div>
          </div>

          {courseForm.grade_level !== '1sec' && availableTracksForCourse.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                الشعبة / المسار المستهدف
              </label>
              <select
                value={courseForm.academic_track}
                onChange={(e) => setCourseForm({ ...courseForm, academic_track: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold"
              >
                <option value="">جميع الشُعب المشتركة</option>
                {availableTracksForCourse.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={courseForm.is_published}
              onChange={(e) => setCourseForm({ ...courseForm, is_published: e.target.checked })}
              className="w-4 h-4 rounded accent-brand-primary"
            />
            <span className="text-xs sm:text-sm font-bold text-zinc-800 dark:text-zinc-200">
              نشر الكورس فوراً في الصفحة الرئيسية وبوابة الطلاب
            </span>
          </label>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setCourseModalOpen(false)}
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingCourse}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
            >
              {savingCourse && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{courseForm.id ? 'حفظ التعديلات' : 'إنشاء وفتح الاستوديو'}</span>
            </button>
          </div>
        </form>
      </Modal>

      <PdfLeakInspectorModal
        open={leakInspectorOpen}
        onClose={() => setLeakInspectorOpen(false)}
      />
    </div>
  );
};
