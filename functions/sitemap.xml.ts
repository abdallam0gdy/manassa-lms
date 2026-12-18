import type { CfEventContext } from './_shared/cfTypes';
import {
  fetchEdgePublicCatalog,
  getCanonicalOrigin,
  resolveEdgeTenant,
  type EdgeTenant,
} from './_shared/edgeTenant';
import { escapeHtml, isAbsoluteHttpUrl, resolveOgImage } from './_shared/seoBuilder';

function toIsoDate(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString().split('T')[0];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().split('T')[0];
  }
  return parsed.toISOString().split('T')[0];
}

function buildImageTag(imageUrl: string, title: string): string {
  return [
    '    <image:image>',
    `      <image:loc>${escapeHtml(imageUrl)}</image:loc>`,
    `      <image:title>${escapeHtml(title)}</image:title>`,
    '    </image:image>',
  ].join('\n');
}

/**
 * Handles both GET and HEAD requests for Googlebot / Bingbot / AI crawlers.
 * Includes Image Sitemap extension (`xmlns:image`), 4-hour Edge Cache, and
 * NEVER emits an empty `<urlset>` so Google Search Console always parses it cleanly.
 */
export async function onRequest(context: CfEventContext): Promise<Response> {
  const method = context.request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 });
  }

  const url = new URL(context.request.url);
  const tenant =
    (context.data.edgeTenant as EdgeTenant | null | undefined) ??
    (await resolveEdgeTenant(context));

  const origin = getCanonicalOrigin(url, tenant);
  const today = new Date().toISOString().split('T')[0];

  const courses = tenant ? await fetchEdgePublicCatalog(context, tenant) : [];
  const homeOgImage = tenant ? resolveOgImage(tenant, origin) : null;
  const homeTitle = tenant?.brand_name || 'المنصة التعليمية';

  const latestCourseDate =
    courses.length > 0
      ? courses
          .map((c) => toIsoDate(c.created_at))
          .sort()
          .pop() || today
      : today;

  const entries: string[] = [
    [
      '  <url>',
      `    <loc>${escapeHtml(`${origin}/`)}</loc>`,
      `    <lastmod>${latestCourseDate > today ? today : latestCourseDate}</lastmod>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      ...(homeOgImage && isAbsoluteHttpUrl(homeOgImage)
        ? [buildImageTag(homeOgImage, homeTitle)]
        : []),
      '  </url>',
    ].join('\n'),
  ];

  for (const course of courses) {
    const courseImage = isAbsoluteHttpUrl(course.thumbnail_url)
      ? course.thumbnail_url.trim()
      : homeOgImage;

    entries.push(
      [
        '  <url>',
        `    <loc>${escapeHtml(`${origin}/course/${course.id}`)}</loc>`,
        `    <lastmod>${toIsoDate(course.created_at)}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.9</priority>',
        ...(courseImage && isAbsoluteHttpUrl(courseImage)
          ? [buildImageTag(courseImage, course.title)]
          : []),
        '  </url>',
      ].join('\n')
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...entries,
    '</urlset>',
  ].join('\n');

  const headers: Record<string, string> = {
    'Content-Type': 'application/xml; charset=utf-8',
    'Cache-Control': 'public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400',
    'X-Content-Type-Options': 'nosniff',
  };

  return new Response(method === 'HEAD' ? null : xml, {
    status: 200,
    headers,
  });
}
