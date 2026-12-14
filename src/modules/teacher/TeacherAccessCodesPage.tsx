import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { AccessCode, Course } from '@/core/types/database';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';
import { Modal } from '@/core/components/Modal';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { useToast } from '@/core/components/ToastProvider';

interface EnrichedAccessCode extends AccessCode {
  courses: { title: string } | null;
  profiles: { full_name: string; phone: string } | null;
}

const READABLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CARDS_PER_A4_PAGE = 18; // 3 columns x 6 rows fits cleanly on A4 portrait without splitting cards

function sanitizeCodePrefix(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8);
}

function generateReadableCode(prefix: string): string {
  const cleanPrefix = sanitizeCodePrefix(prefix);
  let randomPart = '';
  const randomValues = new Uint8Array(8);
  crypto.getRandomValues(randomValues);
  for (let i = 0; i < 8; i++) {
    randomPart += READABLE_ALPHABET[randomValues[i] % READABLE_ALPHABET.length];
  }
  const formattedRandom = `${randomPart.slice(0, 4)}-${randomPart.slice(4, 8)}`;
  return cleanPrefix ? `${cleanPrefix}-${formattedRandom}` : formattedRandom;
}

function chunkArray<T>(items: T[], chunkSize: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    pages.push(items.slice(i, i + chunkSize));
  }
  return pages;
}

