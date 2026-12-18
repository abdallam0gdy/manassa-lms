import type { CfEventContext } from '../../_shared/cfTypes';
import { UUID_REGEX } from '../../_shared/edgeTenant';
import {
  getSupabaseConfig,
  jsonResponse,
  sanitizeR2Key,
  SIGNED_URL_TTL_SECONDS,
  signPrivateR2Url,
  verifySupabaseCaller,
} from '../../_shared/r2Auth';

interface SignRequestBody {
  key?: string;
  lessonId?: string;
  download?: boolean;
}

export async function onRequestPost(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  const secret = (env.STORAGE_SIGNING_SECRET || '').trim();
  if (!secret || secret.length < 16) {
    return jsonResponse(
      { error: 'مفتاح التوقيع STORAGE_SIGNING_SECRET غير مضبوط في إعدادات Cloudflare Pages' },
      503
    );
  }

  const auth = await verifySupabaseCaller(env, request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }
  const { caller } = auth;

  let body: SignRequestBody;
  try {
    body = (await request.json()) as SignRequestBody;
  } catch {
    return jsonResponse({ error: 'بيانات الطلب غير صالحة' }, 400);
  }

  const key = sanitizeR2Key(body.key);
  if (!key) {
    return jsonResponse({ error: 'مفتاح الملف غير صالح' }, 400);
  }

  // Strict cross-tenant isolation: key MUST live inside caller's verified tenant prefix
  const tenantPrefix = `${caller.tenantSlug}/`;
  if (!key.startsWith(tenantPrefix)) {
    return jsonResponse({ error: 'غير مصرح لك بالوصول إلى هذا الملف' }, 403);
  }

  // Authorization rules by role & folder
  if (!caller.isStaff) {
    const ownEssayPrefix = `${caller.tenantSlug}/essays/${caller.userId}/`;
    const pdfPrefix = `${caller.tenantSlug}/pdfs/`;

    if (key.startsWith(ownEssayPrefix)) {
      // Student accessing their own uploaded handwritten essay photo
    } else if (key.startsWith(pdfPrefix)) {
      const lessonId = (body.lessonId || '').trim();
      if (!UUID_REGEX.test(lessonId)) {
        return jsonResponse({ error: 'معرف المحاضرة مطلوب للتحقق من صلاحية المذكرة' }, 400);
      }

      const supabase = getSupabaseConfig(env);
      if (!supabase) {
        return jsonResponse({ error: 'إعدادات Supabase غير مكتملة' }, 500);
      }

      // Verify PDF access using the STUDENT'S OWN JWT so Postgres RLS strictly enforces
      // active enrollment, not banned, and prerequisite exam gating (while allowing PDF access
      // even after video views are exhausted via verify_lesson_pdf_access RPC, with fallback to lessons table).
      let lesson: { id: string; pdf_url: string | null; pdf_source_type: string | null } | undefined;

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
        }>;
        lesson = rpcRows?.[0];
      } else {
        // Backwards-compatible fallback before video_watch_analytics.sql migration is applied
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

        if (!lessonRes.ok) {
          return jsonResponse({ error: 'تعذر التحقق من صلاحية الوصول للمذكرة' }, 403);
        }

        const lessonRows = (await lessonRes.json()) as Array<{
          id: string;
          pdf_url: string | null;
          pdf_source_type: string | null;
        }>;
        lesson = lessonRows?.[0];
      }

      if (!lesson || lesson.pdf_url !== key) {
        return jsonResponse(
          { error: 'هذه المذكرة متاحة فقط للطلاب المشتركين والمجتازين لمتطلبات المحاضرة' },
          403
        );
      }
    } else {
      return jsonResponse({ error: 'غير مصرح لك بالوصول إلى هذا الملف الخاص' }, 403);
    }
  }

  const exp = Math.floor(Date.now() / 1000) + SIGNED_URL_TTL_SECONDS;
  const sig = await signPrivateR2Url(secret, key, exp);

  const query = new URLSearchParams({
    key,
    exp: String(exp),
    sig,
  });
  if (body.download) {
    query.set('dl', '1');
  }

  return jsonResponse({
    success: true,
    signedUrl: `/api/storage/private?${query.toString()}`,
    expiresAt: exp,
    ttlSeconds: SIGNED_URL_TTL_SECONDS,
  });
}
