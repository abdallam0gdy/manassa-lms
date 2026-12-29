import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Copy,
  Download,
  Hash,
  Info,
  KeyRound,
  LayoutGrid,
  Loader2,
  Palette,
  Plus,
  Printer,
  Scissors,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type { AccessCode, Course } from '@/core/types/database';
import { formatArabicDate } from '@/core/utils/egyptianAcademic';
import { Modal } from '@/core/components/Modal';
import { TableSkeletonRows } from '@/core/components/Skeleton';
import { useToast } from '@/core/components/ToastProvider';
import {
  AccessCodePrintCard,
  type PrintCardDensity,
  type PrintCardFinish,
} from '@/modules/teacher/components/AccessCodePrintCard';

interface EnrichedAccessCode extends AccessCode {
  courses: { title: string } | null;
  profiles: { full_name: string; phone: string } | null;
}

const READABLE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const PRINT_FINISH_OPTIONS: Array<{
  value: PrintCardFinish;
  label: string;
  hint: string;
}> = [
  { value: 'branded', label: 'ملوّن أنيق (موفّر حبر)', hint: 'هيدر بهوية المنصة وخلفية فاتحة' },
  { value: 'dark', label: 'فخم داكن (للمطابع)', hint: 'كارت VIP داكن كامل للكوشيه' },
  { value: 'bw', label: 'أبيض وأسود (اقتصادي)', hint: 'مخصص لطابعات الليزر العادية' },
];

