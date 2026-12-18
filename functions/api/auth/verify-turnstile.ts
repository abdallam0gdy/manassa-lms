import type { CfEventContext } from '../../_shared/cfTypes';
import {
  isSameOriginApiRequest,
  isSuspiciousScraperRequest,
  jsonResponse,
} from '../../_shared/r2Auth';

interface TurnstileRequestBody {
  token?: string;
}

/**
 * Verifies a Cloudflare Turnstile anti-bot token server-side (`POST /api/auth/verify-turnstile`).
 * Progressively activates when `TURNSTILE_SECRET_KEY` is configured in Cloudflare Pages Variables/Secrets.
 */
export async function onRequestPost(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  if (isSuspiciousScraperRequest(request)) {
    return jsonResponse({ success: false, error: 'تم رفض الطلب الآلي' }, 403);
  }

  if (!isSameOriginApiRequest(request)) {
    return jsonResponse({ success: false, error: 'مصدر الطلب غير مصرح به' }, 403);
  }

  const secret = (env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) {
    // Gracefully pass when Turnstile is not enabled yet on this deployment
    return jsonResponse({ success: true, skipped: true }, 200);
  }

  let body: TurnstileRequestBody;
  try {
    body = (await request.json()) as TurnstileRequestBody;
  } catch {
    return jsonResponse({ success: false, error: 'بيانات التحقق غير صالحة' }, 400);
  }

  const token = (body.token || '').trim();
  if (!token || token.length < 10) {
    return jsonResponse(
      { success: false, error: 'يرجى إتمام التحقق أولاً' },
      400
    );
  }

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) {
    form.append('remoteip', clientIp);
  }

  try {
    const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const outcome = (await verifyRes.json()) as {
      success?: boolean;
      hostname?: string;
      'error-codes'?: string[];
    };

    if (!outcome.success) {
      return jsonResponse(
        {
          success: false,
          error: 'فشل التحقق، يرجى المحاولة مرة أخرى',
          codes: outcome['error-codes'] || [],
        },
        403
      );
    }

    // Bind token verification strictly to our platform hostname (prevents cross-site token replay)
    const reqHostname = new URL(request.url).hostname.toLowerCase();
    const isLocalHost =
      reqHostname === 'localhost' ||
      reqHostname === '127.0.0.1' ||
      reqHostname.endsWith('.localhost');
    if (
      !isLocalHost &&
      outcome.hostname &&
      outcome.hostname.toLowerCase() !== reqHostname
    ) {
      return jsonResponse(
        { success: false, error: 'رمز التحقق لا يطابق هذا الموقع' },
        403
      );
    }

    return jsonResponse({ success: true }, 200);
  } catch {
    return jsonResponse(
      { success: false, error: 'تعذر الاتصال بخدمة التحقق الأمني، حاول مرة أخرى' },
      502
    );
  }
}

