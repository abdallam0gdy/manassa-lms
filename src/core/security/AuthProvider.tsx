import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation } from 'react-router-dom';
import { LogOut, ShieldAlert } from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import type {
  EducationType,
  GradeLevel,
  Profile,
  StudyMode,
  UserRole,
} from '@/core/types/database';
import {
  isValidEgyptianPhone,
  normalizeEgyptianPhone,
  phoneToSyntheticEmail,
} from '@/core/utils/egyptianAcademic';
import {
  clearLocalActiveSessionId,
  generateUuid,
  getLocalActiveSessionId,
  getOrCreatePersistentDeviceId,
  getReadableDeviceLabel,
  storeLocalActiveSessionId,
} from '@/core/security/deviceId';
import { useToast } from '@/core/components/ToastProvider';
import { Modal } from '@/core/components/Modal';
import { ForcePasswordChangeGate } from '@/core/security/ForcePasswordChangeGate';

export const SESSION_DISPLACED_MESSAGE =
  'تم تسجيل الدخول من جهاز آخر، تم إنهاء جلستك الحالية';

const DEVICE_REVOKED_MESSAGE =
  'تم إلغاء اعتماد هذا الجهاز من حسابك بواسطة إدارة المنصة، يرجى تسجيل الدخول مجدداً';

export interface StudentRegistrationInput {
  fullName: string;
  phone: string;
  parentPhone: string;
  password: string;
  gradeLevel: GradeLevel;
  educationType: EducationType;
  studyMode: StudyMode;
  academicTrack: string | null;
}

interface AuthResult {
  success: boolean;
  error?: string;
  code?: string;
  role?: UserRole;
}

interface AuthContextValue {
  profile: Profile | null;
  loading: boolean;
  isAuthenticated: boolean;
  mustChangePassword: boolean;
  isStudent: boolean;
  isTeacher: boolean;
  isStaff: boolean;
  hasRole: (roles: UserRole[]) => boolean;
  signInWithPhone: (phone: string, password: string) => Promise<AuthResult>;
  registerStudent: (input: StudentRegistrationInput) => Promise<AuthResult>;
  completeForcedPasswordChange: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  signOut: (customAlertMessage?: string) => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { tenant } = useTenant();
  const toast = useToast();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [forcedLogoutNotice, setForcedLogoutNotice] = useState<string | null>(null);
  const loginInFlightRef = useRef<boolean>(false);
  const forcedSignOutInFlightRef = useRef<boolean>(false);

  const performForcedSignOut = useCallback(
    async (message: string, targetUserId?: string) => {
      if (forcedSignOutInFlightRef.current) return;
      forcedSignOutInFlightRef.current = true;
      try {
        const uid = targetUserId || profile?.id;
        setProfile(null);
        setMustChangePassword(false);
        clearLocalActiveSessionId(uid);
        // CRITICAL: Always use { scope: 'local' } so kicking Device 1 NEVER revokes Device 2's active session!
        await supabase.auth.signOut({ scope: 'local' });
        setForcedLogoutNotice(message);
        toast.error(message);
      } finally {
        forcedSignOutInFlightRef.current = false;
      }
    },
    [profile?.id, toast]
  );

  const fetchUserProfile = useCallback(
    async (userId: string): Promise<Profile | null> => {
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      if (error || !data) {
        return null;
      }

      const fetched = data as Profile;
      // Strict Multi-Tenant Guard: never allow a session from Tenant A on Tenant B
      if (fetched.tenant_id !== tenant.id) {
        clearLocalActiveSessionId(userId);
        await supabase.auth.signOut({ scope: 'local' });
        return null;
      }

      return fetched;
    },
    [tenant.id]
  );

  const verifyDeviceAndBindSession = useCallback(
    async (userId: string): Promise<{ ok: boolean; code?: string; message?: string }> => {
      const deviceId = await getOrCreatePersistentDeviceId();
      const deviceLabel = getReadableDeviceLabel();
      const freshSessionId = generateUuid();

      // Store locally BEFORE RPC so instant Realtime UPDATE event matches our new session ID
      storeLocalActiveSessionId(userId, freshSessionId);

      const { data, error } = await supabase.rpc('register_or_verify_device', {
        p_device_id: deviceId,
        p_device_label: deviceLabel,
        p_session_id: freshSessionId,
      });

      if (error) {
        clearLocalActiveSessionId(userId);
        return {
          ok: false,
          code: 'RPC_ERROR',
          message: 'تعذر التحقق من الجهاز حالياً، يرجى المحاولة مرة أخرى',
        };
      }

      const result = (data || {}) as {
        success?: boolean;
        code?: string;
        message?: string;
      };

      if (!result.success) {
        clearLocalActiveSessionId(userId);
        return {
          ok: false,
          code: result.code || 'DEVICE_ERROR',
          message:
            result.code === 'DEVICE_LIMIT_EXCEEDED'
              ? result.message ||
                'عفواً، لقد وصلت للحد الأقصى للأجهزة المسموح بها على حسابك. يرجى التواصل مع المعلم لإعادة ضبط الجهاز.'
              : result.message || 'غير مسموح بتسجيل الدخول من هذا الجهاز',
        };
      }

      return { ok: true, code: 'OK' };
    },
    []
  );

