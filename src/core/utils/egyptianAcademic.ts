import type {
  AcademicTrackItem,
  EducationType,
  GradeLevel,
  StudyMode,
} from '@/core/types/database';

export const ALL_GRADE_LEVEL_OPTIONS: { value: GradeLevel; label: string; shortLabel: string }[] = [
  { value: '1prep', label: 'الصف الأول الإعدادي', shortLabel: '1ع' },
  { value: '2prep', label: 'الصف الثاني الإعدادي', shortLabel: '2ع' },
  { value: '3prep', label: 'الصف الثالث الإعدادي', shortLabel: '3ع' },
  { value: '1sec', label: 'الصف الأول الثانوي', shortLabel: '1ث' },
  { value: '2sec', label: 'الصف الثاني الثانوي', shortLabel: '2ث' },
  { value: '3sec', label: 'الصف الثالث الثانوي', shortLabel: '3ث' },
];

export const DEFAULT_GRADE_LEVELS: GradeLevel[] = ['1sec', '2sec', '3sec'];

export const GRADE_LEVEL_OPTIONS: { value: GradeLevel; label: string; shortLabel: string }[] =
  ALL_GRADE_LEVEL_OPTIONS.filter((opt) => DEFAULT_GRADE_LEVELS.includes(opt.value));

export function getTenantGradeOptions(
  gradeLevels?: GradeLevel[] | null
): { value: GradeLevel; label: string; shortLabel: string }[] {
  const allowed =
    Array.isArray(gradeLevels) && gradeLevels.length > 0 ? gradeLevels : DEFAULT_GRADE_LEVELS;
  const filtered = ALL_GRADE_LEVEL_OPTIONS.filter((opt) => allowed.includes(opt.value));
  return filtered.length > 0 ? filtered : GRADE_LEVEL_OPTIONS;
}

export function gradeSupportsTracks(grade: GradeLevel | null | undefined): boolean {
  return grade === '2sec' || grade === '3sec';
}

export const EDUCATION_TYPE_OPTIONS: { value: EducationType; label: string }[] = [
  { value: 'arabic', label: 'عربي' },
  { value: 'languages', label: 'لغات' },
];

export const STUDY_MODE_OPTIONS: { value: StudyMode; label: string }[] = [
  { value: 'online', label: 'أونلاين' },
  { value: 'center', label: 'سنتر' },
];

export const DEFAULT_ACADEMIC_TRACKS: AcademicTrackItem[] = [
  { id: 'sci_bio', label: 'علمي علوم', grades: ['2sec', '3sec'], active: true },
  { id: 'sci_math', label: 'علمي رياضة', grades: ['2sec', '3sec'], active: true },
  { id: 'lit', label: 'أدبي', grades: ['2sec', '3sec'], active: true },
  { id: 'bacc_med', label: 'بكالوريا - الطب وعلوم الحياة', grades: ['2sec', '3sec'], active: true },
  { id: 'bacc_eng', label: 'بكالوريا - الهندسة وعلوم الحاسب', grades: ['2sec', '3sec'], active: true },
  { id: 'bacc_bus', label: 'بكالوريا - الأعمال', grades: ['2sec', '3sec'], active: true },
  { id: 'bacc_art', label: 'بكالوريا - الآداب والفنون', grades: ['2sec', '3sec'], active: true },
];

export const EGYPTIAN_PHONE_REGEX = /^01[0125][0-9]{8}$/;

export function normalizeEgyptianPhone(raw: string): string {
  // Convert Eastern Arabic (٠-٩) and Extended Arabic-Indic/Persian (۰-۹) digits to Western digits
  const easternDigits = '٠١٢٣٤٥٦٧٨٩';
  const persianDigits = '۰۱۲۳۴۵۶۷۸۹';
  let normalized = raw.trim();
  for (let i = 0; i < 10; i++) {
    normalized = normalized
      .replace(new RegExp(easternDigits[i], 'g'), String(i))
      .replace(new RegExp(persianDigits[i], 'g'), String(i));
  }
  normalized = normalized.replace(/[\s\-()]/g, '');

  // Handle common Egyptian international prefixes: +201..., +2001..., 00201..., 002001..., 201...
  if (normalized.startsWith('+200') && normalized.length === 14) {
    normalized = normalized.slice(3);
  } else if (normalized.startsWith('+20') && normalized.length === 13) {
    normalized = '0' + normalized.slice(3);
  } else if (normalized.startsWith('00200') && normalized.length === 15) {
    normalized = normalized.slice(4);
  } else if (normalized.startsWith('0020') && normalized.length === 14) {
    normalized = '0' + normalized.slice(4);
  } else if (normalized.startsWith('20') && normalized.length === 12) {
    normalized = '0' + normalized.slice(2);
  }
  return normalized;
}

export function isValidEgyptianPhone(phone: string): boolean {
  return EGYPTIAN_PHONE_REGEX.test(normalizeEgyptianPhone(phone));
}

export function phoneToSyntheticEmail(phone: string, tenantSlug: string): string {
  const cleanPhone = normalizeEgyptianPhone(phone);
  const cleanSlug = tenantSlug.trim().toLowerCase();
  return `${cleanPhone}@${cleanSlug}.lms.local`;
}

export function isValidThreePartName(fullName: string): boolean {
  const parts = fullName
    .trim()
    .split(/\s+/)
    .filter((part) => part.length >= 2);
  return parts.length >= 3;
}

export function getGradeLabel(grade: GradeLevel | null | undefined, short = false): string {
  if (!grade) return 'غير محدد';
  const match = ALL_GRADE_LEVEL_OPTIONS.find((item) => item.value === grade);
  if (!match) return grade;
  return short ? match.shortLabel : match.label;
}

export function getEducationTypeLabel(type: EducationType | null | undefined): string {
  if (!type) return 'كل الأقسام (عربي / لغات)';
  return type === 'arabic' ? 'عربي' : 'لغات';
}

export function getStudyModeLabel(mode: StudyMode | null | undefined): string {
  if (!mode) return 'غير محدد';
  return mode === 'online' ? 'أونلاين' : 'سنتر';
}

export function getTrackLabel(
  trackId: string | null | undefined,
  tracks: AcademicTrackItem[] = DEFAULT_ACADEMIC_TRACKS
): string {
  if (!trackId) return 'جميع الشُعب';
  const match = tracks.find((t) => t.id === trackId) || DEFAULT_ACADEMIC_TRACKS.find((t) => t.id === trackId);
  return match ? match.label : trackId;
}

export function formatEgyptianCurrency(amount: number): string {
  if (!amount || Number(amount) === 0) return 'مجاني';
  return `${Number(amount).toLocaleString('ar-EG')} ج.م`;
}

export function formatArabicDate(iso: string | null | undefined, withTime = false): string {
  if (!iso) return '—';
  try {
    const date = new Date(iso);
    return date.toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  } catch {
    return iso;
  }
}

export function formatBytesArabic(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} ك.ب`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} م.ب`;
}

export function hexToRgbChannels(hex: string, fallback = '37 99 235'): string {
  const cleaned = hex.trim().replace('#', '');
  if (!/^[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(cleaned)) {
    return fallback;
  }
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `${r} ${g} ${b}`;
}

