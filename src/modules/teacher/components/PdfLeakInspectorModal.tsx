import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  Loader2,
  MessageCircle,
  Phone,
  ScanSearch,
  Search,
  ShieldAlert,
  ShieldCheck,
  UploadCloud,
  UserCheck,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { Modal } from '@/core/components/Modal';
import {
  inspectLeakedPdfFile,
  type InspectedLeakResult,
} from '@/core/utils/pdfWatermark';
import { getGradeLabel, normalizeEgyptianPhone } from '@/core/utils/egyptianAcademic';
import type { GradeLevel } from '@/core/types/database';

interface PdfLeakInspectorModalProps {
  open: boolean;
  onClose: () => void;
}

interface DbLookupRecord {
  watermark_code: string;
  downloaded_at: string;
  student_id: string;
  student_name: string;
  student_phone: string;
  parent_phone: string | null;
  grade_level: GradeLevel;
  lesson_title: string;
  course_title: string;
}

interface InspectionReport {
  source: 'file' | 'code';
  fileName?: string;
  embedded?: InspectedLeakResult;
  dbRecord?: DbLookupRecord | null;
  dbError?: string | null;
}

function formatArabicDateTime(iso: string | null | undefined): string {
  if (!iso) return 'غير محدد';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ar-EG', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function buildWhatsAppUrl(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = normalizeEgyptianPhone(phone).replace(/\D/g, '');
  if (!digits) return null;
  return `https://wa.me/${digits.startsWith('0') ? `2${digits}` : digits}`;
}

