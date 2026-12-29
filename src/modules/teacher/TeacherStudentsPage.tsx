import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  Ban,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  Eye,
  KeyRound,
  Loader2,
  MessageCircle,
  Plus,
  RotateCcw,
  Search,
  Settings2,
  ShieldAlert,
  Smartphone,
  Trash2,
  Users,
  Video,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type {
  AssessmentSubmission,
  Course,
  EducationType,
  Enrollment,
  GradeLevel,
  Profile,
  StudentWatchAnalyticsItem,
  StudyMode,
  UserDevice,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatArabicDate,
  getEducationTypeLabel,
  getGradeLabel,
  getStudyModeLabel,
  getTenantGradeOptions,
  getTrackLabel,
  gradeSupportsTracks,
  normalizeEgyptianPhone,
  STUDY_MODE_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { Modal } from '@/core/components/Modal';
import { TableSkeletonRows } from '@/core/components/Skeleton';
import { useToast } from '@/core/components/ToastProvider';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';
import { formatVideoTime } from '@/modules/courses/components/SmartVideoPlayer';

interface StudentSubmissionItem extends AssessmentSubmission {
  assessments: {
    id: string;
    title: string;
    type: 'exam' | 'homework';
    courses: { id: string; title: string } | null;
  } | null;
}

function formatWhatsAppEgyptUrl(rawPhone: string, prefilledText?: string): string {
  const digits = normalizeEgyptianPhone(rawPhone).replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  const base = `https://wa.me/${intl}`;
  if (!prefilledText) return base;
  return `${base}?text=${encodeURIComponent(prefilledText)}`;
}

export const TeacherStudentsPage: React.FC = () => {
  const { tenant } = useTenant();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterGrade, setFilterGrade] = useState<GradeLevel | 'all'>('all');
  const [filterEduType, setFilterEduType] = useState<EducationType | 'all'>('all');
  const [filterTrack, setFilterTrack] = useState<string>('all');
  const [filterStudyMode, setFilterStudyMode] = useState<StudyMode | 'all'>('all');

  const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);
  const [grantCourseId, setGrantCourseId] = useState<string>('');
  const [overrideInput, setOverrideInput] = useState<string>('');
  const [attemptsOverrideInput, setAttemptsOverrideInput] = useState<string>('');
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Teacher Student Password Reset Modal State
  const [resetTargetStudent, setResetTargetStudent] = useState<Profile | null>(null);
  const [customTempPassword, setCustomTempPassword] = useState('');
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [resetResult, setResetResult] = useState<{
    temporaryPassword: string;
    studentName: string;
    studentPhone: string;
  } | null>(null);
  const [copiedResetField, setCopiedResetField] = useState<'password' | 'message' | null>(null);

  const { data: students = [], isLoading } = useQuery<Profile[]>({
    queryKey: ['teacher-students', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('tenant_id', tenant.id)
        .eq('role', 'student')
        .order('created_at', { ascending: false });
      if (error || !data) return [];
      return data as Profile[];
    },
  });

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

  const { data: deviceCountsByUser = {} } = useQuery<Record<string, number>>({
    queryKey: ['teacher-student-device-counts', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_devices')
        .select('user_id')
        .eq('tenant_id', tenant.id);
      if (error || !data) return {};
      const counts: Record<string, number> = {};
      (data as Array<{ user_id: string }>).forEach((row) => {
        counts[row.user_id] = (counts[row.user_id] || 0) + 1;
      });
      return counts;
    },
  });

  const filterTrackOptions = useMemo(() => {
    const allTracks = tenant.settings.academic_tracks || [];
    if (filterGrade === '1sec') return [];
    if (filterGrade === 'all') return allTracks;
    return allTracks.filter((t) => Array.isArray(t.grades) && t.grades.includes(filterGrade));
  }, [tenant.settings.academic_tracks, filterGrade]);

  const filteredStudents = useMemo(() => {
    const rawQ = searchQuery.trim().toLowerCase();
    const normalizedDigitsQ = normalizeEgyptianPhone(searchQuery).toLowerCase();

    return students.filter((st) => {
      if (filterGrade !== 'all' && st.grade_level !== filterGrade) return false;
      if (filterEduType !== 'all' && st.education_type !== filterEduType) return false;
      if (filterTrack !== 'all' && st.academic_track !== filterTrack) return false;
      if (filterStudyMode !== 'all' && st.study_mode !== filterStudyMode) return false;
      if (rawQ) {
        const matchName = st.full_name.toLowerCase().includes(rawQ);
        const matchPhone =
          st.phone.includes(rawQ) || (normalizedDigitsQ && st.phone.includes(normalizedDigitsQ));
        const matchParent =
          (st.parent_phone || '').includes(rawQ) ||
          (normalizedDigitsQ && (st.parent_phone || '').includes(normalizedDigitsQ));
        if (!matchName && !matchPhone && !matchParent) return false;
      }
      return true;
    });
  }, [students, searchQuery, filterGrade, filterEduType, filterTrack, filterStudyMode]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    filterGrade !== 'all' ||
    filterEduType !== 'all' ||
    filterTrack !== 'all' ||
    filterStudyMode !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setFilterGrade('all');
    setFilterEduType('all');
    setFilterTrack('all');
    setFilterStudyMode('all');
  };

  const activeStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const { data: studentDevices = [], isLoading: devicesLoading } = useQuery<UserDevice[]>({
    queryKey: ['teacher-student-devices', activeStudent?.id],
    enabled: Boolean(activeStudent?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('user_devices')
        .select('*')
        .eq('user_id', activeStudent!.id)
        .eq('tenant_id', tenant.id)
        .order('last_active_at', { ascending: false });
      if (error || !data) return [];
      return data as UserDevice[];
    },
  });

  const { data: studentEnrollments = [], isLoading: enrollmentsLoading } = useQuery<Enrollment[]>({
    queryKey: ['teacher-student-enrollments', activeStudent?.id],
    enabled: Boolean(activeStudent?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('enrollments')
        .select('*')
        .eq('user_id', activeStudent!.id)
        .eq('tenant_id', tenant.id)
        .order('enrolled_at', { ascending: false });
      if (error || !data) return [];
      return data as Enrollment[];
    },
  });

  const { data: studentSubmissions = [], isLoading: submissionsLoading } = useQuery<
    StudentSubmissionItem[]
  >({
    queryKey: ['teacher-student-submissions', activeStudent?.id],
    enabled: Boolean(activeStudent?.id),
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('assessment_submissions')
        .select(
          `
          *,
          assessments (
            id,
            title,
            type,
            courses ( id, title )
          )
        `
        )
        .eq('user_id', activeStudent!.id)
        .eq('tenant_id', tenant.id)
        .order('started_at', { ascending: false });
      if (error || !data) return [];
      return data as unknown as StudentSubmissionItem[];
    },
  });

  const { data: studentWatchAnalytics = [], isLoading: watchAnalyticsLoading } = useQuery<
    StudentWatchAnalyticsItem[]
  >({
    queryKey: ['teacher-student-watch-analytics', activeStudent?.id],
    enabled: Boolean(activeStudent?.id),
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_student_watch_analytics', {
        p_student_id: activeStudent!.id,
      });
      if (error || !data) return [];
      return data as StudentWatchAnalyticsItem[];
    },
  });

  const handleGrantExtraViews = async (
    lessonId: string,
    deltaViews: number,
    resetViews = false
  ) => {
    if (!activeStudent) return;
    setBusyAction(true);
    try {
      const { data, error } = await supabase.rpc('grant_extra_lesson_views', {
        p_user_id: activeStudent.id,
        p_lesson_id: lessonId,
        p_delta_views: deltaViews,
        p_reset_views: resetViews,
      });
      if (error || !data) {
        toast.error('تعذر تعديل رصيد المشاهدات — تأكد من تحديث قاعدة البيانات عبر supabase/schema.sql');
        return;
      }
      const resp = data as { success: boolean; message?: string };
      if (!resp.success) {
        toast.error(resp.message || 'تعذر تعديل رصيد المشاهدات');
        return;
      }
      toast.success(resp.message || 'تم تحديث رصيد المشاهدات بنجاح');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['teacher-student-watch-analytics', activeStudent.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
      ]);
    } finally {
      setBusyAction(false);
    }
  };

  const openResetPasswordModal = (student: Profile) => {
    setResetTargetStudent(student);
    setCustomTempPassword('');
    setResetResult(null);
    setCopiedResetField(null);
  };

  const closeResetPasswordModal = () => {
    if (resetSubmitting) return;
    setResetTargetStudent(null);
    setCustomTempPassword('');
    setResetResult(null);
    setCopiedResetField(null);
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTargetStudent) return;

    const trimmedCustom = customTempPassword.trim();
    if (trimmedCustom && (trimmedCustom.length < 6 || trimmedCustom.length > 64)) {
      toast.error('كلمة المرور المؤقتة يجب أن تكون بين 6 و 64 حرفاً أو رقماً');
      return;
    }

    setResetSubmitting(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.access_token) {
        toast.error('انتهت جلسة تسجيل الدخول، يرجى تحديث الصفحة وإعادة الدخول');
        return;
      }

      const response = await fetch('/api/auth/reset-student-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          studentId: resetTargetStudent.id,
          ...(trimmedCustom ? { temporaryPassword: trimmedCustom } : {}),
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
        temporaryPassword?: string;
        studentName?: string;
        studentPhone?: string;
      };

      if (!response.ok || !payload.success || !payload.temporaryPassword) {
        toast.error(
          payload.error ||
            'تعذر إعادة تعيين كلمة المرور حالياً (تأكد من ضبط SUPABASE_SERVICE_ROLE_KEY في Cloudflare)'
        );
        return;
      }

      setResetResult({
        temporaryPassword: payload.temporaryPassword,
        studentName: payload.studentName || resetTargetStudent.full_name,
        studentPhone: payload.studentPhone || resetTargetStudent.phone,
      });
      toast.success('تم تعيين كلمة مرور مؤقتة للطالب بنجاح');
      await queryClient.invalidateQueries({ queryKey: ['teacher-students', tenant.id] });
    } catch {
      toast.error('تعذر الاتصال بخدمة إعادة تعيين كلمة المرور، يرجى المحاولة مرة أخرى');
    } finally {
      setResetSubmitting(false);
    }
  };

  const buildResetWhatsAppMessage = (info: {
    temporaryPassword: string;
    studentName: string;
    studentPhone: string;
  }): string => {
    const platformUrl =
      tenant.custom_domain?.trim()
        ? `https://${tenant.custom_domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`
        : typeof window !== 'undefined'
        ? window.location.origin
        : `https://${tenant.slug}.pages.dev`;

    return [
      `أهلاً بك يا ${info.studentName} 👋`,
      `تم إعادة تعيين كلمة المرور الخاصة بك على ${tenant.brand_name}.`,
      '',
      `📱 رقم الهاتف: ${info.studentPhone}`,
      `🔑 كلمة المرور المؤقتة: ${info.temporaryPassword}`,
      `🌐 رابط المنصة: ${platformUrl}/login`,
      '',
      'ملاحظة: بمجرد تسجيل الدخول بكلمة المرور المؤقتة، ستطلب منك المنصة اختيار كلمة مرور جديدة خاصة بك.',
    ].join('\n');
  };

  const handleCopyResetText = async (field: 'password' | 'message', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedResetField(field);
      toast.success(
        field === 'password' ? 'تم نسخ كلمة المرور المؤقتة' : 'تم نسخ الرسالة الكاملة بنجاح'
      );
      window.setTimeout(() => setCopiedResetField(null), 1800);
    } catch {
      toast.error('تعذر النسخ إلى الحافظة');
    }
  };

  const openStudentDetails = (student: Profile) => {
    setSelectedStudentId(student.id);
    setOverrideInput(
      student.max_devices_override !== null && student.max_devices_override !== undefined
        ? String(student.max_devices_override)
        : ''
    );
    setAttemptsOverrideInput(
      student.max_attempts_override !== null && student.max_attempts_override !== undefined
        ? String(student.max_attempts_override)
        : ''
    );
    setGrantCourseId('');
  };

  const handleDeleteDevice = async (device: UserDevice) => {
    if (
      !window.confirm(
        `هل تريد حذف الجهاز "${device.device_label}" فقط من حساب الطالب؟ (ستظل الأجهزة الأخرى المسجلة كما هي)`
      )
    ) {
      return;
    }

    setBusyAction(true);
    try {
      // Strictly delete ONLY this single device row by its primary key id
      const { error } = await supabase
        .from('user_devices')
        .delete()
        .eq('id', device.id)
        .eq('user_id', device.user_id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;
      toast.success(`تم حذف الجهاز (${device.device_label}) من حساب الطالب بنجاح`);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['teacher-student-devices', activeStudent?.id],
        }),
        queryClient.invalidateQueries({
          queryKey: ['teacher-student-device-counts', tenant.id],
        }),
      ]);
    } catch {
      toast.error('تعذر حذف الجهاز');
    } finally {
      setBusyAction(false);
    }
  };

  const saveDeviceOverrideValue = async (overrideValue: number | null) => {
    if (!activeStudent) return;
    setBusyAction(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ max_devices_override: overrideValue })
        .eq('id', activeStudent.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;

      setOverrideInput(overrideValue !== null ? String(overrideValue) : '');
      toast.success(
        overrideValue !== null
          ? `تم تخصيص حد الأجهزة لهذا الطالب إلى (${overrideValue} جهاز)`
          : `تم إرجاع حد الأجهزة للافتراضي (${tenant.settings.default_max_devices} جهاز)`
      );
      await queryClient.invalidateQueries({ queryKey: ['teacher-students'] });
    } catch {
      toast.error('تعذر تحديث حد الأجهزة');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveDeviceOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) return;

    const trimmed = overrideInput.trim();
    if (trimmed === '') {
      await saveDeviceOverrideValue(null);
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
      toast.error('يرجى إدخال رقم صحيح بين 1 و 10، أو اتركه فارغاً لاستخدام الافتراضي');
      return;
    }

    await saveDeviceOverrideValue(parsed);
  };

  const saveAttemptsOverrideValue = async (overrideValue: number | null) => {
    if (!activeStudent) return;
    setBusyAction(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({ max_attempts_override: overrideValue })
        .eq('id', activeStudent.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;

      setAttemptsOverrideInput(overrideValue !== null ? String(overrideValue) : '');
      toast.success(
        overrideValue !== null
          ? `تم تخصيص الحد الأقصى لمحاولات الامتحان لهذا الطالب إلى (${overrideValue} محاولة)`
          : 'تم إرجاع محاولات الامتحان لهذا الطالب إلى الافتراضي (محاولة واحدة / حسب الامتحان)'
      );
      await queryClient.invalidateQueries({ queryKey: ['teacher-students'] });
    } catch {
      toast.error('تعذر تحديث حد محاولات الامتحان — تأكد من تحديث قاعدة البيانات عبر supabase/schema.sql');
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveAttemptsOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeStudent) return;

    const trimmed = attemptsOverrideInput.trim();
    if (trimmed === '') {
      await saveAttemptsOverrideValue(null);
      return;
    }

    const parsed = Number(trimmed);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 20) {
      toast.error('يرجى إدخال رقم صحيح بين 1 و 20، أو اتركه فارغاً للافتراضي (1)');
      return;
    }

    await saveAttemptsOverrideValue(parsed);
  };

  const handleGrantCourse = async () => {
    if (!activeStudent || !grantCourseId) {
      toast.error('يرجى اختيار الكورس أولاً');
      return;
    }

    setBusyAction(true);
    try {
      const { error } = await supabase.from('enrollments').insert({
        tenant_id: tenant.id,
        user_id: activeStudent.id,
        course_id: grantCourseId,
      });
      if (error) {
        if (error.message.toLowerCase().includes('unique')) {
          toast.info('الطالب مشترك بالفعل في هذا الكورس');
          return;
        }
        throw error;
      }

      setGrantCourseId('');
      toast.success('تم منح صلاحية الوصول للكورس بنجاح');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['teacher-student-enrollments', activeStudent.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['student-enrollments'] }),
        queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
        queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats'] }),
      ]);
    } catch {
      toast.error('تعذر منح صلاحية الكورس');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeEnrollment = async (enrollment: Enrollment) => {
    if (!window.confirm('هل أنت متأكد من إلغاء اشتراك الطالب في هذا الكورس؟')) return;
    setBusyAction(true);
    try {
      const { error } = await supabase
        .from('enrollments')
        .delete()
        .eq('id', enrollment.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;

      toast.success('تم إلغاء اشتراك الطالب في الكورس');
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['teacher-student-enrollments', activeStudent?.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['student-enrollments'] }),
        queryClient.invalidateQueries({ queryKey: ['course-curriculum'] }),
        queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats'] }),
      ]);
    } catch {
      toast.error('تعذر إلغاء الاشتراك');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleBan = async (student: Profile) => {
    const nextBanned = !student.is_banned;
    const msg = nextBanned
      ? `هل تريد حظر الطالب "${student.full_name}" وإنهاء جلسته الحالية فوراً؟`
      : `هل تريد رفع الحظر عن حساب الطالب "${student.full_name}"؟`;
    if (!window.confirm(msg)) return;

    setBusyAction(true);
    try {
      const { error } = await supabase
        .from('profiles')
        .update({
          is_banned: nextBanned,
          ...(nextBanned ? { active_session_id: null } : {}),
        })
        .eq('id', student.id)
        .eq('tenant_id', tenant.id);
      if (error) throw error;

      toast.success(nextBanned ? 'تم إيقاف وحظر حساب الطالب' : 'تم إعادة تفعيل حساب الطالب');
      await queryClient.invalidateQueries({ queryKey: ['teacher-students'] });
    } catch {
      toast.error('تعذر تغيير حالة الحساب');
    } finally {
      setBusyAction(false);
    }
  };

  const enrolledCourseIds = useMemo(
    () => new Set(studentEnrollments.map((e) => e.course_id)),
    [studentEnrollments]
  );

  const unEnrolledCourses = useMemo(
    () => courses.filter((c) => !enrolledCourseIds.has(c.id)),
    [courses, enrolledCourseIds]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
            إدارة الطلاب والأجهزة المسجلة
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            ابحث عن الطلاب، راجع أرقام أولياء الأمور، تحكم في الأجهزة المسموحة، وامنح أو اسحب الكورسات
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
          <span className="px-3 py-1.5 rounded-full surface-card">
            المعروض: {filteredStudents.length} من {students.length} طالب
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-brand-primary/[0.08] text-brand-primary ring-1 ring-inset ring-brand-primary/20 hover:bg-brand-primary/15 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>مسح الفلاتر</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="surface-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 rounded-2xl p-4">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="بحث بالاسم، موبايل الطالب، أو ولي الأمر..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-10 pl-4 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
          />
        </div>

        <select
          value={filterGrade}
          onChange={(e) => {
            const next = e.target.value as GradeLevel | 'all';
            setFilterGrade(next);
            if (next !== 'all' && !gradeSupportsTracks(next)) setFilterTrack('all');
          }}
          className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
        >
          <option value="all">كل الصفوف</option>
          {getTenantGradeOptions(tenant.settings.grade_levels).map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
        </select>

        <select
          value={filterEduType}
          onChange={(e) => setFilterEduType(e.target.value as EducationType | 'all')}
          className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
        >
          <option value="all">عربي ولغات</option>
          {EDUCATION_TYPE_OPTIONS.map((edu) => (
            <option key={edu.value} value={edu.value}>
              {edu.label}
            </option>
          ))}
        </select>

        <select
          value={filterTrack}
          onChange={(e) => setFilterTrack(e.target.value)}
          disabled={filterGrade === '1sec'}
          className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary disabled:opacity-50"
        >
          <option value="all">{filterGrade === '1sec' ? 'عام (1ث)' : 'جميع الشُعب'}</option>
          {filterTrackOptions.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>

        <select
          value={filterStudyMode}
          onChange={(e) => setFilterStudyMode(e.target.value as StudyMode | 'all')}
          className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
        >
          <option value="all">أونلاين وسنتر</option>
          {STUDY_MODE_OPTIONS.map((mode) => (
            <option key={mode.value} value={mode.value}>
              {mode.label}
            </option>
          ))}
        </select>
      </div>

      {/* Students Table */}
      {isLoading ? (
        <TableSkeletonRows rows={6} columns={7} />
      ) : filteredStudents.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-3">
          <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
            <Users className="w-7 h-7" />
          </div>
          <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
            لا يوجد طلاب مطابقون لمعايير البحث
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-bold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مسح جميع الفلاتر</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Mobile & Tablet Card List */}
          <div className="lg:hidden space-y-3">
            {filteredStudents.map((st) => (
              <div key={st.id} className="surface-card rounded-2xl p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50 truncate">
                      {st.full_name}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      سُجل: {formatArabicDate(st.created_at)}
                    </p>
                  </div>
                  {st.is_banned ? (
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20 text-[11px] font-extrabold">
                      محظور
                    </span>
                  ) : (
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-extrabold">
                      نشط
                    </span>
                  )}
                </div>

                {/* Academic & Phone Pills */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary font-extrabold">
                    {getGradeLabel(st.grade_level, true)}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 font-bold">
                    {getEducationTypeLabel(st.education_type)}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 font-bold">
                    {getStudyModeLabel(st.study_mode)}
                  </span>
                  {st.academic_track && (
                    <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 font-semibold">
                      {getTrackLabel(st.academic_track, tenant.settings.academic_tracks)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.06] text-xs">
                  <div className="font-mono tabular-nums">
                    <span className="block text-[10px] font-sans text-zinc-400">موبايل الطالب</span>
                    <span className="font-bold text-zinc-800 dark:text-zinc-200">{st.phone}</span>
                  </div>
                  <div className="font-mono tabular-nums">
                    <span className="block text-[10px] font-sans text-zinc-400">ولي الأمر</span>
                    <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                      {st.parent_phone || '—'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
                  <div className="text-xs font-extrabold tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-zinc-800 dark:text-zinc-200">
                      <Smartphone className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                      <span>
                        {deviceCountsByUser[st.id] || 0} /{' '}
                        {st.max_devices_override ?? tenant.settings.default_max_devices} جهاز
                      </span>
                    </span>
                    {st.max_attempts_override !== null && st.max_attempts_override !== undefined && (
                      <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                        محاولات: {st.max_attempts_override}
                      </p>
                    )}
                  </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openResetPasswordModal(st)}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-white transition-colors shrink-0"
                    title="إعادة تعيين كلمة المرور"
                    aria-label="إعادة تعيين كلمة المرور"
                  >
                    <KeyRound className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openStudentDetails(st)}
                    className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary/[0.1] hover:bg-brand-primary text-brand-primary hover:text-white ring-1 ring-inset ring-brand-primary/25 text-xs font-extrabold transition-colors"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>الأجهزة والامتحانات</span>
                  </button>
                </div>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Table */}
          <div className="hidden lg:block surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-zinc-50/80 dark:bg-zinc-900/70 text-xs font-extrabold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200/80 dark:border-white/[0.08]">
                  <tr>
                    <th className="px-5 py-4">اسم الطالب</th>
                    <th className="px-5 py-4">هاتف الطالب / ولي الأمر</th>
                    <th className="px-5 py-4">الصف والشعبة</th>
                    <th className="px-5 py-4">الحضور</th>
                    <th className="px-5 py-4">حد الأجهزة</th>
                    <th className="px-5 py-4">الحالة</th>
                    <th className="px-5 py-4">الإدارة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                  {filteredStudents.map((st) => (
                    <tr
                      key={st.id}
                      className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="px-5 py-4">
                        <p className="font-extrabold text-zinc-900 dark:text-zinc-50">
                          {st.full_name}
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          سُجل: {formatArabicDate(st.created_at)}
                        </p>
                      </td>

                      <td className="px-5 py-4 text-xs font-mono tabular-nums">
                        <p className="font-bold text-zinc-800 dark:text-zinc-200">{st.phone}</p>
                        {st.parent_phone && (
                          <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                            ولي الأمر: {st.parent_phone}
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4 text-xs">
                        <span className="font-extrabold text-brand-primary">
                          {getGradeLabel(st.grade_level, true)}
                        </span>{' '}
                        • <span className="text-zinc-600 dark:text-zinc-300">{getEducationTypeLabel(st.education_type)}</span>
                        {st.academic_track && (
                          <p className="text-zinc-500 dark:text-zinc-400 mt-0.5">
                            {getTrackLabel(st.academic_track, tenant.settings.academic_tracks)}
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4 text-xs font-bold text-zinc-700 dark:text-zinc-300">
                        {getStudyModeLabel(st.study_mode)}
                      </td>

                      <td className="px-5 py-4 text-xs font-extrabold tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Smartphone className="w-3.5 h-3.5 text-brand-primary shrink-0" />
                          <span>
                            {deviceCountsByUser[st.id] || 0} /{' '}
                            {st.max_devices_override ?? tenant.settings.default_max_devices} جهاز
                          </span>
                        </span>
                        {st.max_devices_override !== null && (
                          <span className="mr-1 text-[10px] text-amber-600 dark:text-amber-400">
                            (مخصص)
                          </span>
                        )}
                        {st.max_attempts_override !== null && st.max_attempts_override !== undefined && (
                          <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                            محاولات الامتحان: {st.max_attempts_override} محاولة
                          </p>
                        )}
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {st.is_banned ? (
                            <span className="px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-400 ring-1 ring-inset ring-rose-500/20 text-xs font-extrabold">
                              محظور
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-extrabold">
                              نشط
                            </span>
                          )}
                          {st.must_change_password && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25 text-[10px] font-extrabold">
                              كلمة مرور مؤقتة
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openStudentDetails(st)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand-primary/[0.08] hover:bg-brand-primary text-brand-primary hover:text-white ring-1 ring-inset ring-brand-primary/20 text-xs font-extrabold transition-colors"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                            <span>الأجهزة والامتحانات</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openResetPasswordModal(st)}
                            className="p-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500 hover:text-white transition-colors"
                            title="إعادة تعيين كلمة مرور الطالب"
                            aria-label="إعادة تعيين كلمة مرور الطالب"
                          >
                            <KeyRound className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Student Full Details, Devices & Enrollments Drawer/Modal */}
      <Modal
        open={Boolean(activeStudent)}
        onClose={() => setSelectedStudentId(null)}
        title={activeStudent ? `ملف الطالب: ${activeStudent.full_name}` : 'تفاصيل الطالب'}
        subtitle={
          activeStudent
            ? `موبايل الطالب: ${activeStudent.phone} | ولي الأمر: ${
                activeStudent.parent_phone || 'غير مسجل'
              }`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {activeStudent && (
          <div className="space-y-6">
            {/* Quick Parent WhatsApp & Ban Actions Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={formatWhatsAppEgyptUrl(activeStudent.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>واتساب الطالب</span>
                </a>
                {activeStudent.parent_phone && (
                  <a
                    href={formatWhatsAppEgyptUrl(activeStudent.parent_phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/10 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>واتساب ولي الأمر</span>
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => openResetPasswordModal(activeStudent)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-amber-500/15 hover:bg-amber-500 text-amber-800 dark:text-amber-200 hover:text-white border border-amber-500/30 text-xs font-extrabold transition-colors disabled:opacity-60"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>إعادة تعيين كلمة المرور</span>
                </button>

                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleToggleBan(activeStudent)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-extrabold transition-colors disabled:opacity-60 ${
                    activeStudent.is_banned
                      ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                      : 'bg-rose-600 text-white hover:bg-rose-500'
                  }`}
                >
                  {activeStudent.is_banned ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>إلغاء الحظر وتفعيل الحساب</span>
                    </>
                  ) : (
                    <>
                      <Ban className="w-4 h-4" />
                      <span>حظر الطالب وإنهاء جلسته</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Section 1: Registered Devices & Max Devices Override */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-extrabold flex items-center gap-2 text-zinc-900 dark:text-zinc-50 tabular-nums">
                  <Smartphone className="w-4 h-4 text-brand-primary" />
                  <span>
                    الأجهزة المسجلة ({studentDevices.length} /{' '}
                    {activeStudent.max_devices_override ?? tenant.settings.default_max_devices})
                  </span>
                </h4>

                <form
                  onSubmit={handleSaveDeviceOverride}
                  className="flex flex-wrap items-center gap-2"
                >
                  <label className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                    حد مخصص (الافتراضي {tenant.settings.default_max_devices}):
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    placeholder={String(tenant.settings.default_max_devices)}
                    value={overrideInput}
                    onChange={(e) => setOverrideInput(e.target.value)}
                    className="w-16 h-9 rounded-lg border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-2.5 text-xs font-extrabold tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-3.5 h-9 rounded-lg bg-brand-primary text-white text-xs font-bold hover:opacity-95 disabled:opacity-60"
                  >
                    حفظ
                  </button>
                  {activeStudent.max_devices_override !== null && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void saveDeviceOverrideValue(null)}
                      className="px-3 h-9 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 text-xs font-bold hover:border-brand-primary"
                    >
                      إرجاع للافتراضي
                    </button>
                  )}
                </form>
              </div>

              {devicesLoading ? (
                <p className="text-xs text-zinc-400">جاري تحميل الأجهزة...</p>
              ) : studentDevices.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                  لا توجد أجهزة مرتبطة بهذا الحساب حالياً (سيرتبط أول جهاز تلقائياً عند دخول الطالب).
                </p>
              ) : (
                <div className="space-y-2">
                  {studentDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="rounded-xl bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/[0.08] px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                          <span>{dev.device_label}</span>
                          <span
                            dir="ltr"
                            className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300"
                          >
                            #{dev.device_id.slice(-4)}
                          </span>
                        </p>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                          آخر نشاط: {formatArabicDate(dev.last_active_at, true)} • أول تسجيل:{' '}
                          {formatArabicDate(dev.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDeleteDevice(dev)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold shrink-0 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف هذا الجهاز</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 2: Per-Student Exam Attempts Limit Override */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm font-extrabold flex items-center gap-2 text-zinc-900 dark:text-zinc-50">
                    <ClipboardCheck className="w-4 h-4 text-brand-primary" />
                    <span>
                      الحد الأقصى لمحاولات الامتحان لهذا الطالب (
                      {activeStudent.max_attempts_override !== null &&
                      activeStudent.max_attempts_override !== undefined
                        ? `${activeStudent.max_attempts_override} محاولة مخصصة`
                        : `الافتراضي: ${tenant.settings.default_max_exam_attempts || 1} محاولة`}
                      )
                    </span>
                  </h4>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                    الوضع الافتراضي هو محاولة واحدة لكل امتحان (أو حسب إعداد الامتحان). عند تخصيص رقم هنا يُطبّق على هذا الطالب فقط وتُحفظ كل محاولاته في قاعدة البيانات.
                  </p>
                </div>

                <form
                  onSubmit={handleSaveAttemptsOverride}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="number"
                    min={1}
                    max={20}
                    placeholder={String(tenant.settings.default_max_exam_attempts || 1)}
                    value={attemptsOverrideInput}
                    onChange={(e) => setAttemptsOverrideInput(e.target.value)}
                    className="w-16 h-9 rounded-lg border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-2.5 text-xs font-extrabold tabular-nums text-center focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-3.5 h-9 rounded-lg bg-brand-primary text-white text-xs font-bold hover:opacity-95 disabled:opacity-60"
                  >
                    حفظ
                  </button>
                  {activeStudent.max_attempts_override !== null &&
                    activeStudent.max_attempts_override !== undefined && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void saveAttemptsOverrideValue(null)}
                        className="px-3 h-9 rounded-lg border border-zinc-200 dark:border-white/10 text-zinc-600 dark:text-zinc-300 text-xs font-bold hover:border-brand-primary"
                      >
                        إرجاع للافتراضي
                      </button>
                    )}
                </form>
              </div>
            </div>

            {/* Section 3: Enrolled Courses & Manual Grant/Revoke */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
              <h4 className="text-sm font-extrabold flex items-center gap-2 text-zinc-900 dark:text-zinc-50 tabular-nums">
                <BookOpen className="w-4 h-4 text-brand-primary" />
                <span>اشتراكات الكورسات ({studentEnrollments.length})</span>
              </h4>

              {/* Manual Grant Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  value={grantCourseId}
                  onChange={(e) => setGrantCourseId(e.target.value)}
                  className="flex-1 h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                >
                  <option value="">— اختر كورساً لمنحه للطالب يدوياً —</option>
                  {unEnrolledCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      [{getGradeLabel(c.grade_level, true)}] {c.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!grantCourseId || busyAction}
                  onClick={() => void handleGrantCourse()}
                  className="inline-flex items-center justify-center gap-1.5 px-4 h-10 rounded-xl bg-brand-primary text-white text-xs font-extrabold disabled:opacity-50"
                >
                  {busyAction ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>منح صلاحية الكورس</span>
                </button>
              </div>

              {enrollmentsLoading ? (
                <p className="text-xs text-zinc-400">جاري تحميل الاشتراكات...</p>
              ) : studentEnrollments.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                  الطالب غير مشترك في أي كورس حالياً.
                </p>
              ) : (
                <div className="space-y-2">
                  {studentEnrollments.map((enr) => {
                    const courseObj = courses.find((c) => c.id === enr.course_id);
                    return (
                      <div
                        key={enr.id}
                        className="rounded-xl bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/[0.08] px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                            {courseObj?.title || 'كورس تعليمي'}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                            تاريخ الاشتراك: {formatArabicDate(enr.enrolled_at, true)}{' '}
                            {enr.access_code_id ? '• عبر كود تفعيل' : '• تفعيل يدوي من المعلم'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleRevokeEnrollment(enr)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-bold shrink-0 transition-colors"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>إلغاء الاشتراك</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section 4: Student Video Watch Progress & View Limit Controls */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold flex items-center gap-2 text-zinc-900 dark:text-zinc-50 tabular-nums">
                  <Video className="w-4 h-4 text-brand-primary" />
                  <span>تتبع مشاهدة المحاضرات وحد المشاهدات ({studentWatchAnalytics.length})</span>
                </h4>
              </div>

              {watchAnalyticsLoading ? (
                <p className="text-xs text-zinc-400">جاري تحميل إحصائيات المشاهدة...</p>
              ) : studentWatchAnalytics.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                  لا توجد محاضرات مسجلة ضمن كورسات هذا الطالب حالياً.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pl-1">
                  {studentWatchAnalytics.map((item) => {
                    const effectiveLimit =
                      item.max_views !== null ? item.max_views + item.extra_views_granted : null;
                    const isExhausted =
                      effectiveLimit !== null && item.views_consumed >= effectiveLimit;
                    const pct = Math.min(100, Math.round(Number(item.watch_percentage || 0)));

                    return (
                      <div
                        key={item.lesson_id}
                        className="rounded-xl bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/[0.08] p-3.5 space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-brand-primary truncate">
                              {item.course_title}
                            </p>
                            <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                              #{item.lesson_order} • {item.lesson_title}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold tabular-nums ${
                                isExhausted
                                  ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/20'
                                  : 'bg-zinc-200/70 dark:bg-white/[0.08] text-zinc-700 dark:text-zinc-200'
                              }`}
                            >
                              {effectiveLimit !== null
                                ? `مشاهدات: ${item.views_consumed} / ${effectiveLimit}`
                                : `مشاهدات: ${item.views_consumed} (مفتوح)`}
                            </span>

                            {item.max_views !== null && (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleGrantExtraViews(item.lesson_id, 1, false)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white text-[11px] font-extrabold transition-colors disabled:opacity-50"
                              >
                                <Plus className="w-3 h-3" />
                                <span>+1 مشاهدة</span>
                              </button>
                            )}

                            {item.views_consumed > 0 && (
                              <button
                                type="button"
                                disabled={busyAction}
                                onClick={() => void handleGrantExtraViews(item.lesson_id, 0, true)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-zinc-200 dark:border-white/10 hover:border-brand-primary text-zinc-600 dark:text-zinc-300 text-[11px] font-bold transition-colors disabled:opacity-50"
                                title="إعادة عداد المشاهدات إلى صفر"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>تصفير</span>
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                            <span>
                              نسبة المشاهدة الفعلية:{' '}
                              <strong className="text-zinc-900 dark:text-zinc-100">{pct}%</strong>
                            </span>
                            <span>
                              {item.last_position_seconds > 0
                                ? `توقف عند ${formatVideoTime(item.last_position_seconds)}${
                                    item.duration_seconds > 0
                                      ? ` / ${formatVideoTime(item.duration_seconds)}`
                                      : ''
                                  }`
                                : 'لم يشاهد بعد'}
                            </span>
                            {item.last_watched_at && (
                              <span>آخر فتح: {formatArabicDate(item.last_watched_at, true)}</span>
                            )}
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-zinc-200/80 dark:bg-white/[0.08] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all ${
                                pct >= 90
                                  ? 'bg-emerald-500'
                                  : pct > 0
                                  ? 'bg-brand-primary'
                                  : 'bg-transparent'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Section 5: Student Saved Exam & Homework Solutions History */}
            <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-extrabold flex items-center gap-2 text-zinc-900 dark:text-zinc-50 tabular-nums">
                  <Award className="w-4 h-4 text-brand-primary" />
                  <span>سجل امتحانات وحلول الطالب المحفوظة ({studentSubmissions.length})</span>
                </h4>
              </div>

              {submissionsLoading ? (
                <p className="text-xs text-zinc-400">جاري تحميل سجل الامتحانات...</p>
              ) : studentSubmissions.length === 0 ? (
                <p className="text-xs text-zinc-500 dark:text-zinc-400 py-2">
                  لم يؤدِّ الطالب أي امتحان أو واجب حتى الآن.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {studentSubmissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="rounded-xl bg-zinc-50/70 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-white/[0.08] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                            {sub.assessments?.title || 'امتحان / واجب'}
                          </p>
                          <span className="px-2 py-0.5 rounded-full bg-zinc-200/70 dark:bg-white/[0.08] text-[10px] font-bold text-zinc-700 dark:text-zinc-300">
                            {sub.assessments?.type === 'homework' ? 'واجب' : 'امتحان'}
                          </span>
                          {sub.status === 'graded' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[10px] font-extrabold">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>تم التصحيح</span>
                            </span>
                          ) : sub.status === 'pending_review' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-[10px] font-extrabold">
                              <Clock className="w-3 h-3" />
                              <span>بانتظار تصحيح المقالي</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[10px] font-extrabold">
                              قيد الحل
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
                          {sub.assessments?.courses?.title ? `${sub.assessments.courses.title} • ` : ''}
                          {sub.submitted_at
                            ? `سُلِّم: ${formatArabicDate(sub.submitted_at, true)}`
                            : `بدأ: ${formatArabicDate(sub.started_at, true)}`}
                        </p>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                        <div className="text-left tabular-nums">
                          <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50">
                            {sub.total_score} / {sub.max_possible_score}
                          </p>
                          <p className="text-[11px] font-bold text-brand-primary">
                            {sub.percentage}%
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setReviewSubmissionId(sub.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white ring-1 ring-inset ring-brand-primary/20 text-xs font-extrabold transition-colors"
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
          </div>
        )}
      </Modal>

      <SubmissionReviewModal
        submissionId={reviewSubmissionId}
        onClose={() => setReviewSubmissionId(null)}
      />

      {/* Teacher Reset Student Password Modal */}
      <Modal
        open={Boolean(resetTargetStudent)}
        onClose={closeResetPasswordModal}
        title="إعادة تعيين كلمة مرور الطالب"
        subtitle={
          resetTargetStudent
            ? `${resetTargetStudent.full_name} • ${resetTargetStudent.phone}`
            : undefined
        }
        maxWidthClass="max-w-md"
      >
        {resetTargetStudent &&
          (resetResult ? (
            <div className="space-y-4">
              <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/25 p-4 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <p className="text-sm font-black text-emerald-800 dark:text-emerald-300">
                  تم إنشاء كلمة المرور المؤقتة بنجاح!
                </p>
                <p className="text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                  أرسلها للطالب الآن — وعند دخوله بها ستطلب منه المنصة تلقائياً تعيين كلمة مرور جديدة خاصة به.
                </p>
              </div>

              <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/80 border border-zinc-200/80 dark:border-white/10 p-4 text-center space-y-2">
                <p className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                  كلمة المرور المؤقتة
                </p>
                <p
                  dir="ltr"
                  className="font-mono text-2xl font-black tracking-[0.2em] text-zinc-950 dark:text-zinc-50 select-all"
                >
                  {resetResult.temporaryPassword}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyResetText('password', resetResult.temporaryPassword)
                  }
                  className="inline-flex items-center gap-1.5 px-3.5 h-8 rounded-full border border-zinc-200 dark:border-white/15 bg-white dark:bg-[#141418] text-xs font-extrabold text-zinc-800 dark:text-zinc-100 hover:border-brand-primary transition-colors"
                >
                  {copiedResetField === 'password' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>تم النسخ</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-brand-primary" />
                      <span>نسخ كلمة المرور</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex flex-col gap-2">
                <a
                  href={formatWhatsAppEgyptUrl(
                    resetResult.studentPhone,
                    buildResetWhatsAppMessage(resetResult)
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>إرسال للطالب عبر واتساب الآن</span>
                </a>

                <button
                  type="button"
                  onClick={() =>
                    void handleCopyResetText('message', buildResetWhatsAppMessage(resetResult))
                  }
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 text-zinc-700 dark:text-zinc-200 text-xs font-extrabold inline-flex items-center justify-center gap-2 hover:border-brand-primary/50 transition-colors"
                >
                  {copiedResetField === 'message' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>تم نسخ الرسالة الكاملة</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ الرسالة الكاملة (لتليجرام أو ماسنجر)</span>
                    </>
                  )}
                </button>
              </div>

              <div className="pt-2 border-t border-zinc-100 dark:border-white/[0.06] flex justify-end">
                <button
                  type="button"
                  onClick={closeResetPasswordModal}
                  className="px-5 h-9 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 text-xs font-extrabold"
                >
                  إغلاق
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleConfirmResetPassword} className="space-y-4">
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 p-3.5 text-xs font-semibold text-amber-800 dark:text-amber-300 leading-relaxed space-y-1">
                <p className="font-extrabold">كيف تعمل إعادة التعيين الآمنة؟</p>
                <p>
                  1. سيتم تعيين كلمة مرور مؤقتة لحساب الطالب وإنهاء أي جلسة قديمة مفتوحة فوراً.
                </p>
                <p>
                  2. بمجرد دخول الطالب بهذه الكلمة المؤقتة، ستُغلق المنصة شاشة الدخول وتُلزمه بكتابة كلمة مرور جديدة خاصة به.
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  كلمة مرور مؤقتة مخصصة (اختياري — اتركه فارغاً للتوليد التلقائي)
                </label>
                <input
                  type="text"
                  dir="ltr"
                  value={customTempPassword}
                  onChange={(e) => setCustomTempPassword(e.target.value)}
                  placeholder="توليد تلقائي آمن مثل: K7M9P4R2"
                  maxLength={64}
                  className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-left font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                />
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
                  إذا تركت الحقل فارغاً سيتم توليد كلمة مرور مؤقتة واضحة من 8 أحرف وأرقام يسهل كتابتها على الموبايل.
                </p>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={closeResetPasswordModal}
                  disabled={resetSubmitting}
                  className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting}
                  className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
                >
                  {resetSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <KeyRound className="w-4 h-4" />
                  )}
                  <span>{resetSubmitting ? 'جاري التعيين...' : 'إنشاء كلمة مرور مؤقتة'}</span>
                </button>
              </div>
            </form>
          ))}
      </Modal>
    </div>
  );
};
