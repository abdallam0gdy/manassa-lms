import React, { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { useColorMode } from '@/core/hooks/useColorMode';

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        options: {
          sitekey: string;
          theme?: 'light' | 'dark' | 'auto';
          language?: string;
          appearance?: 'always' | 'execute' | 'interaction-only';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: (errorCode?: string) => void;
          'before-interactive-callback'?: () => void;
          'after-interactive-callback'?: () => void;
        }
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const TURNSTILE_SITE_KEY = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
const TURNSTILE_SCRIPT_SRC =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export const isTurnstileEnabled = Boolean(TURNSTILE_SITE_KEY);

function isLocalViteDev(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname.toLowerCase();
  return (
    (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) &&
    window.location.port === '5173'
  );
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-turnstile-script="true"]'
    );
    if (existing) {
      if (window.turnstile) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener(
        'error',
        () => reject(new Error('تعذر تحميل التحقق الأمني، يرجى تحديث الصفحة')),
        { once: true }
      );
      return;
    }

    const script = document.createElement('script');
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.setAttribute('data-turnstile-script', 'true');
    script.onload = () => resolve();
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('تعذر تحميل التحقق الأمني، يرجى تحديث الصفحة'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

/**
 * Verifies a Turnstile token on our Edge Function (/api/auth/verify-turnstile).
 * No-op when VITE_TURNSTILE_SITE_KEY is not configured or on local `vite dev` without Pages Functions.
 */
export async function verifyTurnstileTokenOnEdge(
  token: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (!isTurnstileEnabled) {
    return { ok: true };
  }

  if (isLocalViteDev() && !token) {
    return { ok: true };
  }

  if (!token || !token.trim()) {
    return {
      ok: false,
      error: 'يرجى إتمام التحقق أولاً قبل المتابعة.',
    };
  }

  try {
    const response = await fetch('/api/auth/verify-turnstile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    if (response.status === 404 && isLocalViteDev()) {
      return { ok: true };
    }

    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      error?: string;
    } | null;

    if (!response.ok || !payload?.success) {
      return {
        ok: false,
        error: payload?.error || 'فشل التحقق، يرجى المحاولة مرة أخرى.',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بالخادم، يرجى المحاولة مرة أخرى.',
    };
  }
}

interface TurnstileWidgetProps {
  onToken: (token: string | null) => void;
  resetTrigger?: number;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  onToken,
  resetTrigger = 0,
}) => {
  const { mode } = useColorMode();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenRef = useRef(onToken);
  const [scriptLoading, setScriptLoading] = useState(true);
  const [verified, setVerified] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [manualRetry, setManualRetry] = useState(0);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!isTurnstileEnabled) return;

    let cancelled = false;
    setLoadError(null);
    setVerified(false);
    setScriptLoading(true);

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        setScriptLoading(false);
        containerRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: mode,
          language: 'ar',
          appearance: 'always',
          callback: (token: string) => {
            if (!cancelled) {
              setVerified(true);
              setLoadError(null);
              onTokenRef.current(token);
            }
          },
          'expired-callback': () => {
            if (!cancelled) {
              setVerified(false);
              onTokenRef.current(null);
              if (widgetIdRef.current && window.turnstile) {
                try {
                  window.turnstile.reset(widgetIdRef.current);
                } catch {
                  // Ignore silent refresh error
                }
              }
            }
          },
          'error-callback': () => {
            if (!cancelled) {
              setVerified(false);
              onTokenRef.current(null);
              if (!isLocalViteDev()) {
                setLoadError('تعذر إتمام التحقق، يرجى المحاولة مرة أخرى');
              }
            }
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setScriptLoading(false);
          setVerified(false);
          onTokenRef.current(null);
          if (!isLocalViteDev()) {
            setLoadError(
              err instanceof Error ? err.message : 'تعذر تحميل التحقق الأمني، يرجى تحديث الصفحة'
            );
          }
        }
      });

    return () => {
      cancelled = true;
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {
          // Ignore widget cleanup errors
        }
        widgetIdRef.current = null;
      }
    };
  }, [mode, manualRetry]);

  useEffect(() => {
    if (!isTurnstileEnabled || resetTrigger === 0) return;
    setVerified(false);
    onTokenRef.current(null);
    if (widgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch {
        // Ignore reset errors
      }
    }
  }, [resetTrigger]);

  if (!isTurnstileEnabled) return null;

  return (
    <div className="min-h-[68px] flex flex-col items-center justify-center gap-2 pt-1">
      {scriptLoading && !loadError && (
        <div className="w-full max-w-[300px] h-[65px] rounded-xl border border-zinc-200 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/60 flex items-center justify-center gap-2 text-xs font-bold text-zinc-500 dark:text-zinc-400">
          <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
          <span>جاري التحقق الأمني...</span>
        </div>
      )}
      <div
        ref={containerRef}
        className={`flex items-center justify-center ${scriptLoading ? 'hidden' : ''}`}
      />
      {!scriptLoading && !verified && !loadError && (
        <p className="text-[11px] font-semibold text-zinc-400 dark:text-zinc-500">
          جاري فحص المتصفح تلقائياً...
        </p>
      )}
      {loadError && (
        <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-rose-600 dark:text-rose-400">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => setManualRetry((n) => n + 1)}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300"
          >
            <RefreshCw className="w-3 h-3" />
            <span>إعادة المحاولة</span>
          </button>
        </div>
      )}
    </div>
  );
};
