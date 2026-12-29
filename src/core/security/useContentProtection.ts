import { useCallback, useEffect, useRef, useState } from 'react';

interface UseContentProtectionOptions {
  /** Enable protection (true for students on course pages; false for staff/public SEO pages). */
  enabled: boolean;
}

interface ContentProtectionState {
  /** True when DevTools is detected — player immediately detaches the video iframe. */
  isDevToolsBlocked: boolean;
  /** True momentarily when PrintScreen key is pressed so the captured frame is obscured. */
  isPrintScreenShielded: boolean;
  /** Arabic message explaining why playback is paused. */
  blockReason: string | null;
  /** Manual re-check triggered after user closes DevTools. */
  recheckSecurity: () => void;
}

function isTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(pointer: coarse)').matches ||
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 1
  );
}

/**
 * Checks whether desktop DevTools is docked on the side or bottom of Chrome/Firefox.
 * Uses conservative thresholds (> 210px) so standard browser toolbars/zoom don't false-trigger.
 */
function hasDockedDevToolsGap(): boolean {
  if (typeof window === 'undefined' || isTouchDevice()) return false;
  if (window.outerWidth < 680 || window.outerHeight < 420) return false;
  const widthDiff = window.outerWidth - window.innerWidth;
  const heightDiff = window.outerHeight - window.innerHeight;
  return widthDiff > 210 || heightDiff > 210;
}

/**
 * Multi-layer Anti-DevTools & Content Protection Hook (Chrome + Firefox + Safari Desktop):
 * 1. Capture-phase right-click & context menu blocking (defeats right-click enabler extensions).
 * 2. Capture-phase DevTools / View-Source / Save shortcut blocking (F12, Ctrl+Shift+I/J/C/K, Ctrl+U/S).
 * 3. Active Main-Thread `debugger` freeze trap + timing probe (stalls DevTools while open in BOTH Chrome & Firefox!).
 * 4. Web Worker heartbeat probe (`AM-codek` style) + docked DevTools viewport-gap check.
 *
 * Gracefully detaches the video iframe & displays a lockdown overlay instead of breaking
 * low-end mobile phones, and remains active as long as DevTools stays open.
 */