  // Initial session hydration on app boot or tenant switch
  useEffect(() => {
    let mounted = true;

    const hydrate = async () => {
      setLoading(true);
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.user) {
          if (mounted) {
            setProfile(null);
            setLoading(false);
          }
          return;
        }

        const loadedProfile = await fetchUserProfile(session.user.id);
        if (!loadedProfile) {
          if (mounted) {
            setProfile(null);
            setLoading(false);
          }
          return;
        }

        if (loadedProfile.is_banned) {
          await supabase.auth.signOut({ scope: 'local' });
          clearLocalActiveSessionId(loadedProfile.id);
          if (mounted) {
            setProfile(null);
            setForcedLogoutNotice('تم إيقاف هذا الحساب من قبل إدارة المنصة');
            setLoading(false);
          }
          return;
        }

        const localSessionId = getLocalActiveSessionId(loadedProfile.id);

        // Enforce Single Active Session for students on page reload/hydration
        if (
          loadedProfile.role === 'student' &&
          localSessionId &&
          loadedProfile.active_session_id !== localSessionId
        ) {
          await supabase.auth.signOut({ scope: 'local' });
          clearLocalActiveSessionId(loadedProfile.id);
          if (mounted) {
            setProfile(null);
            setForcedLogoutNotice(SESSION_DISPLACED_MESSAGE);
            setLoading(false);
          }
          return;
        }

        // Verify this browser's device token is still authorized in user_devices
        if (loadedProfile.role === 'student' && localSessionId) {
          const deviceId = await getOrCreatePersistentDeviceId();
          const { data: deviceRow } = await supabase
            .from('user_devices')
            .select('id')
            .eq('user_id', loadedProfile.id)
            .eq('device_id', deviceId)
            .maybeSingle();

          if (!deviceRow) {
            await supabase.auth.signOut({ scope: 'local' });
            clearLocalActiveSessionId(loadedProfile.id);
            if (mounted) {
              setProfile(null);
              setForcedLogoutNotice(DEVICE_REVOKED_MESSAGE);
              setLoading(false);
            }
            return;
          }
        }

        // If local session token was missing, re-verify device and bind a fresh session
        if (!localSessionId) {
          const check = await verifyDeviceAndBindSession(loadedProfile.id);
          if (!check.ok) {
            await supabase.auth.signOut({ scope: 'local' });
            if (mounted) {
              setProfile(null);
              if (check.message) setForcedLogoutNotice(check.message);
              setLoading(false);
            }
            return;
          }
          const refreshed = await fetchUserProfile(loadedProfile.id);
          if (mounted) {
            setProfile(refreshed);
            setMustChangePassword(
              Boolean(session.user.user_metadata?.must_change_password) ||
                Boolean(refreshed?.must_change_password)
            );
            setLoading(false);
          }
          return;
        }

        if (mounted) {
          setProfile(loadedProfile);
          setMustChangePassword(
            Boolean(session.user.user_metadata?.must_change_password) ||
              Boolean(loadedProfile.must_change_password)
          );
          setLoading(false);
        }
      } catch {
        if (mounted) {
          setProfile(null);
          setMustChangePassword(false);
          setLoading(false);
        }
      }
    };

