import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  HelpCircle,
  Loader2,
  Plus,
  Search,
} from 'lucide-react';
import type { Assessment, AssessmentType } from '@/core/types/database';
import { Modal } from '@/core/components/Modal';

export interface PickerAssessmentRow extends Assessment {
  course_title?: string;
  questions_count?: number;
}

interface AssessmentPickerModalProps {
  open: boolean;
  onClose: () => void;
  courseId: string;
  sectionTitle: string;
  assessments: PickerAssessmentRow[];
  alreadyPlacedIds: Set<string>;
  saving: boolean;
  onConfirm: (params: {
    assessment: PickerAssessmentRow;
    displayTitle: string;
    description: string;
  }) => Promise<void> | void;
}

export const AssessmentPickerModal: React.FC<AssessmentPickerModalProps> = ({
  open,
  onClose,
  courseId,
  sectionTitle,
  assessments,
  alreadyPlacedIds,
  saving,
  onConfirm,
}) => {
  const [scopeTab, setScopeTab] = useState<'course' | 'all'>('course');
  const [typeFilter, setTypeFilter] = useState<'all' | AssessmentType>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>('');
  const [displayTitle, setDisplayTitle] = useState('');
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!open) return;
    const hasCourseExams = assessments.some((a) => a.course_id === courseId);
    setScopeTab(hasCourseExams ? 'course' : 'all');
    setTypeFilter('all');
    setSearch('');
    setSelectedId('');
    setDisplayTitle('');
    setDescription('');
  }, [open, assessments, courseId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return assessments.filter((a) => {
      if (scopeTab === 'course' && a.course_id !== courseId) return false;
      if (typeFilter !== 'all' && a.type !== typeFilter) return false;
      if (q) {
        const hitTitle = a.title.toLowerCase().includes(q);
        const hitCourse = (a.course_title || '').toLowerCase().includes(q);
        if (!hitTitle && !hitCourse) return false;
      }
      return true;
    });
  }, [assessments, scopeTab, courseId, typeFilter, search]);

  const selectedAssessment = useMemo(
    () => assessments.find((a) => a.id === selectedId) || null,
    [assessments, selectedId]
  );

  const handleSelect = (exam: PickerAssessmentRow) => {
    setSelectedId(exam.id);
    setDisplayTitle(exam.title);
    setDescription(exam.description || '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssessment) return;
    await onConfirm({
      assessment: selectedAssessment,
      displayTitle: displayTitle.trim() || selectedAssessment.title,
      description: description.trim(),
    });
  };

  const courseCount = useMemo(
    () => assessments.filter((a) => a.course_id === courseId).length,
    [assessments, courseId]
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`إضافة امتحان أو واجب إلى قسم "${sectionTitle}"`}
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Top Scope & Type Filter Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1 text-xs font-extrabold border border-zinc-200/80 dark:border-white/10">
            <button
              type="button"
              onClick={() => setScopeTab('course')}
              className={`px-3 py-1.5 rounded-lg transition-all tabular-nums ${
                scopeTab === 'course'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              امتحانات هذا الكورس ({courseCount})
            </button>
            <button
              type="button"
              onClick={() => setScopeTab('all')}
              className={`px-3 py-1.5 rounded-lg transition-all tabular-nums ${
                scopeTab === 'all'
                  ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              كل امتحانات المنصة ({assessments.length})
            </button>
          </div>

          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-900 p-1 text-[11px] font-bold border border-zinc-200/80 dark:border-white/10">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'exam', label: 'امتحانات' },
                { id: 'homework', label: 'واجبات' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTypeFilter(t.id)}
                className={`px-2.5 py-1 rounded-lg transition-all ${
                  typeFilter === t.id
                    ? 'bg-white dark:bg-[#18181b] text-brand-primary shadow-sm'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم الامتحان أو الواجب..."
            className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 pr-10 pl-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
          />
        </div>

        {/* Assessments Picker List */}
        {filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-white/15 p-8 text-center space-y-3">
            <ClipboardCheck className="w-8 h-8 text-zinc-400 mx-auto" />
            <p className="text-xs sm:text-sm font-bold text-zinc-600 dark:text-zinc-300">
              {assessments.length === 0
                ? 'لم تنشئ أي امتحانات أو واجبات على المنصة بعد.'
                : 'لا توجد امتحانات مطابقة في هذا التصنيف.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {scopeTab === 'course' && assessments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setScopeTab('all')}
                  className="px-4 h-9 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-extrabold hover:border-brand-primary"
                >
                  عرض كل امتحانات المنصة
                </button>
              )}
              <Link
                to="/teacher/assessments"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary text-white text-xs font-extrabold"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إنشاء امتحان جديد الآن</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
            {filtered.map((exam) => {
              const isSelected = selectedId === exam.id;
              const alreadyPlaced = alreadyPlacedIds.has(exam.id);
              return (
                <button
                  key={exam.id}
                  type="button"
                  onClick={() => handleSelect(exam)}
                  className={`w-full text-right rounded-2xl p-3.5 border transition-all flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'border-brand-primary bg-brand-primary/[0.09] ring-1 ring-brand-primary/35'
                      : 'border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/50 hover:border-brand-primary/40'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-brand-primary text-white'
                          : exam.type === 'exam'
                          ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                          : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      <ClipboardCheck className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs sm:text-sm font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                          {exam.title}
                        </p>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                            exam.type === 'exam'
                              ? 'bg-violet-500/10 text-violet-700 dark:text-violet-300'
                              : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          {exam.type === 'exam' ? 'امتحان' : 'واجب'}
                        </span>
                        {alreadyPlaced && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold">
                            مُضاف في هذا القسم
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                        {exam.questions_count !== undefined && (
                          <span className="inline-flex items-center gap-1">
                            <HelpCircle className="w-3 h-3" />
                            <span>{exam.questions_count} سؤال</span>
                          </span>
                        )}
                        {exam.duration_minutes ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            <span>{exam.duration_minutes} دقيقة</span>
                          </span>
                        ) : (
                          <span>بدون مؤقت</span>
                        )}
                        {scopeTab === 'all' && exam.course_title && (
                          <span className="truncate max-w-[180px]">
                            الكورس: {exam.course_title}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {isSelected && <CheckCircle2 className="w-5 h-5 text-brand-primary shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {/* Optional Custom Display Title inside Section */}
        {selectedAssessment && (
          <div className="rounded-2xl border border-brand-primary/25 bg-brand-primary/[0.05] p-3.5 space-y-3">
            <div>
              <label className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                عنوان العرض داخل القسم
              </label>
              <input
                type="text"
                value={displayTitle}
                onChange={(e) => setDisplayTitle(e.target.value)}
                className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-bold"
                required
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                ملاحظة قصيرة للطالب (اختياري)
              </label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="مثال: راجع القواعد قبل البدء — وقت الامتحان 20 دقيقة"
                className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-xs sm:text-sm"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
          <Link
            to="/teacher/assessments"
            onClick={onClose}
            className="inline-flex items-center gap-1 text-xs font-extrabold text-brand-primary hover:underline"
          >
            <span>إنشاء امتحان جديد في صفحة الامتحانات</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving || !selectedAssessment}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>إدراج في القسم</span>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

