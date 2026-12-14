import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Ban,
  BookOpen,
  CheckCircle2,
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
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type {
  Course,
  EducationType,
  Enrollment,
  GradeLevel,
  Profile,
  StudyMode,
  UserDevice,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatArabicDate,
  getEducationTypeLabel,
  getGradeLabel,
  getStudyModeLabel,
  getTrackLabel,
  GRADE_LEVEL_OPTIONS,
  normalizeEgyptianPhone,
  STUDY_MODE_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { Modal } from '@/core/components/Modal';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { useToast } from '@/core/components/ToastProvider';

function formatWhatsAppEgyptUrl(rawPhone: string): string {
  const digits = normalizeEgyptianPhone(rawPhone).replace(/\D/g, '');
  const intl = digits.startsWith('0') ? `2${digits}` : digits;
  return `https://wa.me/${intl}`;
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
  const [busyAction, setBusyAction] = useState(false);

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

  const openStudentDetails = (student: Profile) => {
    setSelectedStudentId(student.id);
    setOverrideInput(
      student.max_devices_override !== null && student.max_devices_override !== undefined
        ? String(student.max_devices_override)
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
      await queryClient.invalidateQueries({
        queryKey: ['teacher-student-devices', activeStudent?.id],
      });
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
          <h1 className="text-2xl font-black text-slate-900 dark:text-white">
            إدارة الطلاب والأجهزة المسجلة
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
            ابحث عن الطلاب، راجع أرقام أولياء الأمور، تحكم في الأجهزة المسموحة، وامنح أو اسحب الكورسات
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
          <span>
            المعروض: {filteredStudents.length} من {students.length} طالب
          </span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-brand-primary hover:opacity-90"
            >
              <RotateCcw className="w-3 h-3" />
              <span>مسح الفلاتر</span>
            </button>
          )}
        </div>
      </div>

      {/* Search & Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
        <div className="sm:col-span-2 relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            placeholder="بحث بالاسم، موبايل الطالب، أو ولي الأمر..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white pr-10 pl-4 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
          />
        </div>

        <select
          value={filterGrade}
          onChange={(e) => {
            const next = e.target.value as GradeLevel | 'all';
            setFilterGrade(next);
            if (next === '1sec') setFilterTrack('all');
          }}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
        >
          <option value="all">كل الصفوف</option>
          {GRADE_LEVEL_OPTIONS.map((g) => (
            <option key={g.value} value={g.value}>
              {g.label}
            </option>
          ))}
        </select>

        <select
          value={filterEduType}
          onChange={(e) => setFilterEduType(e.target.value as EducationType | 'all')}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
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
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary disabled:opacity-50"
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
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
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
        <LoadingScreen fullScreen={false} message="جاري تحميل قائمة الطلاب..." />
      ) : filteredStudents.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
          <Users className="w-11 h-11 text-slate-400 mx-auto" />
          <p className="font-extrabold">لا يوجد طلاب مطابقون لمعايير البحث</p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/80 text-xs font-extrabold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="px-4 py-3.5">اسم الطالب</th>
                  <th className="px-4 py-3.5">هاتف الطالب / ولي الأمر</th>
                  <th className="px-4 py-3.5">الصف والشعبة</th>
                  <th className="px-4 py-3.5">الحضور</th>
                  <th className="px-4 py-3.5">حد الأجهزة</th>
                  <th className="px-4 py-3.5">الحالة</th>
                  <th className="px-4 py-3.5">الإدارة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredStudents.map((st) => (
                  <tr
                    key={st.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-extrabold text-slate-900 dark:text-white">
                        {st.full_name}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        سُجل: {formatArabicDate(st.created_at)}
                      </p>
                    </td>

                    <td className="px-4 py-3.5 text-xs font-mono">
                      <p className="font-bold text-slate-800 dark:text-slate-200">{st.phone}</p>
                      {st.parent_phone && (
                        <p className="text-slate-500 dark:text-slate-400">
                          ولي الأمر: {st.parent_phone}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-xs">
                      <span className="font-extrabold text-brand-primary">
                        {getGradeLabel(st.grade_level, true)}
                      </span>{' '}
                      • <span>{getEducationTypeLabel(st.education_type)}</span>
                      {st.academic_track && (
                        <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                          {getTrackLabel(st.academic_track, tenant.settings.academic_tracks)}
                        </p>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                      {getStudyModeLabel(st.study_mode)}
                    </td>

                    <td className="px-4 py-3.5 text-xs font-extrabold">
                      {st.max_devices_override ?? tenant.settings.default_max_devices} جهاز
                      {st.max_devices_override !== null && (
                        <span className="mr-1 text-[10px] text-amber-600 dark:text-amber-400">
                          (مخصص)
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      {st.is_banned ? (
                        <span className="px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 text-xs font-extrabold">
                          محظور
                        </span>
                      ) : (
                        <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                          نشط
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        onClick={() => openStudentDetails(st)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-brand-primary/10 hover:bg-brand-primary text-brand-primary hover:text-white text-xs font-extrabold transition-colors"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        <span>الأجهزة والكورسات</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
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
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={formatWhatsAppEgyptUrl(activeStudent.phone)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>واتساب الطالب</span>
                </a>
                {activeStudent.parent_phone && (
                  <a
                    href={formatWhatsAppEgyptUrl(activeStudent.parent_phone)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>واتساب ولي الأمر</span>
                  </a>
                )}
              </div>

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleToggleBan(activeStudent)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-extrabold transition-colors disabled:opacity-60 ${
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

            {/* Section 1: Registered Devices & Max Devices Override */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h4 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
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
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-400">
                    حد مخصص (الافتراضي {tenant.settings.default_max_devices}):
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    placeholder={String(tenant.settings.default_max_devices)}
                    value={overrideInput}
                    onChange={(e) => setOverrideInput(e.target.value)}
                    className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-2.5 py-1.5 text-xs font-extrabold text-center focus:outline-none focus:ring-2 focus:ring-brand-primary"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="px-3 py-1.5 rounded-lg bg-brand-primary text-white text-xs font-bold hover:opacity-95 disabled:opacity-60"
                  >
                    حفظ
                  </button>
                  {activeStudent.max_devices_override !== null && (
                    <button
                      type="button"
                      disabled={busyAction}
                      onClick={() => void saveDeviceOverrideValue(null)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-xs font-bold hover:border-brand-primary"
                    >
                      إرجاع للافتراضي
                    </button>
                  )}
                </form>
              </div>

              {devicesLoading ? (
                <p className="text-xs text-slate-400">جاري تحميل الأجهزة...</p>
              ) : studentDevices.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  لا توجد أجهزة مرتبطة بهذا الحساب حالياً (سيرتبط أول جهاز تلقائياً عند دخول الطالب).
                </p>
              ) : (
                <div className="space-y-2">
                  {studentDevices.map((dev) => (
                    <div
                      key={dev.id}
                      className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div>
                        <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                          <span>{dev.device_label}</span>
                          <span
                            dir="ltr"
                            className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                          >
                            #{dev.device_id.slice(-4)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                          آخر نشاط: {formatArabicDate(dev.last_active_at, true)} • أول تسجيل:{' '}
                          {formatArabicDate(dev.created_at)}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleDeleteDevice(dev)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>حذف هذا الجهاز</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Section 2: Enrolled Courses & Manual Grant/Revoke */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <h4 className="text-sm font-black flex items-center gap-2 text-slate-900 dark:text-white">
                <BookOpen className="w-4 h-4 text-brand-primary" />
                <span>اشتراكات الكورسات ({studentEnrollments.length})</span>
              </h4>

              {/* Manual Grant Bar */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <select
                  value={grantCourseId}
                  onChange={(e) => setGrantCourseId(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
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
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-brand-primary text-white text-xs font-extrabold disabled:opacity-50"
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
                <p className="text-xs text-slate-400">جاري تحميل الاشتراكات...</p>
              ) : studentEnrollments.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                  الطالب غير مشترك في أي كورس حالياً.
                </p>
              ) : (
                <div className="space-y-2">
                  {studentEnrollments.map((enr) => {
                    const courseObj = courses.find((c) => c.id === enr.course_id);
                    return (
                      <div
                        key={enr.id}
                        className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                            {courseObj?.title || 'كورس تعليمي'}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            تاريخ الاشتراك: {formatArabicDate(enr.enrolled_at, true)}{' '}
                            {enr.access_code_id ? '• عبر كود تفعيل' : '• تفعيل يدوي من المعلم'}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void handleRevokeEnrollment(enr)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold shrink-0"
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
          </div>
        )}
      </Modal>
    </div>
  );
};
