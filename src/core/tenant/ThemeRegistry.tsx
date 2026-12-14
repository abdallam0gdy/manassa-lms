import React, { Suspense } from 'react';
import { LoadingScreen } from '@/core/components/LoadingScreen';

export interface ThemeComponentBundle {
  LandingPage: React.LazyExoticComponent<React.ComponentType>;
  ThemeShell: React.LazyExoticComponent<React.ComponentType<{ children: React.ReactNode }>>;
}

/**
 * Lazy-Loaded Multi-Tenant Theme Registry.
 * Add custom heavy-animation themes (e.g., GSAP for VIP teachers) under `src/themes/<key>/`
 * and register them here so default tenants never pay the extra bundle size cost.
 */
const THEME_REGISTRY: Record<string, ThemeComponentBundle> = {
  default: {
    LandingPage: React.lazy(() => import('@/themes/default/LandingPage')),
    ThemeShell: React.lazy(() => import('@/themes/default/ThemeShell')),
  },
};

export function resolveThemeBundle(themeKey: string): ThemeComponentBundle {
  return THEME_REGISTRY[themeKey] || THEME_REGISTRY.default;
}

export const LazyThemeLandingPage: React.FC<{ themeKey: string }> = ({ themeKey }) => {
  const { LandingPage } = resolveThemeBundle(themeKey);
  return (
    <Suspense fallback={<LoadingScreen message="جاري تحميل واجهة المنصة..." />}>
      <LandingPage />
    </Suspense>
  );
};

export const LazyThemeShell: React.FC<{ themeKey: string; children: React.ReactNode }> = ({
  themeKey,
  children,
}) => {
  const { ThemeShell } = resolveThemeBundle(themeKey);
  return (
    <Suspense fallback={<LoadingScreen message="جاري تحميل القالب..." />}>
      <ThemeShell>{children}</ThemeShell>
    </Suspense>
  );
};