    void hydrate();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        if (mounted) {
          setProfile(null);
          setMustChangePassword(false);
        }
      } else if (event === 'USER_UPDATED' && session?.user) {
        if (mounted) {
          setMustChangePassword(Boolean(session.user.user_metadata?.must_change_password));
        }
      } else if (event === 'TOKEN_REFRESHED' && session?.access_token) {
        void supabase.realtime.setAuth(session.access_token);
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [fetchUserProfile, verifyDeviceAndBindSession]);

  // Layer 2A: Supabase Realtime Subscription on `profiles.active_session_id` & `is_banned`
  useEffect(() => {
    if (!profile?.id) return;

    let active = true;
    let channelRef: ReturnType<typeof supabase.channel> | null = null;

    const subscribeRealtime = async () => {
      // Ensure Realtime WebSocket has the fresh authenticated JWT before subscribing (required for RLS!)
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;

      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }
      if (!active) return;

      const localDeviceId = await getOrCreatePersistentDeviceId();
      if (!active) return;

      channelRef = supabase
        .channel(`profile-session-guard-${profile.id}`)
        .on(
          'postgres_changes',
          {
            event: 'UPDATE',
            schema: 'public',
            table: 'profiles',
            filter: `id=eq.${profile.id}`,
          },
          (payload) => {
            if (loginInFlightRef.current) return;
            const updated = payload.new as Partial<Profile>;

            if (updated.is_banned) {
              void performForcedSignOut('تم إيقاف حسابك من قبل إدارة المنصة', profile.id);
              return;
            }

            if (profile.role === 'student') {
              const localSessionId = getLocalActiveSessionId(profile.id);
              if (localSessionId && updated.active_session_id !== localSessionId) {
                void performForcedSignOut(SESSION_DISPLACED_MESSAGE, profile.id);
              }
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: 'DELETE',
            schema: 'public',
            table: 'user_devices',
            filter: `user_id=eq.${profile.id}`,
          },
          (payload) => {
            if (loginInFlightRef.current || profile.role !== 'student') return;
            const removed = payload.old as { device_id?: string };
            if (removed?.device_id && removed.device_id === localDeviceId) {
              void performForcedSignOut(DEVICE_REVOKED_MESSAGE, profile.id);
            }
          }
        )
        .subscribe();
    };

    void subscribeRealtime();

    return () => {
      active = false;
      if (channelRef) {
        void supabase.removeChannel(channelRef);
      }
    };
  }, [profile?.id, profile?.role, performForcedSignOut]);

  // Layer 2B: Fallback Check on Route Change, Tab Focus, and Visibility Resume
  const checkActiveSessionFallback = useCallback(async () => {
    if (!profile?.id || loginInFlightRef.current || forcedSignOutInFlightRef.current) return;

    const { data, error } = await supabase
      .from('profiles')
      .select('active_session_id, is_banned')
      .eq('id', profile.id)
      .maybeSingle();

    if (error || !data) return;

    if (data.is_banned) {
      await performForcedSignOut('تم إيقاف حسابك من قبل إدارة المنصة', profile.id);
      return;
    }

    if (profile.role === 'student') {
      const localSessionId = getLocalActiveSessionId(profile.id);
      if (localSessionId && data.active_session_id !== localSessionId) {
        await performForcedSignOut(SESSION_DISPLACED_MESSAGE, profile.id);
        return;
      }

      // Also verify teacher has not deleted this browser's device from user_devices
      const deviceId = await getOrCreatePersistentDeviceId();
      const { data: deviceRow, error: deviceErr } = await supabase
        .from('user_devices')
        .select('id')
        .eq('user_id', profile.id)
        .eq('device_id', deviceId)
        .maybeSingle();

      if (!deviceErr && !deviceRow) {
        await performForcedSignOut(DEVICE_REVOKED_MESSAGE, profile.id);
      }
    }
  }, [profile?.id, profile?.role, performForcedSignOut]);

  useEffect(() => {
    if (!profile?.id) return;

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void checkActiveSessionFallback();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [profile?.id, checkActiveSessionFallback]);

  const signInWithPhone = useCallback(
    async (rawPhone: string, password: string): Promise<AuthResult> => {
      loginInFlightRef.current = true;
      try {
        const cleanPhone = normalizeEgyptianPhone(rawPhone);
        if (!isValidEgyptianPhone(cleanPhone)) {
          return {
            success: false,
            code: 'INVALID_PHONE',
            error: 'رقم الهاتف المصري غير صحيح (يجب أن يبدأ بـ 010/011/012/015 ويتكون من 11 رقماً)',
          };
        }

        const syntheticEmail = phoneToSyntheticEmail(cleanPhone, tenant.slug);

        const { data, error } = await supabase.auth.signInWithPassword({
          email: syntheticEmail,
          password,
        });

        if (error || !data.user) {
          return {
            success: false,
            code: 'INVALID_CREDENTIALS',
            error: 'رقم الهاتف أو كلمة المرور غير صحيحة',
          };
        }

        const deviceVerification = await verifyDeviceAndBindSession(data.user.id);
        if (!deviceVerification.ok) {
          // CRITICAL: Use { scope: 'local' } so a rejected 2nd device NEVER logs out the valid 1st device!
          await supabase.auth.signOut({ scope: 'local' });
          return {
            success: false,
            code: deviceVerification.code,
            error: deviceVerification.message,
          };
        }

        const loadedProfile = await fetchUserProfile(data.user.id);
        if (!loadedProfile) {
          await supabase.auth.signOut({ scope: 'local' });
          return {
            success: false,
            code: 'TENANT_MISMATCH',
            error: 'هذا الحساب غير مسجل على هذه المنصة',
          };
        }

        setProfile(loadedProfile);
        setMustChangePassword(
          Boolean(data.user.user_metadata?.must_change_password) ||
            Boolean(loadedProfile.must_change_password)
        );
        return {
          success: true,
          role: loadedProfile.role,
        };
      } finally {
        loginInFlightRef.current = false;
      }
    },
    [tenant.slug, verifyDeviceAndBindSession, fetchUserProfile]
  );

  const registerStudent = useCallback(
    async (input: StudentRegistrationInput): Promise<AuthResult> => {
      loginInFlightRef.current = true;
      try {
        const cleanPhone = normalizeEgyptianPhone(input.phone);
        const cleanParentPhone = normalizeEgyptianPhone(input.parentPhone);

        if (!isValidEgyptianPhone(cleanPhone)) {
          return {
            success: false,
            code: 'INVALID_PHONE',
            error: 'رقم موبايل الطالب غير صحيح (11 رقماً يبدأ بـ 010/011/012/015)',
          };
        }

        if (!isValidEgyptianPhone(cleanParentPhone)) {
          return {
            success: false,
            code: 'INVALID_PARENT_PHONE',
            error: 'رقم موبايل ولي الأمر غير صحيح (11 رقماً مصرياً)',
          };
        }

        if (cleanPhone === cleanParentPhone) {
          return {
            success: false,
            code: 'SAME_PARENT_PHONE',
            error: 'يجب أن يكون رقم هاتف ولي الأمر مختلفاً عن رقم هاتف الطالب',
          };
        }

        const syntheticEmail = phoneToSyntheticEmail(cleanPhone, tenant.slug);

        const { data, error } = await supabase.auth.signUp({
          email: syntheticEmail,
          password: input.password,
          options: {
            data: {
              tenant_id: tenant.id,
              full_name: input.fullName.trim(),
              phone: cleanPhone,
              parent_phone: cleanParentPhone,
              grade_level: input.gradeLevel,
              education_type: input.educationType,
              study_mode: input.studyMode,
              academic_track:
                input.gradeLevel === '1sec' ? null : input.academicTrack || null,
            },
          },
        });

        if (error || !data.user) {
          const lowerMsg = (error?.message || '').toLowerCase();
          if (lowerMsg.includes('already registered') || lowerMsg.includes('unique')) {
            return {
              success: false,
              code: 'PHONE_ALREADY_EXISTS',
              error: 'رقم الهاتف مسجل بالفعل على هذه المنصة، يمكنك تسجيل الدخول مباشرة',
            };
          }
          return {
            success: false,
            code: 'SIGNUP_FAILED',
            error: error?.message || 'تعذر إنشاء الحساب، يرجى التحقق من البيانات والمحاولة مجدداً',
          };
        }

        if (!data.session) {
          return {
            success: false,
            code: 'EMAIL_CONFIRM_ENABLED',
            error:
              'تم إنشاء الحساب، ولكن خيار تأكيد البريد الإلكتروني مفعل في إعدادات Supabase Auth. يرجى تعطيل Confirm Email من لوحة تحكم Supabase.',
          };
        }

        const deviceVerification = await verifyDeviceAndBindSession(data.user.id);
        if (!deviceVerification.ok) {
          await supabase.auth.signOut({ scope: 'local' });
          return {
            success: false,
            code: deviceVerification.code,
            error: deviceVerification.message,
          };
        }

        const loadedProfile = await fetchUserProfile(data.user.id);
        if (!loadedProfile) {
          return {
            success: false,
            code: 'PROFILE_CREATE_FAILED',
            error: 'تم إنشاء المستخدم ولكن تعذر تحميل الملف الشخصي، يرجى تسجيل الدخول',
          };
        }

        setProfile(loadedProfile);
        setMustChangePassword(
          Boolean(data.user.user_metadata?.must_change_password) ||
            Boolean(loadedProfile.must_change_password)
        );
        return {
          success: true,
          role: loadedProfile.role,
        };
      } finally {
        loginInFlightRef.current = false;
      }
    },
    [tenant.id, tenant.slug, verifyDeviceAndBindSession, fetchUserProfile]
  );

  const completeForcedPasswordChange = useCallback(
    async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
      if (newPassword.length < 6) {
        return {
          success: false,
          error: 'كلمة المرور الجديدة يجب أن تتكون من 6 أحرف أو أرقام على الأقل',
        };
      }

      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        data: {
          must_change_password: false,
          password_changed_at: new Date().toISOString(),
        },
      });

      if (error) {
        const lower = error.message.toLowerCase();
        if (lower.includes('different from the old password') || lower.includes('same password')) {
          return {
            success: false,
            error: 'كلمة المرور الجديدة يجب أن تكون مختلفة عن كلمة المرور المؤقتة',
          };
        }
        return {
          success: false,
          error: error.message || 'تعذر تحديث كلمة المرور حالياً، حاول مرة أخرى',
        };
      }

      // Best-effort sync to public.profiles.must_change_password if SQL migration is applied
      try {
        await supabase.rpc('clear_own_must_change_password');
      } catch {
        // Optional column/RPC; auth metadata already unlocked the user cleanly
      }

      setMustChangePassword(false);
      setProfile((prev) => (prev ? { ...prev, must_change_password: false } : prev));
      toast.success('تم تعيين كلمة المرور الجديدة بنجاح! مرحباً بك في المنصة');
      return { success: true };
    },
    [toast]
  );

  const signOut = useCallback(
    async (customAlertMessage?: string) => {
      const uid = profile?.id;
      setProfile(null);
      setMustChangePassword(false);
      clearLocalActiveSessionId(uid);
      await supabase.auth.signOut({ scope: 'local' });
      if (customAlertMessage) {
        setForcedLogoutNotice(customAlertMessage);
      }
    },
    [profile?.id]
  );

  const refreshProfile = useCallback(async () => {
    if (!profile?.id) return;
    const updated = await fetchUserProfile(profile.id);
    if (updated) setProfile(updated);
  }, [profile?.id, fetchUserProfile]);

  const role = profile?.role;
  const isStudent = role === 'student';
  const isTeacher = role === 'teacher';
  const isStaff = role === 'teacher' || role === 'assistant' || role === 'super_admin';
  const hasRole = useCallback(
    (allowedRoles: UserRole[]) => Boolean(role && allowedRoles.includes(role)),
    [role]
  );

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        isAuthenticated: Boolean(profile),
        mustChangePassword,
        isStudent,
        isTeacher,
        isStaff,
        hasRole,
        signInWithPhone,
        registerStudent,
        completeForcedPasswordChange,
        signOut,
        refreshProfile,
      }}
    >
      <SessionRouteChangeGuard onRouteChanged={checkActiveSessionFallback} />
      {children}

      {profile && profile.role === 'student' && mustChangePassword && (
        <ForcePasswordChangeGate
          studentName={profile.full_name}
          studentPhone={profile.phone}
          onSubmitNewPassword={completeForcedPasswordChange}
          onSignOut={() => signOut()}
        />
      )}

      <Modal
        open={Boolean(forcedLogoutNotice)}
        onClose={() => setForcedLogoutNotice(null)}
        title="تنبيه أمان الجلسة"
        maxWidthClass="max-w-md"
      >
        <div className="text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <p className="text-base font-bold text-slate-900 dark:text-white leading-relaxed">
            {forcedLogoutNotice}
          </p>
          <button
            type="button"
            onClick={() => setForcedLogoutNotice(null)}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-brand-primary text-white font-bold text-sm hover:opacity-95 transition-opacity"
          >
            <LogOut className="w-4 h-4" />
            <span>حسناً، فهمت</span>
          </button>
        </div>
      </Modal>
    </AuthContext.Provider>
  );
};

/**
 * Layer 2B: Fallback check on every React Router navigation change
 * in case WebSocket/Realtime connection drops on unstable mobile networks.
 */
const SessionRouteChangeGuard: React.FC<{ onRouteChanged: () => Promise<void> }> = ({
  onRouteChanged,
}) => {
  const location = useLocation();

  useEffect(() => {
    void onRouteChanged();
  }, [location.pathname, location.search, onRouteChanged]);

  return null;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
