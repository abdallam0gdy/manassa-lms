import type { CfEventContext } from './_shared/cfTypes';
import {
  getCanonicalOrigin,
  resolveEdgeTenant,
  type EdgeTenant,
} from './_shared/edgeTenant';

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

  const lines = [
    '# Manassa LMS — Dynamic Per-Tenant Robots Policy',
    '# Explicitly welcomes Search Engines & AI Search/Discovery Crawlers on public pages.',
    '',
    'User-agent: *',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Allow: /sitemap.xml',
    'Allow: /.well-known/ard.json',
    'Disallow: /student',
    'Disallow: /student/',
    'Disallow: /teacher',
    'Disallow: /teacher/',
    'Disallow: /login',
    'Disallow: /register',
    '',
    'User-agent: Googlebot',
    'Allow: /',
    'Allow: /course/',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: Google-Extended',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: GPTBot',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: ChatGPT-User',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: ClaudeBot',
    'Allow: /',
    'Allow: /course/',
    'Allow: /llms.txt',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    'User-agent: Bingbot',
    'Allow: /',
    'Allow: /course/',
    'Disallow: /student/',
    'Disallow: /teacher/',
    '',
    `Sitemap: ${origin}/sitemap.xml`,
    `# Agentic Resource Discovery (ARD): ${origin}/.well-known/ard.json`,
    `# AI Knowledge Summary: ${origin}/llms.txt`,
    '',
  ];

  return new Response(method === 'HEAD' ? null : lines.join('\n'), {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=14400, s-maxage=14400, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

