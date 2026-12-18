import { supabase } from '@/core/supabase';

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

export interface SignedUrlResult {
  signedUrl: string;
  expiresAt: number;
  ttlSeconds: number;
}

interface CachedSignedUrl {
  signedUrl: string;
  expiresAt: number;
  cachedUntilMs: number;
}

const SIGNED_URL_CACHE = new Map<string, CachedSignedUrl>();
const CLIENT_CACHE_TTL_MS = 85 * 1000; // Refresh comfortably before the 120s server TTL expires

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

  const prefixPattern = new RegExp(`(${cleanSlug}/(?:courses|branding|questions)/[a-f0-9-]+\\.(?:webp|png|jpe?g))$`, 'i');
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

async function getBearerToken(): Promise<string> {
  const { data, error } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (error || !token) {
    throw new Error('انتهت جلستك الحالية، يرجى تسجيل الدخول مرة أخرى');
  }
  return token;
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (res.status === 404 || res.status === 405) {
      throw new Error(
        'خدمة تخزين Cloudflare R2 (/api/storage) غير مفعّلة في هذا الوضع المحلي — شغّل المشروع عبر npx wrangler pages dev dist أو على Cloudflare Pages.'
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
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('category', category);
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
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
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('category', 'essay');
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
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
  const token = await getBearerToken();
  const formData = new FormData();
  formData.append('category', 'pdf');
  formData.append('file', file);

  const res = await fetch('/api/storage/upload', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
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

export async function getPrivateFileSignedUrl(
  key: string,
  options?: { lessonId?: string; download?: boolean; forceRefresh?: boolean }
): Promise<SignedUrlResult> {
  const cleanKey = key.trim();
  const cacheKey = `${cleanKey}|${options?.lessonId || ''}|${options?.download ? '1' : '0'}`;

  if (!options?.forceRefresh) {
    const cached = SIGNED_URL_CACHE.get(cacheKey);
    if (cached && cached.cachedUntilMs > Date.now()) {
      return {
        signedUrl: cached.signedUrl,
        expiresAt: cached.expiresAt,
        ttlSeconds: Math.max(1, cached.expiresAt - Math.floor(Date.now() / 1000)),
      };
    }
  }

  const token = await getBearerToken();
  const res = await fetch('/api/storage/sign', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      key: cleanKey,
      lessonId: options?.lessonId,
      download: options?.download,
    }),
  });

  const data = await parseApiJson<SignedUrlResult>(
    res,
    'تعذر إنشاء رابط مؤقت آمن لفتح هذا الملف'
  );

  SIGNED_URL_CACHE.set(cacheKey, {
    signedUrl: data.signedUrl,
    expiresAt: data.expiresAt,
    cachedUntilMs: Date.now() + CLIENT_CACHE_TTL_MS,
  });

  return data;
}

export async function deleteStorageObject(
  bucket: 'public' | 'private',
  key: string
): Promise<boolean> {
  try {
    const cleanKey = key.trim();
    if (!cleanKey) return false;

    const token = await getBearerToken();
    const res = await fetch('/api/storage/delete', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ bucket, key: cleanKey }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

