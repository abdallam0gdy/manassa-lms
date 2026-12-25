import React from 'react';

export interface ThemeComponentBundle {
  LandingPage: React.LazyExoticComponent<React.ComponentType>;
  ThemeShell: React.LazyExoticComponent<React.ComponentType<{ children: React.ReactNode }>>;
}

/**
 * Isolated Lazy-Loaded Multi-Tenant Theme Registry.
 * Each theme lives in its own folder under `src/themes/<key>/` and is code-split
 * by Vite into independent chunks so custom designs/animations (e.g., GSAP for VIP tenants)
 * never bloat the bundle size of other tenants.
 */
export const THEME_REGISTRY: Record<string, ThemeComponentBundle> = {
  default: {
    LandingPage: React.lazy(() => import('@/themes/default/LandingPage')),
    ThemeShell: React.lazy(() => import('@/themes/default/ThemeShell')),
  },
  shazly: {
    LandingPage: React.lazy(() => import('@/themes/shazly/LandingPage')),
    ThemeShell: React.lazy(() => import('@/themes/shazly/ThemeShell')),
  },
  elmourakh: {
    LandingPage: React.lazy(() => import('@/themes/elmourakh/LandingPage')),
    ThemeShell: React.lazy(() => import('@/themes/elmourakh/ThemeShell')),
  },
};

export function resolveThemeBundle(themeKey: string): ThemeComponentBundle {
  const normalizedKey = (themeKey || 'default').trim().toLowerCase();
  return THEME_REGISTRY[normalizedKey] || THEME_REGISTRY.default;
}

