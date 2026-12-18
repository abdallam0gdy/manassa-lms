import type { CfEnv } from './cfTypes';

export interface VerifiedStorageCaller {
  userId: string;
  tenantId: string;
  tenantSlug: string;
  role: 'student' | 'teacher' | 'assistant' | 'super_admin';
  isStaff: boolean;
  activeSessionId: string | null;
  jwt: string;
}

export const STAFF_ROLES = new Set(['teacher', 'assistant', 'super_admin']);
export const MAX_IMAGE_BYTES = 2 * 1024 * 1024; // 2 MB strict server-side limit
export const MAX_PDF_BYTES = 25 * 1024 * 1024; // 25 MB strict server-side limit
export const SIGNED_URL_TTL_SECONDS = 120; // 2 minutes short-lived URL

const SCRAPER_UA_REGEX =
  /(curl\/|wget\/|python-requests|python-urllib|scrapy|httrack|aiohttp|go-http-client|libwww-perl|headlesschrome|phantomjs|bot\b|spider|crawler)/i;

export function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Robots-Tag': 'noindex, nofollow',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export function getSupabaseConfig(env: CfEnv): { url: string; anonKey: string } | null {
  const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const anonKey = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function extractBearerToken(request: Request): string | null {
  const auth = request.headers.get('authorization') || request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Verifies the caller's Supabase JWT + profile + active tenant strictly using the user's own JWT
 * (NO SERVICE_ROLE_KEY required — Supabase Auth + RLS remain the single source of truth).
 */
export async function verifySupabaseCaller(
  env: CfEnv,
  request: Request
): Promise<{ ok: true; caller: VerifiedStorageCaller } | { ok: false; status: number; error: string }> {
  const supabase = getSupabaseConfig(env);
  if (!supabase) {
    return { ok: false, status: 500, error: 'إعدادات Supabase غير مكتملة على السيرفر' };
  }

  const jwt = extractBearerToken(request);
  if (!jwt) {
    return { ok: false, status: 401, error: 'يرجى تسجيل الدخول أولاً' };
  }

  try {
    // 1. Validate JWT signature & expiry directly with Supabase Auth
    const authRes = await fetch(`${supabase.url}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabase.anonKey,
        Authorization: `Bearer ${jwt}`,
      },
    });

    if (!authRes.ok) {
      return { ok: false, status: 401, error: 'انتهت جلسة تسجيل الدخول، يرجى إعادة الدخول' };
    }

    const authUser = (await authRes.json()) as { id?: string };
    if (!authUser?.id) {
      return { ok: false, status: 401, error: 'هوية المستخدم غير صالحة' };
    }

    // 2. Read caller's own profile & tenant slug via RLS using the caller's own JWT
    const profileRes = await fetch(
      `${supabase.url}/rest/v1/profiles?id=eq.${encodeURIComponent(
        authUser.id
      )}&select=id,tenant_id,role,is_banned,active_session_id,tenants(slug,is_active)&limit=1`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          apikey: supabase.anonKey,
          Authorization: `Bearer ${jwt}`,
        },
      }
    );

    if (!profileRes.ok) {
      return { ok: false, status: 403, error: 'تعذر التحقق من صلاحيات الحساب' };
    }

    const rows = (await profileRes.json()) as Array<{
      id: string;
      tenant_id: string;
      role: 'student' | 'teacher' | 'assistant' | 'super_admin';
      is_banned: boolean;
      active_session_id: string | null;
      tenants: { slug: string; is_active: boolean } | Array<{ slug: string; is_active: boolean }> | null;
    }>;

    const profile = rows?.[0];
    if (!profile) {
      return { ok: false, status: 403, error: 'لم يتم العثور على ملف المستخدم' };
    }

    if (profile.is_banned) {
      return { ok: false, status: 403, error: 'تم إيقاف هذا الحساب من قبل إدارة المنصة' };
    }

    const tenantInfo = Array.isArray(profile.tenants) ? profile.tenants[0] : profile.tenants;
    if (!tenantInfo || !tenantInfo.is_active || !tenantInfo.slug) {
      return { ok: false, status: 403, error: 'المنصة غير مفعّلة حالياً' };
    }

    const cleanSlug = tenantInfo.slug.trim().toLowerCase();
    if (!/^[a-z0-9-]+$/.test(cleanSlug)) {
      return { ok: false, status: 403, error: 'معرف المنصة غير صالح' };
    }

    return {
      ok: true,
      caller: {
        userId: profile.id,
        tenantId: profile.tenant_id,
        tenantSlug: cleanSlug,
        role: profile.role,
        isStaff: STAFF_ROLES.has(profile.role),
        activeSessionId: profile.active_session_id || null,
        jwt,
      },
    };
  } catch {
    return { ok: false, status: 502, error: 'تعذر الاتصال بخدمة التحقق، حاول مرة أخرى' };
  }
}

export function sanitizeR2Key(rawKey: string | null | undefined): string | null {
  if (!rawKey) return null;
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 300) return null;
  if (trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('\\')) return null;
  if (!/^[a-zA-Z0-9/_.-]+$/.test(trimmed)) return null;
  return trimmed;
}

/**
 * Inspects file magic bytes to prevent spoofed Content-Type attacks (e.g. HTML/JS disguised as PDF/WebP).
 */
export function detectValidatedFileType(
  bytes: Uint8Array,
  expectedKind: 'image' | 'pdf'
): { contentType: string; ext: string } | null {
  if (bytes.length < 12) return null;

  if (expectedKind === 'pdf') {
    // %PDF- header (per PDF spec, may appear within the first 1024 bytes)
    const headerSlice = bytes.slice(0, Math.min(bytes.length, 1024));
    for (let i = 0; i <= headerSlice.length - 5; i++) {
      if (
        headerSlice[i] === 0x25 &&
        headerSlice[i + 1] === 0x50 &&
        headerSlice[i + 2] === 0x44 &&
        headerSlice[i + 3] === 0x46 &&
        headerSlice[i + 4] === 0x2d
      ) {
        return { contentType: 'application/pdf', ext: 'pdf' };
      }
    }
    return null;
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { contentType: 'image/webp', ext: 'webp' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { contentType: 'image/png', ext: 'png' };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { contentType: 'image/jpeg', ext: 'jpg' };
  }

  return null;
}

function toBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64url: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
    const binary = atob(padded);
    const buffer = new ArrayBuffer(binary.length);
    const out = new Uint8Array(buffer);
    for (let i = 0; i < binary.length; i++) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signPrivateR2Url(
  secret: string,
  key: string,
  expUnixSeconds: number
): Promise<string> {
  const cryptoKey = await importHmacKey(secret);
  const payload = new TextEncoder().encode(`${key}\n${expUnixSeconds}`);
  const signature = await crypto.subtle.sign('HMAC', cryptoKey, payload);
  return toBase64Url(signature);
}

export async function verifyPrivateR2Signature(
  secret: string,
  key: string,
  expUnixSeconds: number,
  providedSig: string
): Promise<boolean> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(expUnixSeconds) || expUnixSeconds < nowSeconds) {
    return false;
  }

  const sigBytes = fromBase64Url(providedSig);
  if (!sigBytes || sigBytes.length !== 32) {
    return false;
  }

  const cryptoKey = await importHmacKey(secret);
  const payload = new TextEncoder().encode(`${key}\n${expUnixSeconds}`);
  // crypto.subtle.verify performs constant-time HMAC verification natively
  return crypto.subtle.verify('HMAC', cryptoKey, sigBytes, payload);
}

export function isSuspiciousScraperRequest(request: Request): boolean {
  const ua = request.headers.get('user-agent') || '';
  if (!ua.trim()) return true;
  return SCRAPER_UA_REGEX.test(ua);
}

/**
 * Enforces that an API request originated strictly from within our own platform domain
 * (blocks external site hotlinking, CSRF, curl scripts, and pasted Incognito address-bar hits).
 */
export function isSameOriginApiRequest(request: Request): boolean {
  const reqOrigin = new URL(request.url).origin;

  const secFetchSite = (request.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  if (secFetchSite && secFetchSite !== 'same-origin') {
    return false;
  }

  const originHeader = (request.headers.get('origin') || '').trim();
  if (originHeader) {
    return originHeader === reqOrigin;
  }

  const refererHeader = (request.headers.get('referer') || '').trim();
  if (refererHeader) {
    try {
      return new URL(refererHeader).origin === reqOrigin;
    } catch {
      return false;
    }
  }

  // Require at least Sec-Fetch-Site: same-origin OR matching Origin/Referer
  return secFetchSite === 'same-origin';
}

/**
 * Enforces single-active-session integrity for students on protected file streams
 * so a stolen JWT from an older displaced browser/device cannot fetch private files.
 */
export function verifyActiveSessionHeader(
  caller: VerifiedStorageCaller,
  request: Request
): boolean {
  if (caller.isStaff) return true;
  if (!caller.activeSessionId) return true;
  const headerSessionId = (request.headers.get('x-session-id') || '').trim();
  if (!headerSessionId) return false;
  return headerSessionId === caller.activeSessionId;
}
