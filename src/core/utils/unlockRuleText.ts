import type { Assessment, CourseSection, Lesson, UnlockRule } from '@/core/types/database';

/**
 * Formats any structured UnlockRule (or legacy prerequisite_assessment_id)
 * into a concise, human-friendly Arabic summary badge for Teacher Studio & previews.
 */
export function describeUnlockRuleArabic(params: {
  rule: UnlockRule | null | undefined;
  legacyAssessmentId?: string | null;
  legacyMinPass?: number;
  sections: Pick<CourseSection, 'id' | 'title'>[];
  lessons: Pick<Lesson, 'id' | 'title'>[];
  assessments: Pick<Assessment, 'id' | 'title'>[];
}): string | null {
  const { rule, legacyAssessmentId, legacyMinPass = 0, sections, lessons, assessments } = params;

  if (!rule) {
    if (!legacyAssessmentId) return null;
    const exam = assessments.find((a) => a.id === legacyAssessmentId);
    const examName = exam?.title || 'الاختبار السابق';
    return legacyMinPass > 0
      ? `اجتياز "${examName}" (${legacyMinPass}%+)`
      : `تسليم "${examName}"`;
  }

  switch (rule.mode) {
    case 'section_assessments': {
      const sec = sections.find((s) => s.id === rule.section_id);
      const secName = sec?.title || 'القسم السابق';
      const scopeLabel =
        rule.scope === 'exam'
          ? 'امتحانات'
          : rule.scope === 'homework'
          ? 'واجبات'
          : 'امتحانات وواجبات';
      return rule.min_percentage > 0
        ? `كل ${scopeLabel} "${secName}" (${rule.min_percentage}%+)`
        : `كل ${scopeLabel} "${secName}"`;
    }

    case 'specific_assessments': {
      const ids = rule.assessment_ids || [];
      if (ids.length === 0) return null;
      const firstTitle = assessments.find((a) => a.id === ids[0])?.title || 'اختبار محدد';
      const pctSuffix = rule.min_percentage > 0 ? ` (${rule.min_percentage}%+)` : ' (تسليم فقط)';
      if (ids.length === 1) {
        return `شرط: "${firstTitle}"${pctSuffix}`;
      }
      const matchLabel = rule.match === 'any' ? 'أي اختبار من' : 'كل';
      return `${matchLabel} ${ids.length} اختبارات محددة${pctSuffix}`;
    }

    case 'lesson_watch': {
      const ids = rule.lesson_ids || [];
      if (ids.length === 0) return null;
      const firstTitle = lessons.find((l) => l.id === ids[0])?.title || 'حصة محددة';
      if (ids.length === 1) {
        return `مشاهدة "${firstTitle}" (${rule.min_watch_percentage}%+)`;
      }
      return `مشاهدة ${ids.length} حصص (${rule.min_watch_percentage}%+)`;
    }

    case 'section_complete': {
      const sec = sections.find((s) => s.id === rule.section_id);
      const secName = sec?.title || 'القسم السابق';
      return `إنهاء قسم "${secName}" بالكامل`;
    }

    default:
      return null;
  }
}

export function hasActiveUnlockRule(
  rule: UnlockRule | null | undefined,
  legacyAssessmentId?: string | null
): boolean {
  if (legacyAssessmentId) return true;
  if (!rule) return false;
  if (rule.mode === 'specific_assessments') return rule.assessment_ids.length > 0;
  if (rule.mode === 'lesson_watch') return rule.lesson_ids.length > 0;
  if (rule.mode === 'section_assessments' || rule.mode === 'section_complete') {
    return Boolean(rule.section_id);
  }
  return false;
}

