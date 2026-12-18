import type { QuestionOption, QuestionType, SanitizedQuestion } from '@/core/types/database';

function fnv1aHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic Fisher-Yates shuffle keyed by a string seed (e.g. submissionId).
 * Guarantees a student sees the exact same shuffled order even after page reloads.
 */
export function shuffleWithSeed<T>(items: readonly T[], seed: string): T[] {
  const result = [...items];
  if (result.length <= 1) return result;
  const rand = createMulberry32(fnv1aHash(seed));
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * Prepares questions for a student attempt:
 * - Preserves passage-linked questions together as contiguous blocks when shuffling questions,
 *   so Reading Comprehension items never scatter randomly across an exam.
 * - Shuffles MCQ options deterministically per submission when `shuffleOptions` is enabled
 *   (keeps True/False in natural True -> False order).
 */
export function prepareExamQuestionsForStudent(
  questions: SanitizedQuestion[],
  submissionId: string,
  shuffleQuestions: boolean,
  shuffleOptions: boolean
): SanitizedQuestion[] {
  const ordered = [...questions].sort((a, b) => a.order_index - b.order_index);

  let arranged = ordered;
  if (shuffleQuestions && ordered.length > 1) {
    const blocks: SanitizedQuestion[][] = [];
    const passageBlockIndex = new Map<string, number>();

    for (const q of ordered) {
      if (q.passage_id) {
        const existingIdx = passageBlockIndex.get(q.passage_id);
        if (existingIdx !== undefined) {
          blocks[existingIdx].push(q);
        } else {
          passageBlockIndex.set(q.passage_id, blocks.length);
          blocks.push([q]);
        }
      } else {
        blocks.push([q]);
      }
    }

    const shuffledBlocks = shuffleWithSeed(blocks, `${submissionId}:qblocks`);
    arranged = shuffledBlocks.flat();
  }

  if (!shuffleOptions) {
    return arranged;
  }

  return arranged.map((q) => {
    if (q.type !== 'mcq' || !Array.isArray(q.options) || q.options.length <= 1) {
      return q;
    }
    return {
      ...q,
      options: shuffleWithSeed(q.options, `${submissionId}:opts:${q.id}`),
    };
  });
}

export const TRUE_FALSE_DEFAULT_OPTIONS: QuestionOption[] = [
  { id: 'true', text: 'صح (True)', image_url: null },
  { id: 'false', text: 'خطأ (False)', image_url: null },
];

export interface BulkParsedQuestion {
  type: QuestionType;
  question_text: string;
  options: QuestionOption[];
  correct_option_id: string | null;
  explanation_text: string | null;
  points: number;
}

const OPTION_LINE_REGEX = /^(\*)?\s*([a-fA-Fأبجدهـ1-6])[).:\-]\s*(.+)$/;
const ANSWER_LINE_REGEX = /^(?:answer|ans|correct|الإجابة|الاجابة|الحل)\s*[:\-]\s*(.+)$/i;
const EXPLANATION_LINE_REGEX = /^(?:explanation|exp|note|التفسير|الشرح|التوضيح)\s*[:\-]\s*(.+)$/i;
const POINTS_LINE_REGEX = /^(?:points|pts|score|الدرجة|درجة)\s*[:\-]\s*([0-9]+(?:\.[0-9]+)?)$/i;

const ARABIC_LETTER_TO_IDX: Record<string, number> = {
  أ: 0,
  ا: 0,
  ب: 1,
  ج: 2,
  د: 3,
  ه: 4,
  هـ: 4,
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  e: 4,
  f: 5,
  '1': 0,
  '2': 1,
  '3': 2,
  '4': 3,
  '5': 4,
  '6': 5,
};

const OPTION_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];

/**
 * Parses teacher-pasted plain text questions (MCQ or True/False) separated by blank lines.
 * Example:
 *   1. He _____ to school every day.
 *   a) go
 *   *b) goes
 *   c) going
 *   d) gone
 *   Explanation: Present simple third person singular.
 */
