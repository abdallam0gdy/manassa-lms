import React, { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Loader2,
  Lock,
  LockOpen,
  PlayCircle,
  Plus,
  ScanSearch,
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
  CourseSection,
  EducationType,
  GradeLevel,
  Lesson,
  PdfSourceType,
  UnlockRule,
  VideoProvider,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatBytesArabic,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTenantGradeOptions,
  getTrackLabel,
  gradeSupportsTracks,
} from '@/core/utils/egyptianAcademic';
import { describeUnlockRuleArabic, hasActiveUnlockRule } from '@/core/utils/unlockRuleText';
import { extractCleanYouTubeId } from '@/modules/courses/components/SmartVideoPlayer';
import { optimizePdfBeforeUpload } from '@/core/utils/pdfCompression';
import {
  deleteStorageObject,
  isPrivateR2Key,
  uploadPrivatePdf,
} from '@/core/storage/r2Client';
import { ProtectedPdfViewerModal } from '@/modules/courses/components/ProtectedPdfViewerModal';
import { PdfLeakInspectorModal } from '@/modules/teacher/components/PdfLeakInspectorModal';
import { UnlockRuleModal } from '@/modules/teacher/components/UnlockRuleModal';
import {
  AssessmentPickerModal,
  type PickerAssessmentRow,
} from '@/modules/teacher/components/AssessmentPickerModal';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { Modal } from '@/core/components/Modal';
import { SkeletonBlock } from '@/core/components/Skeleton';
import { useToast } from '@/core/components/ToastProvider';

interface SectionFormState {
  id?: string;
  title: string;
  description: string;
}

interface VideoFormState {
  id?: string;
  section_id: string | null;
  section_title: string;
  title: string;
  description: string;
  order_index: number;
  video_provider: VideoProvider;
  video_id: string;
  max_views: string;
  is_free_preview: boolean;
}

interface PdfItemFormState {
  id?: string;
  section_id: string | null;
  section_title: string;
  title: string;
  description: string;
  order_index: number;
  pdf_source_type: PdfSourceType;
  pdf_url: string;
  allow_pdf_download: boolean;
  is_free_preview: boolean;
}

interface EditAssessmentItemState {
  id: string;
  section_id: string | null;
  title: string;
  description: string;
}

interface CourseEditFormState {
  title: string;
  description: string;
  thumbnail_url: string;
  grade_level: GradeLevel;
  education_type: EducationType | '';
  academic_track: string;
  price: number;
  is_published: boolean;
}

interface UnlockTargetState {
  kind: 'section' | 'item';
  id: string;
  title: string;
  sectionId: string | null;
  rule: UnlockRule | null;
  legacyAssessmentId?: string | null;
  legacyMinPass?: number;
}

