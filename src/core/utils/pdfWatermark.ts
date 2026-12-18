export interface ForensicPdfPayload {
  v: 1;
  code: string;
  uid: string;
  phone: string;
  name: string;
  slug: string;
  lesson: string;
  ts: string;
}

export interface WatermarkedPdfOutput {
  blob: Blob;
  watermarkCode: string;
  pageCount: number;
  isPixelFused: boolean;
}

export interface InspectedLeakResult {
  found: boolean;
  watermarkCode?: string;
  studentId?: string;
  studentName?: string;
  studentPhone?: string;
  tenantSlug?: string;
  lessonTitle?: string;
  downloadedAt?: string;
}

const FORENSIC_PREFIX = 'MNS_FORENSIC_V1:';
const CODE_PREFIX = 'MNS_CODE:';
const MAX_PIXEL_FUSE_PAGES = 45;

let pdfjsConfigured = false;

export async function loadPdfJs() {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjsConfigured && typeof window !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      'pdfjs-dist/build/pdf.worker.min.mjs',
      import.meta.url
    ).toString();
    pdfjsConfigured = true;
  }
  return pdfjs;
}

export function generateForensicWatermarkCode(userId: string): string {
  const uidPart = (userId || 'USER').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase();
  const timePart = Date.now().toString(36).slice(-4).toUpperCase();
  const randBytes = new Uint8Array(3);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(randBytes);
  } else {
    for (let i = 0; i < 3; i++) randBytes[i] = Math.floor(Math.random() * 256);
  }
  const randHex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return `MNS-${uidPart}-${timePart}${randHex.slice(0, 4)}`;
}

export function encodeForensicTag(payload: ForensicPdfPayload): string {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `${FORENSIC_PREFIX}${btoa(binary)}`;
}

