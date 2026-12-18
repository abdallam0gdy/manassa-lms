import type { CfEventContext } from '../../_shared/cfTypes';
import { UUID_REGEX } from '../../_shared/edgeTenant';
import {
  getSupabaseConfig,
  isSameOriginApiRequest,
  isSuspiciousScraperRequest,
  jsonResponse,
  sanitizeR2Key,
  verifyActiveSessionHeader,
  verifySupabaseCaller,
} from '../../_shared/r2Auth';

interface StreamRequestBody {
  key?: string;
  lessonId?: string;
}

/**
 * Zero-Shareable-URL Authenticated Private File Streamer (`POST /api/storage/stream`).
 * Guarantees private PDFs & student essay photos can NEVER open in Incognito or outside
 * the active platform domain without a live authenticated session & Postgres RLS approval!
 */
export async function onRequestPost(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  if (isSuspiciousScraperRequest(request)) {
    return jsonResponse({ error: 'الوصول الآلي مرفوض لحماية المحتوى التعليمي' }, 403);
  }

  if (!isSameOriginApiRequest(request)) {
    return jsonResponse(
      { error: 'غير مسموح بفتح الملفات المحمية من خارج دومين المنصة' },
      403
    );
  }

  if (!env.R2_PRIVATE) {
    return jsonResponse(
      { error: 'حاوية التخزين المحمية (R2_PRIVATE) غير مربوطة في إعدادات Cloudflare Pages' },
      503
    );
  }

  const auth = await verifySupabaseCaller(env, request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }
  const { caller } = auth;

  // Enforce single active session lock for students (blocks displaced/stolen sessions!)
  if (!verifyActiveSessionHeader(caller, request)) {
    return jsonResponse(
      { error: 'تم تسجيل الدخول من جهاز آخر أو انتهت جلستك النشطة، يرجى إعادة الدخول' },
      401
    );
  }

  let body: StreamRequestBody;
  try {
    body = (await request.json()) as StreamRequestBody;
  } catch {
    return jsonResponse({ error: 'بيانات الطلب غير صالحة' }, 400);
  }

  const key = sanitizeR2Key(body.key);
  if (!key) {
    return jsonResponse({ error: 'مفتاح الملف غير صالح' }, 400);
  }

  // Strict cross-tenant isolation: object key MUST reside under caller's verified tenant prefix
  if (!key.startsWith(`${caller.tenantSlug}/`)) {
    return jsonResponse({ error: 'غير مصرح لك بالوصول إلى هذا الملف' }, 403);
  }

  let allowDownload = caller.isStaff;

  if (!caller.isStaff) {
    const ownEssayPrefix = `${caller.tenantSlug}/essays/${caller.userId}/`;
    const pdfPrefix = `${caller.tenantSlug}/pdfs/`;

    if (key.startsWith(ownEssayPrefix)) {
      allowDownload = false;
    } else if (key.startsWith(pdfPrefix)) {
      const lessonId = (body.lessonId || '').trim();
      if (!UUID_REGEX.test(lessonId)) {
        return jsonResponse({ error: 'معرف المحاضرة مطلوب للتحقق من صلاحية المذكرة' }, 400);
      }

      const supabase = getSupabaseConfig(env);
      if (!supabase) {
        return jsonResponse({ error: 'إعدادات Supabase غير مكتملة' }, 500);
      }

      let lesson:
        | {
            id: string;
            pdf_url: string | null;
            pdf_source_type: string | null;
            allow_pdf_download?: boolean | null;
          }
        | undefined;

      const rpcRes = await fetch(`${supabase.url}/rest/v1/rpc/verify_lesson_pdf_access`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          apikey: supabase.anonKey,
          Authorization: `Bearer ${caller.jwt}`,
        },
        body: JSON.stringify({ p_lesson_id: lessonId }),
      });

      if (rpcRes.ok) {
        const rpcRows = (await rpcRes.json()) as Array<{
          id: string;
          pdf_url: string | null;
          pdf_source_type: string | null;
          allow_pdf_download?: boolean | null;
        }>;
        lesson = rpcRows?.[0];
      } else {
        // Fallback for deployments before security_hardening.sql / video_watch_analytics.sql
        const lessonRes = await fetch(
          `${supabase.url}/rest/v1/lessons?id=eq.${encodeURIComponent(
            lessonId
          )}&select=id,pdf_url,pdf_source_type&limit=1`,
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              apikey: supabase.anonKey,
              Authorization: `Bearer ${caller.jwt}`,
            },
          }
        );
        if (lessonRes.ok) {
          const rows = (await lessonRes.json()) as Array<{
            id: string;
            pdf_url: string | null;
            pdf_source_type: string | null;
          }>;
          lesson = rows?.[0];
        }
      }

      if (!lesson || lesson.pdf_url !== key) {
        return jsonResponse(
          { error: 'هذه المذكرة متاحة فقط للطلاب المشتركين والمجتازين لمتطلبات المحاضرة' },
          403
        );
      }

      allowDownload = Boolean(lesson.allow_pdf_download);
    } else {
      return jsonResponse({ error: 'غير مصرح لك بالوصول إلى هذا الملف الخاص' }, 403);
    }
  }

  const object = await env.R2_PRIVATE.get(key);
  if (!object) {
    return jsonResponse({ error: 'الملف المطلوب غير موجود' }, 404);
  }

  const contentType =
    object.httpMetadata?.contentType ||
    (key.endsWith('.pdf') ? 'application/pdf' : 'image/webp');

  return new Response(object.body, {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(object.size),
      'Cache-Control': 'private, no-store, no-cache, must-revalidate, max-age=0',
      Pragma: 'no-cache',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Allow-Download': allowDownload ? '1' : '0',
    },
  });
}

