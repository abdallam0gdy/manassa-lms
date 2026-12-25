import { getDefaultEdgeCache, type CfEnv, type CfEventContext } from './cfTypes';

export interface EdgeAcademicTrack {
  id: string;
  label: string;
  grades: string[];
  active: boolean;
}

export interface EdgeTenantSeoConfig {
  site_url?: string;
  meta_title?: string;
  meta_description?: string;
  og_title?: string;
  og_description?: string;
  keywords?: string;
  og_image_url?: string;
  google_site_verification?: string;
  clarity_project_id?: string;
  subject_name?: string;
  alternate_names?: string;
  city?: string;
  areas?: string;
  centers?: string;
  topics?: string;
}

export interface EdgeTenantHeroConfig {
  teacher_name?: string;
  teacher_title?: string;
  teacher_photo_url?: string;
  headline?: string;
  bio?: string;
  whatsapp_number?: string;
  facebook_url?: string;
  youtube_url?: string;
  highlights?: string[];
}

export interface EdgeTenant {
  id: string;
  slug: string;
  custom_domain: string | null;
  brand_name: string;
  logo_url: string | null;
  primary_color: string;
  secondary_color: string;
  theme_key: string;
  hero_config: EdgeTenantHeroConfig;
  settings: {
    default_max_devices?: number;
    default_max_exam_attempts?: number;
    is_multi_teacher?: boolean;
    grade_levels?: string[];
    academic_tracks?: EdgeAcademicTrack[];
    seo?: EdgeTenantSeoConfig;
  };
  is_active: boolean;
  created_at: string;
}

export interface EdgeCourseCatalogItem {
  id: string;
  tenant_id: string;
  title: string;
  description: string | null;
  thumbnail_url: string | null;
  grade_level: string;
  education_type: string | null;
  academic_track: string | null;
  price: number;
  is_published: boolean;
  order_index: number;
  created_at: string;
  lessons_count: number;
  assessments_count: number;
  has_free_preview: boolean;
}

export interface EdgePublicCoursePreview {
  course: {
    id: string;
    tenant_id: string;
    title: string;
    description: string | null;
    thumbnail_url: string | null;
    grade_level: string;
    education_type: string | null;
    academic_track: string | null;
    price: number;
    order_index: number;
    created_at: string;
  };
  sections?: Array<{
    id: string;
    title: string;
    description: string | null;
    order_index: number;
    has_unlock_rule: boolean;
  }>;
  lessons: Array<{
    id: string;
    section_id?: string | null;
    section_title: string | null;
    item_type?: 'video' | 'pdf' | 'assessment';
    assessment_id?: string | null;
    title: string;
    description: string | null;
    order_index: number;
    is_free_preview: boolean;
    has_pdf: boolean;
    has_prerequisite: boolean;
  }>;
  assessments: Array<{
    id: string;
    lesson_id: string | null;
    type: 'exam' | 'homework';
    title: string;
    description: string | null;
    duration_minutes: number | null;
    order_index: number;
  }>;
}

const EDGE_CACHE_TTL_SECONDS = 14400; // 4 hours (4 * 60 * 60)
const NOT_FOUND_CACHE_TTL_SECONDS = 60; // Short cache for missing records to protect Supabase
const SUPABASE_TIMEOUT_MS = 4500;

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSupabaseCredentials(env: CfEnv): { url: string; anonKey: string } | null {
  const rawUrl = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const rawKey = (env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '').trim();
  if (!rawUrl || !rawKey) return null;
  return { url: rawUrl, anonKey: rawKey };
}

export function sanitizeDomain(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .replace(/\.+$/, '');

  if (!cleaned || cleaned.includes(' ') || !cleaned.includes('.')) return null;
  if (cleaned === 'localhost' || cleaned.endsWith('.localhost')) return null;
  return cleaned;
}

export function isLocalHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower.endsWith('.localhost');
}

export function sanitizeOriginUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    if (isLocalHostname(parsed.hostname)) return null;
    return `https://${parsed.host}`;
  } catch {
    return null;
  }
}

