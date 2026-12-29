import type { CfEventContext } from '../../_shared/cfTypes';
import {
  getSupabaseConfig,
  isSameOriginApiRequest,
  jsonResponse,
  verifySupabaseCaller,
} from '../../_shared/r2Auth';

const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReadableTempPassword(length = 8): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += TEMP_PASSWORD_ALPHABET[bytes[i] % TEMP_PASSWORD_ALPHABET.length];
  }
  return out;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Builds compatible admin headers for BOTH modern Supabase Secret Keys (`sb_secret_*`,
 * which are NOT JWTs and must be sent strictly via `apikey`) and legacy JWT `service_role` keys.
 */
function buildSupabaseAdminHeaders(
  secretKey: string,
  extra: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: secretKey,
    'User-Agent': 'manassa-lms-edge/1.0',
    ...extra,
  };
  if (!secretKey.startsWith('sb_secret_') && secretKey.split('.').length === 3) {
    headers.Authorization = `Bearer ${secretKey}`;
  }
  return headers;
}

/**
 * POST /api/auth/reset-student-password
 * Staff-only endpoint allowing a tenant's teacher/assistant to issue a temporary password
 * for one of their own students and flag the account with `must_change_password = true`.
 *
 * Strict Multi-Tenant Isolation:
 *  1. Verifies teacher JWT directly against Supabase Auth + RLS profile lookup.
 *  2. Queries the target student using the teacher's OWN JWT + `tenant_id = caller.tenantId`
 *     so cross-tenant resets are mathematically impossible.
 *  3. Enforces `target.role === 'student'` (staff/teachers cannot reset other staff accounts).
 *  4. Uses `env.SUPABASE_SERVICE_ROLE_KEY` exclusively server-side to call Supabase Auth Admin API.
 */
