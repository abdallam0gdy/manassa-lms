import type { CfEventContext } from '../../_shared/cfTypes';
import {
  isSameOriginApiRequest,
  jsonResponse,
  sanitizeR2Key,
  verifySupabaseCaller,
} from '../../_shared/r2Auth';

interface DeleteRequestBody {
  bucket?: 'public' | 'private';
  key?: string;
}

async function handleDelete(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  if (!isSameOriginApiRequest(request)) {
    return jsonResponse({ error: 'مصدر طلب الحذف غير مصرح به' }, 403);
  }

  const auth = await verifySupabaseCaller(env, request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }
  const { caller } = auth;

  if (!caller.isStaff) {
    return jsonResponse({ error: 'حذف الملفات متاح للمعلم وفريق الإدارة فقط' }, 403);
  }

  let body: DeleteRequestBody;
  try {
    body = (await request.json()) as DeleteRequestBody;
  } catch {
    return jsonResponse({ error: 'بيانات الطلب غير صالحة' }, 400);
  }

  const bucketKind = body.bucket;
  const key = sanitizeR2Key(body.key);
  if ((bucketKind !== 'public' && bucketKind !== 'private') || !key) {
    return jsonResponse({ error: 'معرف الحاوية أو مفتاح الملف غير صالح' }, 400);
  }

  // Strict cross-tenant protection: staff can ONLY delete inside their verified tenant prefix
  if (!key.startsWith(`${caller.tenantSlug}/`)) {
    return jsonResponse({ error: 'غير مصرح بحذف ملفات خارج نطاق منصتك' }, 403);
  }

  const targetBucket = bucketKind === 'public' ? env.R2_PUBLIC : env.R2_PRIVATE;
  if (!targetBucket) {
    return jsonResponse({ error: 'حاوية التخزين غير مربوطة في إعدادات Cloudflare Pages' }, 503);
  }

  await targetBucket.delete(key);
  return jsonResponse({ success: true, deletedKey: key });
}

export const onRequestDelete = handleDelete;
export const onRequestPost = handleDelete;

