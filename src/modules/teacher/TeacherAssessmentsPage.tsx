import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BookOpenText,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileCheck2,
  HelpCircle,
  Lightbulb,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import type {
  Assessment,
  AssessmentPassage,
  AssessmentSubmission,
  AssessmentType,
  Course,
  Lesson,
  PendingEssayReviewItem,
  Question,
  QuestionOption,
  QuestionType,
  SubmissionStatus,
} from '@/core/types/database';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';
import { Modal } from '@/core/components/Modal';
import { SkeletonBlock } from '@/core/components/Skeleton';
import { CompressedImageUploader } from '@/core/components/CompressedImageUploader';
import { ImageLightbox } from '@/core/components/ImageLightbox';
import { PrivateImage } from '@/core/components/PrivateImage';
import { useToast } from '@/core/components/ToastProvider';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';
import {
  parseBulkQuestionsText,
  toDatetimeLocalValue,
  TRUE_FALSE_DEFAULT_OPTIONS,
} from '@/modules/assessments/utils/examUtils';

interface TeacherSubmissionRow extends AssessmentSubmission {
  profiles: {
    id: string;
    full_name: string;
    phone: string;
  } | null;
  assessments: {
    id: string;
    title: string;
    type: AssessmentType;
    courses: { id: string; title: string } | null;
  } | null;
}

interface AssessmentFormState {
  id?: string;
  course_id: string;
  lesson_id: string;
  type: AssessmentType;
  title: string;
  description: string;
  duration_minutes: string;
  max_attempts: number;
  show_correct_answers: boolean;
  shuffle_questions: boolean;
  shuffle_options: boolean;
  available_from: string;
  available_until: string;
  order_index: number;
}

interface PassageFormState {
  id?: string;
  assessment_id: string;
  title: string;
  passage_text: string;
  passage_image_url: string | null;
  order_index: number;
}

interface QuestionFormState {
  id?: string;
  assessment_id: string;
  passage_id: string;
  type: QuestionType;
  question_text: string;
  question_image_url: string | null;
  options: QuestionOption[];
  correct_option_id: string;
  model_answer_text: string;
  explanation_text: string;
  points: number;
  order_index: number;
}

function createDefaultOptions(): QuestionOption[] {
  return [
    { id: 'opt_a', text: '', image_url: null },
    { id: 'opt_b', text: '', image_url: null },
    { id: 'opt_c', text: '', image_url: null },
    { id: 'opt_d', text: '', image_url: null },
  ];
}

