import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Info,
  Layers,
  Loader2,
  Lock,
  PlayCircle,
  Plus,
  ScanSearch,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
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
  formatBytesArabic,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTrackLabel,
  GRADE_LEVEL_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { extractCleanYouTubeId } from '@/modules/courses/components/SmartVideoPlayer';
import { optimizePdfBeforeUpload } from '@/core/utils/pdfCompression';
import {
  deleteStorageObject,
  isPrivateR2Key,
  uploadPrivatePdf,
} from '@/core/storage/r2Client';
import { ProtectedPdfViewerModal } from '@/modules/courses/components/ProtectedPdfViewerModal';
import { PdfLeakInspectorModal } from '@/modules/teacher/components/PdfLeakInspectorModal';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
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
  max_views: string;
  pdf_source_type: PdfSourceType;
  pdf_url: string;
  allow_pdf_download: boolean;
  prerequisite_assessment_id: string;
  min_pass_percentage: number;
  is_free_preview: boolean;
}

interface CourseAggregateMetrics {
  lessonsByCourse: Record<string, number>;
  enrollmentsByCourse: Record<string, number>;
  assessmentsByCourse: Record<string, number>;
  totalLessons: number;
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

  if (!exam.lesson_id) {
    return true;
  }

  if (targetLessonId && exam.lesson_id === targetLessonId) {
    return false;
  }

  const ownerLesson = lessons.find((l) => l.id === exam.lesson_id);
  if (!ownerLesson) {
    return false;
  }
  if (ownerLesson.order_index >= targetLessonOrder) {
    return false;
  }

  if (targetLessonId) {
    const visited = new Set<string>([targetLessonId]);
    let cursorLesson: Lesson | undefined = ownerLesson;
    while (cursorLesson && cursorLesson.prerequisite_assessment_id) {
      if (visited.has(cursorLesson.id)) return false;
      visited.add(cursorLesson.id);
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
  const { profile } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [courseSearch, setCourseSearch] = useState('');
  const [gradeFilter, setGradeFilter] = useState<GradeLevel | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseForm, setCourseForm] = useState<CourseFormState>(INITIAL_COURSE_FORM);
  const [savingCourse, setSavingCourse] = useState(false);

  const [lessonModalOpen, setLessonModalOpen] = useState(false);
  const [lessonForm, setLessonForm] = useState<LessonFormState | null>(null);
  const [savingLesson, setSavingLesson] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfUploadSummary, setPdfUploadSummary] = useState<string | null>(null);
  const [previewPdfTarget, setPreviewPdfTarget] = useState<{
    lessonId: string;
    lessonTitle: string;
    r2Key: string;
    allowDownload: boolean;
  } | null>(null);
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

