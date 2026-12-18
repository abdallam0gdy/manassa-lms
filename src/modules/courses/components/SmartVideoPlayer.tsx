import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Gauge,
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Settings2,
  Shield,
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
  getIframe?: () => HTMLIFrameElement;
  destroy: () => void;
}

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
  onFirstPlay?: () => void;
  onProgressHeartbeat?: (payload: VideoProgressHeartbeatPayload) => void;
}

export const SmartVideoPlayer: React.FC<SmartVideoPlayerProps> = ({
  videoProvider,
  videoId,
  watermarkText,
  initialStartSeconds = 0,
  onFirstPlay,
  onProgressHeartbeat,
}) => {
  const wrapperRef = useRef<VendorFullscreenElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hasTriggeredPlayRef = useRef<boolean>(false);
  const onFirstPlayRef = useRef<(() => void) | undefined>(onFirstPlay);
  const onProgressHeartbeatRef = useRef<
    ((payload: VideoProgressHeartbeatPayload) => void) | undefined
  >(onProgressHeartbeat);
  const sessionTokenRef = useRef<string>(generateUuid());
  const pendingBucketsRef = useRef<Set<number>>(new Set());
  const lastPollPosRef = useRef<number | null>(null);
  const isPlayingRef = useRef<boolean>(false);
  const initialStartRef = useRef<number>(initialStartSeconds);
  const isSeekingRef = useRef<boolean>(false);
  const speedRef = useRef<number>(1);
  const hideControlsTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const resumeBannerTimerRef = useRef<number | null>(null);

  const reactId = useId().replace(/:/g, '');
  const containerDomId = `yt-smart-player-${reactId}`;

  const [ready, setReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isEnded, setIsEnded] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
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

  // Dynamic Moving Watermark (random safe % coordinates every 5-8s; stays strictly inside outer wrapper!)
  const [watermarkPos, setWatermarkPos] = useState<{ top: number; left: number }>({
    top: 16,
    left: 14,
  });

  useEffect(() => {
    let timeoutId: number;
    const moveWatermark = () => {
      // Safe bounds keep the watermark clear of controls bar & right edge even on narrow phones
      const nextTop = Math.floor(10 + Math.random() * 56); // 10% - 66%
      const nextLeft = Math.floor(6 + Math.random() * 48); // 6% - 54%
      setWatermarkPos({ top: nextTop, left: nextLeft });
      const nextIntervalMs = Math.floor(5000 + Math.random() * 3000); // 5-8 seconds
      timeoutId = window.setTimeout(moveWatermark, nextIntervalMs);
    };

    timeoutId = window.setTimeout(moveWatermark, 5500);
    return () => window.clearTimeout(timeoutId);
  }, []);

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
    };
  }, []);

  // Reset play tracker & watch session token when lesson videoId changes
  useEffect(() => {
    hasTriggeredPlayRef.current = false;
    sessionTokenRef.current = generateUuid();
    pendingBucketsRef.current.clear();
    lastPollPosRef.current = null;
    initialStartRef.current = initialStartSeconds;
    setResumedFromSeconds(null);
    setIsEnded(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // Initialize YouTube IFrame Player API
  useEffect(() => {
    if (videoProvider !== 'youtube') return;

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
            // Prevent keyboard focus from entering raw YouTube iframe
            try {
              const iframeEl = event.target.getIframe?.();
              if (iframeEl) {
                iframeEl.setAttribute('tabindex', '-1');
                iframeEl.setAttribute('playsinline', '1');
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

            // Auto-resume playback from saved timestamp when meaningful (> 5s and not near the very end)
            const resumeSec = Math.floor(initialStartRef.current || 0);
            if (resumeSec > 5 && (readyDur === 0 || resumeSec < readyDur - 15)) {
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
            setReady(true);
          },
          onStateChange: (event) => {
            if (cancelled) return;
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
  }, [videoProvider, videoId, containerDomId, flushProgressHeartbeat]);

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
        className={`${wrapperSizeClass} overflow-hidden bg-slate-950 shadow-2xl select-none`}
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

        {/* Dynamic Moving Watermark (persists inside outer container in fullscreen!) */}
        <div
          style={{ top: `${watermarkPos.top}%`, left: `${watermarkPos.left}%` }}
          className="pointer-events-none select-none absolute z-30 max-w-[82%] truncate px-3 py-1 rounded-lg bg-slate-950/35 text-white/55 text-xs sm:text-sm font-bold tracking-wide backdrop-blur-[1px] transition-all duration-1000 ease-in-out"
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
      className={`${wrapperSizeClass} overflow-hidden bg-black shadow-2xl select-none focus:outline-none`}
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

      {/* Transparent Interaction Shield (Blocks right-click, long-press menu & link copying on desktop & touch) */}
      <div
        onPointerUp={handleShieldPointerUp}
        onDoubleClick={(e) => {
          e.stopPropagation();
          void toggleFullscreen();
        }}
        onContextMenu={(e) => e.preventDefault()}
        className="absolute inset-0 z-10 cursor-pointer touch-manipulation"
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

      {/* Dynamic Moving Watermark (ALWAYS inside outer wrapper so it remains visible & moving in Fullscreen!) */}
      <div
        style={{ top: `${watermarkPos.top}%`, left: `${watermarkPos.left}%` }}
        className="pointer-events-none select-none absolute z-[25] max-w-[82%] truncate px-3 py-1 rounded-lg bg-black/35 text-white/55 text-xs sm:text-sm font-extrabold tracking-wide border border-white/10 transition-all duration-1000 ease-in-out"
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

      {/* Center Play / Loading Overlay */}
      {!isEnded && (!ready || isBuffering || !isPlaying) && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/35">
          {!ready || isBuffering ? (
            <div className="w-16 h-16 rounded-full bg-slate-900/85 text-white flex items-center justify-center shadow-xl">
              <Loader2 className="w-8 h-8 animate-spin text-brand-primary" />
            </div>
          ) : (
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-brand-primary/95 text-white flex items-center justify-center shadow-2xl ring-4 ring-white/20">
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
