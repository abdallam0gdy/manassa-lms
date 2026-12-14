import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Info,
  Loader2,
  Lock,
  Plus,
  Trash2,
  Video,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type {
  Assessment,
  Course,
  EducationType,
  GradeLevel,
  Lesson,
  PdfSourceType,
  VideoProvider,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatEgyptianCurrency,
  getGradeLabel,
  GRADE_LEVEL_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { extractCleanYouTubeId } from '@/modules/courses/components/SmartVideoPlayer';
import { uploadCoursePdfToStorage } from '@/core/utils/pdfStorage';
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

interface LessonFormState {
  id?: string;
  course_id: string;
  section_title: string;
  title: string;
  description: string;
  order_index: number;
  video_provider: VideoProvider;
  video_id: string;
  pdf_source_type: PdfSourceType;
  pdf_url: string;
  prerequisite_assessment_id: string;
  min_pass_percentage: number;
  is_free_preview: boolean;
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

/**
 * Prevents circular & forward prerequisite dependencies:
 * A lesson can ONLY require:
 *  - a general course-level assessment (lesson_id === null), OR
 *  - an assessment attached to a STRICTLY EARLIER lesson (attachedLesson.order_index < targetOrder)
 *    that does not transitively depend back on the target lesson.
 */
function isAssessmentEligibleAsPrerequisite(params: {
  exam: Assessment;
  targetLessonId?: string;
  targetLessonOrder: number;
  lessons: Lesson[];
  assessments: Assessment[];
}): boolean {
  const { exam, targetLessonId, targetLessonOrder, lessons, assessments } = params;

  // General course-level assessment (e.g., placement quiz) is always safe
  if (!exam.lesson_id) {
    return true;
  }

  // 1. Cannot require an exam attached to the lesson itself
  if (targetLessonId && exam.lesson_id === targetLessonId) {
    return false;
  }

  // 2. Attached lesson must exist and strictly precede the target lesson
  const ownerLesson = lessons.find((l) => l.id === exam.lesson_id);
  if (!ownerLesson) {
    return false;
  }
  if (ownerLesson.order_index >= targetLessonOrder) {
    return false;
  }

  // 3. Guard against transitive indirect cycles (walk prerequisite chain)
  if (targetLessonId) {
    const visited = new Set<string>([targetLessonId]);
    let cursorLesson: Lesson | undefined = ownerLesson;
    while (cursorLesson) {
      if (visited.has(cursorLesson.id)) {
        return false;
      }
      visited.add(cursorLesson.id);
      if (!cursorLesson.prerequisite_assessment_id) break;
      const upstreamExam = assessments.find(
        (a) => a.id === cursorLesson!.prerequisite_assessment_id
      );
      if (!upstreamExam?.lesson_id) break;
      cursorLesson = lessons.find((l) => l.id === upstreamExam.lesson_id);
    }
  }

  return true;
}

export const TeacherCoursesPage: React.FC = () => {
  const { tenant } = useTenant();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseForm, setCourseForm] = useState<CourseFormState>(INITIAL_COURSE_FORM);
  const [savingCourse, setSavingCourse] = useState(false);

  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [lessonForm, setLessonForm] = useState<LessonFormState | null>(null);
  const [savingLesson, setSavingLesson] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);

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

  const activeCourse = useMemo(() => {
    if (courses.length === 0) return null;
    if (selectedCourseId) {
      const found = courses.find((c) => c.id === selectedCourseId);
      if (found) return found;
    }
    return courses[0];
  }, [courses, selectedCourseId]);

  const { data: lessons = [], isLoading: lessonsLoading } = useQuery<Lesson[]>({
    queryKey: ['teacher-lessons', activeCourse?.id],
    enabled: Boolean(activeCourse?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lessons')
        .select('*')
        .eq('course_id', activeCourse!.id)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: true });
      if (error || !data) return [];
      return data as Lesson[];
    },
  });

  const { data: courseAssessments = [] } = useQuery<Assessment[]>({
    queryKey: ['teacher-course-assessments-list', activeCourse?.id],
    enabled: Boolean(activeCourse?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessments')
        .select('*')
        .eq('course_id', activeCourse!.id)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true });
      if (error || !data) return [];
      return data as Assessment[];
    },
  });

  const availableTracksForCourse = useMemo(() => {
    if (courseForm.grade_level === '1sec') return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(courseForm.grade_level)
    );
  }, [tenant.settings.academic_tracks, courseForm.grade_level]);

  // Eligible prerequisite assessments strictly excluding self-attached & later-lesson assessments
  const eligiblePrerequisiteAssessments = useMemo(() => {
    if (!lessonForm) return [];
    const targetOrder = Number(lessonForm.order_index || lessons.length + 1);
    return courseAssessments.filter((exam) =>
      isAssessmentEligibleAsPrerequisite({
        exam,
        targetLessonId: lessonForm.id,
        targetLessonOrder: targetOrder,
        lessons,
        assessments: courseAssessments,
      })
    );
  }, [courseAssessments, lessonForm, lessons]);

  const excludedPrerequisiteCount =
    courseAssessments.length - eligiblePrerequisiteAssessments.length;

  const openNewCourseModal = () => {
    setCourseForm({
      ...INITIAL_COURSE_FORM,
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
        academic_track:
          courseForm.grade_level === '1sec' ? null : courseForm.academic_track || null,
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
      } else {
        const { data, error } = await supabase
          .from('courses')
          .insert(payload)
          .select('*')
          .single();
        if (error) throw error;
        if (data) setSelectedCourseId((data as Course).id);
        toast.success('تم إنشاء الكورس الجديد بنجاح');
      }

      setCourseModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
        queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
      ]);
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
        `هل أنت متأكد من حذف الكورس "${course.title}" وجميع محاضراته؟ هذا الإجراء نهائي.`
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
    if (selectedCourseId === course.id) setSelectedCourseId(null);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
    ]);
  };

  const openNewLessonModal = () => {
    if (!activeCourse) return;
    const nextOrder =
      lessons.length > 0 ? Math.max(...lessons.map((l) => l.order_index)) + 1 : 1;
    setLessonForm({
      course_id: activeCourse.id,
      section_title: '',
      title: '',
      description: '',
      order_index: nextOrder,
      video_provider: 'youtube',
      video_id: '',
      pdf_source_type: 'external_link',
      pdf_url: '',
      prerequisite_assessment_id: '',
      min_pass_percentage: 50,
      is_free_preview: false,
    });
    setLessonModalOpen(true);
  };

  const openEditLessonModal = (lesson: Lesson) => {
    setLessonForm({
      id: lesson.id,
      course_id: lesson.course_id,
      section_title: lesson.section_title || '',
      title: lesson.title,
      description: lesson.description || '',
      order_index: lesson.order_index,
      video_provider: lesson.video_provider || 'youtube',
      video_id: lesson.video_id,
      pdf_source_type: lesson.pdf_source_type || 'external_link',
      pdf_url: lesson.pdf_url || '',
      prerequisite_assessment_id: lesson.prerequisite_assessment_id || '',
      min_pass_percentage: lesson.min_pass_percentage ?? 0,
      is_free_preview: lesson.is_free_preview,
    });
    setLessonModalOpen(true);
  };

  const handleLessonOrderInputChange = (nextOrder: number) => {
    if (!lessonForm) return;
    let nextPrereqId = lessonForm.prerequisite_assessment_id;

    if (nextPrereqId) {
      const selectedExam = courseAssessments.find((a) => a.id === nextPrereqId);
      const stillValid =
        selectedExam &&
        isAssessmentEligibleAsPrerequisite({
          exam: selectedExam,
          targetLessonId: lessonForm.id,
          targetLessonOrder: nextOrder,
          lessons,
          assessments: courseAssessments,
        });

      if (!stillValid) {
        nextPrereqId = '';
        toast.info(
          'تم إلغاء الاختبار الشرطي المختار لأن الترتيب الجديد يسبق أو يساوي المحاضرة المرتبطة به'
        );
      }
    }

    setLessonForm({
      ...lessonForm,
      order_index: nextOrder,
      prerequisite_assessment_id: nextPrereqId,
    });
  };

  const handleSaveLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonForm) return;
    if (!lessonForm.title.trim() || !lessonForm.video_id.trim()) {
      toast.error('يرجى إدخال عنوان المحاضرة ومعرف/رابط الفيديو');
      return;
    }

    const cleanPdfUrl = lessonForm.pdf_url.trim();
    if (cleanPdfUrl && !/^https?:\/\//i.test(cleanPdfUrl)) {
      toast.error('يرجى إدخال رابط مذكرة صحيح يبدأ بـ https:// (مثل رابط Google Drive)');
      return;
    }

    const targetOrder = Math.max(1, Number(lessonForm.order_index || 1));

    // Final Circular / Forward Prerequisite Guard before writing to DB
    if (lessonForm.prerequisite_assessment_id) {
      const chosenExam = courseAssessments.find(
        (a) => a.id === lessonForm.prerequisite_assessment_id
      );
      if (
        !chosenExam ||
        !isAssessmentEligibleAsPrerequisite({
          exam: chosenExam,
          targetLessonId: lessonForm.id,
          targetLessonOrder: targetOrder,
          lessons,
          assessments: courseAssessments,
        })
      ) {
        toast.error(
          'لا يمكن ربط المحاضرة باختبار تابع لها أو لمحاضرة لاحقة لها منعاً للتعارض الدائري'
        );
        return;
      }
    }

    // If editing an existing lesson whose exams are used as prerequisites by OTHER lessons,
    // verify moving this lesson later doesn't put it >= any dependent lesson!
    if (lessonForm.id) {
      const attachedExamIds = new Set(
        courseAssessments.filter((a) => a.lesson_id === lessonForm.id).map((a) => a.id)
      );
      const violatedDependent = lessons.find(
        (other) =>
          other.id !== lessonForm.id &&
          other.prerequisite_assessment_id &&
          attachedExamIds.has(other.prerequisite_assessment_id) &&
          targetOrder >= other.order_index
      );
      if (violatedDependent) {
        toast.error(
          `لا يمكن تأخير هذه المحاضرة بعد "${violatedDependent.title}" لأنها تعتمد على اختبار تابع لهذه المحاضرة`
        );
        return;
      }
    }

    setSavingLesson(true);
    try {
      const normalizedVideoId =
        lessonForm.video_provider === 'youtube'
          ? extractCleanYouTubeId(lessonForm.video_id)
          : lessonForm.video_id.trim();

      const payload = {
        tenant_id: tenant.id,
        course_id: lessonForm.course_id,
        section_title: lessonForm.section_title.trim() || null,
        title: lessonForm.title.trim(),
        description: lessonForm.description.trim() || null,
        order_index: targetOrder,
        video_provider: lessonForm.video_provider,
        video_id: normalizedVideoId,
        pdf_source_type: cleanPdfUrl ? lessonForm.pdf_source_type : null,
        pdf_url: cleanPdfUrl || null,
        prerequisite_assessment_id: lessonForm.prerequisite_assessment_id || null,
        min_pass_percentage: lessonForm.prerequisite_assessment_id
          ? Math.max(0, Math.min(100, Number(lessonForm.min_pass_percentage || 0)))
          : 0,
        is_free_preview: lessonForm.is_free_preview,
      };

      if (lessonForm.id) {
        const { error } = await supabase
          .from('lessons')
          .update(payload)
          .eq('id', lessonForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث المحاضرة بنجاح');
      } else {
        const { error } = await supabase.from('lessons').insert(payload);
        if (error) throw error;
        toast.success('تمت إضافة المحاضرة إلى الكورس');
      }

      setLessonModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['teacher-lessons', lessonForm.course_id] }),
        queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
        queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ المحاضرة');
    } finally {
      setSavingLesson(false);
    }
  };

  const handleReorderLesson = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= lessons.length) return;

    // Build proposed new order and verify NO prerequisite dependency would become forward/circular!
    const reordered = [...lessons];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    const proposedOrderMap = new Map<string, number>();
    reordered.forEach((l, i) => proposedOrderMap.set(l.id, i + 1));

    for (const item of reordered) {
      if (!item.prerequisite_assessment_id) continue;
      const reqExam = courseAssessments.find((a) => a.id === item.prerequisite_assessment_id);
      if (!reqExam?.lesson_id) continue;

      const reqOwnerOrder = proposedOrderMap.get(reqExam.lesson_id);
      const itemOrder = proposedOrderMap.get(item.id);
      if (reqOwnerOrder !== undefined && itemOrder !== undefined && reqOwnerOrder >= itemOrder) {
        toast.error(
          `لا يمكن تغيير الترتيب لأن المحاضرة "${item.title}" تشترط اجتياز اختبار مرتبط بمحاضرة سابقة لها`
        );
        return;
      }
    }

    // Normalize all order_index values cleanly (1..N) to eliminate duplicate order indices
    await Promise.all(
      reordered.map((item, i) =>
        supabase
          .from('lessons')
          .update({ order_index: i + 1 })
          .eq('id', item.id)
          .eq('tenant_id', tenant.id)
      )
    );

    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', activeCourse?.id] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
    ]);
  };

  const handleDeleteLesson = async (lesson: Lesson) => {
    if (!window.confirm(`هل تريد حذف المحاضرة "${lesson.title}"؟`)) return;
    const { error } = await supabase
      .from('lessons')
      .delete()
      .eq('id', lesson.id)
      .eq('tenant_id', tenant.id);

    if (error) {
      toast.error('تعذر حذف المحاضرة');
      return;
    }

    toast.success('تم حذف المحاضرة');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', activeCourse?.id] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
    ]);
  };

  const handleStoragePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !lessonForm) return;
    setUploadingPdf(true);
    try {
      const url = await uploadCoursePdfToStorage({
        file,
        tenantId: tenant.id,
        enablePdfUploadFlag: tenant.features.enable_pdf_upload,
      });
      setLessonForm({
        ...lessonForm,
        pdf_source_type: 'supabase_storage',
        pdf_url: url,
      });
      toast.success('تم رفع ملف المذكرة بنجاح');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'فشل رفع ملف PDF');
    } finally {
      setUploadingPdf(false);
    }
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3">
            <SkeletonBlock className="h-28 rounded-2xl" />
            <SkeletonBlock className="h-28 rounded-2xl" />
          </div>
          <SkeletonBlock className="lg:col-span-7 h-80 rounded-2xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            إدارة الكورسات والمحاضرات
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            أنشئ الكورسات، رتب الحصص، واربط كل حصة بمذكرة PDF أو شرط اجتياز امتحان سابق
          </p>
        </div>

        <button
          type="button"
          onClick={openNewCourseModal}
          className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          <span>إنشاء كورس جديد</span>
        </button>
      </div>

      {courses.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center mx-auto">
            <BookOpen className="w-7 h-7" />
          </div>
          <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            لم تقم بإنشاء أي كورس بعد
          </h3>
          <button
            type="button"
            onClick={openNewCourseModal}
            className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-sm font-bold shadow-md shadow-brand-primary/20"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة أول كورس</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Courses List Column */}
          <div className="lg:col-span-5 space-y-3">
            {courses.map((course) => {
              const selected = activeCourse?.id === course.id;
              return (
                <div
                  key={course.id}
                  onClick={() => setSelectedCourseId(course.id)}
                  className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                    selected
                      ? 'bg-white dark:bg-[#111114] border-brand-primary ring-2 ring-brand-primary/20 shadow-md'
                      : 'surface-card hover:border-brand-primary/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-2">
                        <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 text-[11px] font-bold">
                          {getGradeLabel(course.grade_level, true)}
                        </span>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ring-1 ring-inset ${
                            course.is_published
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-emerald-500/20'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/20'
                          }`}
                        >
                          {course.is_published ? 'منشور' : 'مسودة مخفية'}
                        </span>
                        <span className="text-xs font-extrabold tabular-nums text-brand-primary">
                          {formatEgyptianCurrency(course.price)}
                        </span>
                      </div>
                      <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 leading-snug">
                        {course.title}
                      </h3>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-end gap-1.5 mt-3 pt-3 border-t border-zinc-100 dark:border-white/[0.06]"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => void toggleCoursePublish(course)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50 transition-colors"
                      title={course.is_published ? 'إخفاء الكورس' : 'نشر الكورس'}
                    >
                      {course.is_published ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          <span>إخفاء</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>نشر</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditCourseModal(course)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50 transition-colors"
                    >
                      <Edit3 className="w-3.5 h-3.5 text-brand-primary" />
                      <span>تعديل</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCourse(course)}
                      className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                      title="حذف الكورس"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Selected Course Curriculum Manager */}
          <div className="lg:col-span-7 surface-card rounded-2xl p-5 sm:p-6 space-y-5">
            {activeCourse && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
                  <div>
                    <span className="text-xs font-bold text-brand-primary">محاضرات ومنهج الكورس</span>
                    <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                      {activeCourse.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={openNewLessonModal}
                    className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95 transition-opacity"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة محاضرة</span>
                  </button>
                </div>

                {lessonsLoading ? (
                  <div className="space-y-3">
                    <SkeletonBlock className="h-20 rounded-xl" />
                    <SkeletonBlock className="h-20 rounded-xl" />
                    <SkeletonBlock className="h-20 rounded-xl" />
                  </div>
                ) : lessons.length === 0 ? (
                  <div className="py-10 text-center space-y-3">
                    <Video className="w-10 h-10 text-zinc-400 mx-auto" />
                    <p className="text-sm font-bold text-zinc-600 dark:text-zinc-300">
                      لا توجد محاضرات مضافة في هذا الكورس بعد
                    </p>
                    <button
                      type="button"
                      onClick={openNewLessonModal}
                      className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary text-white text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة المحاضرة الأولى</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {lessons.map((lesson, idx) => {
                      const prereqExam = courseAssessments.find(
                        (a) => a.id === lesson.prerequisite_assessment_id
                      );
                      return (
                        <div
                          key={lesson.id}
                          className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-zinc-50/50 dark:bg-zinc-900/40"
                        >
                          <div className="space-y-1.5 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold tabular-nums">
                                #{idx + 1}
                              </span>
                              {lesson.section_title && (
                                <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                                  {lesson.section_title}
                                </span>
                              )}
                              {lesson.is_free_preview && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[10px] font-extrabold">
                                  معاينة مجانية
                                </span>
                              )}
                            </div>

                            <h4 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                              {lesson.title}
                            </h4>

                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span className="inline-flex items-center gap-1">
                                <Video className="w-3.5 h-3.5 text-brand-primary" />
                                <span>
                                  {lesson.video_provider === 'youtube' ? 'يوتيوب' : 'Bunny'}:{' '}
                                  <code dir="ltr" className="font-mono">
                                    {lesson.video_id}
                                  </code>
                                </span>
                              </span>

                              {lesson.pdf_url && (
                                <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-semibold">
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>مرفق مذكرة PDF</span>
                                </span>
                              )}

                              {prereqExam && (
                                <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold tabular-nums">
                                  <Lock className="w-3.5 h-3.5" />
                                  <span>
                                    مشروطة بـ: {prereqExam.title} ({lesson.min_pass_percentage}%)
                                  </span>
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0 self-end sm:self-center">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => void handleReorderLesson(idx, -1)}
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                              title="تحريك لأعلى"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === lessons.length - 1}
                              onClick={() => void handleReorderLesson(idx, 1)}
                              className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                              title="تحريك لأسفل"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditLessonModal(lesson)}
                              className="px-3 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50"
                            >
                              تعديل
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteLesson(lesson)}
                              className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                              title="حذف المحاضرة"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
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
              placeholder="مثال: الفصل الأول - الكهربية التيارية وقانون أوم"
              value={courseForm.title}
              onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
              className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              رابط صورة غلاف الكورس (اختياري)
            </label>
            <input
              type="url"
              dir="ltr"
              placeholder="https://images.unsplash.com/..."
              value={courseForm.thumbnail_url}
              onChange={(e) => setCourseForm({ ...courseForm, thumbnail_url: e.target.value })}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                الصف الدراسي *
              </label>
              <select
                value={courseForm.grade_level}
                onChange={(e) =>
                  setCourseForm({
                    ...courseForm,
                    grade_level: e.target.value as GradeLevel,
                    academic_track: e.target.value === '1sec' ? '' : courseForm.academic_track,
                  })
                }
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              >
                {GRADE_LEVEL_OPTIONS.map((g) => (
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
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
              <span>حفظ الكورس</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Lesson Create/Edit Modal */}
      <Modal
        open={lessonModalOpen && Boolean(lessonForm)}
        onClose={() => setLessonModalOpen(false)}
        title={lessonForm?.id ? 'تعديل المحاضرة' : 'إضافة محاضرة جديدة'}
        maxWidthClass="max-w-2xl"
      >
        {lessonForm && (
          <form onSubmit={handleSaveLesson} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  عنوان الوحدة / الأسبوع (اختياري للتجميع)
                </label>
                <input
                  type="text"
                  placeholder="مثال: الأسبوع الأول: التيار الكهربي"
                  value={lessonForm.section_title}
                  onChange={(e) => setLessonForm({ ...lessonForm, section_title: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  ترتيب العرض
                </label>
                <input
                  type="number"
                  min={1}
                  value={lessonForm.order_index}
                  onChange={(e) => handleLessonOrderInputChange(Number(e.target.value))}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان المحاضرة *
              </label>
              <input
                type="text"
                placeholder="مثال: المحاضرة الأولى: شدة التيار وفرق الجهد"
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  مشغل الفيديو *
                </label>
                <select
                  value={lessonForm.video_provider}
                  onChange={(e) =>
                    setLessonForm({
                      ...lessonForm,
                      video_provider: e.target.value as VideoProvider,
                    })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="youtube">يوتيوب (غير مدرج / محمي)</option>
                  <option value="bunny">Bunny Stream</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {lessonForm.video_provider === 'youtube'
                    ? 'معرف أو رابط فيديو يوتيوب (YouTube ID / URL) *'
                    : 'معرف فيديو Bunny (LIBRARY_ID/GUID) *'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder={
                    lessonForm.video_provider === 'youtube'
                      ? 'M7lc1UVf-VE أو رابط الفيديو'
                      : '123456/a1b2c3d4-...'
                  }
                  value={lessonForm.video_id}
                  onChange={(e) => setLessonForm({ ...lessonForm, video_id: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  required
                />
              </div>
            </div>

            {/* External Google Drive PDF Link (+ Scaffolded Storage Upload strictly hidden behind enable_pdf_upload) */}
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                رابط مذكرة المحاضرة PDF (Google Drive أو رابط خارجي)
              </label>
              <input
                type="url"
                dir="ltr"
                placeholder="https://drive.google.com/file/d/..."
                value={lessonForm.pdf_url}
                onChange={(e) =>
                  setLessonForm({
                    ...lessonForm,
                    pdf_source_type: 'external_link',
                    pdf_url: e.target.value,
                  })
                }
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />

              {tenant.features.enable_pdf_upload && (
                <div className="flex items-center gap-3 pt-1">
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-bold hover:bg-zinc-200 dark:hover:bg-zinc-700">
                    {uploadingPdf ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FileText className="w-3.5 h-3.5 text-brand-primary" />
                    )}
                    <span>أو رفع ملف PDF مباشرة للتخزين السحابي</span>
                    <input
                      type="file"
                      accept="application/pdf"
                      onChange={handleStoragePdfUpload}
                      className="hidden"
                    />
                  </label>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                وصف وملاحظات المحاضرة
              </label>
              <textarea
                rows={2}
                placeholder="تفاصيل أو ملاحظات هامة للطالب حول هذه المحاضرة..."
                value={lessonForm.description}
                onChange={(e) => setLessonForm({ ...lessonForm, description: e.target.value })}
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>

            {/* Prerequisite Gating Configuration (Strictly filters out self & later-lesson exams!) */}
            <div className="rounded-2xl bg-amber-500/[0.08] border border-amber-500/20 p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-amber-800 dark:text-amber-300">
                <Lock className="w-4 h-4 shrink-0" />
                <span>قفل المحاضرة بشرط اجتياز امتحان أو واجب سابق (اختياري)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                    الاختبار المطلوب أولاً (من المحاضرات السابقة فقط)
                  </label>
                  <select
                    value={lessonForm.prerequisite_assessment_id}
                    onChange={(e) =>
                      setLessonForm({
                        ...lessonForm,
                        prerequisite_assessment_id: e.target.value,
                      })
                    }
                    className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-50 px-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  >
                    <option value="">بدون شرط (مفتوحة للمشتركين مباشرة)</option>
                    {eligiblePrerequisiteAssessments.map((exam) => {
                      const ownerLesson = exam.lesson_id
                        ? lessons.find((l) => l.id === exam.lesson_id)
                        : null;
                      return (
                        <option key={exam.id} value={exam.id}>
                          {exam.title} ({exam.type === 'exam' ? 'امتحان' : 'واجب'}
                          {ownerLesson ? ` — بعد حصة #${ownerLesson.order_index}` : ' — عام'})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {lessonForm.prerequisite_assessment_id && (
                  <div>
                    <label className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                      أقل نسبة للفتح (0% = تسليم فقط)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={lessonForm.min_pass_percentage}
                      onChange={(e) =>
                        setLessonForm({
                          ...lessonForm,
                          min_pass_percentage: Number(e.target.value),
                        })
                      }
                      className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                    />
                  </div>
                )}
              </div>

              {excludedPrerequisiteCount > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300/90 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    تم استبعاد ({excludedPrerequisiteCount}) اختبار مرتبط بهذه المحاضرة أو بمحاضرات
                    لاحقة تلقائياً لمنع التعارض الدائري.
                  </span>
                </p>
              )}
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={lessonForm.is_free_preview}
                onChange={(e) =>
                  setLessonForm({ ...lessonForm, is_free_preview: e.target.checked })
                }
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span className="text-xs sm:text-sm font-bold text-zinc-800 dark:text-zinc-200">
                جعل هذه المحاضرة "معاينة مجانية" متاحة لجميع الطلاب قبل شراء الكورس
              </span>
            </label>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setLessonModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingLesson}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
              >
                {savingLesson && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ المحاضرة</span>
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
