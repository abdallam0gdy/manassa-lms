import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';

// In-memory per-page-load flag: plays on every fresh visit or hard refresh of `/`,
// while skipping smoothly during in-app SPA navigation (e.g., `/login` -> `/`).
let introPlayedInCurrentLoad = false;

function shouldSkipIntroOnCurrentDevice(): boolean {
  if (introPlayedInCurrentLoad) return true;
  if (typeof window === 'undefined') return false;
  if (window.innerWidth < 768) return true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  return false;
}

export function hasShazlyIntroPlayed(): boolean {
  return shouldSkipIntroOnCurrentDevice();
}

interface CompassIntroOverlayProps {
  /** Whether the intro should auto-play on fresh page load. */
  autoPlay: boolean;
  /** Fired once the intro finishes or is skipped so Hero entrance can start. */
  onComplete: () => void;
}

export const CompassIntroOverlay: React.FC<CompassIntroOverlayProps> = ({
  autoPlay,
  onComplete,
}) => {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const logoWrapRef = useRef<HTMLDivElement | null>(null);
  const telemetryTextRef = useRef<HTMLSpanElement | null>(null);
  const telemetryWrapRef = useRef<HTMLDivElement | null>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);

  const [visible, setVisible] = useState<boolean>(() => {
    if (!autoPlay) return false;
    if (shouldSkipIntroOnCurrentDevice()) {
      introPlayedInCurrentLoad = true;
      return false;
    }
    return true;
  });

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const markPlayed = () => {
    introPlayedInCurrentLoad = true;
    if (typeof window !== 'undefined') {
      (window as Window & { __shazlyIntroPlayed?: boolean }).__shazlyIntroPlayed = true;
    }
  };

  useEffect(() => {
    if (!visible) {
      onCompleteRef.current();
    }
  }, [visible]);

  useEffect(() => {
    if (!visible || !overlayRef.current || !logoWrapRef.current || !telemetryWrapRef.current) {
      return;
    }

    const overlay = overlayRef.current;
    const wrap = logoWrapRef.current;
    const telemetry = telemetryWrapRef.current;
    const telemetryLabel = telemetryTextRef.current;

    const ctx = gsap.context(() => {
      const svg = overlay.querySelector('.compass-brand-svg');
      if (!svg) return;

      const ringGroup = svg.querySelector('.logo-compass-ring');
      const ringCircles = svg.querySelectorAll<SVGCircleElement>('.logo-ring-draw');
      const ornaments = svg.querySelector('.logo-compass-ornaments');
      const needleGroup = svg.querySelector('.logo-compass-needle');
      const letterC = svg.querySelector('.logo-letter-c');
      const letterM = svg.querySelector('.logo-letter-m');
      const theLetters = svg.querySelectorAll('.logo-the-letter');
      const theBar = svg.querySelector('.logo-the-bar');
      const passLetters = svg.querySelectorAll('.logo-pass-letter');
      const pillBg = svg.querySelector('.logo-pill-bg');
      const pillChars = svg.querySelectorAll<SVGTextElement>('.logo-pill-char');

      // Compute exact circle circumference mathematically (zero synchronous getTotalLength() reflow!)
      ringCircles.forEach((circle) => {
        const radius = Number(circle.getAttribute('r') || 50);
        const len = 2 * Math.PI * radius;
        gsap.set(circle, { strokeDasharray: len, strokeDashoffset: len });
      });

      // Reset overlay visibility & initial clip-path
      gsap.set(overlay, {
        display: 'flex',
        opacity: 1,
        clipPath: 'inset(0% 0% 0% 0%)',
        pointerEvents: 'auto',
      });
      gsap.set(wrap, { scale: 1, y: 0, opacity: 1 });
      gsap.set(telemetry, { opacity: 0, y: 8 });
      if (telemetryLabel) {
        telemetryLabel.textContent = '000° TRUE NORTH · CALIBRATING';
      }

      // Reset every SVG layer to pre-reveal state
      gsap.set(ringGroup, { scale: 0.6, rotation: -120, opacity: 0, svgOrigin: '228 170' });
      gsap.set(ornaments, { opacity: 0, scale: 0.78, svgOrigin: '228 170' });
      gsap.set(needleGroup, { rotation: 420, scale: 0.35, opacity: 0, svgOrigin: '228 170' });
      gsap.set(letterC, { x: 64, opacity: 0 });
      gsap.set(letterM, { x: -64, opacity: 0 });
      gsap.set(theLetters, { y: 18, opacity: 0 });
      gsap.set(theBar, { scaleX: 0, svgOrigin: '196 54' });
      gsap.set(passLetters, { y: 122, opacity: 1 });
      gsap.set(pillBg, { scaleX: 0, opacity: 0, svgOrigin: '229 414' });

      // Spread bottom pill characters outward from center (x=229) for tracking contraction
      pillChars.forEach((ch) => {
        const baseX = parseFloat(ch.getAttribute('data-base-x') || '229');
        const offset = (baseX - 229) * 0.18;
        gsap.set(ch, { x: offset, opacity: 0 });
      });

      const tl = gsap.timeline({
        onComplete: () => {
          markPlayed();
          setVisible(false);
          onCompleteRef.current();
        },
      });

      tl.addLabel('start');

      // Telemetry fades in softly
      tl.to(telemetry, { opacity: 1, y: 0, duration: 0.4, ease: 'power2.out' }, 'start+=0.05');

      // 1. Compass Ring ("O" dual rings & tick marks): -120° -> 0°, stroke draw-in
      tl.to(
        ringGroup,
        { scale: 1, rotation: 0, opacity: 1, duration: 0.85, ease: 'power3.out' },
        'start'
      );
      tl.to(
        ringCircles,
        { strokeDashoffset: 0, duration: 0.82, stagger: 0.08, ease: 'power2.inOut' },
        'start+=0.04'
      );
      tl.to(
        ornaments,
        { opacity: 1, scale: 1, duration: 0.5, ease: 'back.out(1.4)' },
        'start+=0.34'
      );

      // 2. Compass 8-Point Star Needle: +420° -> 0° elastic magnetic snap
      tl.to(
        needleGroup,
        { opacity: 1, scale: 1, duration: 0.42, ease: 'power2.out' },
        'start+=0.22'
      );
      tl.to(
        needleGroup,
        { rotation: 0, duration: 1.38, ease: 'elastic.out(1, 0.45)' },
        'start+=0.22'
      );

      // 3. Letters C & M slide outward from behind compass center
      tl.to(letterC, { x: 0, opacity: 1, duration: 0.62, ease: 'power3.out' }, 'start+=0.68');
      tl.to(letterM, { x: 0, opacity: 1, duration: 0.62, ease: 'power3.out' }, 'start+=0.68');

      // 4. Word "THE" + Horizontal Rounded Bar Trim Path left-to-right
      tl.to(
        theLetters,
        { y: 0, opacity: 1, duration: 0.44, stagger: 0.055, ease: 'power3.out' },
        'start+=0.96'
      );
      tl.to(theBar, { scaleX: 1, duration: 0.52, ease: 'power3.inOut' }, 'start+=1.08');

      // 5. Word "PASS" (Gold): clip-masked rise-up reveal
      tl.to(
        passLetters,
        { y: 0, duration: 0.54, stagger: 0.06, ease: 'power4.out' },
        'start+=1.26'
      );

      // 6. Bottom Pill ("IN ENGLISH"): center expansion + tracking contraction
      tl.to(pillBg, { scaleX: 1, opacity: 1, duration: 0.44, ease: 'power3.out' }, 'start+=1.58');
      tl.to(
        pillChars,
        {
          x: 0,
          opacity: 1,
          duration: 0.42,
          stagger: { each: 0.018, from: 'center' },
          ease: 'power3.out',
        },
        'start+=1.78'
      );

      // Lock confirmation around ~2.2s
      tl.call(
        () => {
          if (telemetryLabel) {
            telemetryLabel.textContent = '000° TRUE NORTH · LOCKED';
          }
        },
        undefined,
        'start+=2.18'
      );

      // 7. Smooth curtain exit via GPU-accelerated clip-path
      tl.to(
        [wrap, telemetry],
        { y: -24, scale: 0.96, opacity: 0, duration: 0.48, ease: 'power3.in' },
        'start+=2.72'
      );
      tl.to(
        overlay,
        {
          clipPath: 'inset(0% 0% 100% 0%)',
          duration: 0.68,
          ease: 'power4.inOut',
        },
        'start+=2.82'
      );

      // Snappier pacing on mobile viewports improves LCP & Speed Index while keeping full choreography
      const isCompactViewport = typeof window !== 'undefined' && window.innerWidth < 768;
      tl.timeScale(isCompactViewport ? 1.85 : 1.15);

      timelineRef.current = tl;
    }, overlayRef);

    return () => {
      timelineRef.current?.kill();
      timelineRef.current = null;
      ctx.revert();
    };
  }, [visible]);

  const handleSkip = () => {
    if (!overlayRef.current) return;
    timelineRef.current?.kill();
    timelineRef.current = null;
    markPlayed();
    gsap.to(overlayRef.current, {
      opacity: 0,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        setVisible(false);
        onCompleteRef.current();
      },
    });
  };

  if (!visible) return null;

  return (
    <div
      id="intro-overlay"
      ref={overlayRef}
      role="dialog"
      aria-label="THE COMPASS IN ENGLISH Intro Animation"
    >
      {/* Faint Decorative Compass Grid behind Intro Logo */}
      <svg
        className="absolute w-[min(90vw,640px)] h-[min(90vw,640px)] pointer-events-none opacity-[0.08]"
        viewBox="0 0 500 500"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="250" cy="250" r="230" stroke="#C2A673" strokeWidth="1" strokeDasharray="3 7" />
        <circle cx="250" cy="250" r="175" stroke="#C2A673" strokeWidth="0.8" />
        <line
          x1="250"
          y1="10"
          x2="250"
          y2="490"
          stroke="#C2A673"
          strokeWidth="0.8"
          strokeDasharray="4 8"
        />
        <line
          x1="10"
          y1="250"
          x2="490"
          y2="250"
          stroke="#C2A673"
          strokeWidth="0.8"
          strokeDasharray="4 8"
        />
      </svg>

      {/* Main Layered Brand SVG Mount (Strictly LTR) */}
      <div
        id="intro-logo-wrap"
        ref={logoWrapRef}
        dir="ltr"
        className="relative z-10 w-[290px] sm:w-[360px] md:w-[400px] will-change-transform"
      >
        <CompassLogoSVG className="w-full h-auto" />
      </div>

      {/* Subtle Telemetry Coordinates Line */}
      <div
        id="intro-telemetry"
        ref={telemetryWrapRef}
        dir="ltr"
        className="mt-6 flex items-center gap-3 font-mono text-[11px] tracking-[0.28em] text-[#C2A673]/75 uppercase opacity-0"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#C2A673] animate-pulse" />
        <span ref={telemetryTextRef}>000° TRUE NORTH · CALIBRATING</span>
      </div>

      {/* Subtle Skip Button */}
      <button
        type="button"
        onClick={handleSkip}
        className="absolute bottom-7 left-1/2 -translate-x-1/2 text-xs font-semibold text-dim hover:text-[#C2A673] transition-colors tracking-wide px-4 py-1.5 rounded-full border border-transparent hover:border-[#C2A673]/25 cursor-pointer"
      >
        تخطي العرض
      </button>
    </div>
  );
};

