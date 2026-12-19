import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  FolderCheck,
  Info,
  Layers,
  Loader2,
  Lock,
  LockOpen,
  PlayCircle,
} from 'lucide-react';
import type { Assessment, CourseSection, Lesson, UnlockRule } from '@/core/types/database';
import { Modal } from '@/core/components/Modal';

interface UnlockRuleModalProps {
  open: boolean;
  onClose: () => void;
  targetKind: 'section' | 'item';
  targetTitle: string;
  targetSectionId: string | null;
  targetItemId?: string;
  initialRule: UnlockRule | null;
  legacyAssessmentId?: string | null;
  legacyMinPass?: number;
  sections: CourseSection[];
  lessons: Lesson[];
  assessments: Assessment[];
  saving: boolean;
  onSave: (rule: UnlockRule | null) => Promise<void> | void;
}

type RuleModeOption =
  | 'none'
  | 'section_assessments'
  | 'specific_assessments'
  | 'lesson_watch'
  | 'section_complete';

export const UnlockRuleModal: React.FC<UnlockRuleModalProps> = ({
  open,
  onClose,
  targetKind,
  targetTitle,
  targetSectionId,
  targetItemId,
  initialRule,
  legacyAssessmentId,
  legacyMinPass = 0,
  sections,
  lessons,
  assessments,
  saving,
  onSave,
}) => {
  const [mode, setMode] = useState<RuleModeOption>('none');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('');
  const [scope, setScope] = useState<'all' | 'exam' | 'homework'>('all');
  const [selectedAssessmentIds, setSelectedAssessmentIds] = useState<string[]>([]);
  const [matchMode, setMatchMode] = useState<'all' | 'any'>('all');
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [minPassPercentage, setMinPassPercentage] = useState<number>(50);
  const [minWatchPercentage, setMinWatchPercentage] = useState<number>(70);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Ordered sections & anti-circular eligible earlier sections
  const sortedSections = useMemo(
    () => [...sections].sort((a, b) => a.order_index - b.order_index),
    [sections]
  );

  const targetSectionIndex = useMemo(() => {
    if (!targetSectionId) return sortedSections.length;
    const idx = sortedSections.findIndex((s) => s.id === targetSectionId);
    return idx >= 0 ? idx : sortedSections.length;
  }, [sortedSections, targetSectionId]);

  const earlierSections = useMemo(
    () => sortedSections.filter((_, idx) => idx < targetSectionIndex),
    [sortedSections, targetSectionIndex]
  );

  // Sections whose items can be referenced by the target (prevents circular locks!)
  const allowedSectionIdsForItem = useMemo(() => {
    const ids = new Set<string>();
    sortedSections.forEach((sec, idx) => {
      if (targetKind === 'section') {
        if (idx < targetSectionIndex) ids.add(sec.id);
      } else if (idx <= targetSectionIndex) {
        ids.add(sec.id);
      }
    });
    return ids;
  }, [sortedSections, targetKind, targetSectionIndex]);

  const targetItemOrder = useMemo(() => {
    if (!targetItemId) return Number.MAX_SAFE_INTEGER;
    const found = lessons.find((l) => l.id === targetItemId);
    return found ? found.order_index : Number.MAX_SAFE_INTEGER;
  }, [lessons, targetItemId]);

  // Eligible video lessons (strictly earlier in same section OR in any earlier section)
  const eligibleVideoLessons = useMemo(() => {
    return lessons
      .filter((l) => {
        if ((l.item_type || 'video') !== 'video') return false;
        if (targetItemId && l.id === targetItemId) return false;
        if (l.section_id) {
          if (!allowedSectionIdsForItem.has(l.section_id)) return false;
          if (targetKind === 'item' && l.section_id === targetSectionId) {
            return l.order_index < targetItemOrder;
          }
          return true;
        }
        return targetKind === 'item' ? l.order_index < targetItemOrder : false;
      })
      .sort((a, b) => a.order_index - b.order_index);
  }, [lessons, targetItemId, allowedSectionIdsForItem, targetKind, targetSectionId, targetItemOrder]);

  // Map every assessment to its placement section (if placed in curriculum)
  const assessmentSectionMap = useMemo(() => {
    const map = new Map<string, { sectionId: string | null; itemOrder: number; itemId: string }>();
    lessons.forEach((l) => {
      if (l.item_type === 'assessment' && l.assessment_id) {
        map.set(l.assessment_id, {
          sectionId: l.section_id || null,
          itemOrder: l.order_index,
          itemId: l.id,
        });
      }
    });
    assessments.forEach((a) => {
      if (!map.has(a.id) && a.lesson_id) {
        const owner = lessons.find((l) => l.id === a.lesson_id);
        if (owner) {
          map.set(a.id, {
            sectionId: owner.section_id || null,
            itemOrder: owner.order_index,
            itemId: owner.id,
          });
        }
      }
    });
    return map;
  }, [lessons, assessments]);

  // Eligible assessments (blocks circular self-lock or later-section lock)
  const eligibleAssessments = useMemo(() => {
    return assessments.filter((a) => {
      const placement = assessmentSectionMap.get(a.id);
      if (!placement) return true; // Course-level assessment
      if (targetItemId && placement.itemId === targetItemId) return false;
      if (placement.sectionId) {
        if (!allowedSectionIdsForItem.has(placement.sectionId)) return false;
        if (targetKind === 'item' && placement.sectionId === targetSectionId) {
          return placement.itemOrder < targetItemOrder;
        }
        return true;
      }
      return true;
    });
  }, [
    assessments,
    assessmentSectionMap,
    targetItemId,
    allowedSectionIdsForItem,
    targetKind,
    targetSectionId,
    targetItemOrder,
  ]);

  // Count exams & homeworks inside each earlier section for helpful teacher preview
  const sectionStatsMap = useMemo(() => {
    const map = new Map<string, { videos: number; exams: number; homeworks: number }>();
    earlierSections.forEach((sec) => {
      const secItems = lessons.filter((l) => l.section_id === sec.id);
      const videos = secItems.filter((l) => (l.item_type || 'video') === 'video').length;
      const seenAssessmentIds = new Set<string>();
      let exams = 0;
      let homeworks = 0;
      secItems.forEach((l) => {
        if (l.item_type === 'assessment' && l.assessment_id && !seenAssessmentIds.has(l.assessment_id)) {
          seenAssessmentIds.add(l.assessment_id);
          const found = assessments.find((a) => a.id === l.assessment_id);
          if (found?.type === 'homework') homeworks += 1;
          else exams += 1;
        }
      });
      assessments.forEach((a) => {
        if (
          a.lesson_id &&
          !seenAssessmentIds.has(a.id) &&
          secItems.some((l) => l.id === a.lesson_id)
        ) {
          seenAssessmentIds.add(a.id);
          if (a.type === 'homework') homeworks += 1;
          else exams += 1;
        }
      });
      map.set(sec.id, { videos, exams, homeworks });
    });
    return map;
  }, [earlierSections, lessons, assessments]);

  // Hydrate modal form state on open
  useEffect(() => {
    if (!open) return;
    setValidationError(null);
    const defaultEarlierSec = earlierSections[earlierSections.length - 1]?.id || '';

    if (initialRule) {
      setMode(initialRule.mode);
      if (initialRule.mode === 'section_assessments') {
        setSelectedSectionId(initialRule.section_id || defaultEarlierSec);
        setScope(initialRule.scope || 'all');
        setMinPassPercentage(initialRule.min_percentage ?? 0);
        setSelectedAssessmentIds([]);
        setSelectedLessonIds([]);
      } else if (initialRule.mode === 'specific_assessments') {
        setSelectedAssessmentIds(initialRule.assessment_ids || []);
        setMatchMode(initialRule.match || 'all');
        setMinPassPercentage(initialRule.min_percentage ?? 0);
        setSelectedSectionId(defaultEarlierSec);
        setSelectedLessonIds([]);
      } else if (initialRule.mode === 'lesson_watch') {
        setSelectedLessonIds(initialRule.lesson_ids || []);
        setMinWatchPercentage(initialRule.min_watch_percentage ?? 70);
        setSelectedSectionId(defaultEarlierSec);
        setSelectedAssessmentIds([]);
      } else if (initialRule.mode === 'section_complete') {
        setSelectedSectionId(initialRule.section_id || defaultEarlierSec);
        setMinWatchPercentage(initialRule.min_watch_percentage ?? 70);
        setMinPassPercentage(initialRule.min_pass_percentage ?? 0);
        setSelectedAssessmentIds([]);
        setSelectedLessonIds([]);
      }
      return;
    }

    if (legacyAssessmentId) {
      setMode('specific_assessments');
      setSelectedAssessmentIds([legacyAssessmentId]);
      setMatchMode('all');
      setMinPassPercentage(legacyMinPass || 0);
      setSelectedSectionId(defaultEarlierSec);
      setSelectedLessonIds([]);
      return;
    }

    setMode('none');
    setSelectedSectionId(defaultEarlierSec);
    setScope('all');
    setSelectedAssessmentIds([]);
    setMatchMode('all');
    setSelectedLessonIds([]);
    setMinPassPercentage(50);
    setMinWatchPercentage(70);
  }, [open, initialRule, legacyAssessmentId, legacyMinPass, earlierSections]);

  const toggleAssessmentId = (id: string) => {
    setSelectedAssessmentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleLessonId = (id: string) => {
    setSelectedLessonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (mode === 'none') {
      await onSave(null);
      return;
    }

    if (mode === 'section_assessments') {
      if (!selectedSectionId) {
        setValidationError('يرجى اختيار القسم السابق المطلوب إنهاء امتحاناته');
        return;
      }
      await onSave({
        mode: 'section_assessments',
        section_id: selectedSectionId,
        scope,
        min_percentage: Math.max(0, Math.min(100, Number(minPassPercentage || 0))),
      });
      return;
    }

    if (mode === 'specific_assessments') {
      if (selectedAssessmentIds.length === 0) {
        setValidationError('يرجى تحديد امتحان أو واجب واحد على الأقل');
        return;
      }
      await onSave({
        mode: 'specific_assessments',
        assessment_ids: selectedAssessmentIds,
        match: matchMode,
        min_percentage: Math.max(0, Math.min(100, Number(minPassPercentage || 0))),
      });
      return;
    }

    if (mode === 'lesson_watch') {
      if (selectedLessonIds.length === 0) {
        setValidationError('يرجى تحديد حصة فيديو واحدة على الأقل');
        return;
      }
      await onSave({
        mode: 'lesson_watch',
        lesson_ids: selectedLessonIds,
        min_watch_percentage: Math.max(10, Math.min(100, Number(minWatchPercentage || 70))),
      });
      return;
    }

    if (mode === 'section_complete') {
      if (!selectedSectionId) {
        setValidationError('يرجى اختيار القسم السابق المطلوب إنهاؤه بالكامل');
        return;
      }
      await onSave({
        mode: 'section_complete',
        section_id: selectedSectionId,
        min_watch_percentage: Math.max(0, Math.min(100, Number(minWatchPercentage || 70))),
        min_pass_percentage: Math.max(0, Math.min(100, Number(minPassPercentage || 0))),
      });
    }
  };

  const modeCards: Array<{
    id: RuleModeOption;
    label: string;
    desc: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }> = [
    {
      id: 'none',
      label: 'بدون شرط (مفتوح)',
      desc: 'يُفتح مباشرة لكل طالب مشترك في الكورس',
      icon: <LockOpen className="w-4 h-4" />,
    },
    {
      id: 'section_assessments',
      label: 'امتحانات / واجبات قسم سابق',
      desc: 'لا يُفتح إلا بعد إنهاء كل امتحانات أو واجبات قسم معيّن',
      icon: <Layers className="w-4 h-4" />,
      disabled: earlierSections.length === 0,
    },
    {
      id: 'specific_assessments',
      label: 'امتحان أو امتحانات محددة',
      desc: 'اختر امتحاناً واحداً أو عدة امتحانات مع تحديد درجة النجاح',
      icon: <ClipboardCheck className="w-4 h-4" />,
      disabled: eligibleAssessments.length === 0,
    },
    {
      id: 'lesson_watch',
      label: 'مشاهدة حصة فيديو محددة',
      desc: 'لا يُفتح إلا بعد مشاهدة حصة (أو أكثر) بنسبة فعلية محددة',
      icon: <PlayCircle className="w-4 h-4" />,
      disabled: eligibleVideoLessons.length === 0,
    },
    {
      id: 'section_complete',
      label: 'إنهاء قسم سابق بالكامل',
      desc: 'يشترط مشاهدة كل فيديوهات القسم وحل كل امتحاناته وواجباته',
      icon: <FolderCheck className="w-4 h-4" />,
      disabled: earlierSections.length === 0,
    },
  ];

  const selectedSecStats = selectedSectionId ? sectionStatsMap.get(selectedSectionId) : undefined;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        targetKind === 'section'
          ? `شرط فتح القسم: ${targetTitle}`
          : `شرط فتح العنصر: ${targetTitle}`
      }
      maxWidthClass="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-2xl bg-amber-500/[0.07] border border-amber-500/20 p-3.5 flex items-start gap-2.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
          <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p>
            {targetKind === 'section'
              ? 'الشرط اختياري تماماً. عند تفعيله على قسم، يُغلق كل محتوى هذا القسم (فيديوهات، ملفات، وامتحانات) على الطالب حتى يستوفي الشرط تلقائياً.'
              : 'الشرط اختياري تماماً. عند تفعيله على عنصر معيّن، يُغلق هذا العنصر وحده حتى يستوفي الطالب الشرط (مع بقاء باقي عناصر القسم مفتوحة).'}
          </p>
        </div>

        {/* Rule Mode Selector Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {modeCards.map((card) => {
            const active = mode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                disabled={card.disabled}
                onClick={() => {
                  setMode(card.id);
                  setValidationError(null);
                }}
                className={`text-right rounded-2xl p-3.5 border transition-all flex items-start gap-3 ${
                  active
                    ? 'border-brand-primary bg-brand-primary/[0.08] ring-1 ring-brand-primary/30'
                    : 'border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/50 hover:border-brand-primary/40'
                } disabled:opacity-45 disabled:cursor-not-allowed`}
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    active
                      ? 'bg-brand-primary text-white'
                      : 'bg-zinc-200/70 dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300'
                  }`}
                >
                  {card.icon}
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50">
                    {card.label}
                  </p>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 leading-snug">
                    {card.disabled ? 'غير متاح (أضف قسماً أو محتوى قبله أولاً)' : card.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Configuration Panel per Mode */}
        {mode === 'section_assessments' && (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/60 dark:bg-zinc-900/40 p-4 space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                اختر القسم السابق المطلوب *
              </label>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
              >
                {earlierSections.map((sec, idx) => {
                  const st = sectionStatsMap.get(sec.id);
                  return (
                    <option key={sec.id} value={sec.id}>
                      القسم #{idx + 1}: {sec.title} ({st?.exams || 0} امتحان • {st?.homeworks || 0} واجب)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  المطلوب إنهاؤه في هذا القسم
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-200/70 dark:bg-zinc-800 text-[11px] font-extrabold">
                  {(
                    [
                      { v: 'all', label: 'الكل' },
                      { v: 'exam', label: 'الامتحانات' },
                      { v: 'homework', label: 'الواجبات' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.v}
                      type="button"
                      onClick={() => setScope(opt.v)}
                      className={`py-2 rounded-lg transition-all ${
                        scope === opt.v
                          ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  أقل نسبة نجاح مطلوبة (0% = تسليم فقط)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minPassPercentage}
                  onChange={(e) => setMinPassPercentage(Number(e.target.value))}
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
                />
              </div>
            </div>

            {selectedSecStats &&
              selectedSecStats.exams + selectedSecStats.homeworks === 0 && (
                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    ملاحظة: القسم المختار لا يحتوي على امتحانات أو واجبات حالياً — أضف له امتحاناً أو واجباً ليعمل القفل تلقائياً.
                  </span>
                </p>
              )}
          </div>
        )}

        {mode === 'specific_assessments' && (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/60 dark:bg-zinc-900/40 p-4 space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  اختر الامتحانات أو الواجبات المطلوبة ({selectedAssessmentIds.length} محدد) *
                </label>
                {selectedAssessmentIds.length > 1 && (
                  <div className="inline-flex rounded-lg bg-zinc-200/70 dark:bg-zinc-800 p-0.5 text-[10px] font-extrabold">
                    <button
                      type="button"
                      onClick={() => setMatchMode('all')}
                      className={`px-2.5 py-1 rounded-md ${
                        matchMode === 'all'
                          ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                          : 'text-zinc-500'
                      }`}
                    >
                      كلهم معاً
                    </button>
                    <button
                      type="button"
                      onClick={() => setMatchMode('any')}
                      className={`px-2.5 py-1 rounded-md ${
                        matchMode === 'any'
                          ? 'bg-white dark:bg-[#141418] text-brand-primary shadow-sm'
                          : 'text-zinc-500'
                      }`}
                    >
                      أي واحد منهم
                    </button>
                  </div>
                )}
              </div>

              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {eligibleAssessments.map((exam) => {
                  const checked = selectedAssessmentIds.includes(exam.id);
                  const placement = assessmentSectionMap.get(exam.id);
                  const secName = placement?.sectionId
                    ? sortedSections.find((s) => s.id === placement.sectionId)?.title
                    : null;
                  return (
                    <label
                      key={exam.id}
                      className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 border cursor-pointer transition-colors ${
                        checked
                          ? 'border-brand-primary bg-brand-primary/[0.08]'
                          : 'border-zinc-200/80 dark:border-white/10 bg-white dark:bg-zinc-900/70 hover:border-brand-primary/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAssessmentId(exam.id)}
                          className="w-4 h-4 rounded accent-brand-primary shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                            {exam.title}
                          </p>
                          <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                            {exam.type === 'exam' ? 'امتحان' : 'واجب'}
                            {secName ? ` • داخل: ${secName}` : ' • عام على الكورس'}
                          </p>
                        </div>
                      </div>
                      {checked && <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0" />}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                أقل نسبة نجاح مطلوبة (0% = يكفي تسليم الاختبار)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minPassPercentage}
                  onChange={(e) => setMinPassPercentage(Number(e.target.value))}
                  className="w-28 h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[0, 50, 70, 85].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMinPassPercentage(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors tabular-nums ${
                        minPassPercentage === preset
                          ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                          : 'border-zinc-200 dark:border-white/10 text-zinc-500'
                      }`}
                    >
                      {preset === 0 ? 'تسليم فقط' : `${preset}%`}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'lesson_watch' && (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/60 dark:bg-zinc-900/40 p-4 space-y-4">
            <div className="space-y-2">
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300">
                اختر حصص الفيديو المطلوب مشاهدتها ({selectedLessonIds.length} محدد) *
              </label>
              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {eligibleVideoLessons.map((vid) => {
                  const checked = selectedLessonIds.includes(vid.id);
                  const secName = vid.section_id
                    ? sortedSections.find((s) => s.id === vid.section_id)?.title
                    : vid.section_title;
                  return (
                    <label
                      key={vid.id}
                      className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 border cursor-pointer transition-colors ${
                        checked
                          ? 'border-brand-primary bg-brand-primary/[0.08]'
                          : 'border-zinc-200/80 dark:border-white/10 bg-white dark:bg-zinc-900/70 hover:border-brand-primary/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleLessonId(vid.id)}
                          className="w-4 h-4 rounded accent-brand-primary shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-100 truncate">
                            {vid.title}
                          </p>
                          {secName && (
                            <p className="text-[10px] text-zinc-500 dark:text-zinc-400">
                              القسم: {secName}
                            </p>
                          )}
                        </div>
                      </div>
                      {checked && <CheckCircle2 className="w-4 h-4 text-brand-primary shrink-0" />}
                    </label>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                أقل نسبة مشاهدة فعلية مطلوبة (مضادة لتقديم الفيديو)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={minWatchPercentage}
                  onChange={(e) => setMinWatchPercentage(Number(e.target.value))}
                  className="w-28 h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums"
                />
                <div className="flex flex-wrap gap-1.5">
                  {[50, 70, 85, 95].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMinWatchPercentage(preset)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border tabular-nums ${
                        minWatchPercentage === preset
                          ? 'border-brand-primary bg-brand-primary/10 text-brand-primary'
                          : 'border-zinc-200 dark:border-white/10 text-zinc-500'
                      }`}
                    >
                      {preset}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {mode === 'section_complete' && (
          <div className="rounded-2xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/60 dark:bg-zinc-900/40 p-4 space-y-4">
            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                اختر القسم السابق المطلوب إنهاؤه بالكامل *
              </label>
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-bold"
              >
                {earlierSections.map((sec, idx) => {
                  const st = sectionStatsMap.get(sec.id);
                  return (
                    <option key={sec.id} value={sec.id}>
                      القسم #{idx + 1}: {sec.title} ({st?.videos || 0} فيديو •{' '}
                      {(st?.exams || 0) + (st?.homeworks || 0)} اختبار)
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  أقل نسبة مشاهدة لكل فيديو (0% = تجاوز الفيديوهات)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minWatchPercentage}
                  onChange={(e) => setMinWatchPercentage(Number(e.target.value))}
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                  أقل نسبة نجاح للامتحانات (0% = تسليم فقط)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minPassPercentage}
                  onChange={(e) => setMinPassPercentage(Number(e.target.value))}
                  className="w-full h-10 rounded-xl border border-zinc-200 dark:border-white/10 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums"
                />
              </div>
            </div>
          </div>
        )}

        {validationError && (
          <p className="text-xs font-bold text-rose-600 dark:text-rose-400">{validationError}</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
          {initialRule || legacyAssessmentId ? (
            <button
              type="button"
              disabled={saving}
              onClick={() => void onSave(null)}
              className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-full border border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-xs font-extrabold transition-colors"
            >
              <LockOpen className="w-3.5 h-3.5" />
              <span>إزالة الشرط (فتح مباشر)</span>
            </button>
          ) : (
            <div />
          )}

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
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{mode === 'none' ? 'حفظ كـ مفتوح' : 'حفظ شرط الفتح'}</span>
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
};