export const TeacherCourseDetailPage: React.FC = () => {
  const { courseId } = useParams<{ courseId: string }>();
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});

  // Section modal
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [sectionForm, setSectionForm] = useState<SectionFormState>({ title: '', description: '' });
  const [savingSection, setSavingSection] = useState(false);

  // Video item modal
  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [videoForm, setVideoForm] = useState<VideoFormState | null>(null);
  const [savingVideo, setSavingVideo] = useState(false);

  // PDF item modal
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfForm, setPdfForm] = useState<PdfItemFormState | null>(null);
  const [savingPdf, setSavingPdf] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [pdfUploadSummary, setPdfUploadSummary] = useState<string | null>(null);

  // Assessment picker modal (Add existing assessment into section)
  const [assessmentPickerTarget, setAssessmentPickerTarget] = useState<CourseSection | null>(null);
  const [savingAssessmentItem, setSavingAssessmentItem] = useState(false);

  // Edit assessment item title/description modal
  const [editAssessmentItem, setEditAssessmentItem] = useState<EditAssessmentItemState | null>(
    null
  );

  // Unlock rule modal (for BOTH section & item!)
  const [unlockTarget, setUnlockTarget] = useState<UnlockTargetState | null>(null);
  const [savingUnlockRule, setSavingUnlockRule] = useState(false);

  // Edit course metadata modal
  const [courseModalOpen, setCourseModalOpen] = useState(false);
  const [courseForm, setCourseForm] = useState<CourseEditFormState | null>(null);
  const [savingCourse, setSavingCourse] = useState(false);

  // Protected PDF preview & leak inspector
  const [previewPdfTarget, setPreviewPdfTarget] = useState<{
    lessonId: string;
    lessonTitle: string;
    r2Key: string;
    allowDownload: boolean;
  } | null>(null);
  const [leakInspectorOpen, setLeakInspectorOpen] = useState(false);

  // 1. Load course details
  const { data: course, isLoading: courseLoading } = useQuery<Course | null>({
    queryKey: ['teacher-course-detail', tenant.id, courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('courses')
        .select('*')
        .eq('id', courseId!)
        .eq('tenant_id', tenant.id)
        .maybeSingle();
      if (error || !data) return null;
      return data as Course;
    },
  });

  // 2. Load course sections
  const { data: sections = [], isLoading: sectionsLoading } = useQuery<CourseSection[]>({
    queryKey: ['teacher-course-sections', courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('course_sections')
        .select('*')
        .eq('course_id', courseId!)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: true });
      if (error || !data) return [];
      return data as CourseSection[];
    },
  });

  // 3. Load all curriculum items (videos, pdfs, assessments) in this course
  const { data: items = [], isLoading: itemsLoading } = useQuery<Lesson[]>({
    queryKey: ['teacher-lessons', courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lessons')
        .select('*')
        .eq('course_id', courseId!)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true })
        .order('created_at', { ascending: true });
      if (error || !data) return [];
      return data as Lesson[];
    },
  });

  // 4. Load enrollments count for this course
  const { data: enrollmentsCount = 0 } = useQuery<number>({
    queryKey: ['teacher-course-enrollments-count', courseId],
    enabled: Boolean(courseId),
    queryFn: async () => {
      const { count } = await supabase
        .from('enrollments')
        .select('id', { count: 'exact', head: true })
        .eq('course_id', courseId!)
        .eq('tenant_id', tenant.id);
      return count || 0;
    },
  });

  // 5. Load all tenant assessments + question counts (for picker & unlock rule labels)
  const { data: allAssessments = [] } = useQuery<PickerAssessmentRow[]>({
    queryKey: ['teacher-all-assessments-picker', tenant.id],
    queryFn: async () => {
      const [assessmentsRes, coursesRes, questionsRes] = await Promise.all([
        supabase
          .from('assessments')
          .select('*')
          .eq('tenant_id', tenant.id)
          .order('created_at', { ascending: false }),
        supabase.from('courses').select('id, title').eq('tenant_id', tenant.id),
        supabase.from('questions').select('assessment_id').eq('tenant_id', tenant.id),
      ]);

      const courseTitleMap = new Map<string, string>();
      (coursesRes.data || []).forEach((c: { id: string; title: string }) => {
        courseTitleMap.set(c.id, c.title);
      });

      const qCountMap = new Map<string, number>();
      (questionsRes.data || []).forEach((q: { assessment_id: string }) => {
        qCountMap.set(q.assessment_id, (qCountMap.get(q.assessment_id) || 0) + 1);
      });

      return ((assessmentsRes.data || []) as Assessment[]).map((a) => ({
        ...a,
        course_title: courseTitleMap.get(a.course_id),
        questions_count: qCountMap.get(a.id) || 0,
      }));
    },
  });

  const assessmentsById = useMemo(() => {
    const map = new Map<string, PickerAssessmentRow>();
    allAssessments.forEach((a) => map.set(a.id, a));
    return map;
  }, [allAssessments]);

  // Assessments relevant to this course (owned by course OR placed inside this course's sections)
  const courseRelevantAssessments = useMemo(() => {
    const placedIds = new Set(
      items.filter((i) => i.item_type === 'assessment' && i.assessment_id).map((i) => i.assessment_id!)
    );
    return allAssessments.filter((a) => a.course_id === courseId || placedIds.has(a.id));
  }, [allAssessments, items, courseId]);

  const itemsBySection = useMemo(() => {
    const map = new Map<string, Lesson[]>();
    const sectionIds = new Set(sections.map((s) => s.id));
    items.forEach((item) => {
      const key = item.section_id && sectionIds.has(item.section_id) ? item.section_id : '__unassigned__';
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    });
    map.forEach((arr) => arr.sort((a, b) => a.order_index - b.order_index));
    return map;
  }, [items, sections]);

  const unassignedItems = itemsBySection.get('__unassigned__') || [];

  const stats = useMemo(() => {
    const videos = items.filter((i) => (i.item_type || 'video') === 'video').length;
    const pdfs = items.filter((i) => i.item_type === 'pdf').length;
    const exams = items.filter((i) => i.item_type === 'assessment').length;
    return { videos, pdfs, exams };
  }, [items]);

  const availableTracksForCourse = useMemo(() => {
    if (!courseForm || courseForm.grade_level === '1sec') return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(courseForm.grade_level)
    );
  }, [tenant.settings.academic_tracks, courseForm]);

  const previewYouTubeId = useMemo(() => {
    if (!videoForm || videoForm.video_provider !== 'youtube' || !videoForm.video_id.trim()) {
      return null;
    }
    const clean = extractCleanYouTubeId(videoForm.video_id);
    return /^[a-zA-Z0-9_-]{11}$/.test(clean) ? clean : null;
  }, [videoForm]);

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-course-detail', tenant.id, courseId] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-course-sections', courseId] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-lessons', courseId] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-courses'] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-courses-metrics'] }),
      queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
      queryClient.invalidateQueries({ queryKey: ['public-courses-catalog'] }),
      queryClient.invalidateQueries({ queryKey: ['public-course-preview'] }),
    ]);
  };

  // --- Course Actions ---
  const openEditCourseModal = () => {
    if (!course) return;
    setCourseForm({
      title: course.title,
      description: course.description || '',
      thumbnail_url: course.thumbnail_url || '',
      grade_level: course.grade_level,
      education_type: course.education_type || '',
      academic_track: course.academic_track || '',
      price: Number(course.price || 0),
      is_published: course.is_published,
    });
    setCourseModalOpen(true);
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!course || !courseForm || !courseForm.title.trim()) {
      toast.error('يرجى إدخال عنوان الكورس');
      return;
    }
    setSavingCourse(true);
    try {
      const { error } = await supabase
        .from('courses')
        .update({
          title: courseForm.title.trim(),
          description: courseForm.description.trim() || null,
          thumbnail_url: courseForm.thumbnail_url.trim() || null,
          grade_level: courseForm.grade_level,
          education_type: courseForm.education_type || null,
          academic_track:
            courseForm.grade_level === '1sec' ? null : courseForm.academic_track || null,
          price: Number(courseForm.price || 0),
          is_published: courseForm.is_published,
        })
        .eq('id', course.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;
      toast.success('تم تحديث بيانات الكورس');
      setCourseModalOpen(false);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ التعديلات');
    } finally {
      setSavingCourse(false);
    }
  };

  const handleTogglePublish = async () => {
    if (!course) return;
    const { error } = await supabase
      .from('courses')
      .update({ is_published: !course.is_published })
      .eq('id', course.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر تحديث حالة النشر');
      return;
    }
    toast.success(course.is_published ? 'تم تحويل الكورس لمسودة' : 'تم نشر الكورس للطلاب');
    await invalidateAll();
  };

  // --- Section Actions ---
  const openNewSectionModal = () => {
    setSectionForm({ title: '', description: '' });
    setSectionModalOpen(true);
  };

  const openEditSectionModal = (section: CourseSection) => {
    setSectionForm({
      id: section.id,
      title: section.title,
      description: section.description || '',
    });
    setSectionModalOpen(true);
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !sectionForm.title.trim()) {
      toast.error('يرجى إدخال عنوان القسم');
      return;
    }
    setSavingSection(true);
    try {
      if (sectionForm.id) {
        const cleanTitle = sectionForm.title.trim();
        const { error } = await supabase
          .from('course_sections')
          .update({
            title: cleanTitle,
            description: sectionForm.description.trim() || null,
          })
          .eq('id', sectionForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;

        // Keep legacy section_title synced for readability & SEO
        await supabase
          .from('lessons')
          .update({ section_title: cleanTitle })
          .eq('section_id', sectionForm.id)
          .eq('tenant_id', tenant.id);

        toast.success('تم تحديث القسم بنجاح');
      } else {
        const nextOrder =
          sections.length > 0 ? Math.max(...sections.map((s) => s.order_index)) + 1 : 1;
        const { error } = await supabase.from('course_sections').insert({
          tenant_id: tenant.id,
          course_id: courseId,
          title: sectionForm.title.trim(),
          description: sectionForm.description.trim() || null,
          order_index: nextOrder,
        });
        if (error) throw error;
        toast.success('تمت إضافة القسم الجديد');
      }
      setSectionModalOpen(false);
      await invalidateAll();
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'تعذر حفظ القسم — تأكد من تشغيل تحديث supabase/schema.sql'
      );
    } finally {
      setSavingSection(false);
    }
  };

  const handleReorderSection = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= sections.length) return;
    const reordered = [...sections];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIdx, 0, moved);

    await Promise.all(
      reordered.map((sec, idx) =>
        supabase
          .from('course_sections')
          .update({ order_index: idx + 1 })
          .eq('id', sec.id)
          .eq('tenant_id', tenant.id)
      )
    );
    await invalidateAll();
  };

  const handleDeleteSection = async (section: CourseSection) => {
    const secItems = itemsBySection.get(section.id) || [];
    const confirmMsg =
      secItems.length > 0
        ? `هل تريد حذف قسم "${section.title}"؟ سيتم حذف (${secItems.length}) عنصر بداخله نهائياً.`
        : `هل تريد حذف قسم "${section.title}"؟`;
    if (!window.confirm(confirmMsg)) return;

    // Clean up private R2 PDFs before deleting items
    secItems.forEach((it) => {
      if (it.pdf_source_type === 'r2' && isPrivateR2Key(it.pdf_url)) {
        void deleteStorageObject('private', it.pdf_url!);
      }
    });

    if (secItems.length > 0) {
      await supabase
        .from('lessons')
        .delete()
        .eq('section_id', section.id)
        .eq('tenant_id', tenant.id);
    }

    const { error } = await supabase
      .from('course_sections')
      .delete()
      .eq('id', section.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر حذف القسم');
      return;
    }
    toast.success('تم حذف القسم');
    await invalidateAll();
  };

  // --- Video Item Actions ---
  const openAddVideoModal = (section: CourseSection) => {
    const secItems = itemsBySection.get(section.id) || [];
    const nextOrder = secItems.length > 0 ? Math.max(...secItems.map((i) => i.order_index)) + 1 : 1;
    setVideoForm({
      section_id: section.id,
      section_title: section.title,
      title: '',
      description: '',
      order_index: nextOrder,
      video_provider: 'youtube',
      video_id: '',
      max_views: '',
      is_free_preview: false,
    });
    setVideoModalOpen(true);
  };

  const openEditVideoModal = (item: Lesson) => {
    setVideoForm({
      id: item.id,
      section_id: item.section_id || null,
      section_title: item.section_title || '',
      title: item.title,
      description: item.description || '',
      order_index: item.order_index,
      video_provider: item.video_provider || 'youtube',
      video_id: item.video_id || '',
      max_views: item.max_views !== null && item.max_views !== undefined ? String(item.max_views) : '',
      is_free_preview: item.is_free_preview,
    });
    setVideoModalOpen(true);
  };

  const handleSaveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !videoForm) return;
    if (!videoForm.title.trim() || !videoForm.video_id.trim()) {
      toast.error('يرجى إدخال عنوان الحصة ورابط/معرف الفيديو');
      return;
    }

    const cleanMaxViewsStr = videoForm.max_views.trim();
    let parsedMaxViews: number | null = null;
    if (cleanMaxViewsStr !== '') {
      const num = Number(cleanMaxViewsStr);
      if (!Number.isInteger(num) || num < 1 || num > 100) {
        toast.error('حد المشاهدات يجب أن يكون رقماً صحيحاً بين 1 و 100');
        return;
      }
      parsedMaxViews = num;
    }

    const normalizedVideoId =
      videoForm.video_provider === 'youtube'
        ? extractCleanYouTubeId(videoForm.video_id)
        : videoForm.video_id.trim();

    setSavingVideo(true);
    try {
      const payload = {
        tenant_id: tenant.id,
        course_id: courseId,
        section_id: videoForm.section_id,
        section_title: videoForm.section_title || null,
        item_type: 'video' as const,
        title: videoForm.title.trim(),
        description: videoForm.description.trim() || null,
        order_index: videoForm.order_index,
        video_provider: videoForm.video_provider,
        video_id: normalizedVideoId,
        max_views: parsedMaxViews,
        is_free_preview: videoForm.is_free_preview,
      };

      if (videoForm.id) {
        const { error } = await supabase
          .from('lessons')
          .update(payload)
          .eq('id', videoForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث الحصة بنجاح');
      } else {
        const { error } = await supabase.from('lessons').insert(payload);
        if (error) throw error;
        toast.success('تمت إضافة حصة الفيديو إلى القسم');
      }
      setVideoModalOpen(false);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الحصة');
    } finally {
      setSavingVideo(false);
    }
  };

  // --- Standalone PDF Item Actions ---
  const openAddPdfModal = (section: CourseSection) => {
    const secItems = itemsBySection.get(section.id) || [];
    const nextOrder = secItems.length > 0 ? Math.max(...secItems.map((i) => i.order_index)) + 1 : 1;
    setPdfUploadSummary(null);
    setPdfForm({
      section_id: section.id,
      section_title: section.title,
      title: '',
      description: '',
      order_index: nextOrder,
      pdf_source_type: 'r2',
      pdf_url: '',
      allow_pdf_download: false,
      is_free_preview: false,
    });
    setPdfModalOpen(true);
  };

  const openEditPdfModal = (item: Lesson) => {
    setPdfUploadSummary(null);
    const inferredType: PdfSourceType = item.pdf_source_type
      ? item.pdf_source_type
      : isPrivateR2Key(item.pdf_url)
      ? 'r2'
      : 'external_link';
    setPdfForm({
      id: item.id,
      section_id: item.section_id || null,
      section_title: item.section_title || '',
      title: item.title,
      description: item.description || '',
      order_index: item.order_index,
      pdf_source_type: inferredType,
      pdf_url: item.pdf_url || '',
      allow_pdf_download: Boolean(item.allow_pdf_download),
      is_free_preview: item.is_free_preview,
    });
    setPdfModalOpen(true);
  };

  const handleR2PdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !pdfForm) return;
    setUploadingPdf(true);
    try {
      const optimized = await optimizePdfBeforeUpload(file);
      const uploaded = await uploadPrivatePdf(optimized.file);

      if (pdfForm.pdf_source_type === 'r2' && isPrivateR2Key(pdfForm.pdf_url)) {
        void deleteStorageObject('private', pdfForm.pdf_url);
      }

      const pagesPart = optimized.pageCount ? ` • ${optimized.pageCount} صفحة` : '';
      const savingsPart =
        optimized.wasOptimized && optimized.savingsPercent > 0
          ? ` (توفير ${optimized.savingsPercent}%)`
          : '';
      setPdfUploadSummary(
        `حجم الملف: ${formatBytesArabic(uploaded.sizeBytes)}${pagesPart}${savingsPart}`
      );

      const defaultTitle =
        pdfForm.title.trim() || file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim();

      setPdfForm({
        ...pdfForm,
        title: defaultTitle,
        pdf_source_type: 'r2',
        pdf_url: uploaded.key,
      });
      toast.success('تم رفع المذكرة المحمية بنجاح');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'فشل رفع ملف PDF');
    } finally {
      setUploadingPdf(false);
      e.target.value = '';
    }
  };

  const handleSavePdfItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseId || !pdfForm) return;
    const cleanUrl = pdfForm.pdf_url.trim();
    if (!pdfForm.title.trim()) {
      toast.error('يرجى إدخال عنوان الملف / المذكرة');
      return;
    }
    if (!cleanUrl) {
      toast.error('يرجى رفع ملف PDF أو إدخال رابط خارجي صالح');
      return;
    }
    if (pdfForm.pdf_source_type === 'r2' && !isPrivateR2Key(cleanUrl)) {
      toast.error('يرجى رفع ملف PDF صالح أو التبديل إلى الرابط الخارجي');
      return;
    }
    if (pdfForm.pdf_source_type !== 'r2' && !/^https?:\/\//i.test(cleanUrl)) {
      toast.error('يرجى إدخال رابط صحيح يبدأ بـ https://');
      return;
    }

    setSavingPdf(true);
    try {
      const payload = {
        tenant_id: tenant.id,
        course_id: courseId,
        section_id: pdfForm.section_id,
        section_title: pdfForm.section_title || null,
        item_type: 'pdf' as const,
        title: pdfForm.title.trim(),
        description: pdfForm.description.trim() || null,
        order_index: pdfForm.order_index,
        video_provider: null,
        video_id: null,
        pdf_source_type: pdfForm.pdf_source_type,
        pdf_url: cleanUrl,
        allow_pdf_download: pdfForm.pdf_source_type === 'r2' ? pdfForm.allow_pdf_download : false,
        is_free_preview: pdfForm.is_free_preview,
      };

      if (pdfForm.id) {
        const { error } = await supabase
          .from('lessons')
          .update(payload)
          .eq('id', pdfForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث المذكرة بنجاح');
      } else {
        const { error } = await supabase.from('lessons').insert(payload);
        if (error) throw error;
        toast.success('تمت إضافة الملف إلى القسم');
      }
      setPdfModalOpen(false);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الملف');
    } finally {
      setSavingPdf(false);
    }
  };

  // --- Standalone Assessment Item Actions ---
  const handleAddAssessmentItem = async (params: {
    assessment: PickerAssessmentRow;
    displayTitle: string;
    description: string;
  }) => {
    if (!courseId || !assessmentPickerTarget) return;
    const secItems = itemsBySection.get(assessmentPickerTarget.id) || [];
    const nextOrder = secItems.length > 0 ? Math.max(...secItems.map((i) => i.order_index)) + 1 : 1;

    setSavingAssessmentItem(true);
    try {
      const { error } = await supabase.from('lessons').insert({
        tenant_id: tenant.id,
        course_id: courseId,
        section_id: assessmentPickerTarget.id,
        section_title: assessmentPickerTarget.title,
        item_type: 'assessment',
        assessment_id: params.assessment.id,
        title: params.displayTitle,
        description: params.description || null,
        order_index: nextOrder,
        video_provider: null,
        video_id: null,
        pdf_source_type: null,
        pdf_url: null,
        is_free_preview: false,
      });
      if (error) throw error;
      toast.success('تمت إضافة الاختبار داخل القسم بنجاح');
      setAssessmentPickerTarget(null);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر إدراج الاختبار في القسم');
    } finally {
      setSavingAssessmentItem(false);
    }
  };

  const handleSaveEditedAssessmentItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editAssessmentItem || !editAssessmentItem.title.trim()) return;
    setSavingAssessmentItem(true);
    try {
      const { error } = await supabase
        .from('lessons')
        .update({
          title: editAssessmentItem.title.trim(),
          description: editAssessmentItem.description.trim() || null,
        })
        .eq('id', editAssessmentItem.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;
      toast.success('تم تحديث بيانات عنصر الاختبار');
      setEditAssessmentItem(null);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر التحديث');
    } finally {
      setSavingAssessmentItem(false);
    }
  };

  // --- Shared Item Reorder / Move / Delete / Free Preview ---
  const handleReorderItemInSection = async (
    sectionItems: Lesson[],
    idx: number,
    direction: -1 | 1
  ) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= sectionItems.length) return;
    const reordered = [...sectionItems];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);

    await Promise.all(
      reordered.map((it, i) =>
        supabase
          .from('lessons')
          .update({ order_index: i + 1 })
          .eq('id', it.id)
          .eq('tenant_id', tenant.id)
      )
    );
    await invalidateAll();
  };

  const handleMoveItemToSection = async (item: Lesson, newSectionId: string) => {
    const targetSec = sections.find((s) => s.id === newSectionId);
    if (!targetSec) return;
    const destItems = itemsBySection.get(newSectionId) || [];
    const nextOrder =
      destItems.length > 0 ? Math.max(...destItems.map((i) => i.order_index)) + 1 : 1;

    const { error } = await supabase
      .from('lessons')
      .update({
        section_id: targetSec.id,
        section_title: targetSec.title,
        order_index: nextOrder,
      })
      .eq('id', item.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر نقل العنصر');
      return;
    }
    toast.success(`تم نقل "${item.title}" إلى قسم "${targetSec.title}"`);
    await invalidateAll();
  };

  const handleToggleFreePreview = async (item: Lesson) => {
    const nextVal = !item.is_free_preview;
    const { error } = await supabase
      .from('lessons')
      .update({ is_free_preview: nextVal })
      .eq('id', item.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر تحديث حالة المعاينة');
      return;
    }
    toast.success(nextVal ? 'أصبح متاحاً كمعاينة مجانية' : 'أصبح مقتصراً على المشتركين');
    await invalidateAll();
  };

  const handleDeleteItem = async (item: Lesson) => {
    const typeLabel =
      item.item_type === 'pdf'
        ? 'الملف'
        : item.item_type === 'assessment'
        ? 'عنصر الاختبار (لن يُحذف الاختبار نفسه من بنك الامتحانات)'
        : 'الحصة';
    if (!window.confirm(`هل تريد حذف ${typeLabel} "${item.title}"؟`)) return;

    const { error } = await supabase
      .from('lessons')
      .delete()
      .eq('id', item.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر الحذف');
      return;
    }

    if (item.pdf_source_type === 'r2' && isPrivateR2Key(item.pdf_url)) {
      void deleteStorageObject('private', item.pdf_url!);
    }

    toast.success('تم الحذف بنجاح');
    await invalidateAll();
  };

  // --- Save Unlock Rule (Section OR Item) ---
  const handleSaveUnlockRule = async (rule: UnlockRule | null) => {
    if (!unlockTarget) return;
    setSavingUnlockRule(true);
    try {
      if (unlockTarget.kind === 'section') {
        const { error } = await supabase
          .from('course_sections')
          .update({ unlock_rule: rule })
          .eq('id', unlockTarget.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from('lessons')
          .update({
            unlock_rule: rule,
            // Clear legacy prerequisite column once managed by unified unlock_rule
            prerequisite_assessment_id: null,
            min_pass_percentage: 0,
          })
          .eq('id', unlockTarget.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
      }
      toast.success(rule ? 'تم حفظ شرط الفتح بنجاح' : 'تم إلغاء الشرط — المحتوى مفتوح الآن');
      setUnlockTarget(null);
      await invalidateAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ شرط الفتح');
    } finally {
      setSavingUnlockRule(false);
    }
  };

  const handlePreviewPdf = (lessonId: string, title: string, url: string, sourceType: PdfSourceType | null, allowDownload = false) => {
    if (sourceType !== 'r2' && !isPrivateR2Key(url)) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    setPreviewPdfTarget({ lessonId, lessonTitle: title, r2Key: url, allowDownload });
  };

  if (courseLoading || sectionsLoading || itemsLoading) {
    return (
      <div className="space-y-6">
        <SkeletonBlock className="h-12 w-72 rounded-xl" />
        <SkeletonBlock className="h-44 rounded-3xl" />
        <SkeletonBlock className="h-64 rounded-2xl" />
      </div>
    );
  }

  if (!course) {
    return (
      <div className="surface-card rounded-3xl p-12 text-center space-y-4">
        <BookOpen className="w-10 h-10 text-zinc-400 mx-auto" />
        <p className="text-lg font-extrabold text-zinc-900 dark:text-zinc-100">
          الكورس غير موجود أو تم حذفه
        </p>
        <button
          type="button"
          onClick={() => navigate('/teacher/courses')}
          className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-sm font-extrabold"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة إلى قائمة الكورسات</span>
        </button>
      </div>
    );
  }

  const renderItemRow = (item: Lesson, idx: number, list: Lesson[]) => {
    const itemType = item.item_type || 'video';
    const linkedExam = item.assessment_id ? assessmentsById.get(item.assessment_id) : null;
    const isYouTube =
      itemType === 'video' &&
      (item.video_provider || 'youtube') === 'youtube' &&
      Boolean(item.video_id && /^[a-zA-Z0-9_-]{11}$/.test(item.video_id));

    const itemRuleActive = hasActiveUnlockRule(item.unlock_rule, item.prerequisite_assessment_id);
    const itemRuleLabel = describeUnlockRuleArabic({
      rule: item.unlock_rule,
      legacyAssessmentId: item.prerequisite_assessment_id,
      legacyMinPass: item.min_pass_percentage,
      sections,
      lessons: items,
      assessments: allAssessments,
    });

    return (
      <div
        key={item.id}
        className="p-4 sm:px-5 sm:py-4 hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3.5 min-w-0 flex-1">
          {/* Type-Specific Visual Thumbnail / Tile */}
          {itemType === 'video' ? (
            <div className="relative w-28 sm:w-32 aspect-video rounded-xl overflow-hidden bg-zinc-900 border border-zinc-200/80 dark:border-white/10 shrink-0 flex items-center justify-center">
              {isYouTube ? (
                <img
                  src={`https://i.ytimg.com/vi/${item.video_id}/mqdefault.jpg`}
                  alt={item.title}
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
              ) : (
                <Video className="w-6 h-6 text-brand-primary opacity-80" />
              )}
              <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-black/75 text-white font-mono text-[10px] font-bold tabular-nums">
                #{idx + 1}
              </span>
              <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-brand-primary/90 text-white text-[9px] font-extrabold">
                فيديو
              </span>
            </div>
          ) : itemType === 'pdf' ? (
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/25 shrink-0 flex flex-col items-center justify-center gap-0.5">
              {item.pdf_source_type === 'r2' || isPrivateR2Key(item.pdf_url) ? (
                <ShieldCheck className="w-6 h-6" />
              ) : (
                <FileText className="w-6 h-6" />
              )}
              <span className="text-[9px] font-black tracking-wide">PDF</span>
            </div>
          ) : (
            <div className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-violet-500/10 text-violet-600 dark:text-violet-400 ring-1 ring-inset ring-violet-500/25 shrink-0 flex flex-col items-center justify-center gap-0.5">
              <ClipboardCheck className="w-6 h-6" />
              <span className="text-[9px] font-black">
                {linkedExam?.type === 'homework' ? 'واجب' : 'امتحان'}
              </span>
            </div>
          )}

          {/* Content & Badges */}
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  itemType === 'video'
                    ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                    : itemType === 'pdf'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'bg-violet-500/10 text-violet-700 dark:text-violet-300'
                }`}
              >
                {itemType === 'video'
                  ? 'حصة فيديو'
                  : itemType === 'pdf'
                  ? 'ملف / مذكرة'
                  : linkedExam?.type === 'homework'
                  ? 'واجب'
                  : 'امتحان'}
              </span>
              <h4 className="text-sm sm:text-base font-extrabold text-zinc-950 dark:text-zinc-50 leading-snug">
                {item.title}
              </h4>
              {item.is_free_preview && (
                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[10px] font-extrabold">
                  <Sparkles className="w-2.5 h-2.5" />
                  <span>مجاني</span>
                </span>
              )}
            </div>

            {item.description && (
              <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed">
                {item.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {itemType === 'video' && item.video_id && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 font-mono">
                  <Video className="w-3 h-3 text-brand-primary" />
                  <span dir="ltr">{item.video_id}</span>
                </span>
              )}

              {itemType === 'video' && item.max_views !== null && item.max_views !== undefined && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-700 dark:text-sky-300 font-bold tabular-nums">
                  <Eye className="w-3 h-3" />
                  <span>حد المشاهدات: {item.max_views}</span>
                </span>
              )}

              {/* Legacy attached PDF on old video OR standalone PDF item preview */}
              {item.pdf_url && (
                <button
                  type="button"
                  onClick={() =>
                    handlePreviewPdf(
                      item.id,
                      item.title,
                      item.pdf_url!,
                      item.pdf_source_type,
                      Boolean(item.allow_pdf_download)
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-bold hover:underline"
                >
                  <Eye className="w-3 h-3" />
                  <span>
                    {item.pdf_source_type === 'r2' || isPrivateR2Key(item.pdf_url)
                      ? item.allow_pdf_download
                        ? 'معاينة (التحميل متاح بعلامة مائية)'
                        : 'معاينة (قراءة داخل المنصة فقط)'
                      : 'فتح الرابط الخارجي'}
                  </span>
                </button>
              )}

              {itemType === 'assessment' && linkedExam && (
                <>
                  {linkedExam.questions_count !== undefined && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 font-bold tabular-nums">
                      <HelpCircle className="w-3 h-3 text-brand-primary" />
                      <span>{linkedExam.questions_count} سؤال</span>
                    </span>
                  )}
                  {linkedExam.duration_minutes && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 font-bold tabular-nums">
                      <Clock className="w-3 h-3 text-brand-primary" />
                      <span>{linkedExam.duration_minutes} دقيقة</span>
                    </span>
                  )}
                  <Link
                    to="/teacher/assessments"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-primary/10 text-brand-primary font-extrabold hover:underline"
                  >
                    <span>إدارة الأسئلة</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </Link>
                </>
              )}

              {itemRuleLabel && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 font-extrabold">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{itemRuleLabel}</span>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Item Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end lg:self-center">
          {/* Unlock Rule Toggle Button */}
          <button
            type="button"
            onClick={() =>
              setUnlockTarget({
                kind: 'item',
                id: item.id,
                title: item.title,
                sectionId: item.section_id || null,
                rule: item.unlock_rule || null,
                legacyAssessmentId: item.prerequisite_assessment_id,
                legacyMinPass: item.min_pass_percentage,
              })
            }
            className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-lg border text-[11px] font-extrabold transition-colors ${
              itemRuleActive
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-amber-500/50 hover:text-amber-600'
            }`}
            title="إضافة أو تعديل شرط فتح هذا العنصر"
          >
            {itemRuleActive ? <Lock className="w-3.5 h-3.5" /> : <LockOpen className="w-3.5 h-3.5" />}
            <span>{itemRuleActive ? 'مشروط' : 'شرط فتح'}</span>
          </button>

          {sections.length > 1 && (
            <select
              aria-label="نقل لقسم آخر"
              value={item.section_id || ''}
              onChange={(e) => {
                if (e.target.value && e.target.value !== item.section_id) {
                  void handleMoveItemToSection(item, e.target.value);
                }
              }}
              className="h-8 max-w-[125px] rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-[11px] font-bold text-zinc-600 dark:text-zinc-300 px-2"
              title="نقل إلى قسم آخر"
            >
              {!item.section_id && <option value="">نقل لقسم...</option>}
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            disabled={idx === 0}
            onClick={() => void handleReorderItemInSection(list, idx, -1)}
            className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
            title="تحريك لأعلى"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={idx === list.length - 1}
            onClick={() => void handleReorderItemInSection(list, idx, 1)}
            className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
            title="تحريك لأسفل"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>

          {itemType !== 'assessment' && (
            <button
              type="button"
              onClick={() => void handleToggleFreePreview(item)}
              className={`p-1.5 rounded-lg border transition-colors ${
                item.is_free_preview
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-zinc-200 dark:border-white/10 text-zinc-500 hover:border-brand-primary/50'
              }`}
              title={item.is_free_preview ? 'إلغاء المعاينة المجانية' : 'جعله معاينة مجانية'}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (itemType === 'pdf') openEditPdfModal(item);
              else if (itemType === 'assessment') {
                setEditAssessmentItem({
                  id: item.id,
                  section_id: item.section_id || null,
                  title: item.title,
                  description: item.description || '',
                });
              } else openEditVideoModal(item);
            }}
            className="px-2.5 h-8 rounded-lg border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50"
          >
            تعديل
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteItem(item)}
            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
            title="حذف العنصر"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-zinc-500 dark:text-zinc-400 min-w-0">
          <Link
            to="/teacher/courses"
            className="inline-flex items-center gap-1.5 px-3 h-9 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 hover:border-brand-primary transition-colors shrink-0"
          >
            <ArrowRight className="w-4 h-4 text-brand-primary" />
            <span>جميع الكورسات</span>
          </Link>
          <span>/</span>
          <span className="truncate font-extrabold text-zinc-900 dark:text-zinc-100">
            {course.title}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLeakInspectorOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-emerald-500/30 bg-emerald-500/[0.08] text-emerald-700 dark:text-emerald-300 text-xs font-extrabold hover:bg-emerald-500/15"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span>فحص مصدر المذكرة</span>
          </button>
          <Link
            to={`/teacher/courses/${course.id}/preview`}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-xs font-extrabold hover:border-brand-primary"
          >
            <PlayCircle className="w-3.5 h-3.5 text-brand-primary" />
            <span>معاينة كطالب</span>
          </Link>
          <button
            type="button"
            onClick={openNewSectionModal}
            className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary text-white text-xs font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95"
          >
            <FolderPlus className="w-4 h-4" />
            <span>إضافة قسم جديد</span>
          </button>
        </div>
      </div>

      {/* Course Full-Width Hero Summary Card */}
      <div className="surface-card rounded-3xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="flex items-start gap-4 min-w-0 flex-1">
          <div className="w-24 sm:w-32 aspect-video rounded-2xl overflow-hidden bg-zinc-900 border border-zinc-200/80 dark:border-white/10 shrink-0 flex items-center justify-center">
            {course.thumbnail_url ? (
              <img
                src={course.thumbnail_url}
                alt={course.title}
                className="w-full h-full object-cover"
              />
            ) : (
              <BookOpen className="w-8 h-8 text-brand-primary opacity-80" />
            )}
          </div>

          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                  course.is_published
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20'
                    : 'bg-zinc-200/70 dark:bg-white/10 text-zinc-600 dark:text-zinc-300'
                }`}
              >
                {course.is_published ? 'منشور للطلاب' : 'مسودة مخفية'}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold">
                {getGradeLabel(course.grade_level)}
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 text-[11px] font-bold">
                {getEducationTypeLabel(course.education_type)}
              </span>
              {course.academic_track && (
                <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.07] text-zinc-700 dark:text-zinc-300 text-[11px] font-bold">
                  {getTrackLabel(course.academic_track, tenant.settings.academic_tracks)}
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold tabular-nums">
                {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
              </span>
            </div>

            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-zinc-950 dark:text-zinc-50 leading-snug">
              {course.title}
            </h1>

            {course.description && (
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 line-clamp-2 leading-relaxed max-w-3xl">
                {course.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1 text-xs font-bold text-zinc-600 dark:text-zinc-300 tabular-nums">
              <span className="inline-flex items-center gap-1">
                <FolderOpen className="w-3.5 h-3.5 text-brand-primary" />
                <span>{sections.length} أقسام</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Video className="w-3.5 h-3.5 text-sky-500" />
                <span>{stats.videos} فيديو</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <FileText className="w-3.5 h-3.5 text-emerald-500" />
                <span>{stats.pdfs} ملف</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <ClipboardCheck className="w-3.5 h-3.5 text-violet-500" />
                <span>{stats.exams} اختبار</span>
              </span>
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-amber-500" />
                <span>{enrollmentsCount} طالب</span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={openEditCourseModal}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-extrabold hover:border-brand-primary"
          >
            <Edit3 className="w-3.5 h-3.5 text-brand-primary" />
            <span>إعدادات الكورس</span>
          </button>
          <button
            type="button"
            onClick={() => void handleTogglePublish()}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-extrabold hover:border-brand-primary"
          >
            {course.is_published ? (
              <>
                <EyeOff className="w-3.5 h-3.5 text-zinc-500" />
                <span>إخفاء</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5 text-emerald-500" />
                <span>نشر</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Sections & Modular Curriculum Builder */}
      {sections.length === 0 && unassignedItems.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center mx-auto">
            <FolderPlus className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-extrabold text-zinc-950 dark:text-zinc-50">
            ابدأ بتقسيم الكورس إلى أقسام ووحدات منظّمة
          </h2>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-lg mx-auto leading-relaxed">
            أنشئ أول قسم (مثل "الوحدة الأولى" أو "الأسبوع الأول")، وبداخله أضف حصص الفيديو، ملفات
            الـ PDF، والامتحانات كعناصر مستقلة تماماً مع إمكانية إضافة شرط فتح اختياري لأي قسم أو حصة.
          </p>
          <button
            type="button"
            onClick={openNewSectionModal}
            className="inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-sm font-extrabold shadow-lg shadow-brand-primary/20"
          >
            <FolderPlus className="w-4 h-4" />
            <span>إضافة أول قسم في الكورس</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {sections.map((section, secIdx) => {
            const secItems = itemsBySection.get(section.id) || [];
            const isCollapsed = Boolean(collapsedSections[section.id]);
            const secRuleActive = hasActiveUnlockRule(section.unlock_rule);
            const secRuleLabel = describeUnlockRuleArabic({
              rule: section.unlock_rule,
              sections,
              lessons: items,
              assessments: allAssessments,
            });
            const secVideos = secItems.filter((i) => (i.item_type || 'video') === 'video').length;
            const secPdfs = secItems.filter((i) => i.item_type === 'pdf').length;
            const secExams = secItems.filter((i) => i.item_type === 'assessment').length;

            return (
              <section
                key={section.id}
                className="surface-card rounded-3xl overflow-hidden border border-zinc-200/80 dark:border-white/[0.08]"
              >
                {/* Section Header */}
                <div className="px-4 sm:px-6 py-4 bg-zinc-50/90 dark:bg-white/[0.025] border-b border-zinc-100 dark:border-white/[0.07] flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedSections((prev) => ({
                        ...prev,
                        [section.id]: !prev[section.id],
                      }))
                    }
                    className="flex items-start gap-3 text-right min-w-0 flex-1 group"
                  >
                    <span className="w-10 h-10 rounded-2xl bg-brand-primary/12 text-brand-primary ring-1 ring-inset ring-brand-primary/25 font-black text-sm tabular-nums flex items-center justify-center shrink-0">
                      {String(secIdx + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base sm:text-lg font-black text-zinc-950 dark:text-zinc-50 group-hover:text-brand-primary transition-colors">
                          {section.title}
                        </h2>
                        {secRuleLabel && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 ring-1 ring-inset ring-amber-500/30 text-[11px] font-extrabold">
                            <Lock className="w-3 h-3 shrink-0" />
                            <span>{secRuleLabel}</span>
                          </span>
                        )}
                      </div>
                      {section.description && (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          {section.description}
                        </p>
                      )}
                      <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {secItems.length === 0
                          ? 'قسم فارغ — أضف فيديو أو ملف أو امتحان من الأزرار بالأسفل'
                          : `${secVideos} فيديو • ${secPdfs} ملف • ${secExams} اختبار`}
                      </p>
                    </div>
                  </button>

                  {/* Section Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end md:self-center">
                    <button
                      type="button"
                      onClick={() =>
                        setUnlockTarget({
                          kind: 'section',
                          id: section.id,
                          title: section.title,
                          sectionId: section.id,
                          rule: section.unlock_rule || null,
                        })
                      }
                      className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full border text-xs font-extrabold transition-colors ${
                        secRuleActive
                          ? 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          : 'border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 hover:border-amber-500/50 hover:text-amber-600'
                      }`}
                      title="إضافة أو تعديل شرط فتح هذا القسم بالكامل"
                    >
                      {secRuleActive ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <LockOpen className="w-3.5 h-3.5" />
                      )}
                      <span>{secRuleActive ? 'تعديل شرط القسم' : 'شرط فتح القسم'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={secIdx === 0}
                      onClick={() => void handleReorderSection(secIdx, -1)}
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                      title="تحريك القسم لأعلى"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={secIdx === sections.length - 1}
                      onClick={() => void handleReorderSection(secIdx, 1)}
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                      title="تحريك القسم لأسفل"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditSectionModal(section)}
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:border-brand-primary/50"
                      title="تعديل اسم القسم"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSection(section)}
                      className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                      title="حذف القسم"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedSections((prev) => ({
                          ...prev,
                          [section.id]: !prev[section.id],
                        }))
                      }
                      className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-500"
                      aria-label={isCollapsed ? 'فتح القسم' : 'طي القسم'}
                    >
                      {isCollapsed ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronUp className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Section Body + 3 Independent Add Action Buttons */}
                {!isCollapsed && (
                  <>
                    {secItems.length > 0 ? (
                      <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                        {secItems.map((item, idx) => renderItemRow(item, idx, secItems))}
                      </div>
                    ) : (
                      <div className="py-8 px-4 text-center text-xs font-semibold text-zinc-400 dark:text-zinc-500">
                        لا توجد عناصر داخل هذا القسم بعد — اختر نوع المحتوى الذي تريد إضافته بالأسفل.
                      </div>
                    )}

                    {/* Section Footer: 3 Clear Dedicated Add Buttons */}
                    <div className="px-4 sm:px-6 py-3.5 bg-zinc-50/60 dark:bg-white/[0.015] border-t border-zinc-100 dark:border-white/[0.06] flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => openAddVideoModal(section)}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-sky-500/10 hover:bg-sky-500 text-sky-700 dark:text-sky-300 hover:text-white ring-1 ring-inset ring-sky-500/25 text-xs font-extrabold transition-colors"
                      >
                        <Video className="w-3.5 h-3.5" />
                        <span>+ إضافة حصة (فيديو)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openAddPdfModal(section)}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-emerald-500/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white ring-1 ring-inset ring-emerald-500/25 text-xs font-extrabold transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>+ إضافة ملف / مذكرة</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setAssessmentPickerTarget(section)}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-violet-500/10 hover:bg-violet-600 text-violet-700 dark:text-violet-300 hover:text-white ring-1 ring-inset ring-violet-500/25 text-xs font-extrabold transition-colors"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>+ إضافة امتحان / واجب</span>
                      </button>
                    </div>
                  </>
                )}
              </section>
            );
          })}

          {/* Fallback container for any legacy items without section_id */}
          {unassignedItems.length > 0 && (
            <section className="surface-card rounded-3xl overflow-hidden border border-dashed border-amber-500/40">
              <div className="px-5 py-3.5 bg-amber-500/[0.07] border-b border-amber-500/20 flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-amber-800 dark:text-amber-300">
                    عناصر غير مرتبطة بقسم ({unassignedItems.length})
                  </h3>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    يمكنك نقلها لأي قسم من القائمة بجوار كل عنصر
                  </p>
                </div>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {unassignedItems.map((item, idx) => renderItemRow(item, idx, unassignedItems))}
              </div>
            </section>
          )}

          {/* Bottom Quick Add Section Button */}
          <button
            type="button"
            onClick={openNewSectionModal}
            className="w-full py-4 rounded-2xl border-2 border-dashed border-zinc-300 dark:border-white/15 hover:border-brand-primary/60 text-zinc-600 dark:text-zinc-300 hover:text-brand-primary text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة قسم جديد في الكورس</span>
          </button>
        </div>
      )}

      {/* Modal 1: Add / Edit Section */}
      <Modal
        open={sectionModalOpen}
        onClose={() => setSectionModalOpen(false)}
        title={sectionForm.id ? 'تعديل بيانات القسم' : 'إضافة قسم جديد في الكورس'}
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSaveSection} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اسم القسم / الوحدة *
            </label>
            <input
              type="text"
              placeholder="مثال: الأسبوع الأول — شرح الأزمنة والتمارين"
              value={sectionForm.title}
              onChange={(e) => setSectionForm({ ...sectionForm, title: e.target.value })}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              وصف مختصر للقسم (اختياري)
            </label>
            <textarea
              rows={2}
              placeholder="نبذة سريعة للطالب عمّا يتعلمه في هذا القسم..."
              value={sectionForm.description}
              onChange={(e) => setSectionForm({ ...sectionForm, description: e.target.value })}
              className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setSectionModalOpen(false)}
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={savingSection}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
            >
              {savingSection && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{sectionForm.id ? 'حفظ التعديلات' : 'إنشاء القسم'}</span>
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Add / Edit Video Lesson */}
      <Modal
        open={videoModalOpen && Boolean(videoForm)}
        onClose={() => setVideoModalOpen(false)}
        title={videoForm?.id ? 'تعديل حصة الفيديو' : 'إضافة حصة فيديو جديدة'}
        maxWidthClass="max-w-xl"
      >
        {videoForm && (
          <form onSubmit={handleSaveVideo} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان الحصة *
              </label>
              <input
                type="text"
                placeholder="مثال: المحاضرة الأولى — شرح الأزمنة المركبة"
                value={videoForm.title}
                onChange={(e) => setVideoForm({ ...videoForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  مشغّل الفيديو *
                </label>
                <select
                  value={videoForm.video_provider}
                  onChange={(e) =>
                    setVideoForm({ ...videoForm, video_provider: e.target.value as VideoProvider })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold"
                >
                  <option value="youtube">يوتيوب (غير مدرج)</option>
                  <option value="bunny">Bunny Stream</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  {videoForm.video_provider === 'youtube'
                    ? 'رابط أو معرف فيديو يوتيوب *'
                    : 'معرف فيديو Bunny *'}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  placeholder={
                    videoForm.video_provider === 'youtube'
                      ? 'https://youtu.be/... أو M7lc1UVf-VE'
                      : '123456/a1b2c3d4-...'
                  }
                  value={videoForm.video_id}
                  onChange={(e) => setVideoForm({ ...videoForm, video_id: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left font-mono text-sm"
                  required
                />
              </div>
            </div>

            {previewYouTubeId && (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3 flex items-center gap-3">
                <img
                  src={`https://i.ytimg.com/vi/${previewYouTubeId}/mqdefault.jpg`}
                  alt="معاينة الفيديو"
                  className="w-24 aspect-video rounded-lg object-cover shrink-0"
                />
                <div className="text-xs">
                  <p className="font-extrabold text-emerald-700 dark:text-emerald-400">
                    تم التعرف على الفيديو بنجاح
                  </p>
                  <p className="text-zinc-500 font-mono mt-0.5" dir="ltr">
                    {previewYouTubeId}
                  </p>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  وصف وملاحظات الحصة
                </label>
                <textarea
                  rows={2}
                  placeholder="ملاحظات هامة للطالب حول الحصة..."
                  value={videoForm.description}
                  onChange={(e) => setVideoForm({ ...videoForm, description: e.target.value })}
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  حد المشاهدات
                </label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  placeholder="مفتوح (بلا حد)"
                  value={videoForm.max_views}
                  onChange={(e) => setVideoForm({ ...videoForm, max_views: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums"
                />
                <p className="text-[10px] text-zinc-500 mt-1">اتركه فارغاً لمشاهدات غير محدودة.</p>
              </div>
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={videoForm.is_free_preview}
                onChange={(e) => setVideoForm({ ...videoForm, is_free_preview: e.target.checked })}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span className="text-xs sm:text-sm font-bold text-zinc-800 dark:text-zinc-200">
                جعل هذه الحصة معاينة مجانية للجميع قبل شراء الكورس
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setVideoModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingVideo}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
              >
                {savingVideo && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{videoForm.id ? 'حفظ التعديلات' : 'إضافة الحصة'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 3: Add / Edit Standalone PDF / Attachment */}
      <Modal
        open={pdfModalOpen && Boolean(pdfForm)}
        onClose={() => setPdfModalOpen(false)}
        title={pdfForm?.id ? 'تعديل الملف / المذكرة' : 'إضافة ملف أو مذكرة PDF'}
        maxWidthClass="max-w-xl"
      >
        {pdfForm && (
          <form onSubmit={handleSavePdfItem} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان الملف / المذكرة *
              </label>
              <input
                type="text"
                placeholder="مثال: مذكرة شرح وتدريبات الوحدة الأولى PDF"
                value={pdfForm.title}
                onChange={(e) => setPdfForm({ ...pdfForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold"
                required
              />
            </div>

            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-zinc-800 dark:text-zinc-200">
                  مصدر الملف *
                </span>
                <div className="inline-flex rounded-xl bg-zinc-200/70 dark:bg-zinc-800 p-0.5 text-[11px] font-extrabold">
                  <button
                    type="button"
                    onClick={() =>
                      setPdfForm({
                        ...pdfForm,
                        pdf_source_type: 'r2',
                        pdf_url: isPrivateR2Key(pdfForm.pdf_url) ? pdfForm.pdf_url : '',
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg flex items-center gap-1 ${
                      pdfForm.pdf_source_type === 'r2'
                        ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                        : 'text-zinc-500'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>رفع مباشر على المنصة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPdfForm({
                        ...pdfForm,
                        pdf_source_type: 'external_link',
                        pdf_url: /^https?:\/\//i.test(pdfForm.pdf_url) ? pdfForm.pdf_url : '',
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg flex items-center gap-1 ${
                      pdfForm.pdf_source_type !== 'r2'
                        ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                        : 'text-zinc-500'
                    }`}
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>رابط خارجي (Drive)</span>
                  </button>
                </div>
              </div>

              {pdfForm.pdf_source_type === 'r2' ? (
                <div className="space-y-3">
                  {isPrivateR2Key(pdfForm.pdf_url) ? (
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.07] p-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>تم رفع الملف بنجاح (محمي داخل المنصة)</span>
                        </p>
                        {pdfUploadSummary && (
                          <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                            {pdfUploadSummary}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            handlePreviewPdf(
                              pdfForm.id || 'preview',
                              pdfForm.title || 'معاينة المذكرة',
                              pdfForm.pdf_url,
                              'r2',
                              pdfForm.allow_pdf_download
                            )
                          }
                          className="inline-flex items-center gap-1 px-3 h-8 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-white/10 text-xs font-bold"
                        >
                          <Eye className="w-3.5 h-3.5 text-brand-primary" />
                          <span>معاينة</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPrivateR2Key(pdfForm.pdf_url)) {
                              void deleteStorageObject('private', pdfForm.pdf_url);
                            }
                            setPdfUploadSummary(null);
                            setPdfForm({ ...pdfForm, pdf_url: '' });
                          }}
                          className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-rose-600 hover:bg-rose-500/10 text-xs font-bold"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>استبدال</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <label className="cursor-pointer w-full rounded-xl border-2 border-dashed border-zinc-300 dark:border-white/15 hover:border-brand-primary/60 bg-white dark:bg-zinc-950/50 px-4 py-6 flex flex-col items-center justify-center gap-2 text-center">
                      {uploadingPdf ? (
                        <>
                          <Loader2 className="w-6 h-6 animate-spin text-brand-primary" />
                          <span className="text-xs font-extrabold">جاري تجهيز ورفع الملف...</span>
                        </>
                      ) : (
                        <>
                          <UploadCloud className="w-6 h-6 text-brand-primary" />
                          <span className="text-xs font-extrabold text-zinc-800 dark:text-zinc-100">
                            اضغط لاختيار ملف PDF (حتى 25 ميجابايت)
                          </span>
                          <span className="text-[11px] text-zinc-500">
                            محمي بالكامل ويُعرض داخل قارئ المنصة بعلامة مائية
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

                  <div className="rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white/80 dark:bg-zinc-950/40 p-3">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={pdfForm.allow_pdf_download}
                        onChange={(e) =>
                          setPdfForm({ ...pdfForm, allow_pdf_download: e.target.checked })
                        }
                        className="w-4 h-4 mt-0.5 rounded accent-brand-primary shrink-0"
                      />
                      <div className="space-y-0.5">
                        <span className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                          <Download className="w-3.5 h-3.5 text-brand-primary" />
                          <span>السماح للطالب بتحميل المذكرة PDF</span>
                        </span>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          عند إغلاقه (الافتراضي)، تُقرأ المذكرة داخل المنصة فقط. وعند تفعيله، تُدمج
                          بيانات الطالب وكود التتبع كعلامة مائية على الصفحات.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>
              ) : (
                <input
                  type="url"
                  dir="ltr"
                  placeholder="https://drive.google.com/file/d/..."
                  value={pdfForm.pdf_url}
                  onChange={(e) => setPdfForm({ ...pdfForm, pdf_url: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left text-sm"
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                وصف مختصر للملف (اختياري)
              </label>
              <textarea
                rows={2}
                value={pdfForm.description}
                onChange={(e) => setPdfForm({ ...pdfForm, description: e.target.value })}
                placeholder="مثال: يشمل ملخص القواعد + 100 سؤال اختياري بالإجابات"
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 p-3 text-sm"
              />
            </div>

            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={pdfForm.is_free_preview}
                onChange={(e) => setPdfForm({ ...pdfForm, is_free_preview: e.target.checked })}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span className="text-xs sm:text-sm font-bold text-zinc-800 dark:text-zinc-200">
                إتاحة هذا الملف مجاناً كمعاينة قبل شراء الكورس
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setPdfModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingPdf || uploadingPdf}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
              >
                {savingPdf && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{pdfForm.id ? 'حفظ التعديلات' : 'إضافة الملف'}</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 4: Assessment Picker Modal */}
      <AssessmentPickerModal
        open={Boolean(assessmentPickerTarget)}
        onClose={() => setAssessmentPickerTarget(null)}
        courseId={course.id}
        sectionTitle={assessmentPickerTarget?.title || ''}
        assessments={allAssessments}
        alreadyPlacedIds={
          new Set(
            (assessmentPickerTarget ? itemsBySection.get(assessmentPickerTarget.id) || [] : [])
              .filter((i) => i.item_type === 'assessment' && i.assessment_id)
              .map((i) => i.assessment_id!)
          )
        }
        saving={savingAssessmentItem}
        onConfirm={handleAddAssessmentItem}
      />

      {/* Modal 5: Edit Assessment Item Title/Note */}
      <Modal
        open={Boolean(editAssessmentItem)}
        onClose={() => setEditAssessmentItem(null)}
        title="تعديل عرض الاختبار داخل القسم"
        maxWidthClass="max-w-md"
      >
        {editAssessmentItem && (
          <form onSubmit={handleSaveEditedAssessmentItem} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان العرض *
              </label>
              <input
                type="text"
                value={editAssessmentItem.title}
                onChange={(e) =>
                  setEditAssessmentItem({ ...editAssessmentItem, title: e.target.value })
                }
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-bold"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                ملاحظة قصيرة للطالب
              </label>
              <textarea
                rows={2}
                value={editAssessmentItem.description}
                onChange={(e) =>
                  setEditAssessmentItem({ ...editAssessmentItem, description: e.target.value })
                }
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditAssessmentItem(null)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingAssessmentItem}
                className="px-6 h-10 rounded-full bg-brand-primary text-white text-xs font-extrabold"
              >
                حفظ
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal 6: Unified Section / Item Unlock Rule Modal */}
      {unlockTarget && (
        <UnlockRuleModal
          open={Boolean(unlockTarget)}
          onClose={() => setUnlockTarget(null)}
          targetKind={unlockTarget.kind}
          targetTitle={unlockTarget.title}
          targetSectionId={unlockTarget.sectionId}
          targetItemId={unlockTarget.kind === 'item' ? unlockTarget.id : undefined}
          initialRule={unlockTarget.rule}
          legacyAssessmentId={unlockTarget.legacyAssessmentId}
          legacyMinPass={unlockTarget.legacyMinPass}
          sections={sections}
          lessons={items}
          assessments={courseRelevantAssessments}
          saving={savingUnlockRule}
          onSave={handleSaveUnlockRule}
        />
      )}

      {/* Modal 7: Course Edit Modal */}
      <Modal
        open={courseModalOpen && Boolean(courseForm)}
        onClose={() => setCourseModalOpen(false)}
        title="إعدادات وبيانات الكورس"
        maxWidthClass="max-w-xl"
      >
        {courseForm && (
          <form onSubmit={handleSaveCourse} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان الكورس *
              </label>
              <input
                type="text"
                value={courseForm.title}
                onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-semibold"
                required
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                وصف الكورس
              </label>
              <textarea
                rows={3}
                value={courseForm.description}
                onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })}
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3 text-sm"
              />
            </div>
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                صورة غلاف الكورس
              </label>
              <CompressedImageUploader
                category="course"
                value={courseForm.thumbnail_url || null}
                onChange={(url) => setCourseForm({ ...courseForm, thumbnail_url: url || '' })}
                label="رفع غلاف الكورس"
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
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold"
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
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold"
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
                  السعر (ج.م)
                </label>
                <input
                  type="number"
                  min={0}
                  value={courseForm.price}
                  onChange={(e) => setCourseForm({ ...courseForm, price: Number(e.target.value) })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold tabular-nums"
                />
              </div>
            </div>
            {courseForm.grade_level !== '1sec' && availableTracksForCourse.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  الشعبة / المسار
                </label>
                <select
                  value={courseForm.academic_track}
                  onChange={(e) => setCourseForm({ ...courseForm, academic_track: e.target.value })}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold"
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
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={courseForm.is_published}
                onChange={(e) => setCourseForm({ ...courseForm, is_published: e.target.checked })}
                className="w-4 h-4 rounded accent-brand-primary"
              />
              <span className="text-xs sm:text-sm font-bold">نشر الكورس للطلاب</span>
            </label>
            <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setCourseModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingCourse}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
              >
                {savingCourse && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ البيانات</span>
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

