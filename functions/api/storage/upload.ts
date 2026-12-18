import type { CfEventContext } from '../../_shared/cfTypes';
import {
  detectValidatedFileType,
  isSameOriginApiRequest,
  jsonResponse,
  MAX_IMAGE_BYTES,
  MAX_PDF_BYTES,
  verifySupabaseCaller,
} from '../../_shared/r2Auth';

type UploadCategory = 'course' | 'branding' | 'question' | 'pdf' | 'essay';

const VALID_CATEGORIES = new Set<UploadCategory>([
  'course',
  'branding',
  'question',
  'pdf',
  'essay',
]);

const STAFF_ONLY_CATEGORIES = new Set<UploadCategory>([
  'course',
  'branding',
  'question',
  'pdf',
]);

export async function onRequestPost(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  if (!isSameOriginApiRequest(request)) {
    return jsonResponse({ error: 'مصدر طلب الرفع غير مصرح به' }, 403);
  }

  const auth = await verifySupabaseCaller(env, request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }
  const { caller } = auth;

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return jsonResponse({ error: 'صيغة الطلب غير صالحة (مطلوب multipart/form-data)' }, 400);
  }

  const rawCategory = String(formData.get('category') || '')
    .trim()
    .toLowerCase() as UploadCategory;
  if (!VALID_CATEGORIES.has(rawCategory)) {
    return jsonResponse({ error: 'فئة الملف غير صالحة' }, 400);
  }

  if (STAFF_ONLY_CATEGORIES.has(rawCategory) && !caller.isStaff) {
    return jsonResponse({ error: 'هذه العملية متاحة للمعلم وفريق الإدارة فقط' }, 403);
  }

  const fileEntry = formData.get('file');
  if (!fileEntry || typeof fileEntry === 'string' || typeof fileEntry.arrayBuffer !== 'function') {
    return jsonResponse({ error: 'يرجى إرفاق ملف صالح للرفع' }, 400);
  }

  const expectedKind = rawCategory === 'pdf' ? 'pdf' : 'image';
  const maxBytes = expectedKind === 'pdf' ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;

  if (fileEntry.size <= 0) {
    return jsonResponse({ error: 'الملف فارغ أو تالف' }, 400);
  }
  if (fileEntry.size > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return jsonResponse(
      { error: `حجم الملف يتجاوز الحد الأقصى المسموح (${maxMb} ميجابايت)` },
      413
    );
  }

  const buffer = await fileEntry.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength > maxBytes) {
    const maxMb = Math.round(maxBytes / (1024 * 1024));
    return jsonResponse(
      { error: `حجم الملف يتجاوز الحد الأقصى المسموح (${maxMb} ميجابايت)` },
      413
    );
  }

  const validated = detectValidatedFileType(bytes, expectedKind);
  if (!validated) {
    return jsonResponse(
      {
        error:
          expectedKind === 'pdf'
            ? 'الملف المرفوع ليس ملف PDF صالحاً (تم رفضه أمنياً)'
            : 'صيغة الصورة غير مدعومة؛ الصيغ المسموحة: WebP, PNG, JPEG',
      },
      415
    );
  }

  const fileUuid = crypto.randomUUID();
  const isPrivateBucket = rawCategory === 'pdf' || rawCategory === 'essay';

  let key: string;
  if (rawCategory === 'course') {
    key = `${caller.tenantSlug}/courses/${fileUuid}.${validated.ext}`;
  } else if (rawCategory === 'branding') {
    key = `${caller.tenantSlug}/branding/${fileUuid}.${validated.ext}`;
  } else if (rawCategory === 'question') {
    key = `${caller.tenantSlug}/questions/${fileUuid}.${validated.ext}`;
  } else if (rawCategory === 'pdf') {
    key = `${caller.tenantSlug}/pdfs/${fileUuid}.pdf`;
  } else {
    key = `${caller.tenantSlug}/essays/${caller.userId}/${fileUuid}.${validated.ext}`;
  }

  if (isPrivateBucket) {
    if (!env.R2_PRIVATE) {
      return jsonResponse(
        { error: 'حاوية التخزين الخاصة (R2_PRIVATE) غير مربوطة بعد في إعدادات Cloudflare Pages' },
        503
      );
    }

    await env.R2_PRIVATE.put(key, bytes, {
      httpMetadata: {
        contentType: validated.contentType,
        cacheControl: 'private, no-store, max-age=0',
      },
      customMetadata: {
        tenantId: caller.tenantId,
        tenantSlug: caller.tenantSlug,
        uploadedBy: caller.userId,
        category: rawCategory,
      },
    });

    return jsonResponse(
      {
        success: true,
        bucket: 'private',
        key,
        sizeBytes: bytes.byteLength,
        contentType: validated.contentType,
      },
      201
    );
  }

  // Public bucket (course covers, branding, question images)
  if (!env.R2_PUBLIC) {
    return jsonResponse(
      { error: 'حاوية التخزين العامة (R2_PUBLIC) غير مربوطة بعد في إعدادات Cloudflare Pages' },
      503
    );
  }

  const publicBaseUrl = (env.R2_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!publicBaseUrl || !/^https?:\/\//i.test(publicBaseUrl)) {
    return jsonResponse(
      { error: 'متغير R2_PUBLIC_BASE_URL غير مضبوط في إعدادات Cloudflare Pages' },
      503
    );
  }

  await env.R2_PUBLIC.put(key, bytes, {
    httpMetadata: {
      contentType: validated.contentType,
      cacheControl: 'public, max-age=31536000, immutable',
    },
    customMetadata: {
      tenantId: caller.tenantId,
      tenantSlug: caller.tenantSlug,
      uploadedBy: caller.userId,
      category: rawCategory,
    },
  });

  return jsonResponse(
    {
      success: true,
      bucket: 'public',
      key,
      publicUrl: `${publicBaseUrl}/${key}`,
      sizeBytes: bytes.byteLength,
      contentType: validated.contentType,
    },
    201
  );
}

