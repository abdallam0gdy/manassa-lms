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

export async function onRequest(context: CfEventContext): Promise<Response> {
  const { request, env } = context;
  const url = new URL(request.url);
  const pathname = url.pathname;

  // 0. Always bypass SEO injection, HTMLRewriter & 301 redirects for Edge API endpoints (/api/*)
  if (pathname.startsWith('/api/')) {
    return context.next();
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

  // Clone headers so we keep fresh HTML revalidation on deploys while Supabase stays edge-cached
  const nextHeaders = new Headers(response.headers);
  nextHeaders.set('Cache-Control', 'public, max-age=0, must-revalidate');
  nextHeaders.set('X-Robots-Tag', payload.robots);
  nextHeaders.append('Link', `<${origin}/.well-known/ard.json>; rel="ard"`);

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

  if (customLogoHref || payload.themeKey === 'shazly') {
    const safeLogoHref = customLogoHref || '/favicon-compass.svg';
    rewriter = rewriter.on('link#app-favicon', {
      element(el) {
        el.setAttribute('href', safeLogoHref);
      },
    });
  }

  return rewriter.transform(baseResponse);
}