export async function onRequestPost(context: CfEventContext): Promise<Response> {
  const { request, env } = context;

  if (!isSameOriginApiRequest(request)) {
    return jsonResponse({ error: 'مصدر الطلب غير مصرح به' }, 403);
  }

  const auth = await verifySupabaseCaller(env, request);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }
  const { caller } = auth;

  if (!caller.isStaff) {
    return jsonResponse(
      { error: 'هذه العملية متاحة للمعلم وفريق الإدارة فقط' },
      403
    );
  }

  const supabase = getSupabaseConfig(env);
  const serviceRoleKey = (env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!supabase || !serviceRoleKey) {
    return jsonResponse(
      {
        error:
          'متغير SUPABASE_SERVICE_ROLE_KEY غير مضبوط بعد في إعدادات Cloudflare Pages (Secrets). يرجى إضافته لتفعيل إعادة تعيين كلمة مرور الطلاب.',
      },
      503
    );
  }

  let body: { studentId?: unknown; temporaryPassword?: unknown };
  try {
    body = (await request.json()) as { studentId?: unknown; temporaryPassword?: unknown };
  } catch {
    return jsonResponse({ error: 'صيغة البيانات المرسلة غير صالحة' }, 400);
  }

  const studentId = String(body.studentId || '').trim();
  if (!UUID_REGEX.test(studentId)) {
    return jsonResponse({ error: 'معرف الطالب غير صالح' }, 400);
  }

  const rawCustomPassword =
    typeof body.temporaryPassword === 'string' ? body.temporaryPassword.trim() : '';

  let finalTempPassword: string;
  if (rawCustomPassword.length > 0) {
    if (rawCustomPassword.length < 6 || rawCustomPassword.length > 64) {
      return jsonResponse(
        { error: 'كلمة المرور المؤقتة يجب أن تكون بين 6 و 64 حرفاً أو رقماً' },
        400
      );
    }
    finalTempPassword = rawCustomPassword;
  } else {
    finalTempPassword = generateReadableTempPassword(8);
  }

  try {
    // 1. Verify target student belongs to caller's tenant using caller's OWN JWT + RLS
    const targetRes = await fetch(
      `${supabase.url}/rest/v1/profiles?id=eq.${encodeURIComponent(
        studentId
      )}&tenant_id=eq.${encodeURIComponent(
        caller.tenantId
      )}&select=id,full_name,phone,role,tenant_id&limit=1`,
      {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          apikey: supabase.anonKey,
          Authorization: `Bearer ${caller.jwt}`,
        },
      }
    );

    if (!targetRes.ok) {
      return jsonResponse({ error: 'تعذر التحقق من بيانات الطالب' }, 403);
    }

    const targetRows = (await targetRes.json()) as Array<{
      id: string;
      full_name: string;
      phone: string;
      role: string;
      tenant_id: string;
    }>;

    const student = targetRows?.[0];
    if (!student || student.tenant_id !== caller.tenantId) {
      return jsonResponse({ error: 'لم يتم العثور على هذا الطالب ضمن منصتك' }, 404);
    }

    if (student.role !== 'student') {
      return jsonResponse(
        { error: 'يمكن إعادة تعيين كلمة المرور لحسابات الطلاب فقط من هذه الشاشة' },
        403
      );
    }

    // 2. Read existing auth user_metadata so we never overwrite tenant/name/phone fields
    let existingUserMetadata: Record<string, unknown> = {};
    const getUserRes = await fetch(
      `${supabase.url}/auth/v1/admin/users/${encodeURIComponent(student.id)}`,
      {
        method: 'GET',
        headers: buildSupabaseAdminHeaders(serviceRoleKey),
      }
    );

    if (!getUserRes.ok) {
      return jsonResponse(
        { error: 'تعذر الوصول لحساب المصادقة الخاص بالطالب، تأكد من صحة SUPABASE_SERVICE_ROLE_KEY' },
        502
      );
    }

    const existingAuthUser = (await getUserRes.json()) as {
      user_metadata?: Record<string, unknown>;
    };
    if (existingAuthUser?.user_metadata && typeof existingAuthUser.user_metadata === 'object') {
      existingUserMetadata = existingAuthUser.user_metadata;
    }

    const resetAt = new Date().toISOString();

    // 3. Update student's password & enforce `must_change_password = true` in Supabase Auth
    const updateAuthRes = await fetch(
      `${supabase.url}/auth/v1/admin/users/${encodeURIComponent(student.id)}`,
      {
        method: 'PUT',
        headers: buildSupabaseAdminHeaders(serviceRoleKey, {
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          password: finalTempPassword,
          user_metadata: {
            ...existingUserMetadata,
            must_change_password: true,
            password_reset_at: resetAt,
            password_reset_by: caller.userId,
          },
        }),
      }
    );

    if (!updateAuthRes.ok) {
      const errText = await updateAuthRes.text().catch(() => '');
      return jsonResponse(
        {
          error: 'تعذر تحديث كلمة مرور الطالب على خادم المصادقة',
          details: errText.slice(0, 180),
        },
        502
      );
    }

    // 4. Invalidate any prior active session & set profiles.must_change_password = true
    //    (gracefully falls back to clearing active_session_id alone if optional SQL column isn't migrated yet)
    const patchWithFlagRes = await fetch(
      `${supabase.url}/rest/v1/profiles?id=eq.${encodeURIComponent(
        student.id
      )}&tenant_id=eq.${encodeURIComponent(caller.tenantId)}`,
      {
        method: 'PATCH',
        headers: buildSupabaseAdminHeaders(serviceRoleKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({
          must_change_password: true,
          active_session_id: null,
        }),
      }
    );

    if (!patchWithFlagRes.ok) {
      await fetch(
        `${supabase.url}/rest/v1/profiles?id=eq.${encodeURIComponent(
          student.id
        )}&tenant_id=eq.${encodeURIComponent(caller.tenantId)}`,
        {
          method: 'PATCH',
          headers: buildSupabaseAdminHeaders(serviceRoleKey, {
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          }),
          body: JSON.stringify({
            active_session_id: null,
          }),
        }
      ).catch(() => {});
    }

    return jsonResponse(
      {
        success: true,
        studentId: student.id,
        studentName: student.full_name,
        studentPhone: student.phone,
        temporaryPassword: finalTempPassword,
        mustChangePassword: true,
      },
      200
    );
  } catch {
    return jsonResponse(
      { error: 'حدث خطأ غير متوقع أثناء إعادة تعيين كلمة المرور، حاول مرة أخرى' },
      500
    );
  }
}

