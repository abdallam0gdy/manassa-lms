import type { CfEventContext } from './_shared/cfTypes';
import {
  fetchEdgeCoursePreview,
  fetchEdgePublicCatalog,
  getCanonicalOrigin,
  getPagesDevRedirectUrl,
  resolveEdgeTenant,
  UUID_REGEX,
  type EdgeTenant,
} from './_shared/edgeTenant';
import {
  buildCourseSeoPayload,
  buildLandingSeoPayload,
  renderHeadInjectionHtml,
  resolveOgImage,
  sanitizeVerificationToken,
  type PageSeoPayload,
} from './_shared/seoBuilder';

const DEDICATED_DISCOVERY_PATHS = new Set([
  '/robots.txt',
  '/sitemap.xml',
  '/llms.txt',
  '/.well-known/ard.json',
]);

// Common automated vulnerability scanners & exploit probe paths (blocked instantly at Edge before hitting Supabase/R2!)
const MALICIOUS_PROBE_REGEX =
  /^\/(\.env|\.git|\.svn|\.hg|\.aws|\.htaccess|wp-admin|wp-login|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|adminer|cgi-bin|vendor\/phpunit|actuator|server-status)(\/|$)|(\.(php|asp|aspx|jsp|cgi|sql|bak|old|orig)$)/i;