  // Lightweight aggregate counts across all tenant courses (lessons, enrollments, assessments)
  const { data: metrics } = useQuery<CourseAggregateMetrics>({
    queryKey: ['teacher-courses-metrics', tenant.id],
    queryFn: async () => {
      const [lessonsRes, enrollmentsRes, assessmentsRes] = await Promise.all([
        supabase.from('lessons').select('course_id').eq('tenant_id', tenant.id),
        supabase.from('enrollments').select('course_id').eq('tenant_id', tenant.id),
        supabase.from('assessments').select('course_id').eq('tenant_id', tenant.id),
      ]);

      const lessonsByCourse: Record<string, number> = {};
      const enrollmentsByCourse: Record<string, number> = {};
      const assessmentsByCourse: Record<string, number> = {};

      (lessonsRes.data || []).forEach((r: { course_id: string }) => {
        lessonsByCourse[r.course_id] = (lessonsByCourse[r.course_id] || 0) + 1;
      });
      (enrollmentsRes.data || []).forEach((r: { course_id: string }) => {
        enrollmentsByCourse[r.course_id] = (enrollmentsByCourse[r.course_id] || 0) + 1;
      });
      (assessmentsRes.data || []).forEach((r: { course_id: string }) => {
        assessmentsByCourse[r.course_id] = (assessmentsByCourse[r.course_id] || 0) + 1;
      });

      return {
        lessonsByCourse,
        enrollmentsByCourse,
        assessmentsByCourse,
        totalLessons: (lessonsRes.data || []).length,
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

  const activeCourse = useMemo(() => {
    if (filteredCourses.length === 0) {
      if (courses.length === 0) return null;
      return courses.find((c) => c.id === selectedCourseId) || courses[0];
    }
    if (selectedCourseId) {
      const found = filteredCourses.find((c) => c.id === selectedCourseId);
      if (found) return found;
    }
    return filteredCourses[0];
  }, [filteredCourses, courses, selectedCourseId]);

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

  const existingSectionTitles = useMemo(() => {
    const set = new Set<string>();
    lessons.forEach((l) => {
      if (l.section_title?.trim()) set.add(l.section_title.trim());
    });
    return Array.from(set);
  }, [lessons]);

  // Group lessons cleanly into collapsible Units / Sections while retaining global index for reordering
  const groupedSections = useMemo(() => {
    const groups: Array<{
      key: string;
      title: string;
      isDefaultGroup: boolean;
      items: Array<{ lesson: Lesson; globalIndex: number }>;
    }> = [];

    lessons.forEach((lesson, globalIndex) => {
      const rawTitle = lesson.section_title?.trim() || '';
      const key = rawTitle || '__general__';
      const existing = groups.find((g) => g.key === key);
      if (existing) {
        existing.items.push({ lesson, globalIndex });
      } else {
        groups.push({
          key,
          title: rawTitle || 'المحاضرات العامة (بدون باب مخصص)',
          isDefaultGroup: !rawTitle,
          items: [{ lesson, globalIndex }],
        });
      }
    });

    return groups;
  }, [lessons]);

  const assessmentsByLesson = useMemo(() => {
    const map = new Map<string, Assessment[]>();
    courseAssessments.forEach((exam) => {
      const key = exam.lesson_id || '__course__';
      const arr = map.get(key) || [];
      arr.push(exam);
      map.set(key, arr);
    });
    return map;
  }, [courseAssessments]);

  const courseLevelAssessments = assessmentsByLesson.get('__course__') || [];

  const activeCourseStats = useMemo(() => {
    const freeCount = lessons.filter((l) => l.is_free_preview).length;
    const pdfCount = lessons.filter((l) => Boolean(l.pdf_url)).length;
    const gatedCount = lessons.filter((l) => Boolean(l.prerequisite_assessment_id)).length;
    return { freeCount, pdfCount, gatedCount };
  }, [lessons]);

  const publishedCoursesCount = useMemo(
    () => courses.filter((c) => c.is_published).length,
    [courses]
  );

  const availableTracksForCourse = useMemo(() => {
    if (courseForm.grade_level === '1sec') return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(courseForm.grade_level)
    );
  }, [tenant.settings.academic_tracks, courseForm.grade_level]);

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

  const previewYouTubeId = useMemo(() => {
    if (!lessonForm || lessonForm.video_provider !== 'youtube' || !lessonForm.video_id.trim()) {
      return null;
    }
    const clean = extractCleanYouTubeId(lessonForm.video_id);
    return /^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : null;
  }, [lessonForm]);

  const toggleSectionCollapse = (key: string) => {
    setCollapsedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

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
        queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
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
      queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
    ]);
  };

  const openNewLessonModal = (defaultSectionTitle = '') => {
    if (!activeCourse) return;
    const nextOrder =
      lessons.length > 0 ? Math.max(...lessons.map((l) => l.order_index)) + 1 : 1;
    setPdfUploadSummary(null);
    setLessonForm({
      course_id: activeCourse.id,
      section_title: defaultSectionTitle,
      title: '',
      description: '',
      order_index: nextOrder,
      video_provider: 'youtube',
      video_id: '',
      max_views: '',
      pdf_source_type: 'r2',
      pdf_url: '',
      allow_pdf_download: false,
      prerequisite_assessment_id: '',
      min_pass_percentage: 50,
      is_free_preview: false,
    });
    setLessonModalOpen(true);
  };

  const openEditLessonModal = (lesson: Lesson) => {
    setPdfUploadSummary(null);
    const inferredPdfType: PdfSourceType = lesson.pdf_source_type
      ? lesson.pdf_source_type
      : isPrivateR2Key(lesson.pdf_url)
      ? 'r2'
      : 'external_link';
    setLessonForm({
      id: lesson.id,
      course_id: lesson.course_id,
      section_title: lesson.section_title || '',
      title: lesson.title,
      description: lesson.description || '',
      order_index: lesson.order_index,
      video_provider: lesson.video_provider || 'youtube',
      video_id: lesson.video_id,
      max_views:
        lesson.max_views !== null && lesson.max_views !== undefined
          ? String(lesson.max_views)
          : '',
      pdf_source_type: inferredPdfType,
      pdf_url: lesson.pdf_url || '',
      allow_pdf_download: Boolean(lesson.allow_pdf_download),
      prerequisite_assessment_id: lesson.prerequisite_assessment_id || '',
      min_pass_percentage: lesson.min_pass_percentage ?? 0,
      is_free_preview: lesson.is_free_preview,
    });
    setLessonModalOpen(true);
  };

  const handleDuplicateLesson = async (lesson: Lesson) => {
    const nextOrder =
      lessons.length > 0 ? Math.max(...lessons.map((l) => l.order_index)) + 1 : 1;
    const { error } = await supabase.from('lessons').insert({
      tenant_id: tenant.id,
      course_id: lesson.course_id,
      section_title: lesson.section_title,
      title: `${lesson.title} (نسخة)`,
      description: lesson.description,
      order_index: nextOrder,
      video_provider: lesson.video_provider,
      video_id: lesson.video_id,
      max_views: lesson.max_views,
      pdf_source_type: lesson.pdf_source_type,
      pdf_url: lesson.pdf_url,
      allow_pdf_download: Boolean(lesson.allow_pdf_download),
      prerequisite_assessment_id: null,
      min_pass_percentage: 0,
      is_free_preview: lesson.is_free_preview,
    });

    if (error) {
      toast.error('تعذر تكرار المحاضرة');
      return;
    }

    toast.success('تم إنشاء نسخة من المحاضرة بنجاح');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', lesson.course_id] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
    ]);
  };

  const handleToggleFreePreview = async (lesson: Lesson) => {
    const nextVal = !lesson.is_free_preview;
    const { error } = await supabase
      .from('lessons')
      .update({ is_free_preview: nextVal })
      .eq('id', lesson.id)
      .eq('tenant_id', tenant.id);

    if (error) {
      toast.error('تعذر تحديث حالة المعاينة المجانية');
      return;
    }

    toast.success(nextVal ? 'أصبحت المحاضرة معاينة مجانية للجميع' : 'تم قصر المحاضرة على المشتركين');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', lesson.course_id] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
    ]);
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
    if (cleanPdfUrl) {
      if (lessonForm.pdf_source_type === 'r2') {
        if (!isPrivateR2Key(cleanPdfUrl)) {
          toast.error('يرجى رفع ملف PDF صالح على R2 أو التبديل إلى خيار الرابط الخارجي');
          return;
        }
      } else if (!/^https?:\/\//i.test(cleanPdfUrl)) {
        toast.error('يرجى إدخال رابط مذكرة صحيح يبدأ بـ https:// (مثل رابط Google Drive)');
        return;
      }
    }

    const targetOrder = Math.max(1, Number(lessonForm.order_index || 1));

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

      const cleanMaxViewsStr = lessonForm.max_views.trim();
      let parsedMaxViews: number | null = null;
      if (cleanMaxViewsStr !== '') {
        const num = Number(cleanMaxViewsStr);
        if (!Number.isInteger(num) || num < 1 || num > 100) {
          toast.error('حد المشاهدات يجب أن يكون رقماً صحيحاً بين 1 و 100 (أو اتركه فارغاً ليكون مفتوحاً)');
          setSavingLesson(false);
          return;
        }
        parsedMaxViews = num;
      }

      const payload = {
        tenant_id: tenant.id,
        course_id: lessonForm.course_id,
        section_title: lessonForm.section_title.trim() || null,
        title: lessonForm.title.trim(),
        description: lessonForm.description.trim() || null,
        order_index: targetOrder,
        video_provider: lessonForm.video_provider,
        video_id: normalizedVideoId,
        max_views: parsedMaxViews,
        pdf_source_type: cleanPdfUrl ? lessonForm.pdf_source_type : null,
        pdf_url: cleanPdfUrl || null,
        allow_pdf_download:
          cleanPdfUrl && lessonForm.pdf_source_type === 'r2'
            ? lessonForm.allow_pdf_download
            : false,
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
        queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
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

    if (lesson.pdf_source_type === 'r2' && isPrivateR2Key(lesson.pdf_url)) {
      void deleteStorageObject('private', lesson.pdf_url!);
    }

    toast.success('تم حذف المحاضرة');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', activeCourse?.id] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
    ]);
  };

  const handleOpenTeacherPdf = (
    lessonId: string,
    lessonTitle: string,
    pdfUrl: string,
    pdfSourceType: PdfSourceType | null,
    allowDownload = false
  ) => {
    if (pdfSourceType !== 'r2' && !isPrivateR2Key(pdfUrl)) {
      window.open(pdfUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setPreviewPdfTarget({
      lessonId,
      lessonTitle,
      r2Key: pdfUrl,
      allowDownload,
    });
  };

  const handleR2PdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !lessonForm) return;
    setUploadingPdf(true);
    try {
      const optimized = await optimizePdfBeforeUpload(file);
      const uploaded = await uploadPrivatePdf(optimized.file);

      // Clean up previously uploaded R2 PDF if teacher replaced it
      if (lessonForm.pdf_source_type === 'r2' && isPrivateR2Key(lessonForm.pdf_url)) {
        void deleteStorageObject('private', lessonForm.pdf_url);
      }

      const pagesPart = optimized.pageCount ? ` • ${optimized.pageCount} صفحة` : '';
      const savingsPart =
        optimized.wasOptimized && optimized.savingsPercent > 0
          ? ` (تم ضغطه وتوفير ${optimized.savingsPercent}%)`
          : '';
      setPdfUploadSummary(
        `حجم الملف: ${formatBytesArabic(uploaded.sizeBytes)}${pagesPart}${savingsPart}`
      );

      setLessonForm({
        ...lessonForm,
        pdf_source_type: 'r2',
        pdf_url: uploaded.key,
      });
      toast.success('تم تحسين ورفع المذكرة المحمية على Cloudflare R2 بنجاح');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'فشل رفع ملف PDF');
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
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
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
          <SkeletonBlock className="h-24 rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-4 space-y-3">
            <SkeletonBlock className="h-32 rounded-2xl" />
            <SkeletonBlock className="h-32 rounded-2xl" />
          </div>
          <SkeletonBlock className="lg:col-span-8 h-96 rounded-2xl" />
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
            استوديو الكورسات والمناهج الدراسية
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            نظّم الكورسات في أبواب ووحدات مرتبة، اربط المذكرات والاختبارات الشرطية، وعاين محتوى الطالب بضغطة واحدة
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setLeakInspectorOpen(true)}
            className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300 text-xs sm:text-sm font-extrabold hover:bg-emerald-500/15 transition-colors"
            title="فحص أي ملف PDF مسرّب لمعرفة هوية الطالب الذي قام بتحميله"
          >
            <ScanSearch className="w-4 h-4" />
            <span>كاشف تسريب المذكرات</span>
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

      {/* Compact Bento KPI Strip */}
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
              <span className="text-xs font-bold text-zinc-400 mr-1">
                / {courses.length}
              </span>
            </p>
          </div>
        </div>

        <div className="surface-card rounded-2xl p-4 flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400 ring-1 ring-inset ring-sky-500/20 flex items-center justify-center shrink-0">
            <Video className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">إجمالي المحاضرات</p>
            <p className="text-xl font-black tabular-nums text-zinc-950 dark:text-zinc-50">
              {metrics?.totalLessons ?? 0}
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

      {courses.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center mx-auto">
            <BookOpen className="w-8 h-8" />
          </div>
          <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
            ابدأ ببناء أول كورس على منصتك
          </h3>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
            أنشئ كورساً وحدّد الصف والشعبة والسعر، ثم أضف الأبواب والمحاضرات والفيديوهات المحمية والاختبارات.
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
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT / RIGHT (RTL PRIMARY): Filterable Courses Rail */}
          <div className="lg:col-span-4 space-y-3.5">
            {/* Search & Quick Filters */}
            <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="ابحث في الكورسات..."
                  value={courseSearch}
                  onChange={(e) => setCourseSearch(e.target.value)}
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-9 pl-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={gradeFilter}
                  onChange={(e) => setGradeFilter(e.target.value as GradeLevel | 'all')}
                  className="h-9 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-2.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="all">كل الصفوف</option>
                  {GRADE_LEVEL_OPTIONS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | 'published' | 'draft')
                  }
                  className="h-9 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-2.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="all">كل الحالات</option>
                  <option value="published">منشور فقط</option>
                  <option value="draft">مسودة فقط</option>
                </select>
              </div>
            </div>

            {filteredCourses.length === 0 ? (
              <div className="surface-card rounded-2xl p-6 text-center space-y-2">
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                  لا توجد كورسات مطابقة للبحث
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
              <div className="space-y-3">
                {filteredCourses.map((course) => {
                  const selected = activeCourse?.id === course.id;
                  const lessonCount = metrics?.lessonsByCourse[course.id] ?? 0;
                  const studentCount = metrics?.enrollmentsByCourse[course.id] ?? 0;
                  const examCount = metrics?.assessmentsByCourse[course.id] ?? 0;

                  return (
                    <div
                      key={course.id}
                      onClick={() => setSelectedCourseId(course.id)}
                      className={`cursor-pointer rounded-2xl border overflow-hidden transition-all ${
                        selected
                          ? 'bg-white dark:bg-[#141418] border-brand-primary ring-2 ring-brand-primary/25 shadow-lg'
                          : 'surface-card hover:border-brand-primary/40'
                      }`}
                    >
                      {/* Compact Course Visual Header */}
                      <div className="relative h-24 bg-gradient-to-l from-brand-primary/20 via-brand-primary/10 to-transparent overflow-hidden">
                        {course.thumbnail_url ? (
                          <img
                            src={course.thumbnail_url}
                            alt={course.title}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center opacity-25">
                            <BookOpen className="w-10 h-10 text-brand-primary" />
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-transparent" />

                        <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                          <span className="px-2 py-0.5 rounded-md bg-black/60 backdrop-blur-md text-white text-[10px] font-extrabold">
                            {getGradeLabel(course.grade_level, true)}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold backdrop-blur-md ${
                              course.is_published
                                ? 'bg-emerald-500/85 text-white'
                                : 'bg-amber-500/85 text-black'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-current" />
                            {course.is_published ? 'منشور' : 'مسودة'}
                          </span>
                        </div>

                        <div className="absolute top-2.5 left-2.5">
                          <span className="px-2.5 py-0.5 rounded-md bg-black/65 backdrop-blur-md text-white text-[11px] font-extrabold tabular-nums">
                            {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
                          </span>
                        </div>

                        <div className="absolute bottom-2.5 inset-x-3">
                          <h3 className="text-sm font-extrabold text-white truncate drop-shadow">
                            {course.title}
                          </h3>
                        </div>
                      </div>

                      <div className="p-3.5 space-y-3">
                        {/* Course Mini Stats */}
                        <div className="flex items-center justify-between text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Video className="w-3.5 h-3.5 text-brand-primary" />
                            {lessonCount} محاضرة
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <ClipboardCheck className="w-3.5 h-3.5 text-brand-primary" />
                            {examCount} اختبار
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="w-3.5 h-3.5 text-brand-primary" />
                            {studentCount} طالب
                          </span>
                        </div>

                        {/* Action Toolbar */}
                        <div
                          className="flex items-center justify-between gap-1.5 pt-2.5 border-t border-zinc-100 dark:border-white/[0.06]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void toggleCoursePublish(course)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/10 text-[11px] font-bold hover:border-brand-primary/50 transition-colors"
                              title={course.is_published ? 'إخفاء الكورس' : 'نشر الكورس'}
                            >
                              {course.is_published ? (
                                <>
                                  <EyeOff className="w-3 h-3" />
                                  <span>إخفاء</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                  <span>نشر</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditCourseModal(course)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-white/10 text-[11px] font-bold hover:border-brand-primary/50 transition-colors"
                            >
                              <Edit3 className="w-3 h-3 text-brand-primary" />
                              <span>تعديل</span>
                            </button>
                          </div>

                          <div className="flex items-center gap-1">
                            <Link
                              to={`/student/courses/${course.id}`}
                              className="p-1.5 rounded-lg text-zinc-500 hover:text-brand-primary hover:bg-brand-primary/10 transition-colors"
                              title="معاينة الكورس كطالب"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                            <button
                              type="button"
                              onClick={() => void handleDeleteCourse(course)}
                              className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                              title="حذف الكورس"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* CURRICULUM STUDIO WORKSPACE */}
          <div className="lg:col-span-8 space-y-5">
            {activeCourse && (
              <>
                {/* Selected Course Studio Header Card */}
                <div className="surface-card rounded-2xl overflow-hidden">
                  <div className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-zinc-100 dark:border-white/[0.06]">
                    <div className="flex items-start gap-4 min-w-0">
                      {activeCourse.thumbnail_url ? (
                        <img
                          src={activeCourse.thumbnail_url}
                          alt={activeCourse.title}
                          className="hidden sm:block w-24 h-16 rounded-xl object-cover border border-zinc-200/80 dark:border-white/10 shrink-0"
                        />
                      ) : (
                        <div className="hidden sm:flex w-16 h-16 rounded-2xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 items-center justify-center shrink-0">
                          <Layers className="w-7 h-7" />
                        </div>
                      )}
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold">
                            {getGradeLabel(activeCourse.grade_level)}
                          </span>
                          {activeCourse.education_type && (
                            <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                              {getEducationTypeLabel(activeCourse.education_type)}
                            </span>
                          )}
                          {activeCourse.academic_track && (
                            <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                              {getTrackLabel(
                                activeCourse.academic_track,
                                tenant.settings.academic_tracks
                              )}
                            </span>
                          )}
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              activeCourse.is_published
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                                : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {activeCourse.is_published ? 'منشور للطلاب' : 'مسودة مخفية'}
                          </span>
                        </div>

                        <h2 className="text-lg sm:text-xl font-black tracking-tight text-zinc-950 dark:text-zinc-50">
                          {activeCourse.title}
                        </h2>
                        {activeCourse.description && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                            {activeCourse.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Link
                        to={`/student/courses/${activeCourse.id}`}
                        className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold text-zinc-700 dark:text-zinc-200 hover:border-brand-primary transition-colors"
                      >
                        <PlayCircle className="w-4 h-4 text-brand-primary" />
                        <span>معاينة كطالب</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => openNewLessonModal('')}
                        className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95 transition-opacity"
                      >
                        <Plus className="w-4 h-4" />
                        <span>إضافة محاضرة</span>
                      </button>
                    </div>
                  </div>

                  {/* Quick Curriculum Insights Strip */}
                  <div className="px-5 py-3 bg-zinc-50/70 dark:bg-white/[0.02] flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-brand-primary" />
                      <span>{groupedSections.length} باب / وحدة</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Video className="w-3.5 h-3.5 text-brand-primary" />
                      <span>{lessons.length} محاضرة</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{activeCourseStats.freeCount} معاينة مجانية</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-sky-500" />
                      <span>{activeCourseStats.pdfCount} مذكرة PDF</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-amber-500" />
                      <span>{activeCourseStats.gatedCount} محاضرة مشروطة</span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <ClipboardCheck className="w-3.5 h-3.5 text-brand-primary" />
                      <span>{courseAssessments.length} اختبار/واجب</span>
                    </span>
                  </div>
                </div>

                {/* General Course-Level Assessments Banner (if any) */}
                {courseLevelAssessments.length > 0 && (
                  <div className="surface-card rounded-2xl p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                        <ClipboardCheck className="w-4 h-4 text-brand-primary" />
                        <span>امتحانات عامة على مستوى الكورس ({courseLevelAssessments.length})</span>
                      </p>
                      <Link
                        to="/teacher/assessments"
                        className="text-[11px] font-bold text-brand-primary hover:underline"
                      >
                        تعديل الأسئلة ←
                      </Link>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {courseLevelAssessments.map((exam) => (
                        <span
                          key={exam.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-brand-primary/10 text-brand-primary text-xs font-bold"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>{exam.title}</span>
                          <span className="text-[10px] opacity-80">
                            ({exam.type === 'exam' ? 'امتحان' : 'واجب'})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Grouped Units / Lessons Builder */}
                {lessonsLoading ? (
                  <div className="space-y-3">
                    <SkeletonBlock className="h-24 rounded-2xl" />
                    <SkeletonBlock className="h-24 rounded-2xl" />
                    <SkeletonBlock className="h-24 rounded-2xl" />
                  </div>
                ) : lessons.length === 0 ? (
                  <div className="surface-card rounded-2xl py-12 px-6 text-center space-y-3">
                    <div className="w-14 h-14 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center mx-auto">
                      <Video className="w-7 h-7" />
                    </div>
                    <h3 className="text-base font-extrabold text-zinc-900 dark:text-zinc-100">
                      منهج الكورس فارغ حالياً
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
                      أضف أول محاضرة مع رابط الفيديو (يوتيوب أو Bunny) والمذكرة، ويمكنك تنظيم المحاضرات في أبواب مثل "الوحدة الأولى" و"المراجعة النهائية".
                    </p>
                    <button
                      type="button"
                      onClick={() => openNewLessonModal('')}
                      className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold"
                    >
                      <Plus className="w-4 h-4" />
                      <span>إضافة المحاضرة الأولى</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {groupedSections.map((group) => {
                      const isCollapsed = Boolean(collapsedSections[group.key]);

                      return (
                        <div
                          key={group.key}
                          className="surface-card rounded-2xl overflow-hidden"
                        >
                          {/* Unit / Section Accordion Header */}
                          <div className="px-4 sm:px-5 py-3.5 bg-zinc-50/80 dark:bg-white/[0.025] border-b border-zinc-100 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => toggleSectionCollapse(group.key)}
                              className="flex items-center gap-2.5 text-right min-w-0 group"
                            >
                              <span className="w-8 h-8 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center shrink-0">
                                <FolderOpen className="w-4 h-4" />
                              </span>
                              <div className="min-w-0">
                                <h3 className="text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate group-hover:text-brand-primary transition-colors">
                                  {group.title}
                                </h3>
                                <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 tabular-nums">
                                  {group.items.length} محاضرة في هذا القسم
                                </p>
                              </div>
                            </button>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openNewLessonModal(group.isDefaultGroup ? '' : group.title)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white text-[11px] font-extrabold transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>محاضرة في هذا الباب</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSectionCollapse(group.key)}
                                className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                                aria-label={isCollapsed ? 'توسيع القسم' : 'طي القسم'}
                              >
                                {isCollapsed ? (
                                  <ChevronDown className="w-4 h-4" />
                                ) : (
                                  <ChevronUp className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Lessons List Inside Unit */}
                          {!isCollapsed && (
                            <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                              {group.items.map(({ lesson, globalIndex }) => {
                                const prereqExam = courseAssessments.find(
                                  (a) => a.id === lesson.prerequisite_assessment_id
                                );
                                const linkedExams = assessmentsByLesson.get(lesson.id) || [];
                                const isYouTube =
                                  lesson.video_provider === 'youtube' &&
                                  /^[a-zA-Z0-9_-]{11}$/.test(lesson.video_id);

                                return (
                                  <div
                                    key={lesson.id}
                                    className="p-4 sm:p-5 hover:bg-zinc-50/50 dark:hover:bg-white/[0.015] transition-colors space-y-3"
                                  >
                                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                                      <div className="flex items-start gap-3.5 min-w-0 flex-1">
                                        {/* Video Thumbnail Preview */}
                                        <div className="relative w-28 sm:w-32 aspect-video rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200/80 dark:border-white/10 shrink-0 flex items-center justify-center">
                                          {isYouTube ? (
                                            <img
                                              src={`https://i.ytimg.com/vi/${lesson.video_id}/mqdefault.jpg`}
                                              alt={lesson.title}
                                              loading="lazy"
                                              className="w-full h-full object-cover"
                                            />
                                          ) : (
                                            <Video className="w-6 h-6 text-brand-primary opacity-80" />
                                          )}
                                          <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-white font-mono text-[10px] font-bold tabular-nums">
                                            #{globalIndex + 1}
                                          </span>
                                          <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-bold">
                                            {lesson.video_provider === 'youtube' ? 'YT' : 'Bunny'}
                                          </span>
                                        </div>

                                        {/* Lesson Info */}
                                        <div className="min-w-0 flex-1 space-y-1.5">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <h4 className="text-sm sm:text-base font-extrabold text-zinc-900 dark:text-zinc-50 leading-snug">
                                              {lesson.title}
                                            </h4>
                                            {lesson.is_free_preview && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[10px] font-extrabold">
                                                <Sparkles className="w-2.5 h-2.5" />
                                                <span>معاينة مجانية</span>
                                              </span>
                                            )}
                                          </div>

                                          {lesson.description && (
                                            <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                                              {lesson.description}
                                            </p>
                                          )}

                                          {/* Metadata Badges */}
                                          <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 font-mono">
                                              <Video className="w-3 h-3 text-brand-primary" />
                                              <span dir="ltr">{lesson.video_id}</span>
                                            </span>

                                            {lesson.pdf_url && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  handleOpenTeacherPdf(
                                                    lesson.id,
                                                    lesson.title,
                                                    lesson.pdf_url!,
                                                    lesson.pdf_source_type,
                                                    Boolean(lesson.allow_pdf_download)
                                                  )
                                                }
                                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold hover:underline"
                                              >
                                                {lesson.pdf_source_type === 'r2' ||
                                                isPrivateR2Key(lesson.pdf_url) ? (
                                                  <ShieldCheck className="w-3 h-3" />
                                                ) : (
                                                  <FileText className="w-3 h-3" />
                                                )}
                                                <span>
                                                  {lesson.pdf_source_type === 'r2' ||
                                                  isPrivateR2Key(lesson.pdf_url)
                                                    ? lesson.allow_pdf_download
                                                      ? 'مذكرة PDF (تحميل بعلامة مائية)'
                                                      : 'مذكرة PDF (قراءة فقط)'
                                                    : 'مذكرة PDF (خارجي)'}
                                                </span>
                                                {lesson.pdf_source_type !== 'r2' &&
                                                  !isPrivateR2Key(lesson.pdf_url) && (
                                                    <ExternalLink className="w-2.5 h-2.5" />
                                                  )}
                                              </button>
                                            )}

                                            {lesson.max_views !== null && lesson.max_views !== undefined && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-300 font-bold tabular-nums">
                                                <Eye className="w-3 h-3" />
                                                <span>حد المشاهدات: {lesson.max_views}</span>
                                              </span>
                                            )}

                                            {prereqExam && (
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold tabular-nums">
                                                <Lock className="w-3 h-3" />
                                                <span>
                                                  شرط الفتح: {prereqExam.title} (
                                                  {lesson.min_pass_percentage > 0
                                                    ? `${lesson.min_pass_percentage}%`
                                                    : 'تسليم فقط'}
                                                  )
                                                </span>
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </div>

                                      {/* Quick Lesson Controls */}
                                      <div className="flex flex-wrap items-center gap-1 shrink-0 self-end sm:self-start">
                                        <button
                                          type="button"
                                          disabled={globalIndex === 0}
                                          onClick={() => void handleReorderLesson(globalIndex, -1)}
                                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                                          title="تحريك لأعلى"
                                        >
                                          <ArrowUp className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          disabled={globalIndex === lessons.length - 1}
                                          onClick={() => void handleReorderLesson(globalIndex, 1)}
                                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                                          title="تحريك لأسفل"
                                        >
                                          <ArrowDown className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleToggleFreePreview(lesson)}
                                          className={`p-1.5 rounded-lg border transition-colors ${
                                            lesson.is_free_preview
                                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                              : 'border-zinc-200 dark:border-white/10 text-zinc-500 hover:border-brand-primary/50'
                                          }`}
                                          title={
                                            lesson.is_free_preview
                                              ? 'إلغاء المعاينة المجانية'
                                              : 'تحويل لمعاينة مجانية'
                                          }
                                        >
                                          <Sparkles className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleDuplicateLesson(lesson)}
                                          className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-500 hover:text-brand-primary hover:border-brand-primary/50"
                                          title="تكرار المحاضرة"
                                        >
                                          <Copy className="w-3.5 h-3.5" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => openEditLessonModal(lesson)}
                                          className="px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50"
                                        >
                                          تعديل
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteLesson(lesson)}
                                          className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                                          title="حذف المحاضرة"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </div>

                                    {/* Nested Exams & Homework Attached to This Lesson */}
                                    {linkedExams.length > 0 && (
                                      <div className="mr-0 sm:mr-6 pt-2.5 border-t border-dashed border-zinc-200/80 dark:border-white/[0.08] flex flex-wrap items-center gap-2">
                                        <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                                          مرتبط بهذه المحاضرة:
                                        </span>
                                        {linkedExams.map((exam) => (
                                          <Link
                                            key={exam.id}
                                            to="/teacher/assessments"
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-brand-primary/10 hover:bg-brand-primary/20 text-brand-primary text-[11px] font-extrabold transition-colors"
                                          >
                                            <ClipboardCheck className="w-3.5 h-3.5" />
                                            <span>{exam.title}</span>
                                            <span className="text-[10px] opacity-80">
                                              ({exam.type === 'exam' ? 'امتحان' : 'واجب'})
                                            </span>
                                          </Link>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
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
              placeholder="مثال: Unit 1 — القواعد والمفردات والمهارات الكاملة"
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

          <div className="space-y-2.5">
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
              صورة غلاف الكورس (رفع مباشر على Cloudflare R2 أو رابط خارجي)
            </label>
            <CompressedImageUploader
              category="course"
              value={courseForm.thumbnail_url || null}
              onChange={(url) => setCourseForm({ ...courseForm, thumbnail_url: url || '' })}
              label="رفع غلاف الكورس (يُضغط تلقائياً WebP)"
            />
            <input
              type="url"
              dir="ltr"
              placeholder="أو الصق رابط صورة خارجي: https://..."
              value={courseForm.thumbnail_url}
              onChange={(e) => setCourseForm({ ...courseForm, thumbnail_url: e.target.value })}
              className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
                  عنوان الوحدة / الباب (للتجميع المنظّم)
                </label>
                <input
                  type="text"
                  placeholder="مثال: الأسبوع الأول — Grammar"
                  value={lessonForm.section_title}
                  onChange={(e) => setLessonForm({ ...lessonForm, section_title: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
                {existingSectionTitles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="text-[10px] font-bold text-zinc-400">أبواب موجودة:</span>
                    {existingSectionTitles.map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setLessonForm({ ...lessonForm, section_title: sec })}
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-colors ${
                          lessonForm.section_title === sec
                            ? 'bg-brand-primary text-white'
                            : 'bg-zinc-100 dark:bg-white/[0.08] text-zinc-600 dark:text-zinc-300 hover:text-brand-primary'
                        }`}
                      >
                        {sec}
                      </button>
                    ))}
                  </div>
                )}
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
                placeholder="مثال: المحاضرة الأولى — شرح الأزمنة المركبة وحل تدريبات"
                value={lessonForm.title}
                onChange={(e) => setLessonForm({ ...lessonForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
              />
            </div>

            <div className="space-y-2.5">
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
                        ? 'https://youtu.be/... أو M7lc1UVf-VE'
                        : '123456/a1b2c3d4-...'
                    }
                    value={lessonForm.video_id}
                    onChange={(e) => setLessonForm({ ...lessonForm, video_id: e.target.value })}
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm font-mono focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                    required
                  />
                </div>
              </div>

              {/* Instant Live YouTube Preview Verification */}
              {previewYouTubeId && (
                <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 flex items-center gap-3">
                  <img
                    src={`https://i.ytimg.com/vi/${previewYouTubeId}/mqdefault.jpg`}
                    alt="معاينة الفيديو"
                    className="w-24 aspect-video rounded-lg object-cover border border-black/20 shrink-0"
                  />
                  <div className="min-w-0 text-xs">
                    <p className="font-extrabold text-emerald-700 dark:text-emerald-400">
                      تم التعرف على فيديو يوتيوب بنجاح
                    </p>
                    <p className="text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono" dir="ltr">
                      ID: {previewYouTubeId}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Dual-Mode Lesson PDF Section: Protected R2 Upload OR External Google Drive Link */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-extrabold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-brand-primary" />
                  <span>مذكرة المحاضرة (PDF — اختياري)</span>
                </label>

                <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800 p-0.5 text-[11px] font-extrabold">
                  <button
                    type="button"
                    onClick={() =>
                      setLessonForm({
                        ...lessonForm,
                        pdf_source_type: 'r2',
                        pdf_url: isPrivateR2Key(lessonForm.pdf_url) ? lessonForm.pdf_url : '',
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 ${
                      lessonForm.pdf_source_type === 'r2'
                        ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>رفع محمي على R2</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLessonForm({
                        ...lessonForm,
                        pdf_source_type: 'external_link',
                        pdf_url: /^https?:\/\//i.test(lessonForm.pdf_url)
                          ? lessonForm.pdf_url
                          : '',
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1 ${
                      lessonForm.pdf_source_type !== 'r2'
                        ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                        : 'text-zinc-600 dark:text-zinc-400'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>رابط خارجي (Drive)</span>
                  </button>
                </div>
              </div>

              {lessonForm.pdf_source_type === 'r2' ? (
                <div className="space-y-2.5">
                  {isPrivateR2Key(lessonForm.pdf_url) ? (
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>تم رفع المذكرة بنجاح (محمية بالبث المشفّر بدون روابط قابلة للمشاركة)</span>
                        </p>
                        {pdfUploadSummary && (
                          <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 tabular-nums">
                            {pdfUploadSummary}
                          </p>
                        )}
                        <p className="text-[10px] font-mono text-zinc-500 truncate" dir="ltr">
                          {lessonForm.pdf_url}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenTeacherPdf(
                              lessonForm.id || 'preview',
                              lessonForm.title || 'معاينة المذكرة',
                              lessonForm.pdf_url,
                              'r2',
                              lessonForm.allow_pdf_download
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary"
                        >
                          <Eye className="w-3.5 h-3.5 text-brand-primary" />
                          <span>معاينة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPrivateR2Key(lessonForm.pdf_url)) {
                              void deleteStorageObject('private', lessonForm.pdf_url);
                            }
                            setPdfUploadSummary(null);
                            setLessonForm({ ...lessonForm, pdf_url: '' });
                          }}
                          className="inline-flex items-center gap-1 px-3 h-8 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>حذف</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="cursor-pointer w-full rounded-xl border-2 border-dashed border-zinc-300 dark:border-white/15 hover:border-brand-primary/60 bg-white dark:bg-zinc-950/50 px-4 py-5 flex flex-col items-center justify-center gap-2 text-center transition-colors">
                      {uploadingPdf ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
                          <span className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
                            جاري فحص وضغط ملف الـ PDF ورفعه على التخزين المحمي...
                          </span>
                        </>
                      ) : (
                        <>
                          <div className="w-10 h-10 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                            <UploadCloud className="w-5 h-5" />
                          </div>
                          <span className="text-xs font-extrabold text-zinc-800 dark:text-zinc-100">
                            اضغط لاختيار ملف مذكرة PDF (الحد الأقصى 25 ميجابايت)
                          </span>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            يُضغط تلقائياً على جهازك ويُخزن بشكل خاص — لا يمكن للطلاب مشاركة الرابط
                          </span>
                        </>
                      )}
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        disabled={uploadingPdf}
                        onChange={handleR2PdfUpload}
                        className="hidden"
                      />
                    </label>
                  )}

                  {/* Per-Lesson Download Permission Control */}
                  <div className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] bg-white/80 dark:bg-zinc-950/40 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={lessonForm.allow_pdf_download}
                        onChange={(e) =>
                          setLessonForm({
                            ...lessonForm,
                            allow_pdf_download: e.target.checked,
                          })
                        }
                        className="w-4 h-4 mt-0.5 rounded accent-brand-primary shrink-0"
                      />
                      <div className="space-y-0.5">
                        <span className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                          <Download className="w-3.5 h-3.5 text-brand-primary" />
                          <span>السماح للطالب بتحميل المذكرة PDF (مع علامة مائية مدمجة + بصمة تتبع)</span>
                        </span>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          عند إغلاق هذا الخيار (الوضع الافتراضي)، تُفتح المذكرة للقراءة المحمية داخل
                          قارئ المنصة فقط بدون زر تحميل. وعند تفعيله، يتم دمج اسم ورقم الطالب في
                          بيكسلات كل صفحة بحيث لا يمكن مسحها.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              ) : (
                <div className="space-y-1.5">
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
                    className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    متوافق مع روابط Google Drive أو أي رابط مباشر يبدأ بـ https://
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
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

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  الحد الأقصى للمشاهدات
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  placeholder="مفتوح (بلا حد)"
                  value={lessonForm.max_views}
                  onChange={(e) => setLessonForm({ ...lessonForm, max_views: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
                <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-1 leading-snug">
                  اتركه فارغاً لمشاهدات غير محدودة (تُحسب المشاهدة بعد 20% أو دقيقتين فعلية).
                </p>
              </div>
            </div>

            {/* Prerequisite Gating Configuration */}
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

      {previewPdfTarget && (
        <ProtectedPdfViewerModal
          open={Boolean(previewPdfTarget)}
          onClose={() => setPreviewPdfTarget(null)}
          r2Key={previewPdfTarget.r2Key}
          lessonId={previewPdfTarget.lessonId}
          lessonTitle={previewPdfTarget.lessonTitle}
          allowDownloadHint={previewPdfTarget.allowDownload}
          studentId={profile?.id || 'teacher'}
          studentName={profile?.full_name || tenant.brand_name}
          studentPhone={profile?.phone || 'STAFF'}
          tenantSlug={tenant.slug}
          isStaff
        />
      )}

      <PdfLeakInspectorModal
        open={leakInspectorOpen}
        onClose={() => setLeakInspectorOpen(false)}
      />
    </div>
  );
};