export const TeacherAssessmentsPage: React.FC = () => {
  const { tenant } = useTenant();
  const { profile } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab');
  const activeTab: 'builder' | 'grading' | 'submissions' =
    rawTab === 'grading' ? 'grading' : rawTab === 'submissions' ? 'submissions' : 'builder';

  const [filterCourseId, setFilterCourseId] = useState<string>('all');
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);

  const [assessmentModalOpen, setAssessmentModalOpen] = useState(false);
  const [assessmentForm, setAssessmentForm] = useState<AssessmentFormState | null>(null);
  const [savingAssessment, setSavingAssessment] = useState(false);

  const [questionModalOpen, setQuestionModalOpen] = useState(false);
  const [questionForm, setQuestionForm] = useState<QuestionFormState | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);

  const [passageModalOpen, setPassageModalOpen] = useState(false);
  const [passageForm, setPassageForm] = useState<PassageFormState | null>(null);
  const [savingPassage, setSavingPassage] = useState(false);

  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [bulkImportText, setBulkImportText] = useState('');
  const [bulkImportPassageId, setBulkImportPassageId] = useState('');
  const [importingBulk, setImportingBulk] = useState(false);

  // Grading Queue Draft Inputs & Filters
  const [gradingDrafts, setGradingDrafts] = useState<
    Record<string, { points: string; feedback: string; saving?: boolean }>
  >({});
  const [gradingSearch, setGradingSearch] = useState('');
  const [gradingAssessmentFilter, setGradingAssessmentFilter] = useState('all');
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  // All Student Submissions Tab Filters & Review Modal
  const [submissionsSearch, setSubmissionsSearch] = useState('');
  const [submissionsAssessmentFilter, setSubmissionsAssessmentFilter] = useState('all');
  const [submissionsStatusFilter, setSubmissionsStatusFilter] = useState<'all' | SubmissionStatus>('all');
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);

  const { data: courses = [] } = useQuery<Course[]>({
    queryKey: ['teacher-courses', tenant.id],
    queryFn: async () => {
      const { data } = await supabase
        .from('courses')
        .select('*')
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true });
      return (data || []) as Course[];
    },
  });

  const { data: allLessons = [] } = useQuery<Lesson[]>({
    queryKey: ['teacher-all-lessons', tenant.id],
    queryFn: async () => {
      const { data } = await supabase
        .from('lessons')
        .select('*')
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true });
      return (data || []) as Lesson[];
    },
  });

  const { data: assessments = [], isLoading: assessmentsLoading } = useQuery<Assessment[]>({
    queryKey: ['teacher-assessments', tenant.id],
    queryFn: async () => {
      const { data } = await supabase
        .from('assessments')
        .select('*')
        .eq('tenant_id', tenant.id)
        .order('created_at', { ascending: false });
      return (data || []) as Assessment[];
    },
  });

  const filteredAssessments = useMemo(() => {
    if (filterCourseId === 'all') return assessments;
    return assessments.filter((a) => a.course_id === filterCourseId);
  }, [assessments, filterCourseId]);

  useEffect(() => {
    if (filteredAssessments.length === 0) {
      setSelectedAssessmentId(null);
      return;
    }
    if (!selectedAssessmentId || !filteredAssessments.some((a) => a.id === selectedAssessmentId)) {
      setSelectedAssessmentId(filteredAssessments[0].id);
    }
  }, [filteredAssessments, selectedAssessmentId]);

  const activeAssessment = useMemo(
    () => filteredAssessments.find((a) => a.id === selectedAssessmentId) || null,
    [filteredAssessments, selectedAssessmentId]
  );

  const { data: questions = [], isLoading: questionsLoading } = useQuery<Question[]>({
    queryKey: ['teacher-questions', activeAssessment?.id],
    enabled: Boolean(activeAssessment?.id),
    queryFn: async () => {
      const { data } = await supabase
        .from('questions')
        .select('*')
        .eq('assessment_id', activeAssessment!.id)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true });
      return (data || []) as Question[];
    },
  });

  const { data: passages = [] } = useQuery<AssessmentPassage[]>({
    queryKey: ['teacher-passages', activeAssessment?.id],
    enabled: Boolean(activeAssessment?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_passages')
        .select('*')
        .eq('assessment_id', activeAssessment!.id)
        .eq('tenant_id', tenant.id)
        .order('order_index', { ascending: true });
      if (error || !data) return [];
      return data as AssessmentPassage[];
    },
  });

  const { data: activeAssessmentStats } = useQuery<{
    attempts: number;
    avgPct: number | null;
    highestPct: number | null;
  }>({
    queryKey: ['teacher-assessment-quick-stats', activeAssessment?.id],
    enabled: Boolean(activeAssessment?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_submissions')
        .select('percentage, status')
        .eq('assessment_id', activeAssessment!.id)
        .eq('tenant_id', tenant.id)
        .neq('status', 'in_progress');
      if (error || !data || data.length === 0) {
        return { attempts: 0, avgPct: null, highestPct: null };
      }
      const rows = data as Array<{ percentage: number; status: string }>;
      const sum = rows.reduce((acc, r) => acc + Number(r.percentage || 0), 0);
      const max = Math.max(...rows.map((r) => Number(r.percentage || 0)));
      return {
        attempts: rows.length,
        avgPct: Math.round(sum / rows.length),
        highestPct: Math.round(max),
      };
    },
  });

  const totalAssessmentPoints = useMemo(
    () => questions.reduce((sum, q) => sum + Number(q.points || 0), 0),
    [questions]
  );

  const bulkPreview = useMemo(() => parseBulkQuestionsText(bulkImportText), [bulkImportText]);

  const {
    data: pendingEssays = [],
    isLoading: queueLoading,
    isFetching: queueFetching,
    refetch: refetchPendingEssays,
  } = useQuery<PendingEssayReviewItem[]>({
    queryKey: ['pending-essay-reviews', tenant.id],
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_pending_essay_reviews');
      if (error || !data) return [];
      return data as PendingEssayReviewItem[];
    },
  });

  const pendingCountBySubmission = useMemo(() => {
    const counts = new Map<string, number>();
    pendingEssays.forEach((item) => {
      counts.set(item.submission_id, (counts.get(item.submission_id) || 0) + 1);
    });
    return counts;
  }, [pendingEssays]);

  const gradingAssessmentOptions = useMemo(() => {
    const map = new Map<string, string>();
    pendingEssays.forEach((item) => {
      if (!map.has(item.assessment_id)) {
        map.set(item.assessment_id, `${item.course_title} — ${item.assessment_title}`);
      }
    });
    return Array.from(map.entries()).map(([id, label]) => ({ id, label }));
  }, [pendingEssays]);

  const filteredPendingEssays = useMemo(() => {
    const term = gradingSearch.trim().toLowerCase();
    return pendingEssays.filter((item) => {
      if (gradingAssessmentFilter !== 'all' && item.assessment_id !== gradingAssessmentFilter) {
        return false;
      }
      if (!term) return true;
      return (
        item.student_name.toLowerCase().includes(term) ||
        item.student_phone.includes(term) ||
        item.assessment_title.toLowerCase().includes(term) ||
        item.course_title.toLowerCase().includes(term)
      );
    });
  }, [pendingEssays, gradingSearch, gradingAssessmentFilter]);

  const {
    data: allSubmissions = [],
    isLoading: submissionsLoading,
    isFetching: submissionsFetching,
    refetch: refetchSubmissions,
  } = useQuery<TeacherSubmissionRow[]>({
    queryKey: ['teacher-all-submissions', tenant.id],
    enabled: activeTab === 'submissions',
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_submissions')
        .select(
          `
          *,
          profiles:user_id ( id, full_name, phone ),
          assessments (
            id,
            title,
            type,
            courses ( id, title )
          )
        `
        )
        .eq('tenant_id', tenant.id)
        .order('started_at', { ascending: false })
        .limit(500);
      if (error || !data) return [];
      return data as unknown as TeacherSubmissionRow[];
    },
  });

  const filteredSubmissions = useMemo(() => {
    const term = submissionsSearch.trim().toLowerCase();
    return allSubmissions.filter((sub) => {
      if (submissionsAssessmentFilter !== 'all' && sub.assessment_id !== submissionsAssessmentFilter) {
        return false;
      }
      if (submissionsStatusFilter !== 'all' && sub.status !== submissionsStatusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        (sub.profiles?.full_name || '').toLowerCase().includes(term) ||
        (sub.profiles?.phone || '').includes(term) ||
        (sub.assessments?.title || '').toLowerCase().includes(term) ||
        (sub.assessments?.courses?.title || '').toLowerCase().includes(term)
      );
    });
  }, [allSubmissions, submissionsSearch, submissionsAssessmentFilter, submissionsStatusFilter]);

  const openNewAssessmentModal = () => {
    if (courses.length === 0) {
      toast.error('يرجى إنشاء كورس أولاً قبل إضافة امتحان أو واجب');
      return;
    }
    const defaultCourseId = filterCourseId !== 'all' ? filterCourseId : courses[0].id;
    setAssessmentForm({
      course_id: defaultCourseId,
      lesson_id: '',
      type: 'exam',
      title: '',
      description: '',
      duration_minutes: '20',
      max_attempts: tenant.settings.default_max_exam_attempts || 1,
      show_correct_answers: true,
      shuffle_questions: false,
      shuffle_options: false,
      available_from: '',
      available_until: '',
      order_index: assessments.length + 1,
    });
    setAssessmentModalOpen(true);
  };

  const openEditAssessmentModal = (item: Assessment) => {
    setAssessmentForm({
      id: item.id,
      course_id: item.course_id,
      lesson_id: item.lesson_id || '',
      type: item.type,
      title: item.title,
      description: item.description || '',
      duration_minutes: item.duration_minutes ? String(item.duration_minutes) : '',
      max_attempts: item.max_attempts,
      show_correct_answers: item.show_correct_answers,
      shuffle_questions: Boolean(item.shuffle_questions),
      shuffle_options: Boolean(item.shuffle_options),
      available_from: toDatetimeLocalValue(item.available_from),
      available_until: toDatetimeLocalValue(item.available_until),
      order_index: item.order_index,
    });
    setAssessmentModalOpen(true);
  };

  const handleSaveAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assessmentForm || !assessmentForm.title.trim()) {
      toast.error('يرجى إدخال عنوان الاختبار أو الواجب');
      return;
    }

    // Prevent circular dependency when attaching an assessment already used as a prerequisite
    if (assessmentForm.id && assessmentForm.lesson_id) {
      const targetLesson = allLessons.find((l) => l.id === assessmentForm.lesson_id);
      const dependentLesson = allLessons.find(
        (l) => l.prerequisite_assessment_id === assessmentForm.id
      );
      if (targetLesson && dependentLesson) {
        if (
          targetLesson.id === dependentLesson.id ||
          targetLesson.order_index >= dependentLesson.order_index
        ) {
          toast.error(
            `لا يمكن ربط هذا الاختبار بالمحاضرة "${targetLesson.title}" لأن المحاضرة "${dependentLesson.title}" تشترط اجتيازه مسبقاً`
          );
          return;
        }
      }
    }

    setSavingAssessment(true);
    try {
      const parsedDuration = assessmentForm.duration_minutes.trim()
        ? Math.max(1, Number(assessmentForm.duration_minutes))
        : null;

      const availableFromIso = assessmentForm.available_from.trim()
        ? new Date(assessmentForm.available_from).toISOString()
        : null;
      const availableUntilIso = assessmentForm.available_until.trim()
        ? new Date(assessmentForm.available_until).toISOString()
        : null;

      if (availableFromIso && availableUntilIso && availableUntilIso <= availableFromIso) {
        toast.error('وقت إغلاق الامتحان يجب أن يكون بعد وقت الفتح');
        setSavingAssessment(false);
        return;
      }

      const payload = {
        tenant_id: tenant.id,
        course_id: assessmentForm.course_id,
        lesson_id: assessmentForm.lesson_id || null,
        type: assessmentForm.type,
        title: assessmentForm.title.trim(),
        description: assessmentForm.description.trim() || null,
        duration_minutes: parsedDuration,
        max_attempts: Math.max(1, Number(assessmentForm.max_attempts || 1)),
        show_correct_answers: assessmentForm.show_correct_answers,
        shuffle_questions: assessmentForm.shuffle_questions,
        shuffle_options: assessmentForm.shuffle_options,
        available_from: availableFromIso,
        available_until: availableUntilIso,
        order_index: Number(assessmentForm.order_index || 1),
      };

      if (assessmentForm.id) {
        const { error } = await supabase
          .from('assessments')
          .update(payload)
          .eq('id', assessmentForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث بيانات الاختبار');
      } else {
        const { data, error } = await supabase
          .from('assessments')
          .insert(payload)
          .select('*')
          .single();
        if (error) throw error;
        if (data) setSelectedAssessmentId((data as Assessment).id);
        toast.success('تم إنشاء الاختبار بنجاح، يمكنك الآن إضافة الأسئلة');
      }

      setAssessmentModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['teacher-assessments'] }),
        queryClient.invalidateQueries({ queryKey: ['teacher-course-assessments-list'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ الاختبار');
    } finally {
      setSavingAssessment(false);
    }
  };

  const handleDeleteAssessment = async (item: Assessment) => {
    if (!window.confirm(`هل أنت متأكد من حذف "${item.title}" وجميع أسئلته ونتائجه؟`)) return;
    const { error } = await supabase
      .from('assessments')
      .delete()
      .eq('id', item.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر حذف الاختبار');
      return;
    }
    toast.success('تم حذف الاختبار');
    await queryClient.invalidateQueries({ queryKey: ['teacher-assessments'] });
  };

  const openNewPassageModal = () => {
    if (!activeAssessment) return;
    setPassageForm({
      assessment_id: activeAssessment.id,
      title: `قطعة الفهم رقم ${passages.length + 1}`,
      passage_text: '',
      passage_image_url: null,
      order_index: passages.length + 1,
    });
    setPassageModalOpen(true);
  };

  const openEditPassageModal = (p: AssessmentPassage) => {
    setPassageForm({
      id: p.id,
      assessment_id: activeAssessment!.id,
      title: p.title,
      passage_text: p.passage_text,
      passage_image_url: p.passage_image_url,
      order_index: p.order_index,
    });
    setPassageModalOpen(true);
  };

  const handleSavePassage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passageForm || !passageForm.passage_text.trim()) {
      toast.error('يرجى كتابة نص قطعة الفهم');
      return;
    }
    setSavingPassage(true);
    try {
      const payload = {
        tenant_id: tenant.id,
        assessment_id: passageForm.assessment_id,
        title: passageForm.title.trim() || 'قطعة الفهم',
        passage_text: passageForm.passage_text.trim(),
        passage_image_url: passageForm.passage_image_url,
        order_index: Number(passageForm.order_index || 1),
      };

      if (passageForm.id) {
        const { error } = await supabase
          .from('assessment_passages')
          .update(payload)
          .eq('id', passageForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث قطعة الفهم بنجاح');
      } else {
        const { error } = await supabase.from('assessment_passages').insert(payload);
        if (error) throw error;
        toast.success('تمت إضافة قطعة الفهم — يمكنك الآن ربط الأسئلة بها');
      }

      setPassageModalOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ['teacher-passages', passageForm.assessment_id],
      });
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : 'تعذر حفظ القطعة — تأكد من تحديث قاعدة البيانات عبر supabase/schema.sql'
      );
    } finally {
      setSavingPassage(false);
    }
  };

  const handleDeletePassage = async (p: AssessmentPassage) => {
    if (
      !window.confirm(
        `هل تريد حذف قطعة "${p.title}"؟ (الأسئلة المرتبطة بها ستبقى في الامتحان كأسئلة مستقلة)`
      )
    ) {
      return;
    }
    const { error } = await supabase
      .from('assessment_passages')
      .delete()
      .eq('id', p.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر حذف القطعة');
      return;
    }
    toast.success('تم حذف قطعة الفهم');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-passages', activeAssessment?.id] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-questions', activeAssessment?.id] }),
    ]);
  };

  const openNewQuestionModal = (qType: QuestionType, presetPassageId = '') => {
    if (!activeAssessment) return;
    setQuestionForm({
      assessment_id: activeAssessment.id,
      passage_id: presetPassageId,
      type: qType,
      question_text: '',
      question_image_url: null,
      options:
        qType === 'mcq'
          ? createDefaultOptions()
          : qType === 'true_false'
          ? TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o }))
          : [],
      correct_option_id: qType === 'true_false' ? 'true' : 'opt_a',
      model_answer_text: '',
      explanation_text: '',
      points: qType === 'essay' ? 3 : 1,
      order_index: questions.length + 1,
    });
    setQuestionModalOpen(true);
  };

  const openEditQuestionModal = (q: Question) => {
    setQuestionForm({
      id: q.id,
      assessment_id: q.assessment_id,
      passage_id: q.passage_id || '',
      type: q.type,
      question_text: q.question_text,
      question_image_url: q.question_image_url,
      options:
        q.type === 'true_false'
          ? q.options?.length === 2
            ? q.options
            : TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o }))
          : q.type === 'mcq' && q.options.length > 0
          ? q.options
          : createDefaultOptions(),
      correct_option_id:
        q.correct_option_id || (q.type === 'true_false' ? 'true' : 'opt_a'),
      model_answer_text: q.model_answer_text || '',
      explanation_text: q.explanation_text || '',
      points: Number(q.points || 1),
      order_index: q.order_index,
    });
    setQuestionModalOpen(true);
  };

  const handleDuplicateQuestion = async (q: Question) => {
    const nextOrder =
      questions.length > 0 ? Math.max(...questions.map((item) => item.order_index)) + 1 : 1;
    const { error } = await supabase.from('questions').insert({
      tenant_id: tenant.id,
      assessment_id: q.assessment_id,
      passage_id: q.passage_id || null,
      type: q.type,
      question_text: `${q.question_text} (نسخة)`,
      question_image_url: q.question_image_url,
      options: q.options,
      correct_option_id: q.correct_option_id,
      model_answer_text: q.model_answer_text,
      explanation_text: q.explanation_text || null,
      points: q.points,
      order_index: nextOrder,
    });
    if (error) {
      toast.error('تعذر تكرار السؤال');
      return;
    }
    toast.success('تم تكرار السؤال بنجاح');
    await queryClient.invalidateQueries({ queryKey: ['teacher-questions', q.assessment_id] });
  };

  const handleReorderQuestion = async (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= questions.length || !activeAssessment) return;
    const reordered = [...questions];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);

    await Promise.all(
      reordered.map((item, idx) =>
        supabase
          .from('questions')
          .update({ order_index: idx + 1 })
          .eq('id', item.id)
          .eq('tenant_id', tenant.id)
      )
    );
    await queryClient.invalidateQueries({ queryKey: ['teacher-questions', activeAssessment.id] });
  };

  const handleBulkImportSubmit = async () => {
    if (!activeAssessment || bulkPreview.parsed.length === 0) {
      toast.error('لا توجد أسئلة صالحة للاستيراد، راجع الصيغة المكتوبة');
      return;
    }
    setImportingBulk(true);
    try {
      const baseOrder =
        questions.length > 0 ? Math.max(...questions.map((q) => q.order_index)) : 0;

      const rows = bulkPreview.parsed.map((item, idx) => ({
        tenant_id: tenant.id,
        assessment_id: activeAssessment.id,
        passage_id: bulkImportPassageId || null,
        type: item.type,
        question_text: item.question_text,
        question_image_url: null,
        options: item.options,
        correct_option_id: item.correct_option_id,
        model_answer_text: null,
        explanation_text: item.explanation_text,
        points: item.points,
        order_index: baseOrder + idx + 1,
      }));

      const { error } = await supabase.from('questions').insert(rows);
      if (error) throw error;

      toast.success(`تم استيراد ${rows.length} سؤال بنجاح دفعة واحدة!`);
      setBulkImportText('');
      setBulkImportPassageId('');
      setBulkImportOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['teacher-questions', activeAssessment.id] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر استيراد الأسئلة');
    } finally {
      setImportingBulk(false);
    }
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!questionForm || !questionForm.question_text.trim()) {
      toast.error('يرجى كتابة نص السؤال');
      return;
    }

    if (questionForm.type === 'mcq') {
      const validOptions = questionForm.options.filter(
        (o) => o.text.trim() !== '' || Boolean(o.image_url)
      );
      if (validOptions.length < 2) {
        toast.error('يجب إدخال اختيارين على الأقل للسؤال الاختياري');
        return;
      }
      if (!validOptions.some((o) => o.id === questionForm.correct_option_id)) {
        toast.error('يرجى تحديد الإجابة الصحيحة من بين الاختيارات المعبأة');
        return;
      }
    }

    setSavingQuestion(true);
    try {
      const cleanedOptions =
        questionForm.type === 'mcq'
          ? questionForm.options.filter((o) => o.text.trim() !== '' || Boolean(o.image_url))
          : questionForm.type === 'true_false'
          ? TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o }))
          : [];

      const payload = {
        tenant_id: tenant.id,
        assessment_id: questionForm.assessment_id,
        passage_id: questionForm.passage_id || null,
        type: questionForm.type,
        question_text: questionForm.question_text.trim(),
        question_image_url: questionForm.question_image_url,
        options: cleanedOptions,
        correct_option_id:
          questionForm.type === 'mcq' || questionForm.type === 'true_false'
            ? questionForm.correct_option_id
            : null,
        model_answer_text:
          questionForm.type === 'essay' ? questionForm.model_answer_text.trim() || null : null,
        explanation_text: questionForm.explanation_text.trim() || null,
        points: Math.max(0.5, Number(questionForm.points || 1)),
        order_index: Number(questionForm.order_index || 1),
      };

      if (questionForm.id) {
        const { error } = await supabase
          .from('questions')
          .update(payload)
          .eq('id', questionForm.id)
          .eq('tenant_id', tenant.id);
        if (error) throw error;
        toast.success('تم تحديث السؤال');
      } else {
        const { error } = await supabase.from('questions').insert(payload);
        if (error) throw error;
        toast.success('تمت إضافة السؤال بنجاح');
      }

      setQuestionModalOpen(false);
      await queryClient.invalidateQueries({
        queryKey: ['teacher-questions', questionForm.assessment_id],
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ السؤال');
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleDeleteQuestion = async (q: Question) => {
    if (!window.confirm('هل تريد حذف هذا السؤال؟')) return;
    const { error } = await supabase
      .from('questions')
      .delete()
      .eq('id', q.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر حذف السؤال');
      return;
    }
    toast.success('تم حذف السؤال');
    await queryClient.invalidateQueries({ queryKey: ['teacher-questions', q.assessment_id] });
  };

  const handleGradeEssaySubmit = async (item: PendingEssayReviewItem) => {
    const draft = gradingDrafts[item.answer_id] || {
      points: String(item.max_points),
      feedback: '',
    };
    const numericPoints = Number(draft.points);

    if (Number.isNaN(numericPoints) || numericPoints < 0 || numericPoints > Number(item.max_points)) {
      toast.error(`يرجى إدخال درجة صحيحة بين 0 و ${item.max_points}`);
      return;
    }

    setGradingDrafts((prev) => ({
      ...prev,
      [item.answer_id]: { ...draft, saving: true },
    }));

    let succeeded = false;
    try {
      const { data, error } = await supabase.rpc('grade_essay_answer', {
        p_answer_id: item.answer_id,
        p_awarded_points: numericPoints,
        p_feedback: draft.feedback || '',
      });

      if (error || !data) {
        toast.error('تعذر حفظ درجة التصحيح، يرجى المحاولة مرة أخرى');
        return;
      }

      const resp = data as {
        success: boolean;
        message?: string;
        status?: 'graded' | 'pending_review';
        total_score?: number;
        max_possible_score?: number;
        percentage?: number;
        remaining_ungraded_essays?: number;
      };
      if (!resp.success) {
        toast.error(resp.message || 'تعذر رصد الدرجة');
        return;
      }

      succeeded = true;
      if (resp.status === 'graded') {
        toast.success(
          `تم رصد درجة (${item.student_name}) واكتمال تصحيح الاختبار! النتيجة النهائية: ${resp.total_score} / ${resp.max_possible_score} (${resp.percentage}%)`
        );
      } else {
        toast.success(
          `تم رصد درجة (${item.student_name}) — متبقي ${resp.remaining_ungraded_essays ?? 1} سؤال مقالي في نفس المحاولة`
        );
      }

      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['pending-essay-reviews'] }),
        queryClient.invalidateQueries({ queryKey: ['pending-essays-count'] }),
        queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats'] }),
        queryClient.invalidateQueries({ queryKey: ['submission-review'] }),
        queryClient.invalidateQueries({ queryKey: ['student-submissions'] }),
      ]);
    } finally {
      setGradingDrafts((prev) => {
        const next = { ...prev };
        if (succeeded) {
          delete next[item.answer_id];
        } else if (next[item.answer_id]) {
          // Preserve teacher's typed points & feedback on network error
          next[item.answer_id] = { ...next[item.answer_id], saving: false };
        }
        return next;
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Dual Segmented Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            الامتحانات والواجبات وتصحيح المقالي
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            أنشئ بنوك الأسئلة الاختيارية والمقالية وصحح أوراق حل الطلاب بضغطة واحدة
          </p>
        </div>

        <div className="w-full sm:w-auto overflow-x-auto pb-0.5">
          <div className="inline-flex min-w-full sm:min-w-0 p-1 rounded-2xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSearchParams({})}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap transition-all ${
                activeTab === 'builder'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <FileCheck2 className="w-4 h-4 shrink-0" />
              <span>إدارة الاختبارات</span>
            </button>
            <button
              type="button"
              onClick={() => setSearchParams({ tab: 'grading' })}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap transition-all ${
                activeTab === 'grading'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <ClipboardCheck className="w-4 h-4 shrink-0" />
              <span>تصحيح المقالي</span>
              {pendingEssays.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25 text-[11px] font-extrabold tabular-nums">
                  {pendingEssays.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSearchParams({ tab: 'submissions' })}
              className={`flex-1 sm:flex-initial inline-flex items-center justify-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap transition-all ${
                activeTab === 'submissions'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm ring-1 ring-black/5 dark:ring-white/10'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Award className="w-4 h-4 shrink-0" />
              <span>نتائج الطلاب</span>
            </button>
          </div>
        </div>
      </div>

      {/* TAB 2: Dedicated Essay Grading Queue */}
      {activeTab === 'grading' ? (
        <div className="space-y-5">
          {/* Queue Toolbar: Summary, Search, Assessment Filter & Refresh */}
          <div className="surface-card rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="ابحث باسم الطالب أو رقم هاتفه أو الاختبار..."
                  value={gradingSearch}
                  onChange={(e) => setGradingSearch(e.target.value)}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>

              {gradingAssessmentOptions.length > 1 && (
                <select
                  value={gradingAssessmentFilter}
                  onChange={(e) => setGradingAssessmentFilter(e.target.value)}
                  className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 px-3 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="all">كل الاختبارات ({pendingEssays.length})</option>
                  {gradingAssessmentOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="flex items-center justify-between md:justify-end gap-3">
              <span className="text-xs font-bold tabular-nums text-zinc-500 dark:text-zinc-400">
                {pendingEssays.length} سؤال معلق في {pendingCountBySubmission.size} محاولة
              </span>
              <button
                type="button"
                disabled={queueFetching}
                onClick={() => void refetchPendingEssays()}
                className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-full border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 text-xs font-bold transition-colors disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${queueFetching ? 'animate-spin' : ''}`} />
                <span>تحديث</span>
              </button>
            </div>
          </div>

          {queueLoading ? (
            <div className="space-y-4">
              <SkeletonBlock className="h-64 rounded-2xl" />
              <SkeletonBlock className="h-64 rounded-2xl" />
            </div>
          ) : pendingEssays.length === 0 ? (
            <div className="surface-card rounded-3xl p-12 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                لا توجد أي إجابات مقالية معلقة حالياً!
              </h3>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
                تم تصحيح جميع إجابات الطلاب المقالية ورصد درجاتهم بالكامل.
              </p>
            </div>
          ) : filteredPendingEssays.length === 0 ? (
            <div className="surface-card rounded-2xl p-8 text-center text-sm text-zinc-500">
              لا توجد إجابات معلقة مطابقة لعبارة البحث الحالية.
            </div>
          ) : (
            <div className="space-y-5">
              {filteredPendingEssays.map((item) => {
                const draft = gradingDrafts[item.answer_id] ?? {
                  points: String(item.max_points),
                  feedback: '',
                };
                const essaysInSameSubmission = pendingCountBySubmission.get(item.submission_id) || 1;

                return (
                  <div
                    key={item.answer_id}
                    className="surface-card rounded-2xl p-5 sm:p-6 space-y-5"
                  >
                    {/* Student & Assessment Meta */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-bold text-brand-primary">
                            {item.course_title} • {item.assessment_title}
                          </span>
                          {essaysInSameSubmission > 1 && (
                            <span className="px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-[11px] font-bold tabular-nums">
                              {essaysInSameSubmission} أسئلة مقالية معلقة في هذه المحاولة
                            </span>
                          )}
                        </div>
                        <h3 className="text-base sm:text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 mt-0.5">
                          الطالب: {item.student_name}{' '}
                          <span className="text-xs font-semibold tabular-nums text-zinc-500 dark:text-zinc-400">
                            ({item.student_phone})
                          </span>
                        </h3>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                        <Clock className="w-3.5 h-3.5" />
                        <span>تاريخ التسليم: {formatArabicDate(item.submitted_at, true)}</span>
                      </span>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      {/* Question & Model Answer */}
                      <div className="lg:col-span-5 space-y-3">
                        <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-4 space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold text-zinc-500 dark:text-zinc-400">
                            <span>نص السؤال المقالي</span>
                            <span className="text-brand-primary font-extrabold tabular-nums">
                              الدرجة العظمى: {item.max_points}
                            </span>
                          </div>
                          <p className="text-sm font-bold text-zinc-900 dark:text-zinc-50 whitespace-pre-wrap leading-relaxed">
                            {item.question_text}
                          </p>
                          {item.question_image_url && (
                            <img
                              src={item.question_image_url}
                              alt="صورة السؤال"
                              onClick={() => setZoomImage(item.question_image_url)}
                              className="max-h-36 rounded-lg border bg-white cursor-zoom-in"
                            />
                          )}
                        </div>

                        {item.model_answer_text ? (
                          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3.5 space-y-1">
                            <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span>نموذج الإجابة الاسترشادي:</span>
                            </p>
                            <p className="text-xs text-emerald-950 dark:text-emerald-100 whitespace-pre-wrap leading-relaxed">
                              {item.model_answer_text}
                            </p>
                          </div>
                        ) : (
                          <div className="rounded-xl bg-zinc-50/70 dark:bg-zinc-900/40 border border-dashed border-zinc-200 dark:border-white/10 p-3 text-[11px] text-zinc-500 dark:text-zinc-400">
                            لم يتم إضافة نموذج إجابة استرشادي لهذا السؤال.
                          </div>
                        )}
                      </div>

                      {/* Student Solution & Instant Score Form */}
                      <div className="lg:col-span-7 space-y-4">
                        <div className="rounded-xl border border-brand-primary/20 bg-brand-primary/[0.04] p-4 space-y-3">
                          <p className="text-xs font-extrabold text-brand-primary">
                            إجابة الطالب المقدمة:
                          </p>
                          <p className="text-sm text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed">
                            {item.essay_text
                              ? item.essay_text
                              : item.essay_image_url
                              ? 'لم يكتب الطالب إجابة نصية (اكتفى بصورة ورقة الحل المرفقة بالأسفل).'
                              : 'لم يقدّم الطالب إجابة نصية أو صورة مرفقة لهذا السؤال.'}
                          </p>

                          {item.essay_image_url && (
                            <div>
                              <div className="relative group inline-block">
                                <PrivateImage
                                  srcOrKey={item.essay_image_url}
                                  alt="ورقة إجابة الطالب"
                                  placeholderClassName="h-44 w-56 rounded-xl"
                                  className="max-h-56 rounded-xl border border-zinc-200 dark:border-white/10 bg-white object-contain cursor-zoom-in"
                                  onClickResolved={(resolvedUrl) => setZoomImage(resolvedUrl)}
                                />
                                <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-950/85 text-white text-xs font-bold shadow">
                                  <Maximize2 className="w-3.5 h-3.5" />
                                  <span>تكبير وتدوير ورقة الحل</span>
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Grading Controls */}
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                          <div className="sm:col-span-4">
                            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5 tabular-nums">
                              الدرجة المستحقة (من {item.max_points})
                            </label>
                            <input
                              type="number"
                              step="0.5"
                              min={0}
                              max={Number(item.max_points)}
                              value={draft.points}
                              onChange={(e) =>
                                setGradingDrafts((prev) => ({
                                  ...prev,
                                  [item.answer_id]: { ...draft, points: e.target.value },
                                }))
                              }
                              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                            />
                            <div className="flex gap-1.5 mt-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setGradingDrafts((prev) => ({
                                    ...prev,
                                    [item.answer_id]: {
                                      ...draft,
                                      points: String(item.max_points),
                                    },
                                  }))
                                }
                                className="px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold tabular-nums"
                              >
                                كاملة ({item.max_points})
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGradingDrafts((prev) => ({
                                    ...prev,
                                    [item.answer_id]: {
                                      ...draft,
                                      points: String(Number(item.max_points) / 2),
                                    },
                                  }))
                                }
                                className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold"
                              >
                                نصف
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setGradingDrafts((prev) => ({
                                    ...prev,
                                    [item.answer_id]: { ...draft, points: '0' },
                                  }))
                                }
                                className="px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[10px] font-bold"
                              >
                                صفر
                              </button>
                            </div>
                          </div>

                          <div className="sm:col-span-5">
                            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                              ملاحظات وتعليق المعلم للطالب (اختياري)
                            </label>
                            <input
                              type="text"
                              placeholder="مثال: أحسنت! انتبه فقط لوحدة القياس..."
                              value={draft.feedback}
                              onChange={(e) =>
                                setGradingDrafts((prev) => ({
                                  ...prev,
                                  [item.answer_id]: { ...draft, feedback: e.target.value },
                                }))
                              }
                              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                            />
                          </div>

                          <div className="sm:col-span-3">
                            <button
                              type="button"
                              disabled={draft.saving}
                              onClick={() => void handleGradeEssaySubmit(item)}
                              className="w-full h-11 inline-flex items-center justify-center gap-1.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold shadow-md shadow-emerald-600/20 disabled:opacity-60 transition-colors"
                            >
                              {draft.saving ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Save className="w-4 h-4" />
                              )}
                              <span>حفظ الدرجة</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : activeTab === 'submissions' ? (
        /* TAB 3: All Student Exam & Homework Saved Solutions */
        <div className="space-y-5">
          <div className="surface-card rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="ابحث باسم الطالب أو رقم هاتفه أو الاختبار..."
                  value={submissionsSearch}
                  onChange={(e) => setSubmissionsSearch(e.target.value)}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 pr-10 pl-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>

              <select
                value={submissionsAssessmentFilter}
                onChange={(e) => setSubmissionsAssessmentFilter(e.target.value)}
                className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 px-3 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              >
                <option value="all">كل الاختبارات ({allSubmissions.length})</option>
                {assessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>

              <select
                value={submissionsStatusFilter}
                onChange={(e) =>
                  setSubmissionsStatusFilter(e.target.value as 'all' | SubmissionStatus)
                }
                className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 px-3 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              >
                <option value="all">كل الحالات</option>
                <option value="graded">تم التصحيح</option>
                <option value="pending_review">بانتظار التصحيح المقالي</option>
                <option value="in_progress">قيد الحل</option>
              </select>
            </div>

            <button
              type="button"
              onClick={() => void refetchSubmissions()}
              disabled={submissionsFetching}
              className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary transition-colors shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${submissionsFetching ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          </div>

          {submissionsLoading ? (
            <div className="space-y-3">
              <SkeletonBlock className="h-20 rounded-2xl" />
              <SkeletonBlock className="h-20 rounded-2xl" />
              <SkeletonBlock className="h-20 rounded-2xl" />
            </div>
          ) : filteredSubmissions.length === 0 ? (
            <div className="surface-card rounded-3xl p-12 text-center space-y-3">
              <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
                <Award className="w-7 h-7" />
              </div>
              <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
                لا توجد محاولات مسجلة مطابقة للبحث حالياً
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                بمجرد تسليم أي طالب لامتحان أو واجب سيظهر هنا تلقائياً مع كامل إجاباته المحفوظة.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="md:hidden space-y-3">
                {filteredSubmissions.map((sub) => (
                  <div key={sub.id} className="surface-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                          {sub.profiles?.full_name || 'طالب'}
                        </p>
                        <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 tabular-nums">
                          {sub.profiles?.phone || '—'}
                        </p>
                      </div>
                      {sub.status === 'graded' ? (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-extrabold">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>تم التصحيح</span>
                        </span>
                      ) : sub.status === 'pending_review' ? (
                        <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-[11px] font-extrabold">
                          <Clock className="w-3 h-3" />
                          <span>بانتظار المقالي</span>
                        </span>
                      ) : (
                        <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold">
                          قيد الحل
                        </span>
                      )}
                    </div>

                    <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.03] px-3 py-2.5">
                      <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100">
                        {sub.assessments?.title || 'امتحان'}
                      </p>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {sub.assessments?.courses?.title || '—'} •{' '}
                        {sub.assessments?.type === 'homework' ? 'واجب' : 'امتحان'}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="tabular-nums">
                        <span className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50">
                          {sub.total_score} / {sub.max_possible_score}
                        </span>
                        <span className="mr-2 px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-extrabold">
                          {sub.percentage}%
                        </span>
                        <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          {sub.submitted_at
                            ? formatArabicDate(sub.submitted_at, true)
                            : formatArabicDate(sub.started_at, true)}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setReviewSubmissionId(sub.id)}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary/[0.1] hover:bg-brand-primary text-brand-primary hover:text-white ring-1 ring-inset ring-brand-primary/25 text-xs font-extrabold transition-colors shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>عرض الإجابات</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="bg-zinc-50/80 dark:bg-zinc-900/70 text-xs font-extrabold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200/80 dark:border-white/[0.08]">
                      <tr>
                        <th className="px-5 py-4">الطالب</th>
                        <th className="px-5 py-4">الاختبار / الكورس</th>
                        <th className="px-5 py-4">الحالة</th>
                        <th className="px-5 py-4">الدرجة والنسبة</th>
                        <th className="px-5 py-4">وقت التسليم</th>
                        <th className="px-5 py-4">مراجعة الحل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                      {filteredSubmissions.map((sub) => (
                        <tr
                          key={sub.id}
                          className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <td className="px-5 py-4">
                            <p className="font-extrabold text-zinc-900 dark:text-zinc-50">
                              {sub.profiles?.full_name || 'طالب'}
                            </p>
                            <p className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                              {sub.profiles?.phone || '—'}
                            </p>
                          </td>
                          <td className="px-5 py-4">
                            <p className="font-bold text-zinc-900 dark:text-zinc-100">
                              {sub.assessments?.title || 'امتحان'}
                            </p>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {sub.assessments?.courses?.title || '—'} •{' '}
                              {sub.assessments?.type === 'homework' ? 'واجب' : 'امتحان'}
                            </p>
                          </td>
                          <td className="px-5 py-4">
                            <div className="flex flex-col items-start gap-1.5">
                              {sub.status === 'graded' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-extrabold">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>تم التصحيح</span>
                                </span>
                              ) : sub.status === 'pending_review' ? (
                                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-xs font-extrabold">
                                  <Clock className="w-3.5 h-3.5" />
                                  <span>بانتظار المقالي</span>
                                </span>
                              ) : (
                                <span className="px-2.5 py-1 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-extrabold">
                                  قيد الحل
                                </span>
                              )}
                              {(sub.focus_lost_count || 0) > 0 && (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 text-[10px] font-extrabold tabular-nums"
                                  title="عدد مرات مغادرة الطالب نافذة الامتحان أثناء الحل"
                                >
                                  <AlertTriangle className="w-3 h-3" />
                                  <span>غادر التبويب {sub.focus_lost_count} مرة</span>
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-5 py-4 tabular-nums">
                            <p className="font-extrabold text-zinc-900 dark:text-zinc-50">
                              {sub.total_score} / {sub.max_possible_score}
                            </p>
                            <p className="text-xs font-bold text-brand-primary">{sub.percentage}%</p>
                          </td>
                          <td className="px-5 py-4 text-xs text-zinc-500 dark:text-zinc-400 tabular-nums">
                            {sub.submitted_at
                              ? formatArabicDate(sub.submitted_at, true)
                              : formatArabicDate(sub.started_at, true)}
                          </td>
                          <td className="px-5 py-4">
                            <button
                              type="button"
                              onClick={() => setReviewSubmissionId(sub.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand-primary/[0.08] hover:bg-brand-primary text-brand-primary hover:text-white ring-1 ring-inset ring-brand-primary/20 text-xs font-extrabold transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>عرض الإجابات</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* TAB 1: Assessments & Question Builder */
        <div className="space-y-5">
          <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
            <div className="flex items-center gap-3">
              <label className="text-xs font-bold text-zinc-600 dark:text-zinc-300">
                تصفية حسب الكورس:
              </label>
              <select
                value={filterCourseId}
                onChange={(e) => setFilterCourseId(e.target.value)}
                className="h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 px-3 text-xs sm:text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              >
                <option value="all">جميع الكورسات</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={openNewAssessmentModal}
              className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
              <span>إنشاء امتحان / واجب جديد</span>
            </button>
          </div>

          {assessmentsLoading ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-4 space-y-3">
                <SkeletonBlock className="h-28 rounded-2xl" />
                <SkeletonBlock className="h-28 rounded-2xl" />
              </div>
              <SkeletonBlock className="lg:col-span-8 h-80 rounded-2xl" />
            </div>
          ) : filteredAssessments.length === 0 ? (
            <div className="surface-card rounded-3xl p-12 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
                <FileCheck2 className="w-7 h-7" />
              </div>
              <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
                لا توجد امتحانات أو واجبات مضافة بعد
              </p>
              <button
                type="button"
                onClick={openNewAssessmentModal}
                className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold"
              >
                <Plus className="w-4 h-4" />
                <span>إنشاء أول اختبار</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left List of Assessments */}
              <div className="lg:col-span-4 space-y-3">
                {filteredAssessments.map((item) => {
                  const selected = activeAssessment?.id === item.id;
                  const courseName = courses.find((c) => c.id === item.course_id)?.title;
                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedAssessmentId(item.id)}
                      className={`cursor-pointer rounded-2xl border p-4 transition-all ${
                        selected
                          ? 'bg-white dark:bg-[#111114] border-brand-primary ring-2 ring-brand-primary/20 shadow-md'
                          : 'surface-card hover:border-brand-primary/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                            item.type === 'exam'
                              ? 'bg-brand-primary/10 text-brand-primary'
                              : 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                          }`}
                        >
                          {item.type === 'exam' ? 'امتحان بمؤقت' : 'واجب تطبيقي'}
                        </span>
                        <span className="text-[11px] font-bold tabular-nums text-zinc-500 dark:text-zinc-400">
                          {item.duration_minutes ? `${item.duration_minutes} دقيقة` : 'بدون وقت'} •{' '}
                          {item.max_attempts} محاولة
                        </span>
                      </div>

                      <h3 className="text-sm font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                        {item.title}
                      </h3>
                      {courseName && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {courseName}
                        </p>
                      )}
                      {(item.shuffle_questions ||
                        item.shuffle_options ||
                        item.available_from ||
                        item.available_until) && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-2">
                          {(item.shuffle_questions || item.shuffle_options) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                              <Shuffle className="w-2.5 h-2.5" />
                              <span>عشوائي</span>
                            </span>
                          )}
                          {(item.available_from || item.available_until) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                              <CalendarClock className="w-2.5 h-2.5" />
                              <span>مجدول بموعد</span>
                            </span>
                          )}
                        </div>
                      )}

                      <div
                        className="flex justify-end gap-1.5 mt-3 pt-2.5 border-t border-zinc-100 dark:border-white/[0.06]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => openEditAssessmentModal(item)}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50"
                        >
                          <Edit3 className="w-3 h-3 text-brand-primary" />
                          <span>إعدادات</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteAssessment(item)}
                          className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Right Question Builder for Active Assessment */}
              <div className="lg:col-span-8 surface-card rounded-2xl p-5 sm:p-6 space-y-5">
                {activeAssessment && (
                  <>
                    <div className="space-y-4 pb-4 border-b border-zinc-100 dark:border-white/[0.06]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <span className="text-xs font-bold tabular-nums text-brand-primary">
                            استوديو الاختبار • {questions.length} سؤال ({totalAssessmentPoints} درجة)
                            {passages.length > 0 ? ` • ${passages.length} قطعة فهم` : ''}
                          </span>
                          <h2 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
                            {activeAssessment.title}
                          </h2>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openNewQuestionModal('mcq')}
                            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full bg-brand-primary text-white text-xs font-extrabold hover:opacity-95 transition-opacity"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>MCQ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewQuestionModal('true_false')}
                            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-1 ring-inset ring-emerald-500/25 text-xs font-extrabold hover:bg-emerald-500/20 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>صح/خطأ</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openNewQuestionModal('essay')}
                            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/25 text-xs font-extrabold hover:bg-brand-primary/15 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>مقالي</span>
                          </button>
                          <button
                            type="button"
                            onClick={openNewPassageModal}
                            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full border border-zinc-200 dark:border-white/15 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs font-extrabold hover:border-brand-primary transition-colors"
                          >
                            <BookOpenText className="w-3.5 h-3.5 text-brand-primary" />
                            <span>+ قطعة فهم</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setBulkImportOpen(true)}
                            className="inline-flex items-center gap-1 px-3.5 h-9 rounded-full border border-zinc-200 dark:border-white/15 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-200 text-xs font-extrabold hover:border-brand-primary transition-colors"
                          >
                            <Upload className="w-3.5 h-3.5 text-brand-primary" />
                            <span>استيراد سريع</span>
                          </button>
                        </div>
                      </div>

                      {/* Exam Quick Analytics Bar */}
                      {activeAssessmentStats && activeAssessmentStats.attempts > 0 && (
                        <div className="grid grid-cols-3 gap-2.5 pt-1">
                          <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.07] px-3 py-2 text-center tabular-nums">
                            <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                              المحاولات المسلّمة
                            </p>
                            <p className="text-sm font-black text-zinc-900 dark:text-zinc-50">
                              {activeAssessmentStats.attempts}
                            </p>
                          </div>
                          <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.07] px-3 py-2 text-center tabular-nums">
                            <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                              متوسط الدرجات
                            </p>
                            <p className="text-sm font-black text-brand-primary">
                              {activeAssessmentStats.avgPct}%
                            </p>
                          </div>
                          <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.03] border border-zinc-200/70 dark:border-white/[0.07] px-3 py-2 text-center tabular-nums">
                            <p className="text-[10px] font-bold text-zinc-500 dark:text-zinc-400">
                              أعلى نسبة
                            </p>
                            <p className="text-sm font-black text-emerald-600 dark:text-emerald-400">
                              {activeAssessmentStats.highestPct}%
                            </p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Reading Comprehension Passages Section */}
                    {passages.length > 0 && (
                      <div className="space-y-2.5">
                        <p className="text-xs font-extrabold text-zinc-600 dark:text-zinc-300 flex items-center gap-1.5">
                          <BookOpenText className="w-4 h-4 text-brand-primary" />
                          <span>قطع الفهم (Reading Passages — {passages.length})</span>
                        </p>
                        <div className="space-y-2">
                          {passages.map((p) => {
                            const linkedCount = questions.filter((q) => q.passage_id === p.id).length;
                            return (
                              <div
                                key={p.id}
                                className="rounded-xl border border-brand-primary/25 bg-brand-primary/[0.04] p-3.5 space-y-2"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <span className="text-xs font-extrabold text-brand-primary">
                                      {p.title}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-full bg-brand-primary/15 text-brand-primary text-[10px] font-bold tabular-nums">
                                      {linkedCount} سؤال مرتبط
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => openNewQuestionModal('mcq', p.id)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-primary text-white text-[11px] font-bold"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>سؤال على القطعة</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openEditPassageModal(p)}
                                      className="px-2.5 py-1 rounded-full border border-zinc-200 dark:border-white/10 text-[11px] font-bold hover:border-brand-primary"
                                    >
                                      تعديل
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => void handleDeletePassage(p)}
                                      className="p-1 rounded-full text-rose-500 hover:bg-rose-500/10"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                                <p className="text-xs text-zinc-700 dark:text-zinc-300 line-clamp-2 whitespace-pre-wrap leading-relaxed">
                                  {p.passage_text}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {questionsLoading ? (
                      <div className="space-y-3">
                        <SkeletonBlock className="h-28 rounded-xl" />
                        <SkeletonBlock className="h-28 rounded-xl" />
                      </div>
                    ) : questions.length === 0 ? (
                      <div className="py-10 text-center text-sm text-zinc-500">
                        أضف أسئلة اختيار من متعدد أو أسئلة مقالية لهذا الاختبار من الأزرار بالأعلى.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {questions.map((q, idx) => {
                          const linkedPassage = q.passage_id
                            ? passages.find((p) => p.id === q.passage_id)
                            : null;
                          return (
                            <div
                              key={q.id}
                              className="rounded-xl border border-zinc-200/80 dark:border-white/[0.08] p-4 space-y-3 bg-zinc-50/40 dark:bg-zinc-900/40"
                            >
                              <div className="flex flex-wrap items-start justify-between gap-3">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="w-6 h-6 rounded-lg bg-brand-primary text-white text-xs font-extrabold tabular-nums flex items-center justify-center">
                                    {idx + 1}
                                  </span>
                                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-200/70 dark:bg-white/[0.08] text-[11px] font-bold">
                                    {q.type === 'mcq'
                                      ? 'اختيار من متعدد'
                                      : q.type === 'true_false'
                                      ? 'صح أم خطأ'
                                      : 'مقالي'}
                                  </span>
                                  <span className="text-xs font-extrabold tabular-nums text-brand-primary">
                                    ({q.points} درجة)
                                  </span>
                                  {linkedPassage && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[10px] font-bold">
                                      <BookOpenText className="w-3 h-3" />
                                      <span>{linkedPassage.title}</span>
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => void handleReorderQuestion(idx, -1)}
                                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                                    title="تحريك لأعلى"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={idx === questions.length - 1}
                                    onClick={() => void handleReorderQuestion(idx, 1)}
                                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 disabled:opacity-30 hover:border-brand-primary/50"
                                    title="تحريك لأسفل"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDuplicateQuestion(q)}
                                    className="p-1.5 rounded-lg border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 text-zinc-600 dark:text-zinc-300"
                                    title="تكرار السؤال"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditQuestionModal(q)}
                                    className="px-3 py-1 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50"
                                  >
                                    تعديل
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteQuestion(q)}
                                    className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <p className="text-sm font-bold text-zinc-900 dark:text-zinc-50 whitespace-pre-wrap">
                                {q.question_text}
                              </p>

                              {q.question_image_url && (
                                <img
                                  src={q.question_image_url}
                                  alt="صورة السؤال"
                                  onClick={() => setZoomImage(q.question_image_url)}
                                  className="h-28 rounded-lg border bg-white cursor-zoom-in"
                                />
                              )}

                              {(q.type === 'mcq' || q.type === 'true_false') && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                                  {(q.options || []).map((opt) => {
                                    const isCorrect = opt.id === q.correct_option_id;
                                    return (
                                      <div
                                        key={opt.id}
                                        className={`rounded-xl border px-3 py-2 font-semibold flex items-center justify-between gap-2 ${
                                          isCorrect
                                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                                            : 'border-zinc-200/80 dark:border-white/[0.08]'
                                        }`}
                                      >
                                        <span className="truncate">{opt.text || 'صورة اختيار'}</span>
                                        {isCorrect && (
                                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {q.explanation_text && (
                                <div className="rounded-lg bg-amber-500/[0.08] border border-amber-500/20 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 flex items-start gap-1.5">
                                  <Lightbulb className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-500" />
                                  <span className="whitespace-pre-wrap">{q.explanation_text}</span>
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
        </div>
      )}

      {/* Create/Edit Assessment Modal */}
      <Modal
        open={assessmentModalOpen && Boolean(assessmentForm)}
        onClose={() => setAssessmentModalOpen(false)}
        title={assessmentForm?.id ? 'تعديل إعدادات الاختبار' : 'إنشاء امتحان أو واجب جديد'}
        maxWidthClass="max-w-xl"
      >
        {assessmentForm && (
          <form onSubmit={handleSaveAssessment} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  الكورس التابع له *
                </label>
                <select
                  value={assessmentForm.course_id}
                  onChange={(e) =>
                    setAssessmentForm({
                      ...assessmentForm,
                      course_id: e.target.value,
                      lesson_id: '',
                    })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  {courses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  ربط بمحاضرة محددة (اختياري)
                </label>
                <select
                  value={assessmentForm.lesson_id}
                  onChange={(e) =>
                    setAssessmentForm({ ...assessmentForm, lesson_id: e.target.value })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="">اختبار شامل على الكورس</option>
                  {allLessons
                    .filter((l) => l.course_id === assessmentForm.course_id)
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title}
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  النوع *
                </label>
                <select
                  value={assessmentForm.type}
                  onChange={(e) =>
                    setAssessmentForm({
                      ...assessmentForm,
                      type: e.target.value as AssessmentType,
                    })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="exam">امتحان إلكتروني</option>
                  <option value="homework">واجب منزلي</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  المدة الزمنية بالدقائق (اتركه فارغاً لبدون مؤقت)
                </label>
                <input
                  type="number"
                  min={1}
                  placeholder="مثال: 30"
                  value={assessmentForm.duration_minutes}
                  onChange={(e) =>
                    setAssessmentForm({ ...assessmentForm, duration_minutes: e.target.value })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان الامتحان / الواجب *
              </label>
              <input
                type="text"
                placeholder="مثال: امتحان شامل على الفصل الأول"
                value={assessmentForm.title}
                onChange={(e) => setAssessmentForm({ ...assessmentForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  عدد المحاولات المسموحة
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={assessmentForm.max_attempts}
                  onChange={(e) =>
                    setAssessmentForm({
                      ...assessmentForm,
                      max_attempts: Number(e.target.value),
                    })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>

              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={assessmentForm.show_correct_answers}
                  onChange={(e) =>
                    setAssessmentForm({
                      ...assessmentForm,
                      show_correct_answers: e.target.checked,
                    })
                  }
                  className="w-4 h-4 rounded accent-brand-primary"
                />
                <span className="text-xs font-bold">
                  السماح للطالب بمراجعة الإجابات الصحيحة بعد التسليم
                </span>
              </label>
            </div>

            {/* Anti-Cheat Shuffling & Exam Scheduling Window */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/50 p-4 space-y-3">
              <p className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-brand-primary" />
                <span>خيارات متقدمة (الخلط العشوائي وجدولة الموعد)</span>
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assessmentForm.shuffle_questions}
                    onChange={(e) =>
                      setAssessmentForm({
                        ...assessmentForm,
                        shuffle_questions: e.target.checked,
                      })
                    }
                    className="w-4 h-4 rounded accent-brand-primary"
                  />
                  <span className="text-xs font-bold">ترتيب عشوائي للأسئلة لكل طالب</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={assessmentForm.shuffle_options}
                    onChange={(e) =>
                      setAssessmentForm({
                        ...assessmentForm,
                        shuffle_options: e.target.checked,
                      })
                    }
                    className="w-4 h-4 rounded accent-brand-primary"
                  />
                  <span className="text-xs font-bold">ترتيب عشوائي لاختيارات (MCQ)</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    يفتح الامتحان من (اختياري)
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={assessmentForm.available_from}
                    onChange={(e) =>
                      setAssessmentForm({ ...assessmentForm, available_from: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-zinc-600 dark:text-zinc-400 mb-1">
                    يغلق الامتحان في (اختياري)
                  </label>
                  <input
                    type="datetime-local"
                    dir="ltr"
                    value={assessmentForm.available_until}
                    onChange={(e) =>
                      setAssessmentForm({ ...assessmentForm, available_until: e.target.value })
                    }
                    className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setAssessmentModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingAssessment}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
              >
                {savingAssessment && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ الاختبار</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Create/Edit Question Modal (with WebP Image Compression!) */}
      <Modal
        open={questionModalOpen && Boolean(questionForm)}
        onClose={() => setQuestionModalOpen(false)}
        title={
          questionForm?.id
            ? 'تعديل السؤال'
            : questionForm?.type === 'mcq'
            ? 'إضافة سؤال اختيار من متعدد (MCQ)'
            : questionForm?.type === 'true_false'
            ? 'إضافة سؤال صح أم خطأ (True / False)'
            : 'إضافة سؤال مقالي'
        }
        maxWidthClass="max-w-2xl"
      >
        {questionForm && profile && (
          <form onSubmit={handleSaveQuestion} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  نوع السؤال
                </label>
                <select
                  value={questionForm.type}
                  onChange={(e) => {
                    const nextType = e.target.value as QuestionType;
                    setQuestionForm({
                      ...questionForm,
                      type: nextType,
                      options:
                        nextType === 'mcq'
                          ? questionForm.options.length >= 2 && questionForm.type === 'mcq'
                            ? questionForm.options
                            : createDefaultOptions()
                          : nextType === 'true_false'
                          ? TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o }))
                          : [],
                      correct_option_id:
                        nextType === 'true_false'
                          ? 'true'
                          : nextType === 'mcq'
                          ? 'opt_a'
                          : '',
                    });
                  }}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="mcq">اختيار من متعدد (تصحيح تلقائي)</option>
                  <option value="true_false">صح أم خطأ (تصحيح تلقائي)</option>
                  <option value="essay">سؤال مقالي (تصحيح يدوي بالخطوات)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  درجة السؤال *
                </label>
                <input
                  type="number"
                  step="0.5"
                  min={0.5}
                  value={questionForm.points}
                  onChange={(e) =>
                    setQuestionForm({ ...questionForm, points: Number(e.target.value) })
                  }
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  required
                />
              </div>
            </div>

            {passages.length > 0 && (
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                  ربط السؤال بقطعة فهم (Reading Passage — اختياري)
                </label>
                <select
                  value={questionForm.passage_id}
                  onChange={(e) =>
                    setQuestionForm({ ...questionForm, passage_id: e.target.value })
                  }
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-xs sm:text-sm font-semibold"
                >
                  <option value="">سؤال مستقل (غير مرتبط بقطعة)</option>
                  {passages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                نص رأس السؤال *
              </label>
              <textarea
                rows={3}
                placeholder="اكتب السؤال بوضوح هنا..."
                value={questionForm.question_text}
                onChange={(e) =>
                  setQuestionForm({ ...questionForm, question_text: e.target.value })
                }
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                صورة أو رسمة توضيحية للسؤال (اختياري - تُضغط WebP)
              </label>
              <CompressedImageUploader
                tenantId={tenant.id}
                userId={profile.id}
                category="questions"
                compact
                value={questionForm.question_image_url}
                onChange={(url) =>
                  setQuestionForm({ ...questionForm, question_image_url: url })
                }
              />
            </div>

            {questionForm.type === 'mcq' ? (
              <div className="space-y-3 pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold">
                    الاختيارات (حدد الدائرة بجانب الإجابة الصحيحة) *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setQuestionForm({
                        ...questionForm,
                        options: [
                          ...questionForm.options,
                          {
                            id: `opt_${Date.now()}`,
                            text: '',
                            image_url: null,
                          },
                        ],
                      })
                    }
                    className="text-xs font-bold text-brand-primary hover:underline"
                  >
                    + إضافة اختيار
                  </button>
                </div>

                {questionForm.options.map((opt, idx) => (
                  <div
                    key={opt.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      questionForm.correct_option_id === opt.id
                        ? 'border-emerald-500/50 bg-emerald-500/[0.07]'
                        : 'border-zinc-200/80 dark:border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <input
                        type="radio"
                        name="correct_option"
                        checked={questionForm.correct_option_id === opt.id}
                        onChange={() =>
                          setQuestionForm({ ...questionForm, correct_option_id: opt.id })
                        }
                        className="w-4 h-4 accent-emerald-600 shrink-0"
                        title="تحديد كإجابة صحيحة"
                      />
                      <input
                        type="text"
                        placeholder={`نص الاختيار رقم ${idx + 1}`}
                        value={opt.text}
                        onChange={(e) => {
                          const nextOpts = [...questionForm.options];
                          nextOpts[idx] = { ...opt, text: e.target.value };
                          setQuestionForm({ ...questionForm, options: nextOpts });
                        }}
                        className="flex-1 h-10 rounded-lg border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                      />
                      {questionForm.options.length > 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextOpts = questionForm.options.filter((_, i) => i !== idx);
                            setQuestionForm({
                              ...questionForm,
                              options: nextOpts,
                              correct_option_id:
                                questionForm.correct_option_id === opt.id
                                  ? nextOpts[0].id
                                  : questionForm.correct_option_id,
                            });
                          }}
                          className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <CompressedImageUploader
                      tenantId={tenant.id}
                      userId={profile.id}
                      category="options"
                      compact
                      label="إرفاق صورة لهذا الاختيار (اختياري)"
                      value={opt.image_url}
                      onChange={(url) => {
                        const nextOpts = [...questionForm.options];
                        nextOpts[idx] = { ...opt, image_url: url };
                        setQuestionForm({ ...questionForm, options: nextOpts });
                      }}
                    />
                  </div>
                ))}
              </div>
            ) : questionForm.type === 'true_false' ? (
              <div className="space-y-2">
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  اختر الإجابة الصحيحة *
                </label>
                <div className="grid grid-cols-2 gap-3">
                  {TRUE_FALSE_DEFAULT_OPTIONS.map((opt) => {
                    const selected = questionForm.correct_option_id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          setQuestionForm({ ...questionForm, correct_option_id: opt.id })
                        }
                        className={`h-12 rounded-xl border-2 text-sm font-extrabold flex items-center justify-center gap-2 transition-all ${
                          selected
                            ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                            : 'border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300'
                        }`}
                      >
                        {selected && <CheckCircle2 className="w-4 h-4" />}
                        <span>{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  الإجابة النموذجية (تظهر للمعلم أثناء التصحيح وللطالب بعد المراجعة)
                </label>
                <textarea
                  rows={3}
                  placeholder="اكتب خطوات الحل النموذجية والقوانين المستخدمة..."
                  value={questionForm.model_answer_text}
                  onChange={(e) =>
                    setQuestionForm({ ...questionForm, model_answer_text: e.target.value })
                  }
                  className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5 flex items-center gap-1.5">
                <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                <span>تفسير الإجابة / القاعدة العلمية (اختياري — يظهر للطالب بعد التسليم)</span>
              </label>
              <textarea
                rows={2}
                placeholder="مثال: اخترنا goes لأن الفاعل مفرد غائب في المضارع البسيط..."
                value={questionForm.explanation_text}
                onChange={(e) =>
                  setQuestionForm({ ...questionForm, explanation_text: e.target.value })
                }
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setQuestionModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingQuestion}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
              >
                {savingQuestion && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ السؤال</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Reading Comprehension Passage Modal */}
      <Modal
        open={passageModalOpen && Boolean(passageForm)}
        onClose={() => setPassageModalOpen(false)}
        title={passageForm?.id ? 'تعديل قطعة الفهم' : 'إضافة قطعة فهم (Reading Comprehension)'}
        maxWidthClass="max-w-2xl"
      >
        {passageForm && profile && (
          <form onSubmit={handleSavePassage} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عنوان القطعة *
              </label>
              <input
                type="text"
                placeholder="مثال: Reading Passage 1 — Artificial Intelligence"
                value={passageForm.title}
                onChange={(e) => setPassageForm({ ...passageForm, title: e.target.value })}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3.5 text-sm font-semibold"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                نص القطعة * (يدعم الإنجليزية والعربية — يُعرض بجانب الأسئلة في شاشة مقسّمة)
              </label>
              <textarea
                rows={7}
                dir="auto"
                placeholder="Read the following passage carefully and answer the questions below..."
                value={passageForm.passage_text}
                onChange={(e) => setPassageForm({ ...passageForm, passage_text: e.target.value })}
                className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3.5 text-sm leading-relaxed"
                required
              />
            </div>

            <CompressedImageUploader
              category="questions"
              compact
              label="إرفاق صورة توضيحية للقطعة (اختياري)"
              value={passageForm.passage_image_url}
              onChange={(url) => setPassageForm({ ...passageForm, passage_image_url: url })}
            />

            <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setPassageModalOpen(false)}
                className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={savingPassage}
                className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
              >
                {savingPassage && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>حفظ القطعة</span>
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Bulk Quick Question Import Modal */}
      <Modal
        open={bulkImportOpen && Boolean(activeAssessment)}
        onClose={() => setBulkImportOpen(false)}
        title="استيراد سريع لعدة أسئلة دفعة واحدة"
        subtitle="الصق الأسئلة من Word أو WhatsApp مع وضع نجمة (*) بجانب الإجابة الصحيحة، وفصل كل سؤال بسطر فارغ"
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          {passages.length > 0 && (
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                ربط جميع الأسئلة المستوردة بقطعة فهم (اختياري)
              </label>
              <select
                value={bulkImportPassageId}
                onChange={(e) => setBulkImportPassageId(e.target.value)}
                className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 px-3 text-xs sm:text-sm font-semibold"
              >
                <option value="">بدون ربط بقطعة</option>
                {passages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </div>
          )}

          <textarea
            rows={9}
            dir="auto"
            placeholder={`1. She _____ to school every day.\na) go\n*b) goes\nc) going\nd) gone\nExplanation: Present simple third person singular.\n\n2. Water boils at 100 degrees Celsius.\nAnswer: True`}
            value={bulkImportText}
            onChange={(e) => setBulkImportText(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 p-3.5 text-xs sm:text-sm font-mono leading-relaxed"
          />

          {bulkPreview.warnings.length > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3 space-y-1 text-xs text-amber-800 dark:text-amber-200">
              {bulkPreview.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          )}

          {bulkPreview.parsed.length > 0 && (
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.05] p-3.5 space-y-2 max-h-48 overflow-y-auto">
              <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                معاينة جاهزة للاستيراد: {bulkPreview.parsed.length} سؤال
              </p>
              {bulkPreview.parsed.map((item, idx) => (
                <div
                  key={idx}
                  className="text-xs bg-white dark:bg-zinc-900/80 rounded-lg px-3 py-2 border border-zinc-200/70 dark:border-white/10"
                >
                  <p className="font-bold text-zinc-900 dark:text-zinc-50">
                    {idx + 1}. {item.question_text}{' '}
                    <span className="text-[10px] text-brand-primary">
                      ({item.type === 'true_false' ? 'صح/خطأ' : 'MCQ'} • {item.points} درجة)
                    </span>
                  </p>
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                    الإجابة الصحيحة:{' '}
                    {item.options.find((o) => o.id === item.correct_option_id)?.text}
                  </p>
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setBulkImportOpen(false)}
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={importingBulk || bulkPreview.parsed.length === 0}
              onClick={() => void handleBulkImportSubmit()}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-50"
            >
              {importingBulk && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>استيراد ({bulkPreview.parsed.length}) سؤال الآن</span>
            </button>
          </div>
        </div>
      </Modal>

      <ImageLightbox
        imageUrl={zoomImage}
        alt="تكبير الصورة"
        onClose={() => setZoomImage(null)}
      />

      <SubmissionReviewModal
        submissionId={reviewSubmissionId}
        onClose={() => setReviewSubmissionId(null)}
      />
    </div>
  );
};