const SQLI_XSS_QUERY_REGEX =
  /(union\s+select|<script\b|javascript:|eval\(|\/etc\/passwd|\.\.\/\.\.\/)/i;

const HTML_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://www.youtube.com https://s.ytimg.com https://www.clarity.ms https://*.clarity.ms https://challenges.cloudflare.com",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://iframe.mediadelivery.net https://player.mediadelivery.net https://challenges.cloudflare.com",
  "connect-src 'self' blob: https://*.supabase.co wss://*.supabase.co https://*.r2.dev https://www.clarity.ms https://*.clarity.ms https://challenges.cloudflare.com",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join('; ');

function applySecurityHeaders(headers: Headers, isHtml: boolean): void {
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set(
    'Permissions-Policy',
    'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()'
  );
  if (isHtml) {
    headers.set('Content-Security-Policy', HTML_CONTENT_SECURITY_POLICY);
  }
}

function isPrivateAppPath(pathname: string): boolean {
  return (
    pathname === '/login' ||
    pathname === '/register' ||
    pathname === '/student' ||
    pathname.startsWith('/student/') ||
    pathname === '/teacher' ||
    pathname.startsWith('/teacher/')
  );
}

function extractCoursePreviewId(pathname: string): string | null {
  const match = pathname.match(/^\/course\/([^/]+)\/?$/i);
  if (!match) return null;
  return decodeURIComponent(match[1]).trim();
}

function looksLikeStaticFile(pathname: string): boolean {
  const lastSegment = pathname.split('/').pop() || '';
  return lastSegment.includes('.');
}

function safeDecodeQuery(search: string): string {
  if (!search) return '';
  try {
    return decodeURIComponent(search.replace(/\+/g, ' '));
  } catch {
    return search;
  }
}

export async function onRequest(context: CfEventContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;

  // 0a. Block automated vulnerability scanners & exploit probes at Edge before touching Supabase/R2
  if (
    MALICIOUS_PROBE_REGEX.test(pathname) ||
    SQLI_XSS_QUERY_REGEX.test(safeDecodeQuery(url.search || ''))
  ) {
    const blockedHeaders = new Headers({
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    });
    applySecurityHeaders(blockedHeaders, false);
    return new Response('Forbidden', {
      status: 403,
      headers: blockedHeaders,
    });
  }

  // 0b. Bypass SEO injection, HTMLRewriter & 301 redirects for Edge API endpoints (/api/*) while enforcing security headers
  if (pathname.startsWith('/api/')) {
    const apiRes = await context.next();
    const securedApiHeaders = new Headers(apiRes.headers);
    applySecurityHeaders(securedApiHeaders, false);
    return new Response(apiRes.body, {
      status: apiRes.status,
      statusText: apiRes.statusText,
      headers: securedApiHeaders,
    });
  }

  // Only inspect safe read navigations
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return context.next();
  }

  // Resolve tenant once per request (served from Cloudflare Edge Cache ~40m)
  const tenant: EdgeTenant | null = await resolveEdgeTenant(context);
  context.data.edgeTenant = tenant;

  // 1. Future-proof 301 Permanent Redirect: *.pages.dev -> custom_domain (once configured)
  const redirectTarget = getPagesDevRedirectUrl(url, tenant);
  if (redirectTarget) {
    return Response.redirect(redirectTarget, 301);
  }

  // 2. Let dedicated discovery endpoints & Google Search Console HTML verification files pass untouched
  if (
    DEDICATED_DISCOVERY_PATHS.has(pathname) ||
    /^\/google[a-f0-9]+\.html$/i.test(pathname)
  ) {
    return context.next();
  }

  // 3. Fetch SPA response (with safe /index.html fallback for clean client routes like /course/:id)
  let response = await context.next();
  if (response.status === 404 && !looksLikeStaticFile(pathname)) {
    try {
      const indexUrl = new URL('/index.html', url.origin);
      response = await env.ASSETS.fetch(new Request(indexUrl.toString(), request));
    } catch {
      return response;
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html') || !tenant) {
    return response;
  }

  const origin = getCanonicalOrigin(url, tenant);
  let payload: PageSeoPayload;

  if (pathname === '/' || pathname === '/index.html') {
    const catalog = await fetchEdgePublicCatalog(context, tenant);
    payload = buildLandingSeoPayload(tenant, catalog, origin);
  } else {
    const courseId = extractCoursePreviewId(pathname);
    if (courseId && UUID_REGEX.test(courseId)) {
      const preview = await fetchEdgeCoursePreview(context, tenant, courseId);
      if (preview) {
        payload = buildCourseSeoPayload(tenant, preview, origin);
      } else {
        payload = {
          title: `الكورس غير متاح | ${tenant.brand_name}`,
          description: `تعذر العثور على الكورس المطلوب على ${tenant.brand_name}.`,
          canonicalUrl: `${origin}/`,
          robots: 'noindex, nofollow',
          ogType: 'website',
          ogImage: resolveOgImage(tenant, origin),
          siteName: tenant.brand_name,
          googleSiteVerification: sanitizeVerificationToken(
            tenant.settings?.seo?.google_site_verification
          ),
          jsonLd: null,
          srOnlyFallbackHtml: null,
          themeKey: tenant.theme_key || 'default',
        };
      }
    } else if (isPrivateAppPath(pathname)) {
      const pageLabel =
        pathname === '/login'
          ? 'تسجيل الدخول'
          : pathname === '/register'
          ? 'إنشاء حساب جديد'
          : pathname.startsWith('/teacher')
          ? 'لوحة تحكم المعلم'
          : 'بوابة الطالب';

      payload = {
        title: `${pageLabel} | ${tenant.brand_name}`,
        description: tenant.settings?.seo?.meta_description?.trim() || tenant.brand_name,
        canonicalUrl: `${origin}${pathname}`,
        robots: 'noindex, nofollow',
        ogType: 'website',
        ogImage: resolveOgImage(tenant, origin),
        siteName: tenant.brand_name,
        googleSiteVerification: sanitizeVerificationToken(
          tenant.settings?.seo?.google_site_verification
        ),
        jsonLd: null,
        srOnlyFallbackHtml: null,
        themeKey: tenant.theme_key || 'default',
      };
    } else {
      // Unknown catch-all route redirects to `/` in React Router -> keep noindex
      payload = {
        title: tenant.brand_name,
        description: tenant.hero_config?.bio?.trim() || tenant.brand_name,
        canonicalUrl: `${origin}/`,
        robots: 'noindex, follow',
        ogType: 'website',
        ogImage: resolveOgImage(tenant, origin),
        siteName: tenant.brand_name,
        googleSiteVerification: sanitizeVerificationToken(
          tenant.settings?.seo?.google_site_verification
        ),
        jsonLd: null,
        srOnlyFallbackHtml: null,
        themeKey: tenant.theme_key || 'default',
      };
    }
  }

  const headInjection = renderHeadInjectionHtml(payload, origin);
  const serializedTenant = JSON.stringify(tenant)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e');
  const edgeTenantBootstrap = `<script id="__edge_tenant__" type="application/json">${serializedTenant}</script>`;

  // Clone headers so we keep fresh HTML revalidation on deploys while enforcing strict Security Headers
  const nextHeaders = new Headers(response.headers);
  nextHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate');
  nextHeaders.set('X-Robots-Tag', payload.robots);
  nextHeaders.append('Link', `<${origin}/.well-known/ard.json>; rel="ard"`);
  applySecurityHeaders(nextHeaders, true);

  const baseResponse = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });

  // Guard in case HTMLRewriter is absent in non-Cloudflare environments
  if (typeof HTMLRewriter === 'undefined') {
    return baseResponse;
  }

  let rewriter = new HTMLRewriter()
    .on('html', {
      element(el) {
        if (payload.themeKey) {
          el.setAttribute('data-theme-skin', payload.themeKey);
        }
      },
    })
    .on('title', {
      element(el) {
        el.setInnerContent(payload.title);
      },
    })
    .on('head', {
      element(el) {
        el.append(`\n    ${headInjection}\n    ${edgeTenantBootstrap}\n  `, { html: true });
      },
    });

  if (payload.srOnlyFallbackHtml) {
    const fallbackMarkup = payload.srOnlyFallbackHtml;
    rewriter = rewriter.on('div#root', {
      element(el) {
        el.setInnerContent(fallbackMarkup, { html: true });
      },
    });
  }

  // Ensure favicon href reflects active tenant on very first byte (strict multi-tenant isolation)
  const customLogoHref =
    tenant.logo_url && /^https?:\/\//i.test(tenant.logo_url.trim())
      ? tenant.logo_url.trim()
      : null;

  if (customLogoHref || payload.themeKey === 'shazly' || payload.themeKey === 'elmourakh') {
    const safeLogoHref =
      customLogoHref ||
      (payload.themeKey === 'elmourakh' ? '/favicon-elmourakh.svg?v=1' : '/favicon-compass.svg');
    rewriter = rewriter.on('link#app-favicon', {
      element(el) {
        el.setAttribute('href', safeLogoHref);
      },
    });
  }

  return rewriter.transform(baseResponse);
}