export function parseBulkQuestionsText(rawText: string): {
  parsed: BulkParsedQuestion[];
  warnings: string[];
} {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return { parsed: [], warnings: [] };
  }

  const rawBlocks = normalized
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed: BulkParsedQuestion[] = [];
  const warnings: string[] = [];

  rawBlocks.forEach((block, blockIndex) => {
    const lines = block
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) return;

    const questionLines: string[] = [];
    const options: QuestionOption[] = [];
    let correctOptionId: string | null = null;
    let explanation: string | null = null;
    let points = 1;
    let answerHint: string | null = null;

    for (const line of lines) {
      const ansMatch = line.match(ANSWER_LINE_REGEX);
      if (ansMatch) {
        answerHint = ansMatch[1].trim();
        continue;
      }

      const expMatch = line.match(EXPLANATION_LINE_REGEX);
      if (expMatch) {
        explanation = expMatch[1].trim();
        continue;
      }

      const ptsMatch = line.match(POINTS_LINE_REGEX);
      if (ptsMatch) {
        const num = Number(ptsMatch[1]);
        if (Number.isFinite(num) && num > 0) points = num;
        continue;
      }

      const optMatch = line.match(OPTION_LINE_REGEX);
      if (optMatch && questionLines.length > 0) {
        const leadingStar = Boolean(optMatch[1]);
        let optText = optMatch[3].trim();
        const trailingStar = /\*$/.test(optText);
        if (trailingStar) {
          optText = optText.replace(/\*+$/, '').trim();
        }
        const optId = OPTION_IDS[options.length] || `opt_${options.length + 1}`;
        options.push({ id: optId, text: optText, image_url: null });
        if (leadingStar || trailingStar) {
          correctOptionId = optId;
        }
        continue;
      }

      if (options.length === 0) {
        // Strip leading numbering like "1." or "Q1:" on the first question line
        const cleanedLine =
          questionLines.length === 0
            ? line.replace(/^(?:Q|س)?\s*\d+\s*[).:\-]\s*/i, '').trim()
            : line;
        questionLines.push(cleanedLine);
      }
    }

    const questionText = questionLines.join('\n').trim();
    if (!questionText) {
      warnings.push(`الفقرة #${blockIndex + 1}: لم يُعثر على نص سؤال واضح.`);
      return;
    }

    // Handle True/False shorthand if no options were given and Answer is True/False/صح/خطأ
    if (options.length === 0 && answerHint) {
      const lowerHint = answerHint.toLowerCase();
      if (/^(true|t|صح|صحيح|نعم)$/i.test(lowerHint)) {
        parsed.push({
          type: 'true_false',
          question_text: questionText,
          options: TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o })),
          correct_option_id: 'true',
          explanation_text: explanation,
          points,
        });
        return;
      }
      if (/^(false|f|خطأ|خطا|غلط|لا)$/i.test(lowerHint)) {
        parsed.push({
          type: 'true_false',
          question_text: questionText,
          options: TRUE_FALSE_DEFAULT_OPTIONS.map((o) => ({ ...o })),
          correct_option_id: 'false',
          explanation_text: explanation,
          points,
        });
        return;
      }
    }

    if (options.length < 2) {
      warnings.push(`السؤال #${blockIndex + 1}: يحتاج اختيارين على الأقل (مثل a) ... b) ...).`);
      return;
    }

    // Resolve Answer: B / الإجابة: ب line if no asterisk (*) was used
    if (!correctOptionId && answerHint) {
      const firstToken = answerHint.toLowerCase().replace(/[).:\-\s]/g, '');
      const mappedIdx = ARABIC_LETTER_TO_IDX[firstToken];
      if (mappedIdx !== undefined && options[mappedIdx]) {
        correctOptionId = options[mappedIdx].id;
      }
    }

    if (!correctOptionId) {
      correctOptionId = options[0].id;
      warnings.push(
        `السؤال #${blockIndex + 1}: لم تُحدّد الإجابة الصحيحة بعلامة (*) فتم تعيين الاختيار الأول مؤقتاً.`
      );
    }

    parsed.push({
      type: 'mcq',
      question_text: questionText,
      options,
      correct_option_id: correctOptionId,
      explanation_text: explanation,
      points,
    });
  });

  return { parsed, warnings };
}

/**
 * Formats an ISO timestamptz string for `<input type="datetime-local" />` in user's local timezone.
 */
export function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

