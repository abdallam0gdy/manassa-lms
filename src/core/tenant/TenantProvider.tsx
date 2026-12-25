import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AlertTriangle, ExternalLink, Headphones, Moon, RefreshCw, Sun } from 'lucide-react';
import { isSupabaseConfigured, setActiveTenantHeader, supabase } from '@/core/supabase';
import type { Tenant, TenantFeatures, TenantHeroConfig, TenantSettings } from '@/core/types/database';
import { DEFAULT_ACADEMIC_TRACKS, hexToRgbChannels } from '@/core/utils/egyptianAcademic';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { useColorMode } from '@/core/hooks/useColorMode';

const ACTIVE_TENANT_STORAGE_KEY = 'active_tenant_slug';

interface TenantContextValue {
  tenant: Tenant;
  refreshTenant: (silent?: boolean) => Promise<void>;
  updateTenantLocally: (patch: Partial<Tenant>) => void;
}

const TenantContext = createContext<TenantContextValue | null>(null);

function normalizeTenantRecord(raw: Record<string, unknown>): Tenant {
  const rawSettings = (raw.settings || {}) as Partial<TenantSettings>;
  const rawFeatures = (raw.features || {}) as Partial<TenantFeatures>;
  const rawHero = (raw.hero_config || {}) as TenantHeroConfig;

  const settings: TenantSettings = {
    default_max_devices:
      typeof rawSettings.default_max_devices === 'number' && rawSettings.default_max_devices >= 1
        ? rawSettings.default_max_devices
        : 1,
    default_max_exam_attempts:
      typeof rawSettings.default_max_exam_attempts === 'number' &&
      rawSettings.default_max_exam_attempts >= 1
        ? rawSettings.default_max_exam_attempts
        : 1,
    is_multi_teacher: Boolean(rawSettings.is_multi_teacher),
    grade_levels:
      Array.isArray(rawSettings.grade_levels) && rawSettings.grade_levels.length > 0
        ? (rawSettings.grade_levels as TenantSettings['grade_levels'])
        : undefined,
    academic_tracks: Array.isArray(rawSettings.academic_tracks)
      ? rawSettings.academic_tracks
      : DEFAULT_ACADEMIC_TRACKS,
    seo:
      rawSettings.seo && typeof rawSettings.seo === 'object'
        ? rawSettings.seo
        : undefined,
  };

  const features: TenantFeatures = {
    enable_pdf_upload: Boolean(rawFeatures.enable_pdf_upload),
    allow_essay_image_upload:
      typeof rawFeatures.allow_essay_image_upload === 'boolean'
        ? rawFeatures.allow_essay_image_upload
        : true,
    enable_qr_attendance: Boolean(rawFeatures.enable_qr_attendance),
  };

  return {
    id: String(raw.id),
    slug: String(raw.slug),
    custom_domain: raw.custom_domain ? String(raw.custom_domain) : null,
    brand_name: String(raw.brand_name || 'المنصة التعليمية'),
    logo_url: raw.logo_url ? String(raw.logo_url) : null,
    primary_color: String(raw.primary_color || '#0284c7'),
    secondary_color: String(raw.secondary_color || '#0f172a'),
    theme_key: String(raw.theme_key || 'default'),
    hero_config: rawHero,
    settings,
    features,
    is_active: Boolean(raw.is_active),
    created_at: String(raw.created_at || new Date().toISOString()),
  };
}

function applyTenantFavicon(tenant: Tenant): void {
  const href = tenant.logo_url?.trim()
    ? tenant.logo_url.trim()
    : tenant.theme_key === 'shazly'
    ? '/favicon-compass.svg?v=2'
    : tenant.theme_key === 'elmourakh'
    ? '/favicon-elmourakh.svg?v=1'
    : '/favicon.svg?v=2';

  let link = document.querySelector<HTMLLinkElement>('link#app-favicon, link[rel="icon"]');
  if (!link) {
    link = document.createElement('link');
    link.id = 'app-favicon';
    link.rel = 'icon';
    document.head.appendChild(link);
  }
  link.href = href;
  if (href.includes('.svg')) {
    link.type = 'image/svg+xml';
  } else {
    link.removeAttribute('type');
  }
}

