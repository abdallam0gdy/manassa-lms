import type { CfEventContext } from './_shared/cfTypes';
import {
  fetchEdgePublicCatalog,
  getCanonicalOrigin,
  resolveEdgeTenant,
  type EdgeTenant,
} from './_shared/edgeTenant';
import { escapeHtml } from './_shared/seoBuilder';

function toIsoDate(raw: string | null | undefined): string {
  if (!raw) return new Date().toISOString().split('T')[0];
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().split('T')[0];
  }
  return parsed.toISOString().split('T')[0];
}

export async function onRequestGet(context: CfEventContext): Promise<Response> {
  const url = new URL(context.request.url);
  const tenant =
    (context.data.edgeTenant as EdgeTenant | null | undefined) ??
    (await resolveEdgeTenant(context));

  if (!tenant) {
    return new Response(
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
      {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=300, s-maxage=300',
        },
      }
    );
  }

  const origin = getCanonicalOrigin(url, tenant);
  const courses = await fetchEdgePublicCatalog(context, tenant);
  const today = new Date().toISOString().split('T')[0];

  const entries: string[] = [
    [
      '  <url>',
      `    <loc>${escapeHtml(`${origin}/`)}</loc>`,
      `    <lastmod>${today}</lastmod>`,
      '    <changefreq>daily</changefreq>',
      '    <priority>1.0</priority>',
      '  </url>',
    ].join('\n'),
  ];

  for (const course of courses) {
    entries.push(
      [
        '  <url>',
        `    <loc>${escapeHtml(`${origin}/course/${course.id}`)}</loc>`,
        `    <lastmod>${toIsoDate(course.created_at)}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.9</priority>',
        '  </url>',
      ].join('\n')
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...entries,
    '</urlset>',
    '',
  ].join('\n');

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}

