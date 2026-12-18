import type { CfEventContext } from '../../_shared/cfTypes';
import {
  isSuspiciousScraperRequest,
  jsonResponse,
  sanitizeR2Key,
  verifyPrivateR2Signature,
} from '../../_shared/r2Auth';

export async function onRequest(context: CfEventContext): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();

  if (method !== 'GET' && method !== 'HEAD') {
    return jsonResponse({ error: 'Method Not Allowed' }, 405);
  }

  if (isSuspiciousScraperRequest(request)) {
    return jsonResponse({ error: 'الوصول الآلي مرفوض لحماية المحتوى التعليمي' }, 403);
  }

  const secret = (env.STORAGE_SIGNING_SECRET || '').trim();
  if (!secret || !env.R2_PRIVATE) {
    return jsonResponse({ error: 'خدمة الملفات المحمية غير مهيأة بعد' }, 503);
  }

  const url = new URL(request.url);
  const key = sanitizeR2Key(url.searchParams.get('key'));
  const expRaw = url.searchParams.get('exp') || '';
  const sig = (url.searchParams.get('sig') || '').trim();
  const forceDownload = url.searchParams.get('dl') === '1';

  const exp = Number(expRaw);
  if (!key || !Number.isInteger(exp) || !sig) {
    return jsonResponse({ error: 'رابط الملف غير مكتمل أو غير صالح' }, 403);
  }

  const isValid = await verifyPrivateR2Signature(secret, key, exp, sig);
  if (!isValid) {
    return jsonResponse(
      { error: 'انتهت صلاحية رابط التحميل المؤقت (صالح لدقيقتين فقط). يرجى فتح المذكرة مجدداً من المنصة.' },
      403
    );
  }

  const object = await env.R2_PRIVATE.get(key);
  if (!object) {
    return jsonResponse({ error: 'الملف المطلوب غير موجود' }, 404);
  }

  const contentType =
    object.httpMetadata?.contentType ||
    (key.endsWith('.pdf') ? 'application/pdf' : 'image/webp');
  const fileName = key.split('/').pop() || 'document';
  const disposition = forceDownload
    ? `attachment; filename="${fileName}"`
    : `inline; filename="${fileName}"`;

  const headers = new Headers({
    'Content-Type': contentType,
    'Content-Disposition': disposition,
    'Content-Length': String(object.size),
    'Cache-Control': 'private, no-store, max-age=0',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });

  return new Response(method === 'HEAD' ? null : object.body, {
    status: 200,
    headers,
  });
}

