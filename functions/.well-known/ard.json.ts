import type { CfEventContext } from '../_shared/cfTypes';
import {
  getCanonicalOrigin,
  resolveEdgeTenant,
  type EdgeTenant,
} from '../_shared/edgeTenant';

/**
 * Dynamic Per-Tenant Agentic Resource Discovery (ARD v0.91) Manifest (`/.well-known/ard.json`).
 * Complies with Google Lighthouse Agentic Browsing (`ard-schema`) & RFC 8141 `urn:air:` identifiers
 * so AI agents and registries can discover and verify each teacher's platform resources.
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
  const hostIdentifier = new URL(origin).hostname.toLowerCase();
  const displayName = tenant?.brand_name || 'المنصة التعليمية';
  const teacherName = tenant?.hero_config?.teacher_name || displayName;
  const subjectName = tenant?.settings?.seo?.subject_name || 'الثانوية العامة';
  const city = tenant?.settings?.seo?.city?.trim();

  const manifest = {
    specVersion: '0.91',
    host: {
      displayName,
      identifier: hostIdentifier,
    },
    entries: [
      {
        identifier: `urn:air:${hostIdentifier}:content:llms`,
        displayName: `دليل ${displayName} لوكلاء الذكاء الاصطناعي (llms.txt)`,
        description: `ملخص منظم وموثّق لبيانات ${teacherName} في مادة ${subjectName}، الصفوف والشُعب الدراسية، الكورسات المنشورة، ووسائل التواصل الرسمية.`,
        type: 'text/markdown',
        url: `${origin}/llms.txt`,
        representativeQueries: [
          `من هو ${teacherName} وما هي منصته الرسمية؟`,
          `كورسات ${subjectName} للثانوية العامة والبكالوريا المصرية على ${displayName}`,
          city
            ? `أماكن وسناتر ${teacherName} في ${city} ونظام الأونلاين`
            : `كيفية الاشتراك في كورسات ${displayName} أونلاين`,
        ],
      },
      {
        identifier: `urn:air:${hostIdentifier}:discovery:sitemap`,
        displayName: `خريطة الكورسات والصفحات العامة — ${displayName}`,
        description: `خريطة XML محدثة تلقائياً بجميع الصفحات العامة وروابط الكورسات المتاحة على ${displayName}.`,
        type: 'application/xml',
        url: `${origin}/sitemap.xml`,
        representativeQueries: [
          `جميع روابط كورسات ${teacherName}`,
          `صفحات شرح ومحاضرات ${subjectName} للصف الأول والثاني والثالث الثانوي`,
        ],
      },
    ],
  };

  const body = JSON.stringify(manifest, null, 2);

  return new Response(method === 'HEAD' ? null : body, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400',
      'Access-Control-Allow-Origin': '*',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