export const PdfLeakInspectorModal: React.FC<PdfLeakInspectorModalProps> = ({
  open,
  onClose,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [inspecting, setInspecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<InspectionReport | null>(null);

  const lookupCodeInDatabase = async (
    watermarkCode: string
  ): Promise<{ record: DbLookupRecord | null; error: string | null }> => {
    const clean = watermarkCode.trim().toUpperCase();
    if (!clean) return { record: null, error: 'كود البصمة فارغ' };

    const { data, error: rpcError } = await supabase.rpc('lookup_pdf_watermark_code', {
      p_watermark_code: clean,
    });

    if (rpcError) {
      return {
        record: null,
        error:
          'تعذر التحقق من سجل قاعدة البيانات (تأكد من تنفيذ ملف security_hardening.sql).',
      };
    }

    const res = data as {
      success: boolean;
      record?: DbLookupRecord;
      message?: string;
    } | null;

    if (!res?.success || !res.record) {
      return {
        record: null,
        error: res?.message || 'لم يُعثر على هذا الكود في سجل تحميلات منصتك.',
      };
    }

    return { record: res.record, error: null };
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setInspecting(true);
    setError(null);
    setReport(null);

    try {
      const embedded = await inspectLeakedPdfFile(file);
      let dbRecord: DbLookupRecord | null = null;
      let dbError: string | null = null;

      if (embedded.watermarkCode) {
        const dbRes = await lookupCodeInDatabase(embedded.watermarkCode);
        dbRecord = dbRes.record;
        dbError = dbRes.error;
      }

      setReport({
        source: 'file',
        fileName: file.name,
        embedded,
        dbRecord,
        dbError,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فحص ملف الـ PDF');
    } finally {
      setInspecting(false);
    }
  };

  const handleManualLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = manualCode.trim().toUpperCase();
    if (!clean) {
      setError('يرجى إدخال كود البصمة (مثل: MNS-XXXX-XXXX)');
      return;
    }

    setInspecting(true);
    setError(null);
    setReport(null);

    try {
      const dbRes = await lookupCodeInDatabase(clean);
      setReport({
        source: 'code',
        dbRecord: dbRes.record,
        dbError: dbRes.error,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر البحث عن الكود');
    } finally {
      setInspecting(false);
    }
  };

  const hasMatch = Boolean(report?.dbRecord || report?.embedded?.found);
  const displayName = report?.dbRecord?.student_name || report?.embedded?.studentName || 'غير متوفر';
  const displayPhone = report?.dbRecord?.student_phone || report?.embedded?.studentPhone || 'غير متوفر';
  const displayParentPhone = report?.dbRecord?.parent_phone || null;
  const displayCode = report?.dbRecord?.watermark_code || report?.embedded?.watermarkCode || manualCode.trim().toUpperCase();
  const displayLesson = report?.dbRecord?.lesson_title || report?.embedded?.lessonTitle || 'غير متوفر';
  const displayCourse = report?.dbRecord?.course_title || null;
  const displayTimestamp = report?.dbRecord?.downloaded_at || report?.embedded?.downloadedAt || null;
  const studentWaUrl = buildWhatsAppUrl(report?.dbRecord?.student_phone || report?.embedded?.studentPhone);
  const parentWaUrl = buildWhatsAppUrl(displayParentPhone);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="كاشف تسريب المذكرات (الفحص الجنائي)"
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-5">
        <div className="rounded-2xl bg-brand-primary/[0.07] border border-brand-primary/20 p-4 flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
            <ScanSearch className="w-5 h-5" />
          </div>
          <div className="space-y-1 text-xs leading-relaxed">
            <p className="font-extrabold text-zinc-900 dark:text-zinc-50">
              اكشف هوية الطالب الذي سرّب أي مذكرة PDF في ثوانٍ
            </p>
            <p className="text-zinc-600 dark:text-zinc-300">
              اسحب ملف الـ PDF المسرّب هنا لاستخراج البصمة الجنائية الخفية المدمجة داخله، أو أدخل كود
              البصمة الظاهر على الصفحات (مثل <span dir="ltr" className="font-mono font-bold">MNS-...</span>)
              للمطابقة الفورية مع سجل تحميلات المنصة.
            </p>
          </div>
        </div>

        {/* Option 1: Drop / Upload Leaked PDF File */}
        <label className="cursor-pointer block rounded-2xl border-2 border-dashed border-zinc-300 dark:border-white/15 hover:border-brand-primary/60 bg-zinc-50/70 dark:bg-zinc-900/50 px-5 py-6 text-center transition-colors">
          <div className="flex flex-col items-center gap-2">
            {inspecting ? (
              <>
                <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
                <span className="text-xs font-extrabold text-zinc-700 dark:text-zinc-200">
                  جاري فحص بيانات الملف والبصمة الجنائية...
                </span>
              </>
            ) : (
              <>
                <div className="w-11 h-11 rounded-2xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                  <UploadCloud className="w-5 h-5" />
                </div>
                <span className="text-sm font-extrabold text-zinc-900 dark:text-zinc-100">
                  اضغط لرفع ملف المذكرة المسرّبة (PDF)
                </span>
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  يتم الفحص محلياً في متصفحك ثم تُطابق البصمة مع قاعدة بيانات منصتك
                </span>
              </>
            )}
          </div>
          <input
            type="file"
            accept="application/pdf,.pdf"
            disabled={inspecting}
            onChange={handleFileChange}
            className="hidden"
          />
        </label>

        {/* Option 2: Manual Watermark Code Lookup */}
        <form onSubmit={handleManualLookup} className="space-y-2">
          <label className="block text-xs font-extrabold text-zinc-700 dark:text-zinc-300">
            أو ابحث مباشرة بكود البصمة الظاهر على لقطة شاشة (Screenshot):
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                dir="ltr"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                placeholder="MNS-A1B2-C3D4E5"
                className="w-full h-11 rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 pr-10 pl-3.5 text-left font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-brand-primary/25 focus:border-brand-primary"
              />
            </div>
            <button
              type="submit"
              disabled={inspecting || !manualCode.trim()}
              className="px-5 h-11 rounded-xl bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-sm hover:opacity-95 disabled:opacity-50 shrink-0"
            >
              فحص الكود
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 p-3.5 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Inspection Verdict Card */}
        {report && (
          <div
            className={`rounded-2xl border p-4 sm:p-5 space-y-4 ${
              hasMatch
                ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
                : 'border-amber-500/30 bg-amber-500/[0.06]'
            }`}
          >
            {hasMatch ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-emerald-500/20">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <UserCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                        تم تحديد هوية الطالب بنجاح!
                      </p>
                      <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                        {report.dbRecord
                          ? 'موثّق 100% من سجل تحميلات قاعدة البيانات + بصمة الملف'
                          : 'مستخرج من البصمة الجنائية الخفية داخل ملف الـ PDF'}
                      </p>
                    </div>
                  </div>
                  <span
                    dir="ltr"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-600 text-white font-mono text-[11px] font-bold"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>{displayCode || 'VERIFIED'}</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-white/[0.08] p-3 space-y-1">
                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                      اسم الطالب
                    </span>
                    <p className="text-sm font-extrabold text-zinc-950 dark:text-zinc-50">
                      {displayName}
                    </p>
                    {report.dbRecord?.grade_level && (
                      <span className="inline-block text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-primary/10 text-brand-primary">
                        {getGradeLabel(report.dbRecord.grade_level)}
                      </span>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-white/[0.08] p-3 space-y-1">
                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                      رقم هاتف الطالب
                    </span>
                    <p
                      dir="ltr"
                      className="text-sm font-extrabold font-mono text-zinc-950 dark:text-zinc-50 text-right"
                    >
                      {displayPhone}
                    </p>
                    {displayParentPhone && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        ولي الأمر:{' '}
                        <span dir="ltr" className="font-mono font-bold">
                          {displayParentPhone}
                        </span>
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-white/[0.08] p-3 space-y-1">
                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                      المذكرة / المحاضرة
                    </span>
                    <p className="font-extrabold text-zinc-900 dark:text-zinc-100">
                      {displayLesson}
                    </p>
                    {displayCourse && (
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        الكورس: {displayCourse}
                      </p>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-white/[0.08] p-3 space-y-1">
                    <span className="text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
                      تاريخ ووقت التحميل الدقيق
                    </span>
                    <p className="font-extrabold text-zinc-900 dark:text-zinc-100 tabular-nums">
                      {formatArabicDateTime(displayTimestamp)}
                    </p>
                  </div>
                </div>

                {report.dbError && !report.dbRecord && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>ملاحظة السجل: {report.dbError}</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {studentWaUrl && (
                    <a
                      href={studentWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>واتساب الطالب</span>
                    </a>
                  )}
                  {parentWaUrl && (
                    <a
                      href={parentWaUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-amber-600 hover:bg-amber-500 text-white text-xs font-extrabold transition-colors"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>التواصل مع ولي الأمر</span>
                    </a>
                  )}
                  <Link
                    to="/teacher/students"
                    onClick={onClose}
                    className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full border border-zinc-300 dark:border-white/15 bg-white dark:bg-zinc-900 text-zinc-800 dark:text-zinc-100 text-xs font-extrabold hover:border-brand-primary transition-colors"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-brand-primary" />
                    <span>إدارة / حظر الطالب</span>
                  </Link>
                </div>
              </>
            ) : (
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  {report.source === 'file' ? (
                    <FileSearch className="w-5 h-5" />
                  ) : (
                    <ShieldAlert className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-1 text-xs leading-relaxed">
                  <p className="font-extrabold text-amber-800 dark:text-amber-300">
                    {report.source === 'file'
                      ? 'لم يتم العثور على بصمة جنائية رقمية داخل هذا الملف'
                      : 'لم يُعثر على كود البصمة في سجل التحميلات'}
                  </p>
                  <p className="text-zinc-600 dark:text-zinc-300">
                    {report.source === 'file'
                      ? 'قد يكون الملف قد أُعيد طباعته أو تصويره كصور. افحص العلامة المائية المدمجة ببيكسلات أي صفحة واقرأ الكود الظاهر عليها (MNS-...) ثم ابحث عنه في الخانة أعلاه.'
                      : report.dbError || 'تأكد من كتابة الكود بشكل صحيح كما يظهر على الصفحة.'}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};

