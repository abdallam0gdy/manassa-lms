import React, { useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, ImagePlus, Loader2, Maximize2, Trash2, UploadCloud } from 'lucide-react';
import {
  compressImageToWebP,
  uploadCompressedAssessmentImage,
} from '@/core/utils/imageCompression';
import { formatBytesArabic } from '@/core/utils/egyptianAcademic';
import { ImageLightbox } from '@/core/components/ImageLightbox';
import { useToast } from '@/core/components/ToastProvider';

interface CompressedImageUploaderProps {
  tenantId: string;
  userId: string;
  category: 'questions' | 'options' | 'essays';
  value: string | null;
  onChange: (publicUrl: string | null) => void;
  label?: string;
  compact?: boolean;
}

export const CompressedImageUploader: React.FC<CompressedImageUploaderProps> = ({
  tenantId,
  userId,
  category,
  value,
  onChange,
  label = 'إرفاق صورة (تُضغط تلقائياً إلى WebP)',
  compact = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const toast = useToast();
  const [processing, setProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [statsText, setStatsText] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);

  const processAndUploadFile = async (rawFile: File) => {
    setProcessing(true);
    setErrorText(null);
    let previewUrlToRevoke: string | null = null;

    try {
      const compressed = await compressImageToWebP(rawFile, {
        maxDimension: 1000,
        quality: 0.75,
      });
      previewUrlToRevoke = compressed.previewUrl;

      const publicUrl = await uploadCompressedAssessmentImage({
        compressedFile: compressed.file,
        tenantId,
        userId,
        category,
      });

      setStatsText(
        `WebP (${compressed.width}×${compressed.height}): ${formatBytesArabic(
          compressed.compressedBytes
        )} بدلاً من ${formatBytesArabic(compressed.originalBytes)} (توفير ${
          compressed.savingsPercent
        }%)`
      );
      onChange(publicUrl);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'حدث خطأ أثناء معالجة ورفع الصورة';
      setErrorText(message);
      toast.error(message);
    } finally {
      if (previewUrlToRevoke) {
        URL.revokeObjectURL(previewUrlToRevoke);
      }
      setProcessing(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawFile = e.target.files?.[0];
    if (!rawFile) return;
    await processAndUploadFile(rawFile);
  };

  const handleDrop = async (e: React.DragEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (processing) return;
    const droppedFile = e.dataTransfer.files?.[0];
    if (!droppedFile) return;
    await processAndUploadFile(droppedFile);
  };

  return (
    <div className="space-y-2">
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif"
        onChange={handleFileChange}
        className="hidden"
      />

      {!value ? (
        <button
          type="button"
          disabled={processing}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            if (!processing) setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => void handleDrop(e)}
          className={`group w-full rounded-2xl border-2 border-dashed transition-all ${
            isDragging
              ? 'border-brand-primary bg-brand-primary/[0.06] ring-4 ring-brand-primary/10'
              : 'border-zinc-200 dark:border-white/[0.12] hover:border-brand-primary/60 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-brand-primary/[0.03]'
          } ${
            compact
              ? 'px-3.5 py-2.5 flex items-center justify-center gap-2 text-xs'
              : 'px-5 py-6 flex flex-col items-center justify-center gap-2.5 text-sm'
          } text-zinc-600 dark:text-zinc-300 disabled:opacity-60`}
        >
          {processing ? (
            <>
              <div className="w-9 h-9 rounded-xl bg-brand-primary/10 text-brand-primary flex items-center justify-center">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <span className="font-bold">جاري ضغط الصورة إلى WebP ورفعها...</span>
            </>
          ) : compact ? (
            <>
              <ImagePlus className="w-4 h-4 text-brand-primary shrink-0" />
              <span className="font-semibold">{label}</span>
            </>
          ) : (
            <>
              <div className="w-11 h-11 rounded-2xl bg-brand-primary/10 text-brand-primary ring-1 ring-inset ring-brand-primary/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                <UploadCloud className="w-5 h-5" />
              </div>
              <div className="text-center space-y-0.5">
                <p className="font-bold text-zinc-800 dark:text-zinc-100">{label}</p>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  اسحب الصورة وأفلتها هنا أو اضغط للاختيار من جهازك (JPG, PNG, WebP, HEIC)
                </p>
              </div>
            </>
          )}
        </button>
      ) : (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-white/[0.08] bg-zinc-50/70 dark:bg-zinc-900/60 p-3">
          <div className="flex items-center gap-3.5">
            <img
              src={value}
              alt="معاينة الصورة المرفوعة"
              onClick={() => setZoomOpen(true)}
              className={`${
                compact ? 'w-12 h-12' : 'w-20 h-20'
              } object-cover rounded-xl border border-zinc-200 dark:border-white/10 bg-white cursor-zoom-in shrink-0`}
            />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>تم ضغط ورفع الصورة بنجاح (WebP)</span>
              </p>
              {statsText && (
                <p className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400 mt-1 leading-relaxed">
                  {statsText}
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <button
                  type="button"
                  onClick={() => setZoomOpen(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-white/10 hover:border-brand-primary transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>تكبير</span>
                </button>
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={processing}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-white/10 hover:border-brand-primary transition-colors"
                >
                  {processing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'تغيير'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onChange(null);
                    setStatsText(null);
                    setErrorText(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {errorText && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{errorText}</span>
        </div>
      )}

      {zoomOpen && value && (
        <ImageLightbox imageUrl={value} alt={label} onClose={() => setZoomOpen(false)} />
      )}
    </div>
  );
};
