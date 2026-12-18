export interface OptimizedPdfResult {
  file: File;
  originalBytes: number;
  optimizedBytes: number;
  savingsPercent: number;
  pageCount: number | null;
  wasOptimized: boolean;
}

export const MAX_PDF_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB hard cap

function hasPdfMagicHeader(bytes: Uint8Array): boolean {
  // Valid PDFs start with %PDF- (some tools prepend up to 1024 bytes of BOM/whitespace)
  const scanLimit = Math.min(bytes.length - 5, 1024);
  for (let i = 0; i <= scanLimit; i++) {
    if (
      bytes[i] === 0x25 && // %
      bytes[i + 1] === 0x50 && // P
      bytes[i + 2] === 0x44 && // D
      bytes[i + 3] === 0x46 && // F
      bytes[i + 4] === 0x2d // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Client-side PDF validator & structural optimizer.
 * Dynamically imports `pdf-lib` only when a teacher uploads a PDF (0 KB impact on Landing/Student bundles).
 * Strips bloated metadata and enables PDF Object Streams; keeps the original file if already smaller.
 */
export async function optimizePdfBeforeUpload(inputFile: File): Promise<OptimizedPdfResult> {
  if (!inputFile || inputFile.size <= 0) {
    throw new Error('ملف الـ PDF فارغ أو تالف');
  }

  const lowerName = (inputFile.name || '').toLowerCase();
  const isPdfType = inputFile.type === 'application/pdf' || lowerName.endsWith('.pdf');
  if (!isPdfType) {
    throw new Error('يرجى اختيار ملف بصيغة PDF فقط');
  }

  if (inputFile.size > MAX_PDF_UPLOAD_BYTES) {
    const maxMb = Math.round(MAX_PDF_UPLOAD_BYTES / (1024 * 1024));
    throw new Error(`حجم ملف الـ PDF يتجاوز الحد الأقصى المسموح (${maxMb} ميجابايت)`);
  }

  const rawBuffer = await inputFile.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);

  if (!hasPdfMagicHeader(rawBytes)) {
    throw new Error('الملف المختار ليس ملف PDF صالحاً (تم رفضه أمنياً)');
  }

  let pageCount: number | null = null;
  try {
    // Lazy-load pdf-lib in its own split chunk so it never affects landing/student FCP/LCP
    const { PDFDocument } = await import('pdf-lib');
    const pdfDoc = await PDFDocument.load(rawBytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });

    pageCount = pdfDoc.getPageCount();

    // Strip redundant authoring metadata to shrink structure overhead
    pdfDoc.setTitle('');
    pdfDoc.setAuthor('');
    pdfDoc.setSubject('');
    pdfDoc.setKeywords([]);
    pdfDoc.setProducer('');
    pdfDoc.setCreator('');

    const packedBytes = await pdfDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      objectsPerTick: 100,
    });

    // Only keep the repacked PDF if it is actually smaller than the original (never inflate!)
    if (packedBytes.byteLength > 0 && packedBytes.byteLength < inputFile.size) {
      const normalizedBytes = new Uint8Array(packedBytes.byteLength);
      normalizedBytes.set(packedBytes);

      const safeName = lowerName.endsWith('.pdf') ? inputFile.name : `${inputFile.name || 'notes'}.pdf`;
      const optimizedFile = new File([normalizedBytes.buffer], safeName, {
        type: 'application/pdf',
        lastModified: Date.now(),
      });

      const savingsPercent = Math.max(
        0,
        Math.round(((inputFile.size - optimizedFile.size) / inputFile.size) * 100)
      );

      return {
        file: optimizedFile,
        originalBytes: inputFile.size,
        optimizedBytes: optimizedFile.size,
        savingsPercent,
        pageCount,
        wasOptimized: true,
      };
    }
  } catch {
    // Some encrypted or non-standard PDFs cannot be repacked by pdf-lib; upload original safely
  }

  return {
    file: inputFile,
    originalBytes: inputFile.size,
    optimizedBytes: inputFile.size,
    savingsPercent: 0,
    pageCount,
    wasOptimized: false,
  };
}