/**
 * Returns the canonical HTTPS origin for links, sitemaps, llms.txt, and `<link rel="canonical">`.
 * Priority:
 * 1. Verified non-.pages.dev `tenants.custom_domain` (future custom domain)
 * 2. Official `tenants.settings.seo.site_url` (e.g. `https://elshazly.pages.dev`)
 * 3. Incoming request origin (fallback)
 */
export function getCanonicalOrigin(requestUrl: URL, tenant: EdgeTenant | null): string {
  const customDomain = sanitizeDomain(tenant?.custom_domain);
  if (customDomain && !customDomain.endsWith('.pages.dev')) {
    return `https://${customDomain}`;
  }

  const configuredSiteUrl = sanitizeOriginUrl(tenant?.settings?.seo?.site_url);
  if (configuredSiteUrl) {
    return configuredSiteUrl;
  }

  if (isLocalHostname(requestUrl.hostname)) {
    return requestUrl.origin;
  }

  return `https://${requestUrl.host}`;
}

/**
 * If the request hits `*.pages.dev` and the tenant already has a live `custom_domain`,
 * return a permanent 301 destination URL preserving pathname + query string.
 */
export function getPagesDevRedirectUrl(requestUrl: URL, tenant: EdgeTenant | null): string | null {
  const incomingHost = requestUrl.hostname.toLowerCase();
  if (!incomingHost.endsWith('.pages.dev')) return null;

  const customDomain = sanitizeDomain(tenant?.custom_domain);
  if (!customDomain || customDomain.endsWith('.pages.dev')) return null;
  if (customDomain === incomingHost) return null;

  return `https://${customDomain}${requestUrl.pathname}${requestUrl.search}`;
}

async function fetchWithEdgeCache<T>(
  context: CfEventContext,
  cacheKeyPath: string,
  fetcher: () => Promise<{ ok: boolean; value: T | null }>,
  ttlSeconds = EDGE_CACHE_TTL_SECONDS
): Promise<T | null> {
  const cache = getDefaultEdgeCache();
  const cacheRequest = new Request(`https://edge-cache.manassa.internal${cacheKeyPath}`, {
    method: 'GET',
  });

  if (cache) {
    try {
      const cached = await cache.match(cacheRequest);
      if (cached) {
        const parsed = (await cached.json()) as { value: T | null };
        return parsed.value;
      }
    } catch {
      // Ignore cache read failures and fall back to network
    }
  }

  const result = await fetcher();
  if (!result.ok) {
    return null;
  }

  if (cache) {
    const effectiveTtl = result.value === null ? NOT_FOUND_CACHE_TTL_SECONDS : ttlSeconds;
    const responseToCache = new Response(JSON.stringify({ value: result.value }), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': `public, max-age=${effectiveTtl}, s-maxage=${effectiveTtl}`,
      },
    });
    try {
      context.waitUntil(cache.put(cacheRequest, responseToCache));
    } catch {
      // Ignore cache write errors
    }
  }

  return result.value;
}

