import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Lock,
  Maximize,
  Minimize,
  RefreshCw,
  ShieldCheck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { supabase } from '@/core/supabase';
import { fetchPrivateFileStream } from '@/core/storage/r2Client';
import {
  drawTiledWatermarkOnCanvas,
  generateWatermarkedPdfBlob,
  loadPdfJs,
} from '@/core/utils/pdfWatermark';
import { useToast } from '@/core/components/ToastProvider';

interface ProtectedPdfViewerModalProps {
  open: boolean;
  onClose: () => void;
  r2Key: string;
  lessonId: string;
  lessonTitle: string;
  allowDownloadHint?: boolean;
  studentId: string;
  studentName: string;
  studentPhone: string;
  tenantSlug: string;
  isStaff?: boolean;
}

interface VendorFullscreenElement extends HTMLDivElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface VendorFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

export const ProtectedPdfViewerModal: React.FC<ProtectedPdfViewerModalProps> = ({
  open,
  onClose,
  r2Key,
  lessonId,
  lessonTitle,
  allowDownloadHint = false,
  studentId,
  studentName,
  studentPhone,
  tenantSlug,
  isStaff = false,
}) => {
  const toast = useToast();
  const shellRef = useRef<VendorFullscreenElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<PDFDocumentProxy | null>(null);
  const loadingTaskRef = useRef<{ destroy: () => Promise<void> } | null>(null);
  const rawBufferRef = useRef<ArrayBuffer | null>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1.15);
  const [renderingPage, setRenderingPage] = useState(false);
  const [allowDownload, setAllowDownload] = useState<boolean>(isStaff || allowDownloadHint);
  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [watermarkPos, setWatermarkPos] = useState<{ top: number; left: number }>({
    top: 18,
    left: 16,
  });

  const watermarkText = `${studentPhone} • ${studentName}`;

  // Dynamic moving watermark inside viewer container (persists in fullscreen!)
  useEffect(() => {
    if (!open) return;
    let timerId: number;
    const shift = () => {
      setWatermarkPos({
        top: Math.floor(14 + Math.random() * 62),
        left: Math.floor(10 + Math.random() * 52),
      });
      timerId = window.setTimeout(shift, Math.floor(5500 + Math.random() * 3000));
    };
    timerId = window.setTimeout(shift, 5500);
    return () => window.clearTimeout(timerId);
  }, [open]);

  // Block Ctrl+S, Ctrl+P, and Escape handling while viewer is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ['s', 'S', 'p', 'P', 'u', 'U'].includes(e.key)) {
        e.preventDefault();
        toast.info('الحفظ أو الطباعة المباشرة معطّلة لحماية حقوق المذكرة');
        return;
      }
      if (e.key === 'Escape' && !isFullscreen) {
        onClose();
      } else if (e.key === 'ArrowLeft') {
        setPageNumber((p) => (numPages > 0 ? Math.min(numPages, p + 1) : p));
      } else if (e.key === 'ArrowRight') {
        setPageNumber((p) => Math.max(1, p - 1));
      }
    };

    const doc = document as VendorFullscreenDocument;
    const onFsChange = () => {
      setIsFullscreen(Boolean(doc.fullscreenElement || doc.webkitFullscreenElement));
    };

    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, [open, onClose, numPages, isFullscreen, toast]);

  // Load authenticated PDF stream into memory (ZERO shareable URLs!)
  const loadDocument = useCallback(async () => {
    if (!open || !r2Key) return;
    setLoading(true);
    setError(null);
    setPageNumber(1);
    setNumPages(0);

    if (pdfDocRef.current) {
      try {
        await pdfDocRef.current.cleanup();
      } catch {
        // Ignore cleanup errors
      }
      pdfDocRef.current = null;
    }
    if (loadingTaskRef.current) {
      try {
        await loadingTaskRef.current.destroy();
      } catch {
        // Ignore cleanup errors
      }
      loadingTaskRef.current = null;
    }
    rawBufferRef.current = null;

    try {
      const streamRes = await fetchPrivateFileStream(r2Key, { lessonId });
      rawBufferRef.current = streamRes.buffer;
      setAllowDownload(isStaff || streamRes.allowDownload);

      const pdfjs = await loadPdfJs();
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(streamRes.buffer.slice(0)),
      });
      loadingTaskRef.current = loadingTask;
      const pdfDoc = await loadingTask.promise;
      pdfDocRef.current = pdfDoc;
      setNumPages(pdfDoc.numPages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر فتح المذكرة المحمية حالياً');
    } finally {
      setLoading(false);
    }
  }, [open, r2Key, lessonId, isStaff]);

  useEffect(() => {
    if (!open) {
      if (pdfDocRef.current) {
        void pdfDocRef.current.cleanup();
        pdfDocRef.current = null;
      }
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
      rawBufferRef.current = null;
      return;
    }
    void loadDocument();
  }, [open, loadDocument]);

  // Render active page to Canvas with baked diagonal watermark over the actual content pixels
  useEffect(() => {
    if (!open || !pdfDocRef.current || !canvasRef.current || numPages === 0) return;

    let cancelled = false;
    const renderCurrentPage = async () => {
      setRenderingPage(true);
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // Ignore cancel errors
          }
        }

        const page = await pdfDocRef.current!.getPage(pageNumber);
        if (cancelled || !canvasRef.current) return;

        // Always oversample at least 2.25x (up to 3x on Retina displays) so text stays razor-sharp even on 1x PC monitors
        const renderOversample = Math.min(Math.max(window.devicePixelRatio || 1, 2.25), 3);
        const baseViewport = page.getViewport({ scale: 1 });
        const maxStageWidth = Math.max(300, Math.min(920, window.innerWidth - 48));
        const fitScale = Math.min(1.45, maxStageWidth / baseViewport.width);
        const cssViewport = page.getViewport({ scale: fitScale * zoom });
        const renderViewport = page.getViewport({
          scale: fitScale * zoom * renderOversample,
        });

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        canvas.width = Math.max(1, Math.floor(renderViewport.width));
        canvas.height = Math.max(1, Math.floor(renderViewport.height));
        canvas.style.width = `${Math.floor(cssViewport.width)}px`;
        canvas.style.height = 'auto';

        // CRITICAL: Force LTR direction on Canvas 2D so <html dir="rtl"> never scrambles pdf.js glyph positioning!
        ctx.save();
        try {
          ctx.direction = 'ltr';
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          const task = page.render({
            canvasContext: ctx,
            viewport: renderViewport,
            canvas,
          });
          renderTaskRef.current = task;
          await task.promise;
        } finally {
          ctx.restore();
        }
        if (cancelled) return;

        // Bake semi-transparent diagonal watermark directly onto the canvas pixels
        drawTiledWatermarkOnCanvas(
          ctx,
          canvas.width,
          canvas.height,
          watermarkText,
          `${tenantSlug.toUpperCase()} • صفحة ${pageNumber}`
        );
        page.cleanup();
      } catch (err) {
        if (
          !cancelled &&
          !(err instanceof Error && err.name === 'RenderingCancelledException')
        ) {
          toast.error('تعذر عرض هذه الصفحة من المذكرة');
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    };

    void renderCurrentPage();
    return () => {
      cancelled = true;
    };
  }, [open, pageNumber, numPages, zoom, watermarkText, tenantSlug, toast]);

  const toggleFullscreen = async () => {
    if (!shellRef.current) return;
    const doc = document as VendorFullscreenDocument;
    try {
      if (doc.fullscreenElement || doc.webkitFullscreenElement) {
        if (doc.exitFullscreen) await doc.exitFullscreen();
        else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
      } else if (shellRef.current.requestFullscreen) {
        await shellRef.current.requestFullscreen();
      } else if (shellRef.current.webkitRequestFullscreen) {
        await shellRef.current.webkitRequestFullscreen();
      }
    } catch {
      // Ignore unsupported fullscreen errors
    }
  };

  const handleWatermarkedDownload = async () => {
    if (!allowDownload || !rawBufferRef.current || downloading) return;
    setDownloading(true);
    setDownloadProgress('جاري تجهيز نسختك الخاصة...');

    try {
      const output = await generateWatermarkedPdfBlob({
        rawPdfBytes: rawBufferRef.current,
        studentId,
        studentName,
        studentPhone,
        tenantSlug,
        lessonTitle,
        onProgress: (cur, total) => {
          setDownloadProgress(`جاري دمج العلامة المائية (${cur} / ${total} صفحة)...`);
        },
      });

      // Log forensic download code in Supabase (non-blocking for staff)
      if (!isStaff) {
        const { data, error: logErr } = await supabase.rpc('log_pdf_download', {
          p_lesson_id: lessonId,
          p_watermark_code: output.watermarkCode,
        });
        const resp = data as { success?: boolean; message?: string } | null;
        if (!logErr && resp && resp.success === false) {
          toast.error(resp.message || 'التحميل غير مسموح به لهذه المذكرة');
          return;
        }
      }

      const blobUrl = URL.createObjectURL(output.blob);
      const safeFileName = `${lessonTitle.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60)}-${output.watermarkCode}.pdf`;
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = safeFileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);

      toast.success(
        `تم تجهيز وتحميل نسختك المحمية بعلامة مائية مدمجة (كود التتبع: ${output.watermarkCode})`
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تجهيز النسخة المحمية للتحميل');
    } finally {
      setDownloading(false);
      setDownloadProgress(null);
    }
  };

  if (!open) return null;

  return (
    <div
      ref={shellRef}
      onContextMenu={(e) => e.preventDefault()}
      style={{ WebkitTouchCallout: 'none' }}
      className="no-print fixed inset-0 z-[90] bg-zinc-950/95 backdrop-blur-md flex flex-col select-none text-white"
    >
      {/* Top Protected Reader Control Bar */}
      <header className="shrink-0 border-b border-white/10 bg-zinc-900/90 px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-brand-primary/15 text-brand-primary ring-1 ring-inset ring-brand-primary/30 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs sm:text-sm font-extrabold text-white truncate max-w-[180px] sm:max-w-md">
              {lessonTitle}
            </h3>
            <p className="text-[10px] sm:text-[11px] font-bold text-zinc-400 flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-brand-primary" />
              <span>
                {allowDownload
                  ? 'مذكرة محمية • التحميل متاح بنسخة موسومة باسمك'
                  : 'وضع القراءة المحمية فقط (التحميل مغلق من المعلم)'}
              </span>
            </p>
          </div>
        </div>

        {/* Center Page & Zoom Controls */}
        {numPages > 0 && (
          <div className="flex items-center gap-1.5 sm:gap-2">
            <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.06] border border-white/10 p-1">
              <button
                type="button"
                disabled={pageNumber <= 1}
                onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-35 transition-colors"
                title="الصفحة السابقة"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-extrabold tabular-nums">
                {pageNumber} / {numPages}
              </span>
              <button
                type="button"
                disabled={pageNumber >= numPages}
                onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-35 transition-colors"
                title="الصفحة التالية"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            </div>

            <div className="hidden sm:inline-flex items-center gap-1 rounded-xl bg-white/[0.06] border border-white/10 p-1">
              <button
                type="button"
                disabled={zoom <= 0.7}
                onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-35"
                title="تصغير"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-1.5 text-[11px] font-mono tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                disabled={zoom >= 2.5}
                onClick={() => setZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))))}
                className="p-1.5 rounded-lg hover:bg-white/10 disabled:opacity-35"
                title="تكبير"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Right Actions: Teacher-Permitted Watermarked Download + Fullscreen + Close */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {allowDownload && numPages > 0 && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleWatermarkedDownload()}
              className="inline-flex items-center gap-1.5 px-3.5 h-9 rounded-full bg-brand-primary text-white text-xs font-extrabold hover:opacity-95 disabled:opacity-60 transition-opacity shadow-md"
              title="تحميل نسخة PDF مدمج بها اسمك ورقمك في كل صفحة"
            >
              {downloading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{downloading ? downloadProgress || 'جاري الدمج...' : 'تحميل نسختك'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="p-2 rounded-xl bg-white/[0.07] hover:bg-white/15 border border-white/10 transition-colors"
            title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة'}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 border border-rose-500/25 transition-colors"
            title="إغلاق المذكرة"
            aria-label="إغلاق المذكرة"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Protected Canvas Stage */}
      <div className="relative flex-1 overflow-auto flex items-start justify-center p-3 sm:p-6">
        {/* Dynamic Moving Watermark Overlay (Stays visible even in fullscreen!) */}
        <div
          style={{ top: `${watermarkPos.top}%`, left: `${watermarkPos.left}%` }}
          className="pointer-events-none select-none fixed z-30 max-w-[82%] truncate px-3 py-1 rounded-lg bg-black/35 text-white/55 text-xs sm:text-sm font-extrabold tracking-wide border border-white/10 transition-all duration-1000 ease-in-out"
        >
          {watermarkText}
        </div>

        {loading ? (
          <div className="my-auto text-center space-y-3 py-12">
            <Loader2 className="w-10 h-10 animate-spin text-brand-primary mx-auto" />
            <p className="text-sm font-extrabold text-zinc-200">
              جاري التحقق من جلستك وفك تشفير المذكرة المحمية...
            </p>
            <p className="text-xs text-zinc-400">
              تُعرض المذكرة عبر بث مباشر آمن داخل المنصة فقط
            </p>
          </div>
        ) : error ? (
          <div className="my-auto max-w-md rounded-2xl bg-zinc-900 border border-rose-500/30 p-6 text-center space-y-4">
            <p className="text-sm font-extrabold text-rose-300 leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void loadDocument()}
              className="inline-flex items-center gap-1.5 px-5 h-10 rounded-full bg-brand-primary text-white text-xs font-extrabold"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        ) : (
          <div
            dir="ltr"
            className="relative my-auto rounded-xl overflow-hidden shadow-2xl ring-1 ring-white/15 bg-white"
          >
            <canvas
              ref={canvasRef}
              dir="ltr"
              onContextMenu={(e) => e.preventDefault()}
              className="block max-w-full h-auto"
            />
            {renderingPage && (
              <div className="absolute inset-0 bg-black/25 flex items-center justify-center">
                <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Mobile Bottom Page Switcher */}
      {numPages > 1 && (
        <div className="sm:hidden shrink-0 border-t border-white/10 bg-zinc-900/95 px-4 py-2.5 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="flex-1 h-10 rounded-xl bg-white/10 text-xs font-extrabold disabled:opacity-35 inline-flex items-center justify-center gap-1"
          >
            <ChevronRight className="w-4 h-4" />
            <span>السابقة</span>
          </button>
          <span className="px-3 text-xs font-extrabold tabular-nums text-zinc-300">
            {pageNumber} / {numPages}
          </span>
          <button
            type="button"
            disabled={pageNumber >= numPages}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            className="flex-1 h-10 rounded-xl bg-brand-primary text-white text-xs font-extrabold disabled:opacity-35 inline-flex items-center justify-center gap-1"
          >
            <span>التالية</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
};