export function useContentProtection({
  enabled,
}: UseContentProtectionOptions): ContentProtectionState {
  const [isDevToolsBlocked, setIsDevToolsBlocked] = useState<boolean>(() =>
    enabled ? hasDockedDevToolsGap() : false
  );
  const [isPrintScreenShielded, setIsPrintScreenShielded] = useState(false);
  const [blockReason, setBlockReason] = useState<string | null>(() =>
    enabled && hasDockedDevToolsGap()
      ? 'تم حظر تشغيل المحاضرة — يرجى إغلاق أدوات المطورين (DevTools) لاستكمال المشاهدة'
      : null
  );
  const [probeGeneration, setProbeGeneration] = useState(0);
  const consecutiveWorkerHitsRef = useRef(0);
  const printScreenTimerRef = useRef<number | null>(null);

  const triggerBlock = useCallback((reason: string) => {
    setIsDevToolsBlocked(true);
    setBlockReason(reason);
  }, []);

  const recheckSecurity = useCallback(() => {
    if (hasDockedDevToolsGap()) {
      triggerBlock(
        'لا تزال أدوات المطورين (DevTools) مفتوحة — يرجى إغلاقها تماماً ثم المحاولة مرة أخرى'
      );
      return;
    }
    consecutiveWorkerHitsRef.current = 0;
    setIsDevToolsBlocked(false);
    setBlockReason(null);
    setProbeGeneration((g) => g + 1);
  }, [triggerBlock]);

  // Layer 1 & 2: Capture-Phase Right-Click, Shortcuts & Picture-in-Picture Guard
  useEffect(() => {
    if (!enabled) {
      setIsDevToolsBlocked(false);
      setBlockReason(null);
      return;
    }

    const blockContextMenu = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    const blockRightMouse = (e: MouseEvent) => {
      if (e.button === 2) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };

    const blockShortcuts = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      const ctrlOrMeta = e.ctrlKey || e.metaKey;

      const isF12 = e.key === 'F12' || e.keyCode === 123;
      const isPrintScreen = e.key === 'PrintScreen' || e.keyCode === 44;
      const isInspectCombo =
        (ctrlOrMeta && e.shiftKey && ['i', 'j', 'c', 'k'].includes(key)) ||
        (e.metaKey && e.altKey && ['i', 'j', 'c'].includes(key));
      const isSourceSaveOrPrint = ctrlOrMeta && !e.shiftKey && ['u', 's', 'p'].includes(key);

      if (isPrintScreen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setIsPrintScreenShielded(true);
        try {
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText('');
          }
        } catch {
          // Ignore clipboard permission errors
        }
        if (printScreenTimerRef.current) window.clearTimeout(printScreenTimerRef.current);
        printScreenTimerRef.current = window.setTimeout(() => {
          setIsPrintScreenShielded(false);
        }, 1600);
        return;
      }

      if (isF12 || isInspectCombo || isSourceSaveOrPrint) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (isF12 || isInspectCombo) {
          triggerBlock(
            'تم حظر تشغيل المحاضرة — يرجى إغلاق أدوات المطورين (DevTools) لاستكمال المشاهدة'
          );
        }
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'PrintScreen' || e.keyCode === 44) {
        setIsPrintScreenShielded(true);
        try {
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText('');
          }
        } catch {
          // Ignore
        }
        if (printScreenTimerRef.current) window.clearTimeout(printScreenTimerRef.current);
        printScreenTimerRef.current = window.setTimeout(() => {
          setIsPrintScreenShielded(false);
        }, 1600);
      }
    };

    const blockPiP = (e: Event) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };

    document.addEventListener('contextmenu', blockContextMenu, { capture: true });
    document.addEventListener('mousedown', blockRightMouse, { capture: true });
    document.addEventListener('mouseup', blockRightMouse, { capture: true });
    document.addEventListener('keydown', blockShortcuts, { capture: true });
    document.addEventListener('keyup', handleKeyUp, { capture: true });
    document.addEventListener('enterpictureinpicture', blockPiP, { capture: true });

    return () => {
      if (printScreenTimerRef.current) window.clearTimeout(printScreenTimerRef.current);
      document.removeEventListener('contextmenu', blockContextMenu, { capture: true });
      document.removeEventListener('mousedown', blockRightMouse, { capture: true });
      document.removeEventListener('mouseup', blockRightMouse, { capture: true });
      document.removeEventListener('keydown', blockShortcuts, { capture: true });
      document.removeEventListener('keyup', handleKeyUp, { capture: true });
      document.removeEventListener('enterpictureinpicture', blockPiP, { capture: true });
    };
  }, [enabled, triggerBlock]);

  // Layer 3: Docked DevTools Viewport-Gap Watcher + Active Main-Thread `debugger` Freeze Trap
  useEffect(() => {
    if (!enabled) return;
    if (isTouchDevice()) return;

    const LOCK_MSG =
      'تم حظر تشغيل المحاضرة — يرجى إغلاق أدوات المطورين (DevTools) لاستكمال المشاهدة';

    const checkDockedGap = () => {
      if (document.visibilityState !== 'visible') return;
      if (hasDockedDevToolsGap()) {
        triggerBlock(LOCK_MSG);
      }
    };

    // Immediate check on mount + resize
    checkDockedGap();
    window.addEventListener('resize', checkDockedGap);

    // Main-thread `debugger` freeze trap (stalls DevTools continuously in Chrome & Firefox while open!)
    const debuggerTrapInterval = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;

      if (hasDockedDevToolsGap()) {
        triggerBlock(LOCK_MSG);
      }

      const t0 = performance.now();
      try {
        // Dynamically invoked debugger statement pauses execution whenever DevTools Debugger is active
        (function () {}).constructor('debugger')();
      } catch {
        // Ignore CSP restrictions on Function constructor
      }
      const elapsed = performance.now() - t0;

      if (elapsed > 110) {
        triggerBlock(LOCK_MSG);
      }
    }, 500);

    return () => {
      window.removeEventListener('resize', checkDockedGap);
      window.clearInterval(debuggerTrapInterval);
    };
  }, [enabled, triggerBlock, probeGeneration]);

  // Layer 4: Web Worker Heartbeat Probe (`AM-codek` style — catches Worker debugger pause on Chrome)
  useEffect(() => {
    if (!enabled || isDevToolsBlocked) return;
    if (typeof Worker === 'undefined' || typeof Blob === 'undefined') return;
    if (isTouchDevice()) return;

    consecutiveWorkerHitsRef.current = 0;

    const workerSource = `
      setInterval(function () {
        const start = performance.now();
        try {
          (function () {}).constructor("debugger")();
        } catch (e) {}
        const elapsed = performance.now() - start;
        self.postMessage({ elapsed: elapsed });
      }, 250);
    `;

    let worker: Worker | null = null;
    let blobUrl: string | null = null;
    let watchdogTimer: number | null = null;
    let lastHeartbeat = performance.now();

    const LOCK_MSG =
      'تم حظر تشغيل المحاضرة — يرجى إغلاق أدوات المطورين (DevTools) لاستكمال المشاهدة';

    try {
      const blob = new Blob([workerSource], { type: 'application/javascript' });
      blobUrl = URL.createObjectURL(blob);
      worker = new Worker(blobUrl);

      worker.onmessage = (ev: MessageEvent<{ elapsed?: number }>) => {
        lastHeartbeat = performance.now();
        if (document.visibilityState !== 'visible') {
          consecutiveWorkerHitsRef.current = 0;
          return;
        }
        const elapsed = Number(ev.data?.elapsed || 0);
        if (elapsed > 150) {
          consecutiveWorkerHitsRef.current += 1;
          if (consecutiveWorkerHitsRef.current >= 1) {
            triggerBlock(LOCK_MSG);
          }
        } else {
          consecutiveWorkerHitsRef.current = 0;
        }
      };

      watchdogTimer = window.setInterval(() => {
        if (document.visibilityState !== 'visible') {
          lastHeartbeat = performance.now();
          return;
        }
        if (performance.now() - lastHeartbeat > 850) {
          triggerBlock(LOCK_MSG);
        }
      }, 300);
    } catch {
      // Gracefully skip if browser restricts Blob Workers
    }

    return () => {
      if (watchdogTimer !== null) window.clearInterval(watchdogTimer);
      if (worker) {
        try {
          worker.terminate();
        } catch {
          // Ignore
        }
      }
      if (blobUrl) {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {
          // Ignore
        }
      }
    };
  }, [enabled, isDevToolsBlocked, probeGeneration, triggerBlock]);

  return {
    isDevToolsBlocked,
    isPrintScreenShielded,
    blockReason,
    recheckSecurity,
  };
}