function applyTenantClarity(tenant: Tenant): void {
  const rawId = tenant.settings.seo?.clarity_project_id?.trim() || '';
  if (!rawId || !/^[a-zA-Z0-9]{6,24}$/.test(rawId)) return;

  // Never pollute production Clarity analytics from local dev hosts
  const host = window.location.hostname.toLowerCase();
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) return;

  // Skip if already injected by Cloudflare Edge Middleware or an earlier call
  if (
    document.querySelector(`script[data-clarity-id="${rawId}"]`) ||
    typeof (window as unknown as { clarity?: unknown }).clarity === 'function'
  ) {
    return;
  }

  const w = window as unknown as Record<string, unknown>;
  w.clarity =
    w.clarity ||
    function (...args: unknown[]) {
      const fn = w.clarity as { q?: unknown[] };
      (fn.q = fn.q || []).push(args);
    };

  const script = document.createElement('script');
  script.async = true;
  script.dataset.clarityId = rawId;
  script.src = `https://www.clarity.ms/tag/${rawId}?ref=bwt`;
  const firstScript = document.getElementsByTagName('script')[0];
  if (firstScript?.parentNode) {
    firstScript.parentNode.insertBefore(script, firstScript);
  } else {
    document.head.appendChild(script);
  }
}

function applyTenantBranding(tenant: Tenant): void {
  const root = document.documentElement;
  const themeKey = tenant.theme_key || 'default';
  root.setAttribute('data-theme-skin', themeKey);
  root.style.setProperty('--color-primary', tenant.primary_color);
  root.style.setProperty('--color-primary-rgb', hexToRgbChannels(tenant.primary_color, '2 132 199'));
  root.style.setProperty('--color-secondary', tenant.secondary_color);
  root.style.setProperty('--color-secondary-rgb', hexToRgbChannels(tenant.secondary_color, '15 23 42'));
  document.title = tenant.settings.seo?.meta_title?.trim() || tenant.brand_name;
  applyTenantFavicon(tenant);
  applyTenantClarity(tenant);

  try {
    localStorage.setItem(`manassa_last_theme_skin:${window.location.hostname.toLowerCase()}`, themeKey);
  } catch {
    // Ignore storage restrictions
  }
}

interface ResolvedTarget {
  slug: string | null;
  domain: string | null;
  fromQueryParam: boolean;
}

function resolveRequestedTenantTarget(searchString: string): ResolvedTarget {
  // Priority 1: Explicit URL query parameter ?tenant=<slug> (immediately persisted in sessionStorage)
  const searchParams = new URLSearchParams(searchString);
  const urlSlug = searchParams.get('tenant')?.trim().toLowerCase() || null;

  if (urlSlug) {
    try {
      sessionStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, urlSlug);
    } catch {
      // Ignore storage access restrictions
    }
    return { slug: urlSlug, domain: null, fromQueryParam: true };
  }

  // Priority 1B: Persisted active_tenant_slug across refreshes / route navigations on localhost & preview
  try {
    const persistedSlug = sessionStorage.getItem(ACTIVE_TENANT_STORAGE_KEY)?.trim().toLowerCase();
    if (persistedSlug) {
      return { slug: persistedSlug, domain: null, fromQueryParam: false };
    }
  } catch {
    // Ignore storage access restrictions
  }

  // Priority 2: Localhost Subdomain Support (e.g., shazly.localhost or demo.localhost)
  const hostname = window.location.hostname.trim().toLowerCase();
  if (hostname.endsWith('.localhost')) {
    const subdomainSlug = hostname.slice(0, -'.localhost'.length).trim();
    if (subdomainSlug && /^[a-z0-9-]+$/.test(subdomainSlug)) {
      return { slug: subdomainSlug, domain: null, fromQueryParam: false };
    }
  }

  // Priority 3: Environment variable VITE_TENANT_SLUG
  const envSlug = (import.meta.env.VITE_TENANT_SLUG || '').trim().toLowerCase();
  if (envSlug) {
    return { slug: envSlug, domain: null, fromQueryParam: false };
  }

  // Priority 4: window.location.hostname matched against tenants.custom_domain
  if (
    hostname &&
    hostname !== 'localhost' &&
    hostname !== '127.0.0.1' &&
    !hostname.endsWith('.localhost')
  ) {
    return { slug: null, domain: hostname, fromQueryParam: false };
  }

  return { slug: null, domain: null, fromQueryParam: false };
}

