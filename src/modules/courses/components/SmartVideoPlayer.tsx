import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Gauge,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Settings2,
  Shield,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { VideoProvider } from '@/core/types/database';
import { generateUuid } from '@/core/security/deviceId';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume: (volume: number) => void;
  getVolume: () => number;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setPlaybackRate: (rate: number) => void;
  getAvailableQualityLevels?: () => string[];
  setPlaybackQuality?: (quality: string) => void;
  unloadModule?: (module: string) => void;
  setOption?: (module: string, option: string, value: unknown) => void;
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

function stripYouTubeCaptions(target: YTPlayerInstance): void {
  try {
    target.unloadModule?.('captions');
    target.unloadModule?.('cc');
    target.setOption?.('captions', 'track', {});
  } catch {
    // Ignore when captions module is absent
  }
}

/**
 * Signatures commonly injected into page DOM by video-downloader browser extensions
 * (IDM Integration Module, Video DownloadHelper, CocoCut, SaveFrom, 1-Click YT Downloaders, etc.).
 */
const DOWNLOADER_EXT_SIGNATURE_REGEX =
  /(idm[_-]|add[-_]?to[-_]?idm|vdh[-_]|cococut|savefrom|y2mate|yt1s|videodownload|video[-_]?downloader|flash[-_]?video[-_]?downloader|1click[-_]?yt|oneclick[-_]?youtube|yt[-_]?download[-_]?btn)/i;

const EXTENSION_URL_REGEX = /(?:chrome|moz|safari|edge)-extension:\/\//i;

function isSuspiciousInjectedExtensionNode(node: Node): boolean {
  if (!(node instanceof HTMLElement)) return false;
  const tag = node.tagName;
  const idAndClass = `${node.id || ''} ${typeof node.className === 'string' ? node.className : ''}`;
  if (idAndClass.trim() && DOWNLOADER_EXT_SIGNATURE_REGEX.test(idAndClass)) {
    return true;
  }

  // Check injected iframes, scripts, links, or buttons referencing browser extension URLs
  if (tag === 'IFRAME' || tag === 'SCRIPT' || tag === 'OBJECT' || tag === 'EMBED') {
    const src = node.getAttribute('src') || '';
    if (EXTENSION_URL_REGEX.test(src)) return true;
  }

  // Check inline background-image or custom attributes pointing to extension resources inside player/overlays
  const styleAttr = node.getAttribute('style') || '';
  if (styleAttr && EXTENSION_URL_REGEX.test(styleAttr) && DOWNLOADER_EXT_SIGNATURE_REGEX.test(node.outerHTML.slice(0, 400))) {
    return true;
  }

  return false;
}

/**
 * 11 curated safe zones including 3 inner central Anti-Zoom / Anti-Crop zones so
 * cropping or zooming a screen recording can never hide the student's identity.
 */
const WATERMARK_ZONES: ReadonlyArray<{ top: number; left: number }> = [
  { top: 10, left: 8 },   // Top-left corner
  { top: 12, left: 48 },  // Top-right area
  { top: 14, left: 28 },  // Top-center
  { top: 30, left: 10 },  // Mid-left edge
  { top: 32, left: 46 },  // Mid-right edge
  { top: 38, left: 28 },  // Inner Anti-Zoom Center A
  { top: 46, left: 36 },  // Inner Anti-Zoom Center B
  { top: 44, left: 18 },  // Inner Anti-Zoom Center C
  { top: 60, left: 10 },  // Lower-left
  { top: 62, left: 44 },  // Lower-right
  { top: 56, left: 28 },  // Lower-center
];

interface YTNamespace {
  Player: new (
    elementId: string | HTMLElement,
    options: {
      videoId: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
  };
}

interface VendorFullscreenElement extends HTMLDivElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface VendorFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let youtubeApiPromise: Promise<YTNamespace> | null = null;

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window !== 'undefined' && window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }

  if (youtubeApiPromise) {
    return youtubeApiPromise;
  }

  youtubeApiPromise = new Promise<YTNamespace>((resolve) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (previousCallback) previousCallback();
      if (window.YT) resolve(window.YT);
    };

    const existingScript = document.querySelector(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });

  return youtubeApiPromise;
}

export function extractCleanYouTubeId(raw: string): string {
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return trimmed;
  }
  try {
    const url = new URL(trimmed);
    if (url.hostname.includes('youtu.be')) {
      return url.pathname.replace('/', '').slice(0, 11);
    }
    const vParam = url.searchParams.get('v');
    if (vParam) return vParam.slice(0, 11);
    const parts = url.pathname.split('/').filter(Boolean);
    const embedIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live');
    if (embedIdx !== -1 && parts[embedIdx + 1]) {
      return parts[embedIdx + 1].slice(0, 11);
    }
  } catch {
    // Fallback to trimmed raw value
  }
  return trimmed;
}

export function formatVideoTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2];

const QUALITY_LABELS: Record<string, string> = {
  auto: 'تلقائي HD',
  hd1080: '1080p FHD',
  hd720: '720p HD',
  large: '480p',
  medium: '360p',
};

export interface VideoProgressHeartbeatPayload {
  currentSecond: number;
  durationSeconds: number;
  newBuckets: number[];
  sessionToken: string;
  reason: 'interval' | 'pause' | 'ended' | 'unmount';
}

export interface SmartVideoPlayerProps {
  videoProvider: VideoProvider;
  videoId: string;
  watermarkText: string;
  initialStartSeconds?: number;
  isBlocked?: boolean;
  isPrintScreenShielded?: boolean;
  enforceDomIntegrity?: boolean;
  blockReason?: string | null;
  onRetryUnblock?: () => void;
  onFirstPlay?: () => void;
  onProgressHeartbeat?: (payload: VideoProgressHeartbeatPayload) => void;
}