async function callSupabaseRpc<T>(
  env: CfEnv,
  rpcName: string,
  payload: Record<string, unknown>,
  tenantHeaderId?: string
): Promise<{ ok: boolean; data: T | null }> {
  const creds = getSupabaseCredentials(env);
  if (!creds) return { ok: false, data: null };

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SUPABASE_TIMEOUT_MS);

  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      apikey: creds.anonKey,
      Authorization: `Bearer ${creds.anonKey}`,
    };
    if (tenantHeaderId) {
      headers['x-tenant-id'] = tenantHeaderId;
    }

    const res = await fetch(`${creds.url}/rest/v1/rpc/${rpcName}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      return { ok: false, data: null };
    }

    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false, data: null };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Resolves active tenant at the Cloudflare Edge using the strict required priority:
 * 1. Explicit `?tenant=` ONLY on localhost (for local dev preview)
 * 2. `*.localhost` subdomain (e.g. `shazly.localhost` overrides `.env` `VITE_TENANT_SLUG=demo` in local dev!)
 * 3. `env.VITE_TENANT_SLUG` or `env.TENANT_SLUG` (works from day 1 on `*.pages.dev`!)
 * 4. Request `hostname` matched against `tenants.custom_domain`
 */
export async function resolveEdgeTenant(context: CfEventContext): Promise<EdgeTenant | null> {
  const url = new URL(context.request.url);
  const hostname = url.hostname.trim().toLowerCase();

  let targetSlug: string | null = null;
  let targetDomain: string | null = null;

  if (isLocalHostname(hostname)) {
    const querySlug = (url.searchParams.get('tenant') || '').trim().toLowerCase();
    if (querySlug && /^[a-z0-9-]+$/.test(querySlug)) {
      targetSlug = querySlug;
    }
  }

  if (!targetSlug && hostname.endsWith('.localhost')) {
    const subSlug = hostname.slice(0, -'.localhost'.length).trim();
    if (subSlug && /^[a-z0-9-]+$/.test(subSlug)) {
      targetSlug = subSlug;
    }
  }

  if (!targetSlug) {
    const envSlug = (context.env.VITE_TENANT_SLUG || context.env.TENANT_SLUG || '')
      .trim()
      .toLowerCase();
    if (envSlug && /^[a-z0-9-]+$/.test(envSlug)) {
      targetSlug = envSlug;
    }
  }

  if (!targetSlug && !isLocalHostname(hostname)) {
    targetDomain = hostname.replace(/^www\./, '');
  }

  if (!targetSlug && !targetDomain) {
    return null;
  }

  const cachePath = `/v1/tenant?slug=${encodeURIComponent(targetSlug || '')}&domain=${encodeURIComponent(targetDomain || '')}`;

  return fetchWithEdgeCache<EdgeTenant>(context, cachePath, async () => {
    const rpc = await callSupabaseRpc<EdgeTenant[]>(context.env, 'resolve_tenant', {
      p_slug: targetSlug,
      p_domain: targetDomain,
    });
    if (!rpc.ok) return { ok: false, value: null };
    const first = Array.isArray(rpc.data) && rpc.data.length > 0 ? rpc.data[0] : null;
    return { ok: true, value: first };
  });
}

/**
 * Fetches published course catalog for a resolved tenant with Cloudflare Edge Cache.
 */
export async function fetchEdgePublicCatalog(
  context: CfEventContext,
  tenant: EdgeTenant
): Promise<EdgeCourseCatalogItem[]> {
  const cachePath = `/v1/catalog?tenant=${encodeURIComponent(tenant.id)}`;

  const cached = await fetchWithEdgeCache<EdgeCourseCatalogItem[]>(context, cachePath, async () => {
    const rpc = await callSupabaseRpc<EdgeCourseCatalogItem[]>(
      context.env,
      'get_public_courses_catalog',
      { p_tenant_id: tenant.id },
      tenant.id
    );
    if (!rpc.ok) return { ok: false, value: null };
    return { ok: true, value: Array.isArray(rpc.data) ? rpc.data : [] };
  });

  return cached ?? [];
}

/**
 * Fetches safe public metadata (course + lesson/assessment titles only — ZERO video_id/pdf_url)
 * for `/course/:id` with Cloudflare Edge Cache.
 */
export async function fetchEdgeCoursePreview(
  context: CfEventContext,
  tenant: EdgeTenant,
  courseId: string
): Promise<EdgePublicCoursePreview | null> {
  if (!UUID_REGEX.test(courseId)) return null;

  const cachePath = `/v1/course-preview?tenant=${encodeURIComponent(tenant.id)}&course=${encodeURIComponent(courseId.toLowerCase())}`;

  return fetchWithEdgeCache<EdgePublicCoursePreview>(context, cachePath, async () => {
    const rpc = await callSupabaseRpc<EdgePublicCoursePreview | null>(
      context.env,
      'get_public_course_preview',
      { p_course_id: courseId },
      tenant.id
    );
    if (!rpc.ok) return { ok: false, value: null };
    return { ok: true, value: rpc.data && rpc.data.course ? rpc.data : null };
  });
}

