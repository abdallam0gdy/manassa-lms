import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BookOpenText,
  CheckCircle2,
  Clock,
  HelpCircle,
  Lightbulb,
  Lock,
  Maximize2,
  MessageSquareText,
  XCircle,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import type { SubmissionReviewResponse } from '@/core/types/database';
import { Modal } from '@/core/components/Modal';
import { SkeletonBlock } from '@/core/components/Skeleton';
import { ImageLightbox } from '@/core/components/ImageLightbox';
import { PrivateImage } from '@/core/components/PrivateImage';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';

interface SubmissionReviewModalProps {
  submissionId: string | null;
  onClose: () => void;
}

export const SubmissionReviewModal: React.FC<SubmissionReviewModalProps> = ({
  submissionId,
  onClose,
}) => {
  const [zoomImage, setZoomImage] = useState<string | null>(null);

  const { data, isLoading } = useQuery<SubmissionReviewResponse>({
    queryKey: ['submission-review', submissionId],
    enabled: Boolean(submissionId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => {
      const { data: rpcData, error } = await supabase.rpc('get_submission_review', {
        p_submission_id: submissionId,
      });
      if (error || !rpcData) {
        return {
          success: false,
          code: 'ERROR',
          message: 'تعذر تحميل تفاصيل النتيجة',
        };
      }
      return rpcData as SubmissionReviewResponse;
    },
  });

  if (!submissionId) return null;

  const submission = data?.submission;
  const assessment = data?.assessment;
  const items = data?.items || [];
  const revealAnswers = Boolean(data?.reveal_answers);

  return (
    <>
      <Modal
        open={Boolean(submissionId)}
        onClose={onClose}
        title={assessment?.title ? `مراجعة إجابات: ${assessment.title}` : 'مراجعة النتيجة'}
        subtitle={
          submission?.submitted_at
            ? `تاريخ التسليم: ${formatArabicDate(submission.submitted_at, true)}`
            : undefined
        }
        maxWidthClass="max-w-3xl"
      >
        {isLoading ? (
          <div className="space-y-4">
            <SkeletonBlock className="h-24 w-full rounded-2xl" />
            <SkeletonBlock className="h-36 w-full rounded-2xl" />
            <SkeletonBlock className="h-36 w-full rounded-2xl" />
          </div>
        ) : !data?.success || !submission ? (
          <div className="p-6 text-center text-rose-600 dark:text-rose-400 font-bold">
            {data?.message || 'تعذر عرض تفاصيل المراجعة'}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Score Summary Card */}
            <div className="rounded-2xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">حالة التصحيح</p>
                <div className="flex flex-wrap items-center gap-2 mt-1.5">
                  {submission.status === 'graded' ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-extrabold">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تم التصحيح بالكامل</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-xs font-extrabold">
                      <Clock className="w-3.5 h-3.5" />
                      <span>بانتظار تصحيح الأسئلة المقالية</span>
                    </span>
                  )}

                  {(submission.focus_lost_count || 0) > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-500/10 text-rose-700 dark:text-rose-300 ring-1 ring-inset ring-rose-500/20 text-xs font-extrabold tabular-nums">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>مغادرة نافذة الامتحان: {submission.focus_lost_count} مرة</span>
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-6 tabular-nums">
                <div className="text-center">
                  <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">الدرجة</p>
                  <p className="text-xl font-extrabold text-zinc-900 dark:text-zinc-50">
                    {submission.total_score} / {submission.max_possible_score}
                  </p>
                </div>
                <div className="text-center">
                  <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">النسبة</p>
                  <p className="text-xl font-extrabold text-brand-primary">
                    {submission.percentage}%
                  </p>
                </div>
              </div>
            </div>

            {!revealAnswers && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-500/20 p-3.5 flex items-center gap-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200">
                <Lock className="w-4 h-4 shrink-0" />
                <span>أوقف المعلم إظهار الإجابات النموذجية لهذا الاختبار حالياً.</span>
              </div>
            )}

            {/* Questions Breakdown */}
            <div className="space-y-4">
              {items.map((item, idx) => {
                const isEssayPending = item.type === 'essay' && item.is_correct === null;
                return (
                  <div
                    key={item.question_id}
                    className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-white dark:bg-zinc-900/40 p-4 sm:p-5 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-brand-primary/10 text-brand-primary text-xs font-extrabold tabular-nums flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300">
                          {item.type === 'mcq'
                            ? 'اختيار من متعدد'
                            : item.type === 'true_false'
                            ? 'صح أم خطأ'
                            : 'سؤال مقالي'}
                        </span>
                      </div>

                      <div className="text-xs font-extrabold tabular-nums">
                        {isEssayPending ? (
                          <span className="text-amber-600 dark:text-amber-400">
                            بانتظار مراجعة المعلم (من {item.points})
                          </span>
                        ) : (
                          <span
                            className={
                              item.awarded_points > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {item.awarded_points} / {item.points} درجة
                          </span>
                        )}
                      </div>
                    </div>

                    {item.passage_text && (
                      <details className="rounded-xl border border-brand-primary/20 bg-brand-primary/[0.04] p-3 text-xs">
                        <summary className="cursor-pointer font-extrabold text-brand-primary flex items-center gap-1.5">
                          <BookOpenText className="w-3.5 h-3.5" />
                          <span>{item.passage_title || 'قطعة الفهم المرتبطة بالسؤال'}</span>
                        </summary>
                        <p
                          dir="auto"
                          className="mt-2 pt-2 border-t border-brand-primary/15 text-zinc-700 dark:text-zinc-300 whitespace-pre-wrap leading-relaxed"
                        >
                          {item.passage_text}
                        </p>
                      </details>
                    )}

                    <p
                      dir="auto"
                      className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50 leading-relaxed whitespace-pre-wrap"
                    >
                      {item.question_text}
                    </p>

                    {item.question_image_url && (
                      <img
                        src={item.question_image_url}
                        alt="صورة السؤال"
                        onClick={() => setZoomImage(item.question_image_url)}
                        className="max-h-52 rounded-xl border border-zinc-200 dark:border-white/10 bg-white cursor-zoom-in"
                      />
                    )}

                    {item.type === 'mcq' || item.type === 'true_false' ? (
                      <div className="grid grid-cols-1 gap-2 pt-1">
                        {(item.options || []).map((opt) => {
                          const isSelected = item.selected_option_id === opt.id;
                          const isCorrectOpt = revealAnswers && item.correct_option_id === opt.id;
                          return (
                            <div
                              key={opt.id}
                              className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm font-semibold flex items-center justify-between gap-3 ${
                                isCorrectOpt
                                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-900 dark:text-emerald-100'
                                  : isSelected && !item.is_correct
                                  ? 'border-rose-500/50 bg-rose-500/10 text-rose-900 dark:text-rose-100'
                                  : isSelected
                                  ? 'border-brand-primary bg-brand-primary/10'
                                  : 'border-zinc-200/80 dark:border-white/[0.08] text-zinc-700 dark:text-zinc-300'
                              }`}
                            >
                              <div className="space-y-1.5">
                                <p>{opt.text}</p>
                                {opt.image_url && (
                                  <img
                                    src={opt.image_url}
                                    alt={opt.text}
                                    onClick={() => setZoomImage(opt.image_url)}
                                    className="h-20 rounded-lg border bg-white cursor-zoom-in"
                                  />
                                )}
                              </div>
                              <div className="shrink-0 flex items-center gap-1.5">
                                {isSelected && (
                                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white/90 dark:bg-zinc-900/90">
                                    إجابتك
                                  </span>
                                )}
                                {isCorrectOpt && (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                )}
                                {isSelected && item.is_correct === false && (
                                  <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-3 pt-1">
                        <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] p-3.5">
                          <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400 mb-1">
                            إجابتك المقالية:
                          </p>
                          <p className="text-sm text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap">
                            {item.essay_text || 'لم يتم كتابة نص (راجع الصورة المرفقة إن وجدت)'}
                          </p>

                          {item.essay_image_url && (
                            <div className="mt-3">
                              <div className="group relative inline-block">
                                <PrivateImage
                                  srcOrKey={item.essay_image_url}
                                  alt="صورة حل الطالب"
                                  placeholderClassName="h-32 w-40 rounded-xl"
                                  className="h-32 rounded-xl border border-zinc-200 dark:border-white/10 object-cover bg-white cursor-zoom-in"
                                  onClickResolved={(resolvedUrl) => setZoomImage(resolvedUrl)}
                                />
                                <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-zinc-950/85 text-white text-[11px] font-bold">
                                  <Maximize2 className="w-3 h-3" />
                                  <span>تكبير الورقة</span>
                                </span>
                              </div>
                            </div>
                          )}
                        </div>

                        {item.teacher_feedback && (
                          <div className="rounded-xl bg-brand-primary/[0.07] border border-brand-primary/20 p-3.5">
                            <p className="text-xs font-extrabold text-brand-primary flex items-center gap-1.5 mb-1">
                              <MessageSquareText className="w-3.5 h-3.5" />
                              <span>ملاحظات المعلم:</span>
                            </p>
                            <p className="text-xs sm:text-sm text-zinc-800 dark:text-zinc-100 whitespace-pre-wrap">
                              {item.teacher_feedback}
                            </p>
                          </div>
                        )}

                        {revealAnswers && item.model_answer_text && (
                          <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 p-3.5">
                            <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5 mb-1">
                              <HelpCircle className="w-3.5 h-3.5" />
                              <span>الإجابة النموذجية:</span>
                            </p>
                            <p className="text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 whitespace-pre-wrap">
                              {item.model_answer_text}
                            </p>
                          </div>
                        )}
                      </div>
                    )}

                    {revealAnswers && item.explanation_text && (
                      <div className="rounded-xl bg-amber-500/[0.08] border border-amber-500/20 p-3.5">
                        <p className="text-xs font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 mb-1">
                          <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                          <span>تفسير الإجابة:</span>
                        </p>
                        <p
                          dir="auto"
                          className="text-xs sm:text-sm text-zinc-800 dark:text-zinc-100 whitespace-pre-wrap leading-relaxed"
                        >
                          {item.explanation_text}
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>

      <ImageLightbox
        imageUrl={zoomImage}
        alt="تكبير الصورة"
        onClose={() => setZoomImage(null)}
      />
    </>
  );
};