function readEdgeBootstrappedTenant(): Tenant | null {
  if (typeof document === 'undefined') return null;
  try {
    const el = document.getElementById('__edge_tenant__');
    if (!el || !el.textContent) return null;
    const raw = JSON.parse(el.textContent) as Record<string, unknown>;
    if (!raw || !raw.id || !raw.slug || !raw.is_active) return null;

    // Never reuse edge-injected tenant if URL explicitly asks for a different ?tenant= slug
    const urlSlug = new URLSearchParams(window.location.search)
      .get('tenant')
      ?.trim()
      .toLowerCase();
    if (urlSlug && urlSlug !== String(raw.slug).toLowerCase()) {
      return null;
    }

    const resolved = normalizeTenantRecord(raw);
    setActiveTenantHeader(resolved.id);
    applyTenantBranding(resolved);
    return resolved;
  } catch {
    return null;
  }
}

export const TenantProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const location = useLocation();
  const initialEdgeTenantRef = useRef<Tenant | null | undefined>(undefined);
  if (initialEdgeTenantRef.current === undefined) {
    initialEdgeTenantRef.current = readEdgeBootstrappedTenant();
  }
  const [tenant, setTenant] = useState<Tenant | null>(initialEdgeTenantRef.current);
  const [loading, setLoading] = useState<boolean>(!initialEdgeTenantRef.current);
  const { isDark, toggleMode, applyDefaultModeIfUnset } = useColorMode();
  const lastFetchedUrlSlugRef = useRef<string | null | undefined>(undefined);

  const urlTenantParam = new URLSearchParams(location.search).get('tenant')?.trim().toLowerCase() || null;

  const fetchActiveTenant = useCallback(async (silent = false) => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    if (!silent) {
      setLoading(true);
    }
    try {
      const target = resolveRequestedTenantTarget(window.location.search);
      if (!target.slug && !target.domain) {
        setActiveTenantHeader(null);
        setTenant(null);
        setLoading(false);
        return;
      }

      const { data, error } = await supabase.rpc('resolve_tenant', {
        p_slug: target.slug,
        p_domain: target.domain,
      });

      if (error || !data || !Array.isArray(data) || data.length === 0) {
        // Never keep an invalid/inactive ?tenant= slug stuck in sessionStorage
        if (target.fromQueryParam) {
          try {
            sessionStorage.removeItem(ACTIVE_TENANT_STORAGE_KEY);
          } catch {
            // Ignore
          }
        }
        setActiveTenantHeader(null);
        setTenant(null);
        setLoading(false);
        return;
      }

      const resolved = normalizeTenantRecord(data[0] as Record<string, unknown>);

      // Keep active_tenant_slug synced with verified active slug when resolved via ?tenant=
      if (target.fromQueryParam) {
        try {
          sessionStorage.setItem(ACTIVE_TENANT_STORAGE_KEY, resolved.slug);
        } catch {
          // Ignore storage access restrictions
        }
      }

      setActiveTenantHeader(resolved.id);
      applyTenantBranding(resolved);
      setTenant(resolved);
    } catch {
      setActiveTenantHeader(null);
      setTenant(null);
    } finally {
      setLoading(false);
    }
  }, []);

  // Boot once on mount AND re-resolve only if an explicit ?tenant=<slug> query changes
  useEffect(() => {
    const isInitialBoot = lastFetchedUrlSlugRef.current === undefined;
    const explicitSlugChanged =
      urlTenantParam !== null && urlTenantParam !== lastFetchedUrlSlugRef.current;

    if (isInitialBoot) {
      lastFetchedUrlSlugRef.current = urlTenantParam;
      if (initialEdgeTenantRef.current) {
        // Hydrated synchronously from Edge Cache (0ms blocking!); silently sync in background
        const timer = window.setTimeout(() => {
          void fetchActiveTenant(true);
        }, 3500);
        return () => window.clearTimeout(timer);
      }
      void fetchActiveTenant();
    } else if (explicitSlugChanged) {
      lastFetchedUrlSlugRef.current = urlTenantParam;
      void fetchActiveTenant();
    }
  }, [urlTenantParam, fetchActiveTenant]);

  // Scope theme skin attribute cleanly on <html> and default shazly tenant to Dark Mode if user hasn't toggled
  useEffect(() => {
    if (loading) return;
    const root = document.documentElement;
    if (!tenant) {
      root.removeAttribute('data-theme-skin');
      return;
    }

    const themeKey = tenant.theme_key || 'default';
    root.setAttribute('data-theme-skin', themeKey);
    applyTenantFavicon(tenant);

    if (themeKey === 'shazly' || themeKey === 'elmourakh') {
      applyDefaultModeIfUnset('dark');
    }

    return () => {
      root.removeAttribute('data-theme-skin');
    };
  }, [loading, tenant, applyDefaultModeIfUnset]);

  const updateTenantLocally = useCallback((patch: Partial<Tenant>) => {
    setTenant((prev) => {
      if (!prev) return prev;
      const updated: Tenant = {
        ...prev,
        ...patch,
        settings: patch.settings ? { ...prev.settings, ...patch.settings } : prev.settings,
        features: patch.features ? { ...prev.features, ...patch.features } : prev.features,
        hero_config: patch.hero_config ? { ...prev.hero_config, ...patch.hero_config } : prev.hero_config,
      };
      applyTenantBranding(updated);
      return updated;
    });
  }, []);

  if (loading) {
    return <LoadingScreen message="جاري تحميل بيانات المنصة..." />;
  }

  if (!isSupabaseConfigured || !tenant) {
    const supportUrl =
      (import.meta.env.VITE_PLATFORM_SUPPORT_URL || '').trim() || 'https://wa.me/201000000000';

    return (
      <div className="min-h-screen bg-[#fafafa] dark:bg-[#09090b] bg-dot-grid bg-brand-glow flex flex-col justify-between p-6">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={toggleMode}
            className="p-2.5 rounded-full border border-zinc-200/80 dark:border-white/10 bg-white dark:bg-[#111114] text-zinc-700 dark:text-zinc-200 hover:border-brand-primary transition-colors shadow-sm"
            aria-label="تبديل الوضع الليلي"
          >
            {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
        </div>

        <div className="max-w-lg w-full mx-auto surface-card rounded-3xl p-8 sm:p-10 text-center">
          <div className="w-16 h-16 rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400 ring-1 ring-inset ring-amber-500/20 flex items-center justify-center mx-auto mb-5">
            <AlertTriangle className="w-8 h-8" />
          </div>

          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 mb-3">
            المنصة غير موجودة أو غير مفعّلة
          </h1>

          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed mb-7">
            {!isSupabaseConfigured
              ? 'لم يتم ضبط إعدادات الاتصال بقاعدة البيانات (VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY) في ملف البيئة (.env) بعد.'
              : 'تأكد من صحة رابط المنصة الذي حصلت عليه من المعلم أو السنتر التعليمي، أو تواصل مع فريق الدعم الفني للمساعدة.'}
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <a
              href={supportUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-brand-primary hover:opacity-95 text-white font-bold text-sm transition-opacity shadow-lg shadow-brand-primary/20"
            >
              <Headphones className="w-4 h-4" />
              <span>التواصل مع الدعم الفني</span>
              <ExternalLink className="w-3.5 h-3.5 opacity-80" />
            </a>

            <button
              type="button"
              onClick={() => void fetchActiveTenant()}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full border border-zinc-200 dark:border-white/10 hover:bg-zinc-100 dark:hover:bg-white/[0.06] text-zinc-700 dark:text-zinc-200 font-semibold text-sm transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              <span>إعادة المحاولة</span>
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-zinc-400 dark:text-zinc-600">
          نظام المنصات التعليمية متعدد المستأجرين — جميع الحقوق محفوظة
        </p>
      </div>
    );
  }

  return (
    <TenantContext.Provider
      value={{
        tenant,
        refreshTenant: fetchActiveTenant,
        updateTenantLocally,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
};

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenant must be used inside TenantProvider');
  }
  return ctx;
}
