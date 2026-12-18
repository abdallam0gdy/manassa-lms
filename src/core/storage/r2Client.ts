import { supabase } from '@/core/supabase';
import { getLocalActiveSessionId } from '@/core/security/deviceId';

export type PublicUploadCategory = 'course' | 'branding' | 'question';

export interface PublicUploadResult {
  key: string;
  publicUrl: string;
  sizeBytes: number;
  contentType: string;
}

export interface PrivateUploadResult {
  key: string;
  sizeBytes: number;
  contentType: string;
}

export interface PrivateStreamResult {
  buffer: ArrayBuffer;
  contentType: string;
  allowDownload: boolean;
}

/**
 * Returns true if the stored string is an R2 private object key (e.g., `shazly/pdfs/uuid.pdf`)
 * rather than a full URL (`https://...`, `blob:`, `data:`, or root-relative `/...`).
 */
export function isPrivateR2Key(value: string | null | undefined): boolean {
  const trimmed = (value || '').trim();
  if (!trimmed) return false;
  if (/^(https?:|blob:|data:|\/)/i.test(trimmed)) return false;
  return /^[a-z0-9][a-z0-9_-]{0,63}\/[a-zA-Z0-9/._-]+$/.test(trimmed);
}

/**
 * Extracts a tenant-scoped public R2 key (`<tenantSlug>/(courses|branding|questions)/...`)
 * from a public R2 URL so replaced assets can be deleted cleanly without leaving orphans.
 */
export function extractPublicR2Key(
  urlOrKey: string | null | undefined,
  tenantSlug?: string | null
): string | null {
  const trimmed = (urlOrKey || '').trim();
  const cleanSlug = (tenantSlug || '').trim().toLowerCase();
  if (!trimmed || !cleanSlug) return null;

  const prefixPattern = new RegExp(
    `(${cleanSlug}/(?:courses|branding|questions)/[a-f0-9-]+\\.(?:webp|png|jpe?g))$`,
    'i'
  );
  if (trimmed.startsWith(`${cleanSlug}/`)) {
    return prefixPattern.test(trimmed) ? trimmed : null;
  }

  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/^\/+/, '');
    const match = pathname.match(prefixPattern);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

async function getAuthenticatedHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession();
  const session = data.session;
  const token = session?.access_token;
  if (error || !token) {
    throw new Error('انتهت جلستك الحالية، يرجى تسجيل الدخول مرة أخرى');
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  const activeSessionId = getLocalActiveSessionId(session.user?.id);
  if (activeSessionId) {
    headers['X-Session-Id'] = activeSessionId;
  }
  return headers;
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'خدمة تخزين Cloudflare R2 (/api/storage) غير مفعّلة في هذا الوضع المحلي — شغّل المشروع عبر Cloudflare Pages أو Wrangler.'
      );
    }
    throw new Error(fallbackError);
  }

  const payload = (await res.json()) as T & { error?: string };
  if (!res.ok) {
    throw new Error(payload?.error || fallbackError);
  }
  return payload;
}

export async function uploadPublicImage(
  file: File,
  category: PublicUploadCategory
): Promise<PublicUploadResult> {
  const authHeaders = await getAuthenticatedHeaders();
  const formData = new FormData();
  formData.append('category', category);
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: authHeaders,
    body: formData,
  });

  const data = await parseApiJson<{
    key: string;
    publicUrl: string;
    sizeBytes: number;
    contentType: string;
  }>(res, 'فشل رفع الصورة إلى خادم التخزين السحابي');

  if (!data.publicUrl || !data.key) {
    throw new Error('استجابة غير مكتملة من خادم التخزين السحابي');
  }

  return data;
}

export async function uploadPrivateEssayImage(file: File): Promise<PrivateUploadResult> {
  const authHeaders = await getAuthenticatedHeaders();
  const formData = new FormData();
  formData.append('category', 'essay');
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: authHeaders,
    body: formData,
  });

  const data = await parseApiJson<{
    key: string;
    sizeBytes: number;
    contentType: string;
  }>(res, 'فشل رفع صورة الحل إلى التخزين الآمن');

  if (!data.key) {
    throw new Error('استجابة غير مكتملة من خادم التخزين الآمن');
  }

  return data;
}

export async function uploadPrivatePdf(file: File): Promise<PrivateUploadResult> {
  const authHeaders = await getAuthenticatedHeaders();
  const formData = new FormData();
  formData.append('category', 'pdf');
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: authHeaders,
    body: formData,
  });

  const data = await parseApiJson<{
    key: string;
    sizeBytes: number;
    contentType: string;
  }>(res, 'فشل رفع ملف المذكرة PDF إلى التخزين المحمي');

  if (!data.key) {
    throw new Error('استجابة غير مكتملة من خادم التخزين المحمي');
  }

  return data;
}

/**
 * Fetches private R2 file bytes directly through authenticated same-origin `POST /api/storage/stream`.
 * Zero shareable URLs are ever exposed in the browser address bar or history!
 */
export async function fetchPrivateFileStream(
  key: string,
  options?: { lessonId?: string }
): Promise<PrivateStreamResult> {
  const cleanKey = key.trim();
  const authHeaders = await getAuthenticatedHeaders();

  const res = await fetch('/api/storage/stream', {
    method: 'POST',
    headers: {
      ...authHeaders,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      key: cleanKey,
      lessonId: options?.lessonId,
    }),
  });

  if (!res.ok) {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const errBody = (await res.json()) as { error?: string };
      throw new Error(errBody?.error || 'تعذر فتح الملف المحمي، تحقق من صلاحيتك');
    }
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'بث الملفات المحمية (/api/storage/stream) يتطلب تشغيل المشروع على Cloudflare Pages أو Wrangler.'
      );
    }
    throw new Error('تعذر تحميل الملف المحمي حالياً');
  }

  const buffer = await res.arrayBuffer();
  const contentType =
    res.headers.get('content-type') ||
    (cleanKey.endsWith('.pdf') ? 'application/pdf' : 'image/webp');
  const allowDownload = res.headers.get('x-allow-download') === '1';

  return { buffer, contentType, allowDownload };
}

/**
 * Streams a private R2 image via authenticated POST and returns an ephemeral in-memory `blob:` URL
 * (cannot be opened in Incognito or outside this browser tab; caller must revoke on unmount).
 */
export async function fetchPrivateImageBlobUrl(
  key: string,
  options?: { lessonId?: string }
): Promise<string> {
  const { buffer, contentType } = await fetchPrivateFileStream(key, options);
  const blob = new Blob([buffer], { type: contentType });
  return URL.createObjectURL(blob);
}

export async function deleteStorageObject(
  bucket: 'public' | 'private',
  key: string
): Promise<boolean> {
  try {
    const cleanKey = key.trim();
    if (!cleanKey) return false;

    const authHeaders = await getAuthenticatedHeaders();
    const res = await fetch('/api/storage/delete', {
      method: 'DELETE',
      headers: {
        ...authHeaders,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ bucket, key: cleanKey }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
