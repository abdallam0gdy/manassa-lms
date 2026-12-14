import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  PlayCircle,
  TrendingUp,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useAuth } from '@/core/security/AuthProvider';
import type { AssessmentSubmission } from '@/core/types/database';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';
import { StatsSkeletonGrid, TableSkeletonRows } from '@/core/components/Skeleton';
import { SubmissionReviewModal } from '@/modules/assessments/SubmissionReviewModal';

interface EnrichedSubmissionRow extends AssessmentSubmission {
  assessments: {
    id: string;
    title: string;
    type: 'exam' | 'homework';
    show_correct_answers: boolean;
    courses: {
      id: string;
      title: string;
    } | null;
  } | null;
}

export const StudentResultsPage: React.FC = () => {
  const { profile } = useAuth();
  const [reviewSubmissionId, setReviewSubmissionId] = useState<string | null>(null);

  const { data: rows = [], isLoading } = useQuery<EnrichedSubmissionRow[]>({
    queryKey: ['student-submissions-history', profile?.id],
    enabled: Boolean(profile?.id),
    staleTime: 0,
    refetchOnWindowFocus: true,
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
            show_correct_answers,
            courses ( id, title )
          )
        `
        )
        .eq('user_id', profile!.id)
        .order('started_at', { ascending: false });

      if (error || !data) return [];
      return data as unknown as EnrichedSubmissionRow[];
    },
  });

  const summary = useMemo(() => {
    const gradedRows = rows.filter((r) => r.status === 'graded');
    const pendingRows = rows.filter((r) => r.status === 'pending_review');
    const avgPercentage =
      gradedRows.length > 0
        ? Math.round(
            gradedRows.reduce((sum, r) => sum + Number(r.percentage || 0), 0) / gradedRows.length
          )
        : null;
    return {
      total: rows.length,
      graded: gradedRows.length,
      pending: pendingRows.length,
      avgPercentage,
    };
  }, [rows]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="space-y-1.5">
          <div className="h-7 w-56 rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70 animate-pulse" />
          <div className="h-4 w-72 rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70 animate-pulse" />
        </div>
        <StatsSkeletonGrid count={3} />
        <TableSkeletonRows rows={5} columns={6} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
          نتائجي في الامتحانات والواجبات
        </h1>
        <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
          تابع درجاتك وملاحظات المعلم على إجاباتك المقالية أولاً بأول
        </p>
      </div>

      {rows.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="surface-card rounded-2xl p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">إجمالي المحاولات</p>
              <p className="text-2xl font-extrabold tabular-nums text-zinc-900 dark:text-white mt-1.5">
                {summary.total}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center">
              <ClipboardCheck className="w-5 h-5" />
            </span>
          </div>

          <div className="surface-card rounded-2xl p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">
                تم التصحيح / قيد المراجعة
              </p>
              <p className="text-2xl font-extrabold tabular-nums text-zinc-900 dark:text-white mt-1.5">
                {summary.graded}{' '}
                <span className="text-xs font-bold text-amber-600 dark:text-amber-400">
                  / {summary.pending} معلق
                </span>
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </span>
          </div>

          <div className="surface-card rounded-2xl p-5 flex items-center justify-between">
            <div>
              <p className="text-xs font-bold text-zinc-500 dark:text-zinc-400">متوسط نسب النجاح</p>
              <p className="text-2xl font-extrabold tabular-nums text-brand-primary mt-1.5">
                {summary.avgPercentage !== null ? `${summary.avgPercentage}%` : '—'}
              </p>
            </div>
            <span className="w-11 h-11 rounded-2xl bg-violet-500/10 text-violet-600 dark:text-violet-400 ring-1 ring-inset ring-violet-500/20 flex items-center justify-center">
              <TrendingUp className="w-5 h-5" />
            </span>
          </div>
        </div>
      )}

      {rows.length === 0 ? (
        <div className="surface-card rounded-3xl p-12 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
            <Award className="w-7 h-7" />
          </div>
          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold tracking-tight text-zinc-900 dark:text-zinc-100">
              لم تقم بأداء أي امتحان أو واجب بعد
            </h3>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto">
              ابدأ بمشاهدة محاضراتك وحل الواجبات والاختبارات لتظهر جميع نتائجك هنا.
            </p>
          </div>
          <Link
            to="/student"
            className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20"
          >
            <BookOpen className="w-4 h-4" />
            <span>الذهاب إلى كورساتي</span>
          </Link>
        </div>
      ) : (
        <>
          {/* Mobile Card List */}
          <div className="md:hidden space-y-3">
            {rows.map((sub) => {
              const exam = sub.assessments;
              return (
                <div key={sub.id} className="surface-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-extrabold text-sm text-zinc-900 dark:text-zinc-50 leading-snug">
                        {exam?.title || 'اختبار'}
                      </p>
                      {exam?.courses?.title && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                          {exam.courses.title}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 text-[11px] font-bold">
                      {exam?.type === 'homework' ? 'واجب' : 'امتحان'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
                    <div>
                      {sub.status === 'graded' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>تم التصحيح</span>
                        </span>
                      ) : sub.status === 'pending_review' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-[11px] font-bold">
                          <Clock className="w-3.5 h-3.5" />
                          <span>بانتظار التصحيح</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-[11px] font-bold">
                          <PlayCircle className="w-3.5 h-3.5" />
                          <span>قيد الحل</span>
                        </span>
                      )}
                    </div>

                    {sub.status !== 'in_progress' && (
                      <div className="flex items-center gap-2 tabular-nums">
                        <span className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50">
                          {sub.total_score} / {sub.max_possible_score}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-xs font-extrabold">
                          {sub.percentage}%
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {formatArabicDate(sub.submitted_at || sub.started_at, true)}
                    </span>

                    {sub.status === 'in_progress' && exam ? (
                      <Link
                        to={`/student/assessments/${exam.id}`}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full bg-brand-primary text-white text-xs font-bold shadow-sm"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>استكمال</span>
                      </Link>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setReviewSubmissionId(sub.id)}
                        className="inline-flex items-center gap-1.5 px-4 h-9 rounded-full border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 text-xs font-bold transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5 text-brand-primary" />
                        <span>مراجعة الإجابات</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right text-sm">
                <thead className="bg-zinc-50/80 dark:bg-zinc-900/70 text-xs font-extrabold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200/80 dark:border-white/[0.08]">
                  <tr>
                    <th className="px-5 py-4">الاختبار / الواجب</th>
                    <th className="px-5 py-4">النوع</th>
                    <th className="px-5 py-4">الحالة</th>
                    <th className="px-5 py-4">الدرجة</th>
                    <th className="px-5 py-4">النسبة</th>
                    <th className="px-5 py-4">التاريخ</th>
                    <th className="px-5 py-4">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                  {rows.map((sub) => {
                    const exam = sub.assessments;
                    return (
                      <tr
                        key={sub.id}
                        className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-5 py-4">
                          <p className="font-extrabold text-zinc-900 dark:text-zinc-50">
                            {exam?.title || 'اختبار'}
                          </p>
                          {exam?.courses?.title && (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                              {exam.courses.title}
                            </p>
                          )}
                        </td>

                        <td className="px-5 py-4">
                          <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-700 dark:text-zinc-300 text-xs font-bold">
                            {exam?.type === 'homework' ? 'واجب' : 'امتحان'}
                          </span>
                        </td>

                        <td className="px-5 py-4">
                          {sub.status === 'graded' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-bold">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>تم التصحيح</span>
                            </span>
                          ) : sub.status === 'pending_review' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/20 text-xs font-bold">
                              <Clock className="w-3.5 h-3.5" />
                              <span>بانتظار التصحيح</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 text-xs font-bold">
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>قيد الحل</span>
                            </span>
                          )}
                        </td>

                        <td className="px-5 py-4 font-extrabold tabular-nums text-zinc-900 dark:text-zinc-50">
                          {sub.status === 'in_progress'
                            ? '—'
                            : `${sub.total_score} / ${sub.max_possible_score}`}
                        </td>

                        <td className="px-5 py-4 font-extrabold tabular-nums text-brand-primary">
                          {sub.status === 'in_progress' ? '—' : `${sub.percentage}%`}
                        </td>

                        <td className="px-5 py-4 text-xs text-zinc-500 dark:text-zinc-400">
                          {formatArabicDate(sub.submitted_at || sub.started_at, true)}
                        </td>

                        <td className="px-5 py-4">
                          {sub.status === 'in_progress' && exam ? (
                            <Link
                              to={`/student/assessments/${exam.id}`}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-brand-primary text-white text-xs font-bold"
                            >
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>استكمال</span>
                            </Link>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setReviewSubmissionId(sub.id)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 hover:border-brand-primary/50 text-xs font-bold transition-colors"
                            >
                              <Eye className="w-3.5 h-3.5 text-brand-primary" />
                              <span>مراجعة الإجابات</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <SubmissionReviewModal
        submissionId={reviewSubmissionId}
        onClose={() => setReviewSubmissionId(null)}
      />
    </div>
  );
};