function escapeCsvCell(val: string): string {
  // Neutralize Excel formula injection (=, +, -, @) on user-supplied values
  const safe = /^[=+\-@]/.test(val) ? `'${val}` : val;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const TeacherAccessCodesPage: React.FC = () => {
  const { tenant } = useTenant();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [filterCourseId, setFilterCourseId] = useState<string>('all');
  const [filterBatch, setFilterBatch] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | 'unused' | 'used'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [printPreviewMode, setPrintPreviewMode] = useState(false);

  // Bulk Generate Modal State
  const [generateModalOpen, setGenerateModalOpen] = useState(false);
  const [targetCourseId, setTargetCourseId] = useState('');
  const [prefix, setPrefix] = useState('VIP');
  const [batchLabel, setBatchLabel] = useState('');
  const [quantity, setQuantity] = useState(30);
  const [generating, setGenerating] = useState(false);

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

  const { data: codes = [], isLoading } = useQuery<EnrichedAccessCode[]>({
    queryKey: ['teacher-access-codes', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('access_codes')
        .select(
          `
          *,
          courses ( title ),
          profiles:used_by ( full_name, phone )
        `
        )
        .eq('tenant_id', tenant.id)
        .order('created_at', { ascending: false })
        .limit(1000);
      if (error || !data) return [];
      return data as unknown as EnrichedAccessCode[];
    },
  });

  const distinctBatches = useMemo(() => {
    const set = new Set<string>();
    codes.forEach((c) => {
      if (c.batch_label?.trim()) set.add(c.batch_label.trim());
    });
    return Array.from(set);
  }, [codes]);

  const filteredCodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return codes.filter((item) => {
      if (filterCourseId !== 'all' && item.course_id !== filterCourseId) return false;
      if (filterBatch !== 'all' && (item.batch_label || '').trim() !== filterBatch) return false;
      if (filterStatus === 'unused' && item.is_used) return false;
      if (filterStatus === 'used' && !item.is_used) return false;
      if (q) {
        const matchCode = item.code.toLowerCase().includes(q);
        const matchBatch = (item.batch_label || '').toLowerCase().includes(q);
        const matchStudent =
          item.profiles?.full_name.toLowerCase().includes(q) ||
          item.profiles?.phone.includes(q);
        if (!matchCode && !matchBatch && !matchStudent) return false;
      }
      return true;
    });
  }, [codes, filterCourseId, filterBatch, filterStatus, searchQuery]);

  // For A4 card printing, print unused codes in current filter (or all filtered if user explicitly filtered used)
  const printableCodes = useMemo(() => {
    if (filterStatus === 'used') return filteredCodes;
    return filteredCodes.filter((c) => !c.is_used);
  }, [filteredCodes, filterStatus]);

  const printablePages = useMemo(
    () => chunkArray(printableCodes, CARDS_PER_A4_PAGE),
    [printableCodes]
  );

  const openGenerateModal = () => {
    if (courses.length === 0) {
      toast.error('يرجى إنشاء كورس أولاً قبل توليد أكواد التفعيل');
      return;
    }
    setTargetCourseId(filterCourseId !== 'all' ? filterCourseId : courses[0].id);
    setGenerateModalOpen(true);
  };

  const handleBulkGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetCourseId) {
      toast.error('يرجى اختيار الكورس');
      return;
    }
    const safeQty = Math.max(1, Math.min(500, Math.floor(Number(quantity || 1))));
    const finalBatchLabel =
      batchLabel.trim() || `دفعة ${new Date().toLocaleDateString('ar-EG')}`;

    setGenerating(true);
    try {
      const existingUpperCodes = new Set(codes.map((c) => c.code.toUpperCase()));
      let inserted = false;
      let lastError: Error | null = null;

      // Retry up to 3 times if a random code ever collides with an existing tenant code in DB
      for (let attempt = 0; attempt < 3 && !inserted; attempt++) {
        const uniqueBatch = new Set<string>();
        while (uniqueBatch.size < safeQty) {
          const candidate = generateReadableCode(prefix);
          if (!existingUpperCodes.has(candidate.toUpperCase())) {
            uniqueBatch.add(candidate);
          }
        }

        const rows = Array.from(uniqueBatch).map((codeStr) => ({
          tenant_id: tenant.id,
          course_id: targetCourseId,
          code: codeStr,
          batch_label: finalBatchLabel,
          is_used: false,
        }));

        const { error } = await supabase.from('access_codes').insert(rows);
        if (!error) {
          inserted = true;
        } else if (error.code === '23505') {
          lastError = new Error(error.message);
        } else {
          throw error;
        }
      }

      if (!inserted) {
        throw lastError || new Error('تعذر توليد أكواد فريدة، يرجى المحاولة مرة أخرى');
      }

      toast.success(`تم توليد ${safeQty} كود تفعيل جديد بنجاح!`);
      setGenerateModalOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['teacher-access-codes'] }),
        queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats'] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر توليد الأكواد');
    } finally {
      setGenerating(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredCodes.length === 0) {
      toast.error('لا توجد أكواد مطابقة للتصدير');
      return;
    }

    const headers = [
      'الكود',
      'الكورس',
      'اسم الدفعة',
      'الحالة',
      'اسم الطالب المستخدم',
      'هاتف الطالب',
      'تاريخ التفعيل',
    ].map(escapeCsvCell);

    const lines = filteredCodes.map((row) =>
      [
        escapeCsvCell(row.code),
        escapeCsvCell(row.courses?.title || ''),
        escapeCsvCell(row.batch_label || ''),
        escapeCsvCell(row.is_used ? 'مستخدم' : 'متاح'),
        escapeCsvCell(row.profiles?.full_name || ''),
        escapeCsvCell(row.profiles?.phone || ''),
        escapeCsvCell(row.used_at ? formatArabicDate(row.used_at, true) : ''),
      ].join(',')
    );

    // UTF-8 BOM (\uFEFF) ensures Microsoft Excel renders Arabic columns cleanly without mojibake
    const csvContent = '\uFEFF' + [headers.join(','), ...lines].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `access-codes-${tenant.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`تم تصدير ${filteredCodes.length} كود بصيغة CSV (متوافق مع Excel بالعربية)`);
  };

  const handlePrintA4 = () => {
    if (printableCodes.length === 0) {
      toast.error('لا توجد أكواد متاحة للطباعة في الفلتر الحالي');
      return;
    }
    setPrintPreviewMode(true);
    window.setTimeout(() => {
      window.print();
    }, 150);
  };

  const handleCopyCode = async (item: EnrichedAccessCode) => {
    try {
      await navigator.clipboard.writeText(item.code);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      toast.error('تعذر نسخ الكود');
    }
  };

  const handleDeleteUnusedCode = async (item: EnrichedAccessCode) => {
    if (item.is_used) {
      toast.error('لا يمكن حذف كود تم استخدامه بالفعل؛ يمكنك إلغاء اشتراك الطالب من صفحة الطلاب');
      return;
    }
    if (!window.confirm(`هل تريد حذف الكود ${item.code}؟`)) return;
    const { error } = await supabase
      .from('access_codes')
      .delete()
      .eq('id', item.id)
      .eq('tenant_id', tenant.id);
    if (error) {
      toast.error('تعذر حذف الكود');
      return;
    }
    toast.success('تم حذف الكود');
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['teacher-access-codes'] }),
      queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats'] }),
    ]);
  };

  const previewPrefix = sanitizeCodePrefix(prefix);
  const codeFormatPreview = previewPrefix ? `${previewPrefix}-K7M2-9P4Q` : 'K7M2-9P4Q';

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Screen Controls (Hidden during @media print) */}
      <div className="no-print space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-black text-slate-900 dark:text-white">
              إدارة أكواد التفعيل والطباعة
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              ولّد دفعات الأكواد للكورسات، صدّرها لملف Excel (CSV)، أو اطبعها ككروت A4 جاهزة للقص
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold hover:border-brand-primary transition-colors"
            >
              <Download className="w-4 h-4 text-brand-primary" />
              <span>تصدير CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setPrintPreviewMode((p) => !p)}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-bold hover:border-brand-primary transition-colors"
            >
              <Printer className="w-4 h-4 text-brand-primary" />
              <span>{printPreviewMode ? 'عرض الجدول' : 'معاينة كروت A4'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 text-white text-xs sm:text-sm font-extrabold hover:opacity-95 transition-opacity"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة A4 ({printableCodes.length})</span>
            </button>

            <button
              type="button"
              onClick={openGenerateModal}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
              <span>توليد دفعة أكواد</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث بالكود، اسم الدفعة، أو اسم/رقم الطالب..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white pr-10 pl-4 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
            />
          </div>

          <select
            value={filterCourseId}
            onChange={(e) => setFilterCourseId(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
          >
            <option value="all">جميع الكورسات</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>

          <select
            value={filterBatch}
            onChange={(e) => setFilterBatch(e.target.value)}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
          >
            <option value="all">جميع الدفعات</option>
            {distinctBatches.map((batch) => (
              <option key={batch} value={batch}>
                {batch}
              </option>
            ))}
          </select>

          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'unused' | 'used')}
            className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
          >
            <option value="all">كل الحالات ({codes.length})</option>
            <option value="unused">متاح غير مستخدم</option>
            <option value="used">مستخدم فقط</option>
          </select>
        </div>

        {/* Standard Screen Table (when not in Print Preview mode) */}
        {!printPreviewMode &&
          (isLoading ? (
            <LoadingScreen fullScreen={false} message="جاري تحميل أكواد التفعيل..." />
          ) : filteredCodes.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center space-y-3">
              <KeyRound className="w-11 h-11 text-slate-400 mx-auto" />
              <p className="font-extrabold">لا توجد أكواد مطابقة لمعايير البحث</p>
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/80 text-xs font-extrabold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3.5">كود التفعيل</th>
                      <th className="px-4 py-3.5">الكورس</th>
                      <th className="px-4 py-3.5">الدفعة</th>
                      <th className="px-4 py-3.5">الحالة</th>
                      <th className="px-4 py-3.5">استُخدم بواسطة</th>
                      <th className="px-4 py-3.5">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredCodes.map((item) => (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="px-4 py-3">
                          <span
                            dir="ltr"
                            className="inline-block font-mono text-xs sm:text-sm font-black px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 tracking-wider"
                          >
                            {item.code}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-bold max-w-xs truncate text-slate-900 dark:text-white">
                          {item.courses?.title || '—'}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                          {item.batch_label || '—'}
                        </td>
                        <td className="px-4 py-3">
                          {item.is_used ? (
                            <span className="px-2.5 py-1 rounded-full bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold">
                              مستخدم
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold">
                              متاح
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {item.is_used && item.profiles ? (
                            <div>
                              <p className="font-bold text-slate-900 dark:text-white">
                                {item.profiles.full_name}
                              </p>
                              <p className="text-slate-500 dark:text-slate-400">
                                {item.profiles.phone} • {formatArabicDate(item.used_at, true)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(item)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold hover:border-brand-primary transition-colors"
                            >
                              {copiedId === item.id ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                                  <span>تم النسخ</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>نسخ</span>
                                </>
                              )}
                            </button>
                            {!item.is_used && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteUnusedCode(item)}
                                className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                                title="حذف الكود"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
      </div>

      {/* Print-Ready Monochrome A4 Cuttable Cards Grid (Paginated 18 cards = 3x6 per A4 sheet!) */}
      <div className={printPreviewMode ? 'block' : 'hidden print-only'}>
        <div className="bg-white text-black p-4 sm:p-6 rounded-2xl border border-slate-300 print:border-0 print:p-0 print:rounded-none">
          <div className="no-print mb-4 pb-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-bold text-slate-700">
              معاينة طباعة A4 أبيض وأسود — {printableCodes.length} كارت ({printablePages.length}{' '}
              {printablePages.length === 1 ? 'صفحة A4' : 'صفحات A4'}، 18 كارت لكل صفحة دون تقطيع)
            </p>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-black text-white text-xs font-extrabold hover:bg-slate-800"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>إرسال للطابعة الآن</span>
            </button>
          </div>

          <div className="space-y-6 print:space-y-0">
            {printablePages.map((pageCards, pageIdx) => (
              <div
                key={pageIdx}
                className={`print-page grid grid-cols-2 sm:grid-cols-3 gap-3 ${
                  pageIdx < printablePages.length - 1 ? 'print-page-break' : ''
                }`}
              >
                {pageCards.map((card) => (
                  <div
                    key={card.id}
                    className="print-card border-2 border-dashed border-black rounded-lg p-3 text-center bg-white text-black flex flex-col justify-between min-h-[124px]"
                  >
                    <div className="border-b border-black/30 pb-1">
                      <p className="text-xs font-black truncate text-black">{tenant.brand_name}</p>
                      <p className="text-[10px] font-bold truncate mt-0.5 text-black">
                        {card.courses?.title || 'كورس تعليمي'}
                      </p>
                    </div>

                    <div className="my-2 py-1.5 px-2 border border-black rounded bg-white">
                      <p
                        dir="ltr"
                        className="font-mono text-sm font-black tracking-widest text-black select-all"
                      >
                        {card.code}
                      </p>
                    </div>

                    <div className="flex items-center justify-between text-[9px] font-bold text-black">
                      <span className="truncate">{card.batch_label || 'كارت تفعيل'}</span>
                      <span className="shrink-0 mr-1">صالح لمرة واحدة</span>
                    </div>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Bulk Generate Modal */}
      <Modal
        open={generateModalOpen}
        onClose={() => setGenerateModalOpen(false)}
        title="توليد دفعة أكواد تفعيل جديدة"
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleBulkGenerate} className="space-y-4">
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              الكورس المستهدف *
            </label>
            <select
              value={targetCourseId}
              onChange={(e) => setTargetCourseId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
              required
            >
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                بادئة الكود (حروف إنجليزية/أرقام)
              </label>
              <input
                type="text"
                dir="ltr"
                maxLength={8}
                placeholder="PHYS3"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-left text-sm font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-brand-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                عدد الأكواد (1 - 500) *
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2.5 text-sm font-extrabold focus:outline-none focus:ring-2 focus:ring-brand-primary"
                required
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-500 dark:text-slate-400">معاينة شكل الكود:</span>
            <span dir="ltr" className="font-mono font-black text-brand-primary tracking-wider">
              {codeFormatPreview}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              اسم الدفعة / السنتر
            </label>
            <input
              type="text"
              placeholder="مثال: سنتر مدينة نصر - دفعة أكتوبر"
              value={batchLabel}
              onChange={(e) => setBatchLabel(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setGenerateModalOpen(false)}
              className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs sm:text-sm font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold disabled:opacity-60"
            >
              {generating && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>توليد الأكواد الآن</span>
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
