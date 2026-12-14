import { supabase } from '@/core/supabase';
import { generateUuid } from '@/core/security/deviceId';

export interface CompressedImageResult {
  file: File;
  previewUrl: string;
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  savingsPercent: number;
}

export interface CompressionOptions {
  maxDimension?: number;
  quality?: number;
  targetMaxBytes?: number;
  maxInputBytes?: number;
  maxOutputBytes?: number;
}

const DEFAULT_MAX_INPUT_BYTES = 15 * 1024 * 1024; // 15 MB safety guard against mobile OOM
const DEFAULT_MAX_OUTPUT_BYTES = 1.5 * 1024 * 1024; // Strictly below 2 MB Supabase bucket ceiling
const ALLOWED_IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const HEIC_EXT_OR_MIME_REGEX = /(\.heic|\.heif)$/i;

function isHeicFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  return (
    mime === 'image/heic' ||
    mime === 'image/heif' ||
    HEIC_EXT_OR_MIME_REGEX.test(file.name || '')
  );
}

function isSupportedImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) {
    return true;
  }
  // Some iOS / Android WebViews omit MIME type for HEIC/JPG files; fall back to extension check
  return ALLOWED_IMAGE_EXT_REGEX.test(file.name || '');
}

interface DecodedImageSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}

async function decodeImageSource(file: File): Promise<DecodedImageSource> {
  // Prefer createImageBitmap with EXIF orientation honored when supported
  if (typeof window !== 'undefined' && typeof window.createImageBitmap === 'function') {
    try {
      const bitmap = await window.createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              bitmap.close();
            } catch {
              // Ignore close errors
            }
          },
        };
      }
      bitmap.close();
    } catch {
      // Fall back to HTMLImageElement decoding below
    }
  }

  return new Promise<DecodedImageSource>((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      if (width <= 0 || height <= 0) {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('ملف الصورة تالف أو أبعاده غير صالحة'));
        return;
      }
      resolve({
        source: img,
        width,
        height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      if (isHeicFile(file)) {
        reject(
          new Error(
            'صيغة HEIC/HEIF غير مدعومة مباشرة في هذا المتصفح؛ يرجى اختيار صورة JPG/PNG أو التصوير بالكاميرا مباشرة'
          )
        );
        return;
      }
      reject(new Error('تعذر قراءة ملف الصورة، يرجى اختيار صورة صالحة (JPG أو PNG أو WebP)'));
    };
    img.src = objectUrl;
  });
}

function canvasToWebPBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('تعذر ضغط الصورة على هذا المتصفح'));
          return;
        }
        if (blob.type !== 'image/webp') {
          reject(
            new Error('متصفحك الحالي لا يدعم التحويل إلى صيغة WebP؛ يرجى استخدام متصفح حديث')
          );
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality
    );
  });
}

function renderToCanvas(
  source: CanvasImageSource,
  width: number,
  height: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('المتصفح لا يدعم معالجة الصور عبر Canvas');
  }

  // Fill white background before drawing so transparent PNG diagrams remain legible in dark mode
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

  return canvas;
}

/**
 * Automatically resizes any uploaded PNG/JPG/WebP/HEIC-compatible image on an HTML5 Canvas
 * to max dimension 1000px and converts it to `image/webp` (~0.75 quality, targeting < 80-100 KB)
 * strictly BEFORE uploading to Supabase Storage.
 */
