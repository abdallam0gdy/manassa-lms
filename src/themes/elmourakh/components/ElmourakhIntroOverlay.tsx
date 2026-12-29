import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ElmourakhSignatureLogo } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';
import {
  buildSignatureRevealTimeline,
  createEmberParticleSystem,
  prefersReducedMotion,
} from '@/themes/elmourakh/utils/signatureTimeline';

const INTRO_SESSION_KEY = 'elmourakh_intro_played';

export function hasPlayedElmourakhIntro(): boolean {
  if (typeof window === 'undefined') return true;
  if (prefersReducedMotion()) return true;
  if ((window as Window & { __elmourakhIntroPlayed?: boolean }).__elmourakhIntroPlayed) {
    return true;
  }
  try {
    return sessionStorage.getItem(INTRO_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

export function markElmourakhIntroPlayed(): void {
  if (typeof window === 'undefined') return;
  (window as Window & { __elmourakhIntroPlayed?: boolean }).__elmourakhIntroPlayed = true;
  try {
    sessionStorage.setItem(INTRO_SESSION_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

interface ElmourakhIntroOverlayProps {
  visible: boolean;
  subtitle?: string;
  onComplete: () => void;
}

const ERA_MILESTONES = [
  { at: 0, year: '1798', caption: 'الحملة الفرنسية' },
  { at: 28, year: '1805', caption: 'تولي محمد علي' },
  { at: 58, year: '1952', caption: 'ثورة ٢٣ يوليو' },
  { at: 84, year: '1973', caption: 'انتصار أكتوبر' },
  { at: 99, year: 'READY', caption: 'التاريخ يُروى الآن' },
];

export const ElmourakhIntroOverlay: React.FC<ElmourakhIntroOverlayProps> = ({
  visible,
  subtitle = 'أستاذ الدراسات الاجتماعية والتاريخ',
  onComplete,
}) => {
  const overlayRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const logoWrapRef = useRef<HTMLDivElement>(null);
  const lockupRef = useRef<HTMLDivElement>(null);
  const bloomRef = useRef<HTMLDivElement>(null);
  const calibrationRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const eraYearRef = useRef<HTMLSpanElement>(null);
  const eraCaptionRef = useRef<HTMLSpanElement>(null);
  const pctRef = useRef<HTMLSpanElement>(null);
  const masterTlRef = useRef<gsap.core.Timeline | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!visible) return;
    if (prefersReducedMotion()) {
      markElmourakhIntroPlayed();
      onCompleteRef.current();
      return;
    }
    const overlay = overlayRef.current;
    const lockup = lockupRef.current;
    if (!overlay || !lockup) return;

    let cancelled = false;
    const embers = createEmberParticleSystem(canvasRef.current, 14);
    let ctx: gsap.Context | null = null;

    const launch = () => {
      if (cancelled) return;
      embers.start();

      ctx = gsap.context(() => {
        gsap.set(overlay, {
          opacity: 1,
          clipPath: 'inset(0% 0% 0% 0%)',
        });
        if (logoWrapRef.current) gsap.set(logoWrapRef.current, { y: 0, scale: 1, opacity: 1 });
        if (bloomRef.current) gsap.set(bloomRef.current, { opacity: 0, scale: 0.75 });
        if (calibrationRef.current) gsap.set(calibrationRef.current, { opacity: 0, y: 10 });
        if (progressBarRef.current) gsap.set(progressBarRef.current, { scaleX: 0 });
        if (eraYearRef.current) eraYearRef.current.textContent = '1798';
        if (eraCaptionRef.current) eraCaptionRef.current.textContent = 'الحملة الفرنسية';
        if (pctRef.current) pctRef.current.textContent = '0%';

        const tl = gsap.timeline({
          onComplete: () => {
            embers.stop();
            markElmourakhIntroPlayed();
            onCompleteRef.current();
          },
        });

        tl.addLabel('reveal');

        if (bloomRef.current) {
          tl.to(bloomRef.current, { opacity: 1, scale: 1, duration: 0.85, ease: 'power2.out' }, 'reveal');
        }
        if (calibrationRef.current) {
          tl.to(calibrationRef.current, { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }, 'reveal+=0.05');
        }
        if (progressBarRef.current) {
          tl.to(progressBarRef.current, { scaleX: 1, duration: 1.9, ease: 'power2.inOut' }, 'reveal+=0.05');
        }

        const proxy = { val: 0 };
        tl.to(
          proxy,
          {
            val: 100,
            duration: 1.9,
            ease: 'power2.inOut',
            onUpdate: () => {
              const p = Math.round(proxy.val);
              if (pctRef.current) pctRef.current.textContent = `${p}%`;
              for (let i = ERA_MILESTONES.length - 1; i >= 0; i--) {
                if (p >= ERA_MILESTONES[i].at) {
                  if (eraYearRef.current && eraYearRef.current.textContent !== ERA_MILESTONES[i].year) {
                    eraYearRef.current.textContent = ERA_MILESTONES[i].year;
                  }
                  if (
                    eraCaptionRef.current &&
                    eraCaptionRef.current.textContent !== ERA_MILESTONES[i].caption
                  ) {
                    eraCaptionRef.current.textContent = ERA_MILESTONES[i].caption;
                  }
                  break;
                }
              }
            },
          },
          'reveal+=0.05'
        );

        const sigTl = buildSignatureRevealTimeline(lockup);
        tl.add(sigTl, 'reveal+=0.05');

        const exitTargets = [logoWrapRef.current, calibrationRef.current, bloomRef.current].filter(
          Boolean
        );
        tl.to(
          exitTargets,
          { y: -20, scale: 0.96, opacity: 0, duration: 0.36, ease: 'power3.in' },
          'reveal+=2.22'
        );
        tl.to(
          overlay,
          { clipPath: 'inset(0% 0% 100% 0%)', duration: 0.56, ease: 'power4.inOut' },
          'reveal+=2.32'
        );

        masterTlRef.current = tl;
      }, overlayRef);
    };

    if (document.fonts && document.fonts.ready) {
      void document.fonts.ready.then(launch);
    } else {
      launch();
    }

    return () => {
      cancelled = true;
      embers.destroy();
      ctx?.revert();
      masterTlRef.current = null;
    };
  }, [visible]);

  const handleSkip = () => {
    masterTlRef.current?.kill();
    const overlay = overlayRef.current;
    if (!overlay) {
      markElmourakhIntroPlayed();
      onCompleteRef.current();
      return;
    }
    gsap.to(overlay, {
      opacity: 0,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        markElmourakhIntroPlayed();
        onCompleteRef.current();
      },
    });
  };

  if (!visible) return null;

  return (
    <div
      id="elmourakh-intro-overlay"
      ref={overlayRef}
      role="dialog"
      aria-label="شاشة الترحيب السينمائية لمنصة المؤرخ"
    >
      <div className="absolute inset-0 intro-vignette pointer-events-none" />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      />

      {/* Subtle Astrolabe Rings behind Lockup */}
      <svg
        className="absolute w-[min(92vw,680px)] h-[min(92vw,680px)] pointer-events-none opacity-[0.07]"
        viewBox="0 0 500 500"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="250" cy="250" r="232" stroke="#F59E0B" strokeWidth="1" strokeDasharray="3 8" />
        <circle cx="250" cy="250" r="172" stroke="#F59E0B" strokeWidth="0.8" />
        <line
          x1="250"
          y1="12"
          x2="250"
          y2="488"
          stroke="#F59E0B"
          strokeWidth="0.7"
          strokeDasharray="4 8"
        />
        <line
          x1="12"
          y1="250"
          x2="488"
          y2="250"
          stroke="#F59E0B"
          strokeWidth="0.7"
          strokeDasharray="4 8"
        />
      </svg>

      {/* Pulsing Warm Ember Backlight (Zero-cost CSS radial gradient — no GPU blur-3xl pass) */}
      <div
        ref={bloomRef}
        className="absolute w-[340px] sm:w-[560px] h-[200px] sm:h-[280px] rounded-full pointer-events-none opacity-0"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(245,158,11,0.26) 0%, rgba(230,104,26,0.12) 42%, transparent 72%)',
        }}
      />

      {/* Real Crisp Typography Signature Lockup */}
      <div
        ref={logoWrapRef}
        className="relative z-10 flex items-center justify-center will-change-transform"
      >
        <ElmourakhSignatureLogo size="intro" subtitle={subtitle} lockupRef={lockupRef} />
      </div>

      {/* Historical Era Calibration Counter & Fiery Progress Bar */}
      <div
        ref={calibrationRef}
        className="relative z-10 mt-9 sm:mt-11 w-[min(82vw,340px)] flex flex-col items-center gap-2.5 opacity-0"
      >
        <div className="w-full flex items-center justify-between text-[11px] font-mono tracking-[0.18em] uppercase">
          <span dir="ltr" className="flex items-center gap-2 text-[#F7B733] font-bold">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] animate-pulse" />
            <span ref={eraYearRef}>1798</span>
          </span>
          <span ref={eraCaptionRef} className="font-cairo text-xs font-bold tracking-normal text-sub">
            الحملة الفرنسية
          </span>
          <span ref={pctRef} dir="ltr" className="text-dim font-bold">
            0%
          </span>
        </div>
        <div dir="ltr" className="w-full h-[3px] rounded-full bg-[#F59E0B]/15 overflow-hidden">
          <div
            ref={progressBarRef}
            className="w-full h-full rounded-full bg-gradient-to-r from-[#E6681A] via-[#F59E0B] to-[#FFE082] origin-left will-change-transform shadow-[0_0_12px_rgba(245,158,11,0.85)]"
          />
        </div>
      </div>

      <button
        type="button"
        onClick={handleSkip}
        className="absolute bottom-7 left-1/2 -translate-x-1/2 z-20 text-xs font-bold text-dim hover:text-[#F7B733] transition-colors px-4 py-1.5 rounded-full border border-transparent hover:border-[#F59E0B]/30 cursor-pointer"
      >
        تخطي العرض
      </button>
    </div>
  );
};

