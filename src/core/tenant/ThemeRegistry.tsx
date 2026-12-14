import React, { Suspense } from 'react';
import { LoadingScreen } from '@/core/components/LoadingScreen';
import { resolveThemeBundle, type ThemeComponentBundle } from '@/themes/registry';

export type { ThemeComponentBundle };
export { resolveThemeBundle };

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
