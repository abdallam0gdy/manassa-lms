import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { useToast } from '@/core/components/ToastProvider';
import type {
  AssessmentSubmission,
  Enrollment,
  Profile,
  UserDevice,
} from '@/core/types/database';

/**
 * Keeps Teacher Dashboard views, KPI stats, grading queue badges, access codes,
 * and registered student devices synchronized in real time via Supabase Realtime.
 */
export function useTeacherRealtime(): void {
  const { tenant } = useTenant();
  const { profile, isStaff } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  useEffect(() => {
    if (!profile?.id || !isStaff || !tenant.id) return;

    let active = true;
    let channelRef: ReturnType<typeof supabase.channel> | null = null;

    const subscribe = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;

      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }
      if (!active) return;

      const tenantFilter = `tenant_id=eq.${tenant.id}`;

      channelRef = supabase
        .channel(`teacher-realtime-sync-${tenant.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'profiles',
            filter: tenantFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['teacher-students', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats', tenant.id] });

            if (payload.eventType === 'INSERT') {
              const created = payload.new as Partial<Profile>;
              if (created.role === 'student') {
                toast.info(
                  created.full_name
                    ? `انضم طالب جديد إلى المنصة: ${created.full_name}`
                    : 'انضم طالب جديد إلى المنصة'
                );
              }
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'user_devices',
            filter: tenantFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['teacher-student-devices'] });
            void queryClient.invalidateQueries({
              queryKey: ['teacher-student-device-counts', tenant.id],
            });

            if (payload.eventType === 'INSERT') {
              const dev = payload.new as Partial<UserDevice>;
              const label = dev.device_label ? ` (${dev.device_label})` : '';
              toast.info(`تم تسجيل دخول طالب من جهاز جديد${label}`);
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'assessment_submissions',
            filter: tenantFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['pending-essays-count', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['pending-essay-reviews', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-student-submissions'] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-all-submissions', tenant.id] });

            const nextRow = payload.new as Partial<AssessmentSubmission>;
            const prevRow = payload.old as Partial<AssessmentSubmission>;

            if (
              (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') &&
              nextRow.status === 'pending_review' &&
              prevRow.status !== 'pending_review'
            ) {
              toast.info('وصل تسليم امتحان/واجب جديد بانتظار تصحيح الأسئلة المقالية');
            } else if (
              (payload.eventType === 'INSERT' && nextRow.status === 'graded') ||
              (payload.eventType === 'UPDATE' &&
                prevRow.status === 'in_progress' &&
                nextRow.status === 'graded')
            ) {
              toast.info('أنهى أحد الطلاب امتحاناً للتو وتم رصد الدرجة');
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'enrollments',
            filter: tenantFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-student-enrollments'] });

            if (payload.eventType === 'INSERT') {
              const row = payload.new as Partial<Enrollment>;
              if (row.access_code_id) {
                toast.info('قام أحد الطلاب بتفعيل كود اشتراك كورس الآن');
              }
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'access_codes',
            filter: tenantFilter,
          },
          () => {
            void queryClient.invalidateQueries({ queryKey: ['teacher-access-codes', tenant.id] });
            void queryClient.invalidateQueries({ queryKey: ['teacher-overview-stats', tenant.id] });
          }
        )
        .subscribe();
    };

    void subscribe();

    return () => {
      active = false;
      if (channelRef) {
        void supabase.removeChannel(channelRef);
      }
    };
  }, [profile?.id, isStaff, tenant.id, queryClient, toast]);
}

/**
 * Keeps Student Portal enrollments, curriculum unlock state, and exam/essay grades
 * synchronized in real time when teacher grants courses or completes essay grading.
 */
export function useStudentRealtime(): void {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  useEffect(() => {
    if (!profile?.id) return;

    let active = true;
    let channelRef: ReturnType<typeof supabase.channel> | null = null;

    const subscribe = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!active) return;

      if (session?.access_token) {
        await supabase.realtime.setAuth(session.access_token);
      }
      if (!active) return;

      const userFilter = `user_id=eq.${profile.id}`;

      channelRef = supabase
        .channel(`student-realtime-sync-${profile.id}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'assessment_submissions',
            filter: userFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['student-submissions'] });
            void queryClient.invalidateQueries({
              queryKey: ['student-submissions-history', profile.id],
            });
            void queryClient.invalidateQueries({ queryKey: ['course-curriculum'] });

            if (payload.eventType === 'UPDATE') {
              const prevRow = payload.old as Partial<AssessmentSubmission>;
              const nextRow = payload.new as Partial<AssessmentSubmission>;
              if (prevRow.status === 'pending_review' && nextRow.status === 'graded') {
                toast.success('تم تصحيح أسئلتك المقالية وإعلان النتيجة النهائية!');
              }
            }
          }
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'enrollments',
            filter: userFilter,
          },
          (payload) => {
            void queryClient.invalidateQueries({ queryKey: ['student-enrollments'] });
            void queryClient.invalidateQueries({ queryKey: ['course-curriculum'] });
            void queryClient.invalidateQueries({ queryKey: ['course-assessments'] });

            if (payload.eventType === 'INSERT') {
              const row = payload.new as Partial<Enrollment>;
              if (!row.access_code_id) {
                toast.success('تم منحك صلاحية الوصول إلى كورس جديد في حسابك!');
              }
            } else if (payload.eventType === 'DELETE') {
              toast.info('تم تحديث قائمة الكورسات المفعلة في حسابك');
            }
          }
        )
        .subscribe();
    };

    void subscribe();

    return () => {
      active = false;
      if (channelRef) {
        void supabase.removeChannel(channelRef);
      }
    };
  }, [profile?.id, queryClient, toast]);
}

