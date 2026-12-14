import { createClient } from '@supabase/supabase-js';

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

export const isSupabaseConfigured =
  Boolean(supabaseUrl) &&
  Boolean(supabaseAnonKey) &&
  !supabaseUrl.includes('your-project-ref.supabase.co') &&
  supabaseAnonKey !== 'your-supabase-anon-public-key';

let activeTenantHeaderId: string | null = null;

export function setActiveTenantHeader(tenantId: string | null): void {
  activeTenantHeaderId = tenantId;
}

const customFetch: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers || {});
  if (activeTenantHeaderId && !headers.has('x-tenant-id')) {
    headers.set('x-tenant-id', activeTenantHeaderId);
  }
  return fetch(input, {
    ...init,
    headers,
  });
};

export const supabase = createClient(
  isSupabaseConfigured ? supabaseUrl : 'https://placeholder.supabase.co',
  isSupabaseConfigured ? supabaseAnonKey : 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      storageKey: 'manassa_lms_auth_token',
    },
    global: {
      fetch: customFetch,
    },
  }
);

