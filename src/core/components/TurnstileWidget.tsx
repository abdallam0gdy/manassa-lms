import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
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
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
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
        () => reject(new Error('تعذر تحميل أداة التحقق الأمني')),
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
      reject(new Error('تعذر تحميل أداة التحقق الأمني (Cloudflare Turnstile)'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

/**
 * Verifies a Cloudflare Turnstile token on our Edge Function (/api/auth/verify-turnstile).
 * No-op when VITE_TURNSTILE_SITE_KEY is not configured.
 */
export async function verifyTurnstileTokenOnEdge(
  token: string | null
): Promise<{ ok: boolean; error?: string }> {
  if (!isTurnstileEnabled) {
    return { ok: true };
  }

  if (!token || !token.trim()) {
    return {
      ok: false,
      error: 'يرجى إتمام التحقق الأمني (أنا لست روبوت) قبل المتابعة.',
    };
  }

  try {
    const response = await fetch('/api/auth/verify-turnstile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });

    // Plain local `vite dev` does not mount Cloudflare Pages Functions
    if (
      response.status === 404 &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname.endsWith('.localhost'))
    ) {
      return { ok: true };
    }

    const payload = (await response.json().catch(() => null)) as {
      success?: boolean;
      error?: string;
    } | null;

    if (!response.ok || !payload?.success) {
      return {
        ok: false,
        error:
          payload?.error || 'فشل التحقق الأمني، يرجى إعادة المحاولة.',
      };
    }

    return { ok: true };
  } catch {
    return {
      ok: false,
      error: 'تعذر الاتصال بخادم التحقق الأمني، يرجى المحاولة مرة أخرى.',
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
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!isTurnstileEnabled) return;

    let cancelled = false;
    setLoadError(null);

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        containerRef.current.innerHTML = '';
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: TURNSTILE_SITE_KEY,
          theme: mode,
          language: 'ar',
          callback: (token: string) => {
            if (!cancelled) onTokenRef.current(token);
          },
          'expired-callback': () => {
            if (!cancelled) onTokenRef.current(null);
          },
          'error-callback': () => {
            if (!cancelled) onTokenRef.current(null);
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'تعذر تحميل أداة التحقق الأمني'
          );
          onTokenRef.current(null);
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
  }, [mode]);

  useEffect(() => {
    if (!isTurnstileEnabled || resetTrigger === 0) return;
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
    <div className="rounded-xl border border-zinc-200/80 dark:border-white/10 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 flex flex-col items-center gap-2">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-zinc-500 dark:text-zinc-400">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
        <span>حماية تلقائية ضد البوتس (Cloudflare Turnstile)</span>
      </div>
      <div ref={containerRef} className="min-h-[65px] flex items-center justify-center" />
      {loadError && (
        <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 text-center">
          {loadError}
        </p>
      )}
    </div>
  );
};

