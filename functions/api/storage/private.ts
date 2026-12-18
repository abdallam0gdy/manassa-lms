import { jsonResponse } from '../../_shared/r2Auth';

/**
 * Legacy direct-URL endpoint intentionally disabled (410 Gone).
 * All private PDFs and student essay images are strictly streamed inside the platform
 * via authenticated same-origin `POST /api/storage/stream` so no link can ever open in Incognito!
 */
export async function onRequest(): Promise<Response> {
  return jsonResponse(
    {
      error:
        'تم إيقاف فتح الملفات المحمية عبر الروابط المباشرة لرفع مستوى الأمان. يرجى فتح المذكرة من داخل المنصة بعد تسجيل الدخول.',
    },
    410
  );
}