export const SmartVideoPlayer: React.FC<SmartVideoPlayerProps> = ({
  videoProvider,
  videoId,
  watermarkText,
  initialStartSeconds = 0,
  isBlocked = false,
  isPrintScreenShielded = false,
  enforceDomIntegrity = true,
  blockReason = null,
  onRetryUnblock,
  onFirstPlay,
  onProgressHeartbeat,
}) => {
  const wrapperRef = useRef<VendorFullscreenElement | null>(null);
  const shieldRef = useRef<HTMLDivElement | null>(null);
  const primaryWatermarkRef = useRef<HTMLDivElement | null>(null);
  const ghostWatermarkRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hasTriggeredPlayRef = useRef<boolean>(false);
  const onFirstPlayRef = useRef<(() => void) | undefined>(onFirstPlay);
  const onProgressHeartbeatRef = useRef<
    ((payload: VideoProgressHeartbeatPayload) => void) | undefined
  >(onProgressHeartbeat);
  const sessionTokenRef = useRef<string>(generateUuid());
  const pendingBucketsRef = useRef<Set<number>>(new Set());
  const lastPollPosRef = useRef<number | null>(null);
  const currentTimeRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);
  const initialStartRef = useRef<number>(initialStartSeconds);
  const autoPlayAfterFocusResumeRef = useRef<boolean>(false);
  const fullscreenGraceUntilRef = useRef<number>(0);
  const isSeekingRef = useRef<boolean>(false);
  const speedRef = useRef<number>(1);
  const hideControlsTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const resumeBannerTimerRef = useRef<number | null>(null);
  const topTitleMaskTimerRef = useRef<number | null>(null);

  const reactId = useId().replace(/:/g, '');
  const containerDomId = `yt-smart-player-${reactId}`;

  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [topTitleMaskActive, setTopTitleMaskActive] = useState(true);
  const [domTamperReason, setDomTamperReason] = useState<string | null>(null);
  const [focusLostPause, setFocusLostPause] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(100);
  const [isMuted, setIsMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [qualityHint, setQualityHint] = useState('auto');
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [actionBadge, setActionBadge] = useState<string | null>(null);
  const [resumedFromSeconds, setResumedFromSeconds] = useState<number | null>(null);

  const isFullscreen = isNativeFullscreen || isPseudoFullscreen;

  // Keep latest callbacks in refs so parent re-renders NEVER destroy/reload the video player!
  useEffect(() => {
    onFirstPlayRef.current = onFirstPlay;
  }, [onFirstPlay]);

  useEffect(() => {
    onProgressHeartbeatRef.current = onProgressHeartbeat;
  }, [onProgressHeartbeat]);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);

  const flushProgressHeartbeat = useCallback(
    (reason: 'interval' | 'pause' | 'ended' | 'unmount') => {
      if (!onProgressHeartbeatRef.current || !hasTriggeredPlayRef.current) return;
      const p = playerRef.current;
      let cur = 0;
      let dur = 0;
      try {
        cur = Math.floor(p?.getCurrentTime?.() || 0);
        dur = Math.floor(p?.getDuration?.() || 0);
      } catch {
        // Player may already be torn down on unmount
      }
      const buckets = Array.from(pendingBucketsRef.current);
      if (reason === 'interval' && buckets.length === 0 && cur === 0) return;
      pendingBucketsRef.current.clear();

      onProgressHeartbeatRef.current({
        currentSecond: Math.max(0, cur),
        durationSeconds: Math.max(0, dur),
        newBuckets: buckets,
        sessionToken: sessionTokenRef.current,
        reason,
      });
    },
    []
  );

  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);

  const showTransientBadge = useCallback((label: string) => {
    setActionBadge(label);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setActionBadge(null);
    }, 900);
  }, []);

  const scheduleControlsAutoHide = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (!isSeekingRef.current) {
        setControlsVisible(false);
      }
    }, 3500);
  }, []);

  // Keep controls visible when paused, ended, or menus are open
  useEffect(() => {
    if (!isPlaying || isEnded || showSpeedMenu || showQualityMenu) {
      if (hideControlsTimerRef.current) {
        window.clearTimeout(hideControlsTimerRef.current);
      }
      setControlsVisible(true);
    } else {
      scheduleControlsAutoHide();
    }
  }, [isPlaying, isEnded, showSpeedMenu, showQualityMenu, scheduleControlsAutoHide]);

  // 11-Zone Anti-Zoom / Anti-Crop Dynamic Watermark (repositions every 4s with 32%-50% opacity + opposite ghost mark)
  const [watermarkState, setWatermarkState] = useState<{
    zoneIdx: number;
    opacity: number;
  }>({
    zoneIdx: 5,
    opacity: 0.42,
  });

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setWatermarkState((prev) => {
        let nextIdx = Math.floor(Math.random() * WATERMARK_ZONES.length);
        if (nextIdx === prev.zoneIdx) {
          nextIdx = (nextIdx + 3) % WATERMARK_ZONES.length;
        }
        const nextOpacity = Number((0.32 + Math.random() * 0.18).toFixed(2)); // 32% - 50%
        return { zoneIdx: nextIdx, opacity: nextOpacity };
      });
    }, 4000);

    return () => window.clearInterval(intervalId);
  }, []);

  const watermarkPos = WATERMARK_ZONES[watermarkState.zoneIdx] || WATERMARK_ZONES[0];
  const ghostWatermarkPos =
    WATERMARK_ZONES[(watermarkState.zoneIdx + 5) % WATERMARK_ZONES.length] || WATERMARK_ZONES[1];

  // Native Fullscreen listener (standard + WebKit Safari) on outer wrapper container
  useEffect(() => {
    const doc = document as VendorFullscreenDocument;
    const handleFsChange = () => {
      const fsEl = doc.fullscreenElement || doc.webkitFullscreenElement;
      setIsNativeFullscreen(Boolean(fsEl && fsEl === wrapperRef.current));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  // Lock body scroll & support Escape when using CSS Pseudo-Fullscreen fallback (iPhone iOS Safari)
  useEffect(() => {
    if (!isPseudoFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsPseudoFullscreen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isPseudoFullscreen]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (hideControlsTimerRef.current) window.clearTimeout(hideControlsTimerRef.current);
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      if (resumeBannerTimerRef.current) window.clearTimeout(resumeBannerTimerRef.current);
      if (topTitleMaskTimerRef.current) window.clearTimeout(topTitleMaskTimerRef.current);
    };
  }, []);

  // Mask YouTube's brief top title + share-icon flash for 3.8s every time playback starts or resumes
  useEffect(() => {
    if (topTitleMaskTimerRef.current) {
      window.clearTimeout(topTitleMaskTimerRef.current);
      topTitleMaskTimerRef.current = null;
    }
    if (isPlaying) {
      setTopTitleMaskActive(true);
      topTitleMaskTimerRef.current = window.setTimeout(() => {
        setTopTitleMaskActive(false);
      }, 3800);
    } else {
      setTopTitleMaskActive(true);
    }
  }, [isPlaying, videoId]);

  const effectiveBlocked = isBlocked || Boolean(domTamperReason) || focusLostPause;

  // Focus-Loss & Tab-Hide Complete Iframe Teardown:
  // When a student leaves the tab OR clicks outside our page (e.g. browser extension toolbar,
  // external recorder, or Snipping Tool), IMMEDIATELY destroy and unmount the entire video iframe
  // from the DOM so zero video URL remains inspectable, while remembering their exact second to resume!
  useEffect(() => {
    if (!enforceDomIntegrity || effectiveBlocked) return;

    const triggerFocusTeardown = () => {
      if (Date.now() < fullscreenGraceUntilRef.current) return;

      // Save current playback second before tearing down the iframe
      let liveSec = currentTimeRef.current || 0;
      try {
        const ytPos = playerRef.current?.getCurrentTime?.();
        if (typeof ytPos === 'number' && Number.isFinite(ytPos) && ytPos > 0) {
          liveSec = ytPos;
        }
      } catch {
        // Ignore
      }
      if (liveSec > 1) {
        initialStartRef.current = Math.floor(liveSec);
      }

      flushProgressHeartbeat('pause');

      // Synchronously destroy the YouTube iframe right now (don't wait for next tick!)
      if (playerRef.current) {
        try {
          playerRef.current.pauseVideo();
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }

      setIsPlaying(false);
      setReady(false);
      setFocusLostPause(true);
    };

    const handleWindowBlur = () => {
      triggerFocusTeardown();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        triggerFocusTeardown();
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [enforceDomIntegrity, effectiveBlocked, flushProgressHeartbeat]);

  // DOM Tampering & Extension Injection Guard (MutationObserver + Computed Style Integrity):
  // 1) Immediately unmounts iframe if extensions hide/remove watermark or Glass Shield.
  // 2) Immediately unmounts iframe if video-downloader extensions (IDM / VDH / CocoCut / 1-Click)
  //    inject buttons, iframes, or scripts into the player or document.
  useEffect(() => {
    if (!enforceDomIntegrity || effectiveBlocked) return;
    const wrapper = wrapperRef.current;
    if (!wrapper || typeof MutationObserver === 'undefined') return;

    const triggerExtensionBlock = () => {
      if (playerRef.current) {
        try {
          playerRef.current.pauseVideo();
          playerRef.current.destroy();
        } catch {
          // Ignore
        }
        playerRef.current = null;
      }
      setDomTamperReason(
        'تم رصد إضافة متصفح غير مصرح بها (إضافة تحميل فيديو أو تعديل صفحة) — يرجى تعطيل إضافات التحميل على هذا الموقع ثم إعادة المحاولة.'
      );
    };

    // Initial scan for already-injected video-downloader extension elements
    const scanExistingExtensions = () => {
      const suspiciousNodes = document.querySelectorAll(
        'iframe[src*="extension://"], script[src*="extension://"], [id*="idm_"], [id*="vdh"], [class*="cococut"], [class*="savefrom"], [id*="cococut"]'
      );
      if (suspiciousNodes.length > 0) {
        triggerExtensionBlock();
        return true;
      }
      return false;
    };

    if (scanExistingExtensions()) return;

    const verifyIntegrity = () => {
      const wm = primaryWatermarkRef.current;
      const ghost = ghostWatermarkRef.current;
      const shield = shieldRef.current;

      // Primary watermark must remain connected and visibly rendered
      if (!wm || !wrapper.contains(wm)) {
        setDomTamperReason(
          'تم رصد إزالة العلامة المائية بواسطة إضافة خارجية أو تعديل الصفحة — يرجى تعطيل إضافات حجب العناصر لإعادة التشغيل.'
        );
        return;
      }

      const wmStyle = window.getComputedStyle(wm);
      const wmOpacity = parseFloat(wmStyle.opacity || '0');
      const wmRect = wm.getBoundingClientRect();
      if (
        wmStyle.display === 'none' ||
        wmStyle.visibility === 'hidden' ||
        wmOpacity < 0.2 ||
        wmRect.width < 20 ||
        wmRect.height < 10
      ) {
        setDomTamperReason(
          'تم رصد محاولة إخفاء العلامة المائية — يرجى تعطيل أي إضافة تعدّل مظهر الصفحة لاستكمال المشاهدة.'
        );
        return;
      }

      if (ghost && !wrapper.contains(ghost)) {
        setDomTamperReason('تم رصد تعديل غير مصرح به على طبقة الحماية.');
        return;
      }

      // On YouTube provider, ensure the transparent Glass Shield stays intact over the iframe
      if (videoProvider === 'youtube') {
        if (!shield || !wrapper.contains(shield)) {
          setDomTamperReason(
            'تم رصد إزالة طبقة حماية المشغل — يرجى تعطيل إضافات المتصفح وإعادة المحاولة.'
          );
          return;
        }
        const shStyle = window.getComputedStyle(shield);
        if (
          shStyle.display === 'none' ||
          shStyle.visibility === 'hidden' ||
          shStyle.pointerEvents === 'none'
        ) {
          setDomTamperReason(
            'تم رصد تعطيل طبقة حماية المشغل — يرجى تعطيل إضافات المتصفح وإعادة المحاولة.'
          );
        }
      }
    };

    const wrapperObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of Array.from(m.addedNodes)) {
          if (isSuspiciousInjectedExtensionNode(added)) {
            triggerExtensionBlock();
            return;
          }
        }
      }
      verifyIntegrity();
    });

    wrapperObserver.observe(wrapper, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'hidden'],
    });

    // Global observer watches for downloader extensions injecting floating bars/iframes onto document.body
    const docObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        for (const added of Array.from(m.addedNodes)) {
          if (isSuspiciousInjectedExtensionNode(added)) {
            triggerExtensionBlock();
            return;
          }
        }
      }
    });

    if (document.body) {
      docObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }

    // Periodic computed-style check catches external stylesheets (e.g. Stylus / uBlock cosmetic CSS rules)
    const cssCheckTimer = window.setInterval(verifyIntegrity, 2000);

    return () => {
      wrapperObserver.disconnect();
      docObserver.disconnect();
      window.clearInterval(cssCheckTimer);
    };
  }, [enforceDomIntegrity, effectiveBlocked, videoProvider, videoId]);

  // Reset play tracker & watch session token when lesson videoId changes
  useEffect(() => {
    hasTriggeredPlayRef.current = false;
    sessionTokenRef.current = generateUuid();
    pendingBucketsRef.current.clear();
    lastPollPosRef.current = null;
    initialStartRef.current = initialStartSeconds;
    autoPlayAfterFocusResumeRef.current = false;
    setFocusLostPause(false);
    setResumedFromSeconds(null);
    setIsEnded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // Initialize YouTube IFrame Player API (immediately tears down iframe if DevTools or DOM tampering locks player)
  useEffect(() => {
    if (videoProvider !== 'youtube') return;

    if (effectiveBlocked) {
      if (playerRef.current) {
        try {
          playerRef.current.pauseVideo();
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }
      setIsPlaying(false);
      setReady(false);
      return;
    }

    let cancelled = false;
    setReady(false);
    setIsPlaying(false);
    setIsEnded(false);
    setCurrentTime(0);
    setDuration(0);

    const cleanYtId = extractCleanYouTubeId(videoId);

    void loadYouTubeIframeApi().then((YT) => {
      if (cancelled) return;

      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }

      playerRef.current = new YT.Player(containerDomId, {
        videoId: cleanYtId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          cc_load_policy: 0,
          iv_load_policy: 3,
          playsinline: 1,
          enablejsapi: 1,
          hl: 'ar',
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            if (cancelled) return;
            playerRef.current = event.target;
            // Strip YouTube captions/subtitles programmatically so transcripts cannot be copied
            stripYouTubeCaptions(event.target);
            // Prevent keyboard focus & Picture-in-Picture from entering raw YouTube iframe
            try {
              const iframeEl = event.target.getIframe?.();
              if (iframeEl) {
                iframeEl.setAttribute('tabindex', '-1');
                iframeEl.setAttribute('playsinline', '1');
                iframeEl.setAttribute('disablepictureinpicture', 'true');
              }
            } catch {
              // Ignore
            }
            if (speedRef.current !== 1) {
              try {
                event.target.setPlaybackRate(speedRef.current);
              } catch {
                // Ignore
              }
            }
            const readyDur = event.target.getDuration() || 0;
            setDuration(readyDur);
            setVolume(event.target.getVolume?.() ?? 100);
            setIsMuted(event.target.isMuted?.() ?? false);

            // Auto-resume playback from saved timestamp when meaningful (> 1s and not near the very end)
            const resumeSec = Math.floor(initialStartRef.current || 0);
            const wasFocusResume = autoPlayAfterFocusResumeRef.current;
            autoPlayAfterFocusResumeRef.current = false;
            if (resumeSec > 1 && (readyDur === 0 || resumeSec < readyDur - 15)) {
              try {
                event.target.seekTo(resumeSec, true);
                setCurrentTime(resumeSec);
                setResumedFromSeconds(resumeSec);
                if (resumeBannerTimerRef.current) {
                  window.clearTimeout(resumeBannerTimerRef.current);
                }
                resumeBannerTimerRef.current = window.setTimeout(() => {
                  setResumedFromSeconds(null);
                }, 9000);
              } catch {
                // Ignore seek error on ready
              }
            }
            if (wasFocusResume) {
              try {
                event.target.playVideo();
              } catch {
                // Ignore autoplay restriction
              }
            }
            setReady(true);
          },
          onStateChange: (event) => {
            if (cancelled) return;
            stripYouTubeCaptions(event.target);
            const state = event.data;
            if (state === YT.PlayerState.PLAYING) {
              setIsPlaying(true);
              setIsEnded(false);
              setIsBuffering(false);
              setDuration(event.target.getDuration() || 0);
              lastPollPosRef.current = event.target.getCurrentTime() || 0;
              if (!hasTriggeredPlayRef.current) {
                hasTriggeredPlayRef.current = true;
                onFirstPlayRef.current?.();
              }
            } else if (state === YT.PlayerState.PAUSED) {
              setIsPlaying(false);
              setIsBuffering(false);
              flushProgressHeartbeat('pause');
            } else if (state === YT.PlayerState.ENDED) {
              setIsPlaying(false);
              setIsEnded(true);
              setIsBuffering(false);
              const d = event.target.getDuration() || 0;
              if (d > 0) {
                setCurrentTime(d);
                pendingBucketsRef.current.add(Math.floor(Math.max(0, d - 1) / 10));
              }
              flushProgressHeartbeat('ended');
            } else if (state === YT.PlayerState.BUFFERING) {
              setIsBuffering(true);
            }
          },
        },
      });
    });

    return () => {
      flushProgressHeartbeat('unmount');
      cancelled = true;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }
    };
  }, [videoProvider, videoId, containerDomId, flushProgressHeartbeat, effectiveBlocked]);

  // Poll current playback time smoothly & collect genuine non-skipped 10-second watched buckets
  useEffect(() => {
    if (videoProvider !== 'youtube' || !ready) return;
    const interval = window.setInterval(() => {
      if (isSeekingRef.current) return;
      if (playerRef.current && typeof playerRef.current.getCurrentTime === 'function') {
        const nowPos = playerRef.current.getCurrentTime() || 0;
        setCurrentTime(nowPos);
        const d = playerRef.current.getDuration() || 0;
        if (d > 0) setDuration(d);

        if (isPlayingRef.current) {
          const prevPos = lastPollPosRef.current;
          // Only count genuine sequential playback (delta <= 2.5s per 450ms tick covers up to 2x speed, ignores seeks!)
          if (prevPos !== null && nowPos > prevPos && nowPos - prevPos <= 2.5) {
            pendingBucketsRef.current.add(Math.floor(nowPos / 10));
          }
          lastPollPosRef.current = nowPos;
        }
      }
    }, 450);
    return () => window.clearInterval(interval);
  }, [videoProvider, ready]);

  // Periodic 15-second watch heartbeat + reliable flush on tab hide / page close
  useEffect(() => {
    if (videoProvider !== 'youtube' || !ready) return;

    const heartbeatTimer = window.setInterval(() => {
      if (isPlayingRef.current) {
        flushProgressHeartbeat('interval');
      }
    }, 15_000);

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        // Pause playback when tab goes hidden to prevent background watch-percentage farming
        if (isPlayingRef.current && playerRef.current) {
          try {
            playerRef.current.pauseVideo();
          } catch {
            // Ignore
          }
        }
        flushProgressHeartbeat('pause');
      }
    };
    const handlePageHide = () => {
      flushProgressHeartbeat('unmount');
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [videoProvider, ready, flushProgressHeartbeat]);

  const togglePlay = useCallback(() => {
    if (!playerRef.current || !ready) return;
    if (isEnded) {
      playerRef.current.seekTo(0, true);
      setCurrentTime(0);
      setIsEnded(false);
      playerRef.current.playVideo();
      return;
    }
    if (isPlaying) {
      playerRef.current.pauseVideo();
    } else {
      playerRef.current.playVideo();
    }
  }, [isPlaying, isEnded, ready]);

  const seekByOffset = useCallback(
    (deltaSeconds: number) => {
      if (!playerRef.current || !ready) return;
      const target = Math.max(0, Math.min(duration || Infinity, currentTime + deltaSeconds));
      playerRef.current.seekTo(target, true);
      setCurrentTime(target);
      setIsEnded(false);
      showTransientBadge(deltaSeconds > 0 ? `+${deltaSeconds}ث` : `${deltaSeconds}ث`);
      scheduleControlsAutoHide();
    },
    [currentTime, duration, ready, showTransientBadge, scheduleControlsAutoHide]
  );

  const handleSeekInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!playerRef.current || !ready) return;
    const target = Number(e.target.value);
    setCurrentTime(target);
    setIsEnded(false);
    playerRef.current.seekTo(target, true);
    scheduleControlsAutoHide();
  };

  const toggleMute = useCallback(() => {
    if (!playerRef.current || !ready) return;
    if (isMuted) {
      playerRef.current.unMute();
      setIsMuted(false);
      showTransientBadge('تم تشغيل الصوت');
    } else {
      playerRef.current.mute();
      setIsMuted(true);
      showTransientBadge('تم كتم الصوت');
    }
    scheduleControlsAutoHide();
  }, [isMuted, ready, showTransientBadge, scheduleControlsAutoHide]);

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!playerRef.current || !ready) return;
    const val = Number(e.target.value);
    playerRef.current.setVolume(val);
    setVolume(val);
    if (val === 0) {
      playerRef.current.mute();
      setIsMuted(true);
    } else if (isMuted) {
      playerRef.current.unMute();
      setIsMuted(false);
    }
    scheduleControlsAutoHide();
  };

  const handleSpeedSelect = (nextRate: number) => {
    if (!playerRef.current || !ready) return;
    playerRef.current.setPlaybackRate(nextRate);
    setSpeed(nextRate);
    setShowSpeedMenu(false);
    showTransientBadge(`السرعة ${nextRate}x`);
    scheduleControlsAutoHide();
  };

  const handleQualitySelect = (qKey: string) => {
    setQualityHint(qKey);
    if (playerRef.current?.setPlaybackQuality && qKey !== 'auto') {
      try {
        playerRef.current.setPlaybackQuality(qKey);
      } catch {
        // Modern YouTube IFrame API treats quality setting as an adaptive hint
      }
    }
    setShowQualityMenu(false);
    showTransientBadge(QUALITY_LABELS[qKey] || qKey);
    scheduleControlsAutoHide();
  };

  // Trigger Fullscreen strictly on OUTER container div (never raw iframe!) with iOS CSS Fullscreen fallback
  const toggleFullscreen = useCallback(async () => {
    if (!wrapperRef.current) return;
    // Prevent transient browser blur events during native fullscreen transition from detaching the iframe
    fullscreenGraceUntilRef.current = Date.now() + 900;
    const doc = document as VendorFullscreenDocument;
    const fsElement = doc.fullscreenElement || doc.webkitFullscreenElement;

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    if (fsElement) {
      try {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } catch {
        setIsPseudoFullscreen(false);
      }
      return;
    }

    // Attempt native fullscreen on OUTER wrapper div (preserves watermark inside fullscreen!)
    try {
      if (wrapperRef.current.requestFullscreen) {
        await wrapperRef.current.requestFullscreen();
        return;
      }
      if (wrapperRef.current.webkitRequestFullscreen) {
        await wrapperRef.current.webkitRequestFullscreen();
        return;
      }
    } catch {
      // Fallback to CSS Pseudo-Fullscreen on iPhone iOS Safari where div.requestFullscreen is restricted
    }

    setIsPseudoFullscreen(true);
  }, [isPseudoFullscreen]);

  // Keyboard shortcuts when wrapper is focused (Space, Arrows, F, M)
  const handleWrapperKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (videoProvider !== 'youtube') return;
    if (e.key === ' ' || e.key === 'k' || e.key === 'K') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekByOffset(10);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekByOffset(-10);
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      void toggleFullscreen();
    } else if (e.key === 'm' || e.key === 'M') {
      e.preventDefault();
      toggleMute();
    }
  };

  // Smart tap handling: on mobile touch, first tap reveals hidden controls; tapping visible area toggles play
  const handleShieldPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (showSpeedMenu || showQualityMenu) {
      setShowSpeedMenu(false);
      setShowQualityMenu(false);
      return;
    }
    if (e.pointerType === 'touch' && isPlaying && !controlsVisible) {
      scheduleControlsAutoHide();
      return;
    }
    togglePlay();
    scheduleControlsAutoHide();
  };

  const wrapperSizeClass = isPseudoFullscreen
    ? 'fixed inset-0 z-[100] rounded-none border-0'
    : isNativeFullscreen
    ? 'w-full h-full rounded-none border-0'
    : 'relative w-full aspect-video rounded-2xl ring-1 ring-black/10 dark:ring-white/10';

  // Graceful Security Lockdown Overlay (COMPLETELY UNMOUNTS video iframe on DevTools, Focus-Loss, OR Extension/DOM tampering)
  if (effectiveBlocked) {
    const isFocusOnlyLock = focusLostPause && !isBlocked && !domTamperReason;
    const resumeTimeLabel =
      initialStartRef.current > 1 ? formatVideoTime(initialStartRef.current) : null;

    return (
      <div
        ref={wrapperRef}
        onContextMenu={(e) => e.preventDefault()}
        className={`no-print ${wrapperSizeClass} overflow-hidden bg-zinc-950 shadow-2xl select-none flex flex-col items-center justify-center p-6 sm:p-10 text-center text-white border border-amber-500/30`}
      >
        <div className="w-16 h-16 rounded-2xl bg-amber-500/15 text-amber-400 ring-1 ring-inset ring-amber-500/30 flex items-center justify-center mb-4">
          <ShieldAlert className="w-8 h-8" />
        </div>
        <h4 className="text-base sm:text-lg font-extrabold text-white">
          {isFocusOnlyLock
            ? 'تم فصل المشغل مؤقتاً لحماية المحاضرة عند مغادرة النافذة'
            : 'تم إيقاف التشغيل مؤقتاً لحماية المحاضرة'}
        </h4>
        <p className="text-xs sm:text-sm text-zinc-300 max-w-md mt-2 leading-relaxed">
          {domTamperReason ||
            blockReason ||
            (isFocusOnlyLock
              ? 'حرصاً على حماية المحتوى، يتم إزالة مشغل الفيديو فور مغادرة نافذة المنصة أو الانتقال لتبويب آخر. اضغط أدناه للاستكمال من نفس اللحظة بدون استهلاك مشاهدة جديدة.'
              : 'يرجى إغلاق أدوات المطورين (DevTools) ثم الضغط على زر استكمال المشاهدة.')}
        </p>
        <button
          type="button"
          onClick={() => {
            if (isFocusOnlyLock) {
              autoPlayAfterFocusResumeRef.current = true;
              setFocusLostPause(false);
              return;
            }
            setDomTamperReason(null);
            setFocusLostPause(false);
            onRetryUnblock?.();
          }}
          className="mt-5 inline-flex items-center gap-2 px-6 h-11 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-extrabold shadow-lg shadow-brand-primary/25 hover:opacity-95 transition-opacity"
        >
          {isFocusOnlyLock ? (
            <>
              <Play className="w-4 h-4 fill-current" />
              <span>
                {resumeTimeLabel
                  ? `استكمال المشاهدة من ${resumeTimeLabel}`
                  : 'استكمال المشاهدة الآن'}
              </span>
            </>
          ) : (
            <>
              <RefreshCw className="w-4 h-4" />
              <span>تحقق واستكمال المشاهدة</span>
            </>
          )}
        </button>
      </div>
    );
  }

  // Pluggable Bunny Stream Adapter
  if (videoProvider === 'bunny') {
    const isDirectBunnyEmbedUrl =
      videoId.startsWith('https://iframe.mediadelivery.net/') ||
      videoId.startsWith('https://player.mediadelivery.net/');
    const isLibraryAndGuid = /^[0-9]+\/[a-f0-9-]{20,}$/i.test(videoId.trim());
    const bunnyEmbedSrc = isDirectBunnyEmbedUrl
      ? videoId.trim()
      : isLibraryAndGuid
      ? `https://iframe.mediadelivery.net/embed/${videoId.trim()}?autoplay=false&preload=true`
      : null;

    return (
      <div
        ref={wrapperRef}
        onContextMenu={(e) => e.preventDefault()}
        style={{ WebkitTouchCallout: 'none' }}
        className={`no-print ${wrapperSizeClass} overflow-hidden bg-slate-950 shadow-2xl select-none`}
      >
        {bunnyEmbedSrc ? (
          <iframe
            src={bunnyEmbedSrc}
            title="مشغل الفيديو المحمي - Bunny Stream"
            className="w-full h-full border-0"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture"
            onLoad={() => {
              if (!hasTriggeredPlayRef.current) {
                hasTriggeredPlayRef.current = true;
                onFirstPlayRef.current?.();
              }
            }}
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-6 text-center text-white bg-gradient-to-br from-slate-900 to-slate-950">
            <Shield className="w-12 h-12 text-brand-primary mb-3" />
            <h4 className="text-base sm:text-lg font-extrabold">
              مشغل Bunny Stream المحمي جاهز للربط
            </h4>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mt-1.5 leading-relaxed">
              معرف الفيديو المسجل: <code className="text-sky-400 font-mono">{videoId}</code>. لعرض
              البث المباشر المشفر من Bunny، أدخل المعرف بصيغة{' '}
              <code className="text-slate-200 font-mono">LIBRARY_ID/VIDEO_GUID</code> أو رابط التضمين
              الموقّع.
            </p>
          </div>
        )}

        {/* Primary 11-Zone Anti-Zoom / Anti-Crop Moving Watermark (persists in fullscreen!) */}
        <div
          ref={primaryWatermarkRef}
          style={{
            top: `${watermarkPos.top}%`,
            left: `${watermarkPos.left}%`,
            opacity: watermarkState.opacity,
          }}
          className="pointer-events-none select-none absolute z-30 max-w-[82%] truncate px-3 py-1 rounded-lg bg-slate-950/40 text-white text-xs sm:text-sm font-extrabold tracking-wide border border-white/15 backdrop-blur-[1px] transition-all duration-700 ease-in-out"
        >
          {watermarkText}
        </div>

        {/* Secondary Opposite-Zone Ghost Watermark */}
        <div
          ref={ghostWatermarkRef}
          style={{
            top: `${ghostWatermarkPos.top}%`,
            left: `${ghostWatermarkPos.left}%`,
            opacity: Number((watermarkState.opacity * 0.5).toFixed(2)),
          }}
          className="pointer-events-none select-none absolute z-[29] max-w-[70%] truncate px-2.5 py-0.5 rounded-md text-white text-[10px] sm:text-xs font-bold tracking-wider drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] transition-all duration-700 ease-in-out"
        >
          {watermarkText}
        </div>

        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          className="absolute bottom-3 left-3 z-30 p-2.5 rounded-xl bg-slate-900/80 hover:bg-slate-800 text-white border border-slate-700 transition-colors touch-manipulation"
          title={isFullscreen ? 'إنهاء ملء الشاشة' : 'ملء الشاشة مع الحفاظ على الحماية'}
        >
          {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      onKeyDown={handleWrapperKeyDown}
      onContextMenu={(e) => e.preventDefault()}
      onMouseMove={scheduleControlsAutoHide}
      onClick={() => {
        setShowSpeedMenu(false);
        setShowQualityMenu(false);
      }}
      style={{ WebkitTouchCallout: 'none' }}
      className={`no-print ${wrapperSizeClass} overflow-hidden bg-black shadow-2xl select-none focus:outline-none`}
    >
      {/* Underlying YouTube IFrame Container (pointer-events-none blocks all raw YouTube hover/click/right-click UI) */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden flex items-center justify-center">
        <div
          className={
            isFullscreen
              ? 'w-full h-full max-w-[177.78vh] max-h-[56.25vw]'
              : 'w-full h-full'
          }
        >
          <div id={containerDomId} className="w-full h-full" />
        </div>
      </div>

      {/* Top Title/Share Flash Mask (hides YouTube's brief title & share icons for first 3.8s on every play/resume) */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-0 h-20 z-[15] bg-gradient-to-b from-black via-black/95 to-transparent transition-opacity duration-500 ${
          topTitleMaskActive ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Momentary PrintScreen Key Blackout Shield */}
      {isPrintScreenShielded && (
        <div className="absolute inset-0 z-50 bg-black flex flex-col items-center justify-center gap-2 text-white text-center px-6">
          <ShieldAlert className="w-10 h-10 text-amber-400" />
          <p className="text-sm sm:text-base font-extrabold">التقاط الشاشة غير مسموح به لحماية المحتوى</p>
        </div>
      )}

      {/* Transparent Glass Interaction Shield (Blocks right-click, drag, copy & handles double-click +/-10s or fullscreen) */}
      <div
        ref={shieldRef}
        onPointerUp={handleShieldPointerUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (e.clientX - rect.left) / Math.max(rect.width, 1);
          if (relX < 0.32) {
            seekByOffset(-10);
          } else if (relX > 0.68) {
            seekByOffset(10);
          } else {
            void toggleFullscreen();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onCopy={(e) => e.preventDefault()}
        className="absolute inset-0 z-10 cursor-pointer touch-manipulation select-none"
        aria-label="منطقة تشغيل الفيديو المحمية"
      />

      {/* Opaque End-Screen Cover (100% hides YouTube related videos & raw overlay when lecture ends!) */}
      {isEnded && (
        <div
          onClick={(e) => {
            e.stopPropagation();
            togglePlay();
          }}
          className="absolute inset-0 z-20 bg-slate-950/95 flex flex-col items-center justify-center gap-3 text-white cursor-pointer"
        >
          <div className="w-16 h-16 rounded-full bg-brand-primary text-white flex items-center justify-center shadow-2xl">
            <RotateCcw className="w-8 h-8" />
          </div>
          <p className="text-sm sm:text-base font-extrabold">انتهت المحاضرة — اضغط لإعادة المشاهدة</p>
        </div>
      )}

      {/* Primary 11-Zone Anti-Zoom / Anti-Crop Moving Watermark (ALWAYS visible & moving inside Fullscreen!) */}
      <div
        ref={primaryWatermarkRef}
        style={{
          top: `${watermarkPos.top}%`,
          left: `${watermarkPos.left}%`,
          opacity: watermarkState.opacity,
        }}
        className="pointer-events-none select-none absolute z-[25] max-w-[82%] truncate px-3 py-1 rounded-lg bg-black/40 text-white text-xs sm:text-sm font-extrabold tracking-wide border border-white/15 backdrop-blur-[1px] transition-all duration-700 ease-in-out"
      >
        {watermarkText}
      </div>

      {/* Secondary Opposite-Zone Ghost Watermark (prevents hiding identity by masking one corner) */}
      <div
        ref={ghostWatermarkRef}
        style={{
          top: `${ghostWatermarkPos.top}%`,
          left: `${ghostWatermarkPos.left}%`,
          opacity: Number((watermarkState.opacity * 0.5).toFixed(2)),
        }}
        className="pointer-events-none select-none absolute z-[24] max-w-[70%] truncate px-2.5 py-0.5 rounded-md text-white text-[10px] sm:text-xs font-bold tracking-wider drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] transition-all duration-700 ease-in-out"
      >
        {watermarkText}
      </div>

      {/* Transient Action Feedback Pill (+10s / -10s / Speed / Mute) */}
      {actionBadge && (
        <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 px-4 py-1.5 rounded-full bg-black/75 text-white text-xs sm:text-sm font-extrabold backdrop-blur-sm border border-white/15">
          {actionBadge}
        </div>
      )}

      {/* Auto-Resume Banner ("تم الاستكمال من MM:SS" + quick restart button) */}
      {resumedFromSeconds !== null && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          className="absolute top-3 right-3 z-30 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/80 backdrop-blur-md border border-white/15 text-white text-[11px] sm:text-xs font-bold shadow-lg"
        >
          <span className="tabular-nums">
            تم الاستكمال من {formatVideoTime(resumedFromSeconds)}
          </span>
          <button
            type="button"
            onClick={() => {
              if (playerRef.current && ready) {
                playerRef.current.seekTo(0, true);
                setCurrentTime(0);
                lastPollPosRef.current = 0;
              }
              setResumedFromSeconds(null);
            }}
            className="px-2 py-0.5 rounded-full bg-brand-primary text-white text-[10px] font-extrabold hover:opacity-90"
          >
            من البداية
          </button>
        </div>
      )}

      {/* Center Play / Loading Overlay (opaque edge masks hide YouTube title & "More videos" when paused!) */}
      {!isEnded && (!ready || isBuffering || !isPlaying) && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/55 backdrop-blur-[2px]">
          <div className="absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black via-black/90 to-transparent" />
          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black via-black/95 to-transparent" />
          {!ready || isBuffering ? (
            <div className="relative z-10 w-16 h-16 rounded-full bg-slate-900/90 text-white flex items-center justify-center shadow-xl">
              <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
            </div>
          ) : (
            <div className="relative z-10 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-brand-primary/95 text-white flex items-center justify-center shadow-2xl ring-4 ring-white/20">
              <Play className="w-8 h-8 sm:w-9 sm:h-9 fill-current ml-1" />
            </div>
          )}
        </div>
      )}

      {/* Custom Arabic-Friendly Controls Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-3 sm:px-5 pt-10 pb-3 transition-opacity duration-200 ${
          controlsVisible || !isPlaying
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      >
      {/* Seek Bar (LTR timeline for universal media intuition) */}
        <div dir="ltr" className="flex items-center gap-2.5 sm:gap-3 mb-2.5">
          <span className="text-[11px] sm:text-xs font-mono tabular-nums text-white/95 shrink-0">
            {formatVideoTime(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 100}
            step={1}
            value={Math.min(currentTime, duration || 100)}
            onPointerDown={() => {
              isSeekingRef.current = true;
            }}
            onPointerUp={() => {
              isSeekingRef.current = false;
            }}
            onTouchStart={() => {
              isSeekingRef.current = true;
            }}
            onTouchEnd={() => {
              isSeekingRef.current = false;
            }}
            onChange={handleSeekInput}
            disabled={!ready}
            className="w-full h-1.5 rounded-full accent-brand-primary cursor-pointer bg-white/25 touch-manipulation"
            aria-label="شريط التقديم والتأخير"
          />
          <span className="text-[11px] sm:text-xs font-mono tabular-nums text-white/75 shrink-0">
            {formatVideoTime(duration)}
          </span>
        </div>

        {/* Bottom Control Buttons Row */}
        <div className="flex items-center justify-between gap-1.5 sm:gap-2 text-white">
          <div className="flex items-center gap-1 sm:gap-2">
            {/* Play / Pause */}
            <button
              type="button"
              onClick={togglePlay}
              disabled={!ready}
              className="p-2.5 sm:p-2 rounded-xl bg-white/15 hover:bg-brand-primary text-white transition-colors disabled:opacity-40 touch-manipulation"
              title={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
              aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Play className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>

            {/* Backward 10s */}
            <button
              type="button"
              onClick={() => seekByOffset(-10)}
              disabled={!ready}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors disabled:opacity-40 touch-manipulation"
              title="رجوع 10 ثوانٍ"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>-10ث</span>
            </button>

            {/* Forward 10s */}
            <button
              type="button"
              onClick={() => seekByOffset(10)}
              disabled={!ready}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-2 sm:py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] sm:text-xs font-bold whitespace-nowrap transition-colors disabled:opacity-40 touch-manipulation"
              title="تقديم 10 ثوانٍ"
            >
              <RotateCw className="w-3.5 h-3.5 shrink-0" />
              <span>+10ث</span>
            </button>

            {/* Volume */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={toggleMute}
                disabled={!ready}
                className="p-2 sm:p-1.5 rounded-lg hover:bg-white/15 transition-colors touch-manipulation"
                title={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
                aria-label={isMuted ? 'تشغيل الصوت' : 'كتم الصوت'}
              >
                {isMuted || volume === 0 ? (
                  <VolumeX className="w-4 h-4 text-rose-400" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
              <input
                dir="ltr"
                type="range"
                min={0}
                max={100}
                value={isMuted ? 0 : volume}
                onChange={handleVolumeChange}
                className="hidden sm:block w-16 h-1.5 accent-sky-400 cursor-pointer"
                aria-label="مستوى الصوت"
              />
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            {/* Playback Speed Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowSpeedMenu((s) => !s);
                  setShowQualityMenu(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] sm:text-xs font-bold transition-colors touch-manipulation"
                title="سرعة التشغيل"
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>{speed}x</span>
              </button>

              {showSpeedMenu && (
                <div className="absolute bottom-full left-0 mb-2 w-28 rounded-xl bg-slate-900/95 border border-slate-700 shadow-xl py-1.5 z-40">
                  <p className="px-3 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-800">
                    سرعة العرض
                  </p>
                  {SPEED_OPTIONS.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleSpeedSelect(opt)}
                      className={`w-full text-right px-3 py-2 text-xs font-bold hover:bg-slate-800 transition-colors ${
                        speed === opt ? 'text-sky-400' : 'text-white'
                      }`}
                    >
                      {opt === 1 ? '1x (عادية)' : `${opt}x`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Quality Hint Selector */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowQualityMenu((q) => !q);
                  setShowSpeedMenu(false);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] sm:text-xs font-bold transition-colors touch-manipulation"
                title="جودة الفيديو"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{QUALITY_LABELS[qualityHint] || 'تلقائي'}</span>
              </button>

              {showQualityMenu && (
                <div className="absolute bottom-full left-0 mb-2 w-36 rounded-xl bg-slate-900/95 border border-slate-700 shadow-xl py-1.5 z-40">
                  <p className="px-3 py-1 text-[10px] font-bold text-slate-400 border-b border-slate-800">
                    تفضيل الجودة
                  </p>
                  {Object.entries(QUALITY_LABELS).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleQualitySelect(key)}
                      className={`w-full text-right px-3 py-2 text-xs font-bold hover:bg-slate-800 transition-colors ${
                        qualityHint === key ? 'text-sky-400' : 'text-white'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Custom Fullscreen on OUTER wrapper div (keeps moving watermark visible in Fullscreen!) */}
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="p-2.5 sm:p-2 rounded-xl bg-white/10 hover:bg-white/20 transition-colors touch-manipulation"
              title={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
              aria-label={isFullscreen ? 'تصغير الشاشة' : 'ملء الشاشة'}
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4 sm:w-5 sm:h-5" />
              ) : (
                <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