export async function compressImageToWebP(
  inputFile: File,
  options: CompressionOptions = {}
): Promise<CompressedImageResult> {
  const maxDimension = options.maxDimension ?? 1000;
  const initialQuality = options.quality ?? 0.75;
  const targetMaxBytes = options.targetMaxBytes ?? 95 * 1024; // ~95 KB target
  const maxInputBytes = options.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

  if (!inputFile || inputFile.size <= 0) {
    throw new Error('ملف الصورة فارغ أو تالف، يرجى اختيار صورة أخرى');
  }

  if (!isSupportedImageFile(inputFile)) {
    throw new Error('صيغة الملف غير مدعومة؛ يرجى اختيار صورة (JPG, PNG, WebP, HEIC)');
  }

  if (inputFile.size > maxInputBytes) {
    const maxMb = Math.round(maxInputBytes / (1024 * 1024));
    throw new Error(`حجم الصورة الأصلي كبير جداً (الحد الأقصى ${maxMb} ميجابايت قبل الضغط)`);
  }

  const decoded = await decodeImageSource(inputFile);
  try {
    let targetWidth = decoded.width;
    let targetHeight = decoded.height;

    if (targetWidth > maxDimension || targetHeight > maxDimension) {
      if (targetWidth >= targetHeight) {
        targetHeight = Math.round((targetHeight * maxDimension) / targetWidth);
        targetWidth = maxDimension;
      } else {
        targetWidth = Math.round((targetWidth * maxDimension) / targetHeight);
        targetHeight = maxDimension;
      }
    }

    let canvas = renderToCanvas(decoded.source, targetWidth, targetHeight);
    let blob = await canvasToWebPBlob(canvas, initialQuality);

    // Adaptive quality passes for dense handwritten photos to keep size near ~80-100 KB while legible
    for (const fallbackQuality of [0.62, 0.5]) {
      if (blob.size <= targetMaxBytes) break;
      const nextPass = await canvasToWebPBlob(canvas, fallbackQuality);
      if (nextPass.size < blob.size) {
        blob = nextPass;
      }
    }

    // Gentle dimension step-down only if a very dense photo is still significantly over target
    if (blob.size > 140 * 1024 && Math.max(targetWidth, targetHeight) > 850) {
      const ratio = 850 / Math.max(targetWidth, targetHeight);
      const smallerW = Math.max(1, Math.round(targetWidth * ratio));
      const smallerH = Math.max(1, Math.round(targetHeight * ratio));
      canvas = renderToCanvas(decoded.source, smallerW, smallerH);
      const resizedPass = await canvasToWebPBlob(canvas, 0.58);
      if (resizedPass.size < blob.size) {
        blob = resizedPass;
        targetWidth = smallerW;
        targetHeight = smallerH;
      }
    }

    if (blob.size > maxOutputBytes) {
      throw new Error('تعذر ضغط الصورة للحجم المسموح به؛ يرجى التقاط صورة أوضح وأقل حجماً');
    }

    const baseName = inputFile.name.replace(/\.[^/.]+$/, '') || 'image';
    const webpFile = new File([blob], `${baseName}.webp`, {
      type: 'image/webp',
      lastModified: Date.now(),
    });

    const previewUrl = URL.createObjectURL(blob);
    const savingsPercent =
      inputFile.size > 0
        ? Math.max(0, Math.round(((inputFile.size - webpFile.size) / inputFile.size) * 100))
        : 0;

    return {
      file: webpFile,
      previewUrl,
      originalBytes: inputFile.size,
      compressedBytes: webpFile.size,
      width: targetWidth,
      height: targetHeight,
      savingsPercent,
    };
  } finally {
    decoded.cleanup();
  }
}

export async function uploadCompressedAssessmentImage(params: {
  compressedFile: File;
  tenantId: string;
  userId: string;
  category: 'questions' | 'options' | 'essays';
}): Promise<string> {
  const { compressedFile, tenantId, userId, category } = params;

  if (compressedFile.type !== 'image/webp') {
    throw new Error('يجب ضغط الصورة إلى صيغة WebP قبل الرفع');
  }
  if (compressedFile.size <= 0 || compressedFile.size > DEFAULT_MAX_OUTPUT_BYTES) {
    throw new Error('حجم الصورة المضغوطة يتجاوز الحد المسموح به للرفع');
  }

  const uniqueId = generateUuid();
  const objectPath = `${tenantId}/${category}/${userId}/${uniqueId}.webp`;

  const { error: uploadError } = await supabase.storage
    .from('assessment-images')
    .upload(objectPath, compressedFile, {
      contentType: 'image/webp',
      cacheControl: '31536000',
      upsert: false,
    });

  if (uploadError) {
    throw new Error(`فشل رفع الصورة إلى السحابة: ${uploadError.message}`);
  }

  const { data } = supabase.storage.from('assessment-images').getPublicUrl(objectPath);
  return data.publicUrl;
}