export function decodeForensicTag(raw: string | null | undefined): ForensicPdfPayload | null {
  if (!raw) return null;
  const idx = raw.indexOf(FORENSIC_PREFIX);
  if (idx === -1) return null;

  const after = raw.slice(idx + FORENSIC_PREFIX.length);
  const b64Match = after.match(/^([A-Za-z0-9+/=]+)/);
  if (!b64Match) return null;

  try {
    const binary = atob(b64Match[1]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(json) as Partial<ForensicPdfPayload>;
    if (parsed && parsed.v === 1 && parsed.code) {
      return parsed as ForensicPdfPayload;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Draws a tiled diagonal watermark directly over the content pixels of a rendered PDF `<canvas>`
 * (NEVER placed only in margins, so cropping or white-out destroys the actual lesson text).
 */
export function drawTiledWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  primaryLabel: string,
  secondaryLabel?: string
): void {
  ctx.save();
  const baseFontSize = Math.max(14, Math.min(28, Math.round(width * 0.026)));
  const subFontSize = Math.max(10, Math.round(baseFontSize * 0.62));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const cols = 2;
  const rows = 3;
  const stepX = width / cols;
  const stepY = height / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = stepX * (c + 0.5);
      const cy = stepY * (r + 0.5);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate((-32 * Math.PI) / 180);

      // Dual-tone ink (subtle dark + subtle gold) ensures legibility over both light & dark diagrams
      ctx.font = `700 ${baseFontSize}px Cairo, system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.fillText(primaryLabel, 1, 1);
      ctx.fillStyle = 'rgba(162, 128, 66, 0.17)';
      ctx.fillText(primaryLabel, 0, 0);

      if (secondaryLabel) {
        ctx.font = `600 ${subFontSize}px "JetBrains Mono", monospace`;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.13)';
        ctx.fillText(secondaryLabel, 0, baseFontSize * 0.95);
      }
      ctx.restore();
    }
  }

  // Subtle bottom forensic micro-footer inside page bounds
  if (secondaryLabel) {
    ctx.font = `600 ${Math.max(9, Math.round(width * 0.012))}px "JetBrains Mono", monospace`;
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillText(`${primaryLabel}  |  ${secondaryLabel}`, width / 2, height - Math.max(14, height * 0.015));
  }

  ctx.restore();
}

/**
 * Generates an unremovable Pixel-Fused Watermarked PDF (up to 45 pages fused pixel-by-pixel via Canvas + pdf-lib)
 * AND embeds a hidden forensic fingerprint in PDF metadata so leaks can be traced back to the exact student.
 */
export async function generateWatermarkedPdfBlob(params: {
  rawPdfBytes: ArrayBuffer;
  studentId: string;
  studentName: string;
  studentPhone: string;
  tenantSlug: string;
  lessonTitle: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}): Promise<WatermarkedPdfOutput> {
  const {
    rawPdfBytes,
    studentId,
    studentName,
    studentPhone,
    tenantSlug,
    lessonTitle,
    onProgress,
  } = params;

  const watermarkCode = generateForensicWatermarkCode(studentId);
  const forensicPayload: ForensicPdfPayload = {
    v: 1,
    code: watermarkCode,
    uid: studentId,
    phone: studentPhone,
    name: studentName,
    slug: tenantSlug,
    lesson: lessonTitle.slice(0, 80),
    ts: new Date().toISOString(),
  };
  const forensicTag = encodeForensicTag(forensicPayload);
  const primaryWatermark = `${studentPhone} • ${studentName}`;

  const [pdfjs, { PDFDocument }] = await Promise.all([loadPdfJs(), import('pdf-lib')]);

  // Always pass a fresh cloned Uint8Array so pdf.js never detaches caller's ArrayBuffer
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(rawPdfBytes.slice(0)) });
  const srcPdf = await loadingTask.promise;
  const totalPages = srcPdf.numPages;

  const outDoc = await PDFDocument.create();
  const isPixelFused = totalPages <= MAX_PIXEL_FUSE_PAGES;
  const pagesToFuse = Math.min(totalPages, MAX_PIXEL_FUSE_PAGES);
  // High-DPI scale (~187 DPI for <=10 pages, ~155 DPI for <=25 pages) for razor-sharp Arabic/English text
  const renderScale = totalPages <= 10 ? 2.6 : totalPages <= 25 ? 2.15 : 1.75;
  const jpegQuality = totalPages <= 20 ? 0.91 : 0.86;

  const offscreenCanvas = document.createElement('canvas');
  const ctx = offscreenCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم معالجة صفحات الـ PDF عبر Canvas');
  }

  try {
    for (let pageNum = 1; pageNum <= pagesToFuse; pageNum++) {
      onProgress?.(pageNum, totalPages);
      const page = await srcPdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1 });
      const renderViewport = page.getViewport({ scale: renderScale });

      offscreenCanvas.width = Math.max(1, Math.floor(renderViewport.width));
      offscreenCanvas.height = Math.max(1, Math.floor(renderViewport.height));

      ctx.save();
      try {
        ctx.direction = 'ltr';
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, offscreenCanvas.width, offscreenCanvas.height);

        await page.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas: offscreenCanvas,
        }).promise;
      } finally {
        ctx.restore();
      }

      // Fuse the diagonal watermark permanently into the rendered page pixels
      drawTiledWatermarkOnCanvas(
        ctx,
        offscreenCanvas.width,
        offscreenCanvas.height,
        primaryWatermark,
        watermarkCode
      );

      const jpegBlob = await new Promise<Blob>((resolve, reject) => {
        offscreenCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('تعذر تحويل صفحة الـ PDF'))),
          'image/jpeg',
          jpegQuality
        );
      });
      const jpegBytes = new Uint8Array(await jpegBlob.arrayBuffer());
      const embeddedImg = await outDoc.embedJpg(jpegBytes);

      const outPage = outDoc.addPage([baseViewport.width, baseViewport.height]);
      outPage.drawImage(embeddedImg, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height,
      });
      page.cleanup();
    }

    // For extraordinarily large PDFs (> 45 pages), copy remaining pages cleanly so mobile RAM stays safe
    if (totalPages > MAX_PIXEL_FUSE_PAGES) {
      const originalLibDoc = await PDFDocument.load(rawPdfBytes.slice(0), {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      const remainingIndices: number[] = [];
      for (let idx = MAX_PIXEL_FUSE_PAGES; idx < totalPages; idx++) {
        remainingIndices.push(idx);
      }
      const copied = await outDoc.copyPages(originalLibDoc, remainingIndices);
      copied.forEach((p, idx) => {
        onProgress?.(MAX_PIXEL_FUSE_PAGES + idx + 1, totalPages);
        outDoc.addPage(p);
      });
    }
  } finally {
    offscreenCanvas.width = 0;
    offscreenCanvas.height = 0;
    try {
      await srcPdf.cleanup();
      await loadingTask.destroy();
    } catch {
      // Ignore cleanup errors
    }
  }

  // Embed hidden forensic metadata across multiple standard PDF fields
  outDoc.setTitle(`${lessonTitle} (${watermarkCode})`);
  outDoc.setAuthor(tenantSlug);
  outDoc.setSubject(forensicTag);
  outDoc.setKeywords([`${CODE_PREFIX}${watermarkCode}`, forensicTag]);
  outDoc.setProducer(`ManassaLMS-Protected/${watermarkCode}`);
  outDoc.setCreator(`ManassaLMS/${tenantSlug}`);

  const savedBytes = await outDoc.save({ useObjectStreams: false });
  const normalized = new Uint8Array(savedBytes.byteLength);
  normalized.set(savedBytes);

  return {
    blob: new Blob([normalized.buffer], { type: 'application/pdf' }),
    watermarkCode,
    pageCount: totalPages,
    isPixelFused,
  };
}

/**
 * Forensic Leak Inspector: Reads hidden metadata & raw PDF markers from any leaked PDF file
 * to identify the exact student who downloaded that copy.
 */
export async function inspectLeakedPdfFile(file: File): Promise<InspectedLeakResult> {
  if (!file || file.size <= 0) {
    throw new Error('يرجى اختيار ملف PDF صالح للفحص');
  }

  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);

  // 1. Inspect structured PDF metadata via pdf-lib
  try {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(rawBytes.slice(0), {
      ignoreEncryption: true,
      updateMetadata: false,
    });

    const candidates = [
      doc.getSubject() || '',
      doc.getKeywords() || '',
      doc.getProducer() || '',
      doc.getTitle() || '',
    ];

    for (const candidate of candidates) {
      const decoded = decodeForensicTag(candidate);
      if (decoded) {
        return {
          found: true,
          watermarkCode: decoded.code,
          studentId: decoded.uid,
          studentName: decoded.name,
          studentPhone: decoded.phone,
          tenantSlug: decoded.slug,
          lessonTitle: decoded.lesson,
          downloadedAt: decoded.ts,
        };
      }
    }

    const joined = candidates.join(' ');
    const codeMatch = joined.match(/MNS-[A-Z0-9]{2,8}-[A-Z0-9]{6,12}/);
    if (codeMatch) {
      return {
        found: true,
        watermarkCode: codeMatch[0],
      };
    }
  } catch {
    // Fall through to raw binary forensic string scan
  }

  // 2. Fallback: raw Latin-1 scan of PDF binary in case a PDF editor altered the info dict
  try {
    const latinText = new TextDecoder('latin1').decode(rawBytes);
    const decoded = decodeForensicTag(latinText);
    if (decoded) {
      return {
        found: true,
        watermarkCode: decoded.code,
        studentId: decoded.uid,
        studentName: decoded.name,
        studentPhone: decoded.phone,
        tenantSlug: decoded.slug,
        lessonTitle: decoded.lesson,
        downloadedAt: decoded.ts,
      };
    }
    const rawCodeMatch = latinText.match(/MNS-[A-Z0-9]{2,8}-[A-Z0-9]{6,12}/);
    if (rawCodeMatch) {
      return {
        found: true,
        watermarkCode: rawCodeMatch[0],
      };
    }
  } catch {
    // Ignore fallback errors
  }

  return { found: false };
}
