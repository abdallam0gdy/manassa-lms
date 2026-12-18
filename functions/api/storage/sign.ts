import { jsonResponse } from '../../_shared/r2Auth';

/**
 * Legacy signed-URL minting endpoint intentionally disabled (410 Gone).
 * Private assets now stream strictly via authenticated same-origin `POST /api/storage/stream`.
 */
export async function onRequest(): Promise<Response> {
  return jsonResponse(
    {
      error:
        'تم ترقية نظام الحماية لاستخدام البث المباشر الموثّق داخل المنصة (/api/storage/stream) بدلاً من الروابط المؤقتة.',
    },
    410
  );
}