const PRINT_DENSITY_OPTIONS: Array<{
  value: PrintCardDensity;
  count: number;
  label: string;
  gridDesc: string;
}> = [
  { value: '12', count: 12, label: '12 كارت / صفحة', gridDesc: 'كبير (2×6)' },
  { value: '15', count: 15, label: '15 كارت / صفحة', gridDesc: 'متوازن (3×5)' },
  { value: '18', count: 18, label: '18 كارت / صفحة', gridDesc: 'مضغوط (3×6)' },
];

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

  // Print Studio Settings
  const [printFinish, setPrintFinish] = useState<PrintCardFinish>('branded');
  const [printDensity, setPrintDensity] = useState<PrintCardDensity>('15');
  const [showCutGuides, setShowCutGuides] = useState(true);
  const [showSerialNumbers, setShowSerialNumbers] = useState(true);
  const [showBatchOnCard, setShowBatchOnCard] = useState(true);
  const [showFooterMeta, setShowFooterMeta] = useState(true);
  const [cardInstruction, setCardInstruction] = useState('سجّل دخولك بالمنصة وأدخل الكود لتفعيل الكورس');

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

  const cardsPerA4Page = Number(printDensity) || 15;

  const printablePages = useMemo(
    () => chunkArray(printableCodes, cardsPerA4Page),
    [printableCodes, cardsPerA4Page]
  );

  const activeTemplateName =
    tenant.theme_key === 'shazly'
      ? 'تصميم THE COMPASS الملكي (شعار البوصلة)'
      : tenant.theme_key === 'elmourakh'
      ? 'تصميم المؤرخ التراثي (شعار MS والعنبر)'
      : `تصميم ${tenant.brand_name} المخصص`;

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
      toast.success(`تم نسخ الكود (${item.code}) إلى الحافظة`);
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
            <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-zinc-50">
              إدارة أكواد التفعيل والطباعة
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
              ولّد دفعات الأكواد للكورسات، صدّرها لملف Excel (CSV)، أو اطبعها ككروت A4 جاهزة للقص
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-bold hover:border-brand-primary/50 transition-colors"
            >
              <Download className="w-4 h-4 text-brand-primary" />
              <span>تصدير CSV</span>
            </button>

            <button
              type="button"
              onClick={() => setPrintPreviewMode((p) => !p)}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-bold hover:border-brand-primary/50 transition-colors"
            >
              <Printer className="w-4 h-4 text-brand-primary" />
              <span>{printPreviewMode ? 'عرض الجدول' : 'معاينة كروت A4'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrintA4}
              className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full bg-zinc-900 dark:bg-zinc-800 text-white text-xs sm:text-sm font-extrabold hover:opacity-95 transition-opacity tabular-nums"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة A4 ({printableCodes.length})</span>
            </button>

            <button
              type="button"
              onClick={openGenerateModal}
              className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
            >
              <Plus className="w-4 h-4" />
              <span>توليد دفعة أكواد</span>
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="surface-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 rounded-2xl p-4">
          <div className="lg:col-span-2 relative">
            <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="ابحث بالكود، اسم الدفعة، أو اسم/رقم الطالب..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 pr-10 pl-4 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary transition-all"
            />
          </div>

          <select
            value={filterCourseId}
            onChange={(e) => setFilterCourseId(e.target.value)}
            className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
            className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
            className="h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
          >
            <option value="all">كل الحالات ({codes.length})</option>
            <option value="unused">متاح غير مستخدم</option>
            <option value="used">مستخدم فقط</option>
          </select>
        </div>

        {/* Standard Screen Table (when not in Print Preview mode) */}
        {!printPreviewMode &&
          (isLoading ? (
            <TableSkeletonRows rows={6} columns={6} />
          ) : filteredCodes.length === 0 ? (
            <div className="surface-card rounded-3xl p-12 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-zinc-100 dark:bg-white/[0.06] text-zinc-400 flex items-center justify-center mx-auto">
                <KeyRound className="w-7 h-7" />
              </div>
              <div className="space-y-1">
                <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
                  لا توجد أكواد مطابقة لمعايير البحث
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  ولّد دفعة أكواد جديدة أو غيّر فلاتر البحث الحالية.
                </p>
              </div>
              <button
                type="button"
                onClick={openGenerateModal}
                className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20"
              >
                <Plus className="w-4 h-4" />
                <span>توليد دفعة أكواد</span>
              </button>
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="md:hidden space-y-3">
                {filteredCodes.map((item) => (
                  <div key={item.id} className="surface-card rounded-2xl p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        dir="ltr"
                        className="inline-block font-mono text-xs font-extrabold px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.07] text-zinc-900 dark:text-zinc-100 tracking-wider"
                      >
                        {item.code}
                      </span>
                      {item.is_used ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-[11px] font-bold">
                          مستخدم
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-[11px] font-extrabold">
                          متاح
                        </span>
                      )}
                    </div>

                    <div className="space-y-0.5">
                      <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50 truncate">
                        {item.courses?.title || '—'}
                      </p>
                      {item.batch_label && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          الدفعة: {item.batch_label}
                        </p>
                      )}
                    </div>

                    {item.is_used && item.profiles && (
                      <div className="rounded-xl bg-zinc-50 dark:bg-white/[0.03] px-3 py-2 text-[11px]">
                        <p className="font-bold text-zinc-900 dark:text-zinc-100">
                          استخدمه: {item.profiles.full_name}
                        </p>
                        <p className="text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                          {item.profiles.phone} • {formatArabicDate(item.used_at, true)}
                        </p>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-white/[0.06]">
                      <button
                        type="button"
                        onClick={() => void handleCopyCode(item)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50 transition-colors"
                      >
                        {copiedId === item.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span>تم النسخ</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>نسخ الكود</span>
                          </>
                        )}
                      </button>

                      {!item.is_used && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteUnusedCode(item)}
                          className="h-9 w-9 inline-flex items-center justify-center rounded-full border border-rose-500/20 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0"
                          title="حذف الكود"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block surface-card rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-sm">
                    <thead className="bg-zinc-50/80 dark:bg-zinc-900/70 text-xs font-extrabold text-zinc-500 dark:text-zinc-400 border-b border-zinc-200/80 dark:border-white/[0.08]">
                      <tr>
                        <th className="px-5 py-4">كود التفعيل</th>
                        <th className="px-5 py-4">الكورس</th>
                        <th className="px-5 py-4">الدفعة</th>
                        <th className="px-5 py-4">الحالة</th>
                        <th className="px-5 py-4">استُخدم بواسطة</th>
                        <th className="px-5 py-4">إجراءات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                      {filteredCodes.map((item) => (
                        <tr
                          key={item.id}
                          className="hover:bg-zinc-50/70 dark:hover:bg-white/[0.02] transition-colors"
                        >
                          <td className="px-5 py-3.5">
                            <span
                              dir="ltr"
                              className="inline-block font-mono text-xs sm:text-sm font-extrabold px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-white/[0.07] text-zinc-900 dark:text-zinc-100 tracking-wider"
                            >
                              {item.code}
                            </span>
                          </td>
                          <td className="px-5 py-3.5 font-bold max-w-xs truncate text-zinc-900 dark:text-zinc-50">
                            {item.courses?.title || '—'}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-zinc-500 dark:text-zinc-400">
                            {item.batch_label || '—'}
                          </td>
                          <td className="px-5 py-3.5">
                            {item.is_used ? (
                              <span className="px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-white/[0.06] text-zinc-600 dark:text-zinc-300 text-xs font-bold">
                                مستخدم
                              </span>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 ring-1 ring-inset ring-emerald-500/20 text-xs font-extrabold">
                                متاح
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-xs">
                            {item.is_used && item.profiles ? (
                              <div>
                                <p className="font-bold text-zinc-900 dark:text-zinc-50">
                                  {item.profiles.full_name}
                                </p>
                                <p className="text-zinc-500 dark:text-zinc-400 tabular-nums">
                                  {item.profiles.phone} • {formatArabicDate(item.used_at, true)}
                                </p>
                              </div>
                            ) : (
                              <span className="text-zinc-400">—</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleCopyCode(item)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full border border-zinc-200 dark:border-white/10 text-xs font-bold hover:border-brand-primary/50 transition-colors"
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
                                  className="p-1.5 rounded-full text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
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
            </>
          ))}
      </div>

      {/* Branded Print Studio & A4 Cuttable Cards Grid */}
      <div className={printPreviewMode ? 'block space-y-5 print:space-y-0' : 'hidden print-only'}>
        {/* Print Studio Controls (Hidden in actual @media print) */}
        <div className="no-print surface-card rounded-3xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary text-[11px] font-extrabold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{activeTemplateName}</span>
                </span>
                <span className="text-xs font-bold text-zinc-500 dark:text-zinc-400 tabular-nums">
                  {printableCodes.length} كارت • {printablePages.length}{' '}
                  {printablePages.length === 1 ? 'صفحة A4' : 'صفحات A4'}
                </span>
              </div>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                تم تخصيص تصميم الكروت تلقائياً بهوية وشعار منصتك — خصّص نمط الطباعة والكثافة ثم اطبع أو احفظ كـ PDF
              </p>
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={printableCodes.length === 0}
              className="inline-flex items-center gap-2 px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>طباعة / حفظ PDF الآن</span>
            </button>
          </div>

          {/* Row 1: Print Finish & Sheet Density */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
                <Palette className="w-3.5 h-3.5 text-brand-primary" />
                <span>نمط وألوان الطباعة</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {PRINT_FINISH_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrintFinish(opt.value)}
                    className={`rounded-xl p-2.5 text-right border transition-all cursor-pointer ${
                      printFinish === opt.value
                        ? 'border-brand-primary bg-brand-primary/[0.08] ring-1 ring-brand-primary/30'
                        : 'border-zinc-200/80 dark:border-white/10 hover:border-brand-primary/40'
                    }`}
                  >
                    <p className="text-[11px] sm:text-xs font-extrabold text-zinc-900 dark:text-zinc-100 leading-snug">
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                      {opt.hint}
                    </p>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
                <LayoutGrid className="w-3.5 h-3.5 text-brand-primary" />
                <span>مقاس وعدد الكروت في ورقة A4</span>
              </label>
              <div className="grid grid-cols-3 gap-2">
                {PRINT_DENSITY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrintDensity(opt.value)}
                    className={`rounded-xl p-2.5 text-right border transition-all cursor-pointer ${
                      printDensity === opt.value
                        ? 'border-brand-primary bg-brand-primary/[0.08] ring-1 ring-brand-primary/30'
                        : 'border-zinc-200/80 dark:border-white/10 hover:border-brand-primary/40'
                    }`}
                  >
                    <p className="text-[11px] sm:text-xs font-extrabold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {opt.label}
                    </p>
                    <p className="text-[10px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                      {opt.gridDesc}
                    </p>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Quick Display Toggles + Custom Note */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-1 items-center">
            <div className="lg:col-span-7 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCutGuides((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  showCutGuides
                    ? 'border-brand-primary/50 bg-brand-primary/10 text-brand-primary'
                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>خطوط القص</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSerialNumbers((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  showSerialNumbers
                    ? 'border-brand-primary/50 bg-brand-primary/10 text-brand-primary'
                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <Hash className="w-3.5 h-3.5" />
                <span>ترقيم الكروت (#001)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowBatchOnCard((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  showBatchOnCard
                    ? 'border-brand-primary/50 bg-brand-primary/10 text-brand-primary'
                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <span>اسم الدفعة</span>
              </button>

              <button
                type="button"
                onClick={() => setShowFooterMeta((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 h-9 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                  showFooterMeta
                    ? 'border-brand-primary/50 bg-brand-primary/10 text-brand-primary'
                    : 'border-zinc-200 dark:border-white/10 text-zinc-500 dark:text-zinc-400'
                }`}
              >
                <span>الرابط ورقم الواتساب</span>
              </button>
            </div>

            <div className="lg:col-span-5">
              <input
                type="text"
                value={cardInstruction}
                onChange={(e) => setCardInstruction(e.target.value)}
                maxLength={70}
                placeholder="سطر تعليمات مختصر يظهر أسفل الكود (اختياري)..."
                className="w-full h-9 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/70 text-zinc-900 dark:text-zinc-50 px-3 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>
          </div>

          {printFinish !== 'bw' && (
            <div className="flex items-center gap-2 rounded-xl bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-[11px] font-bold text-amber-800 dark:text-amber-300">
              <Info className="w-4 h-4 shrink-0" />
              <span>
                نصيحة للطباعة الملوّنة: تأكد من تفعيل خيار «رسومات الخلفية / Background graphics» في نافذة الطباعة لظهور ألوان الهيدر والخلفيات بدقة كاملة.
              </span>
            </div>
          )}
        </div>

        {/* Live A4 Paper Sheets */}
        {printableCodes.length === 0 ? (
          <div className="no-print surface-card rounded-3xl p-10 text-center space-y-2">
            <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
              لا توجد أكواد متاحة للطباعة في الفلتر الحالي
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              تأكد من اختيار دفعة أو كورس يحتوي على أكواد غير مستخدمة، أو اختر حالة «مستخدم فقط».
            </p>
          </div>
        ) : (
          <div className="space-y-6 print:space-y-0">
            {printablePages.map((pageCards, pageIdx) => (
              <div
                key={pageIdx}
                className={`print-sheet bg-white text-black p-4 sm:p-6 rounded-2xl border border-zinc-300 shadow-sm ${
                  pageIdx < printablePages.length - 1 ? 'print-page-break' : ''
                }`}
              >
                <div className="no-print mb-3 pb-2 border-b border-zinc-200 flex items-center justify-between text-[11px] font-bold text-zinc-500 tabular-nums">
                  <span>
                    ورقة A4 رقم {pageIdx + 1} من {printablePages.length}
                  </span>
                  <span>
                    {pageCards.length} كارت ({printDensity === '12' ? '2×6' : printDensity === '15' ? '3×5' : '3×6'})
                  </span>
                </div>

                <div
                  className={`print-page grid gap-3 ${
                    printDensity === '12'
                      ? 'print-page-cols-2 grid-cols-1 sm:grid-cols-2'
                      : 'print-page-cols-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {pageCards.map((card, cardIdx) => (
                    <AccessCodePrintCard
                      key={card.id}
                      tenant={tenant}
                      code={card.code}
                      courseTitle={card.courses?.title || 'كورس تعليمي'}
                      batchLabel={card.batch_label}
                      serialNumber={pageIdx * cardsPerA4Page + cardIdx + 1}
                      finish={printFinish}
                      density={printDensity}
                      showCutGuides={showCutGuides}
                      showSerial={showSerialNumbers}
                      showBatch={showBatchOnCard}
                      showFooterMeta={showFooterMeta}
                      customNote={cardInstruction.trim() || undefined}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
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
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              الكورس المستهدف *
            </label>
            <select
              value={targetCourseId}
              onChange={(e) => setTargetCourseId(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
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
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                بادئة الكود (حروف إنجليزية/أرقام)
              </label>
              <input
                type="text"
                dir="ltr"
                maxLength={8}
                placeholder="PHYS3"
                value={prefix}
                onChange={(e) => setPrefix(e.target.value.toUpperCase())}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-left text-sm font-mono font-bold uppercase focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
                عدد الأكواد (1 - 500) *
              </label>
              <input
                type="number"
                min={1}
                max={500}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3 text-sm font-extrabold tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
                required
              />
            </div>
          </div>

          <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/80 dark:border-white/[0.08] px-3.5 py-2.5 flex items-center justify-between text-xs">
            <span className="font-bold text-zinc-500 dark:text-zinc-400">معاينة شكل الكود:</span>
            <span dir="ltr" className="font-mono font-extrabold text-brand-primary tracking-wider">
              {codeFormatPreview}
            </span>
          </div>

          <div>
            <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1.5">
              اسم الدفعة / السنتر
            </label>
            <input
              type="text"
              placeholder="مثال: سنتر مدينة نصر - دفعة أكتوبر"
              value={batchLabel}
              onChange={(e) => setBatchLabel(e.target.value)}
              className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 px-3.5 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-zinc-100 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => setGenerateModalOpen(false)}
              className="px-4 h-10 rounded-full border border-zinc-200 dark:border-white/10 text-xs sm:text-sm font-bold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center gap-2 px-6 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-md shadow-brand-primary/20 disabled:opacity-60"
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
