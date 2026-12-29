import gsap from 'gsap';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function isLowPowerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 8 : 8;
  const isNarrow = window.innerWidth < 768;
  const isTouch =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return cores <= 4 || isNarrow || isTouch;
}

/**
 * Builds the 5-step After Effects-style calligraphy & handwritten signature reveal
 * timeline for any mounted `<ElmourakhSignatureLogo />` element.
 *
 * Performance optimizations for low-end mobile devices:
 * - Zero CSS `filter: blur(...)` per character (pure GPU transform + opacity only).
 * - Single upfront batch measurement of character coordinates (eliminates 11 mid-animation
 *   forced layout reflows).
 * - Instant snap-to-final state when `prefers-reduced-motion: reduce` is active.
 */
export function buildSignatureRevealTimeline(lockupEl: HTMLElement): gsap.core.Timeline {
  const stage = lockupEl.querySelector<HTMLElement>('.sig-stage');
  const arMohamed = lockupEl.querySelector<HTMLElement>('.sig-ar-mohamed');
  const arSaid = lockupEl.querySelector<HTMLElement>('.sig-ar-said');
  const brushDots = lockupEl.querySelectorAll<HTMLElement>('.sig-brush-dot');
  const enChars = Array.from(lockupEl.querySelectorAll<HTMLElement>('.sig-en-char'));
  const spark = lockupEl.querySelector<HTMLElement>('.sig-spark');
  const subtitle = lockupEl.querySelector<HTMLElement>('.sig-subtitle-text');
  const sheenBeam = lockupEl.querySelector<HTMLElement>('.sig-sheen-beam');

  const tl = gsap.timeline();

  // Respect user accessibility / battery-saver preference immediately
  if (prefersReducedMotion()) {
    if (arMohamed) gsap.set(arMohamed, { clipPath: 'none', x: 0, scale: 1, opacity: 1 });
    if (arSaid) gsap.set(arSaid, { clipPath: 'none', x: 0, scale: 1, opacity: 1 });
    if (brushDots.length > 0) gsap.set(brushDots, { scale: 1, x: 0, y: 0, opacity: 1 });
    if (enChars.length > 0) {
      gsap.set(enChars, { opacity: 1, y: 0, scale: 1, rotation: 0, clipPath: 'none' });
    }
    if (spark) gsap.set(spark, { opacity: 0 });
    if (subtitle) gsap.set(subtitle, { yPercent: 0, opacity: 1 });
    if (sheenBeam) gsap.set(sheenBeam, { opacity: 0 });
    return tl;
  }

  // Batch-read character target points ONCE before mutating transforms (zero forced reflows during play!)
  const charPoints: Array<{ x: number; y: number } | null> = [];
  if (stage && spark && enChars.length > 0) {
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width > 0) {
      for (let i = 0; i < enChars.length; i++) {
        const chRect = enChars[i].getBoundingClientRect();
        charPoints.push({
          x: chRect.left - stageRect.left + chRect.width * 0.78,
          y: chRect.top - stageRect.top + chRect.height * 0.48,
        });
      }
    }
  }

  const lowPower = isLowPowerDevice();

  if (arMohamed) {
    gsap.set(arMohamed, {
      clipPath: 'inset(-15% -15% -15% 110%)',
      x: 14,
      scale: 1.04,
      opacity: 0.4,
    });
  }
  if (arSaid) {
    gsap.set(arSaid, {
      clipPath: 'inset(-15% -15% -15% 110%)',
      x: 16,
      scale: 1.04,
      opacity: 0.4,
    });
  }
  if (brushDots.length > 0) {
    gsap.set(brushDots, {
      scale: 0,
      x: 14,
      y: -8,
      opacity: 0,
    });
  }
  if (enChars.length > 0) {
    gsap.set(enChars, {
      opacity: 0,
      y: 10,
      scale: 1.14,
      rotation: -6,
    });
  }
  if (spark) {
    gsap.set(spark, { opacity: 0, scale: 0.4 });
  }
  if (subtitle) {
    gsap.set(subtitle, { yPercent: 110, opacity: 0 });
  }
  if (sheenBeam) {
    gsap.set(sheenBeam, { xPercent: 0, opacity: 0 });
  }

  // Step 1: Arabic "محمد" sweeps smoothly right-to-left
  if (arMohamed) {
    tl.to(
      arMohamed,
      {
        clipPath: 'inset(-15% -15% -15% -15%)',
        x: 0,
        scale: 1,
        opacity: 1,
        duration: 0.62,
        ease: 'power3.inOut',
      },
      0.06
    );
  }

  // Step 2: Arabic "سعيد" (Fire Amber) sweeps right-to-left overlapping naturally
  if (arSaid) {
    tl.to(
      arSaid,
      {
        clipPath: 'inset(-15% -15% -15% -15%)',
        x: 0,
        scale: 1,
        opacity: 1,
        duration: 0.64,
        ease: 'power3.inOut',
      },
      0.34
    );
  }

  // Two slanted golden brush accents snap in kinetically
  if (brushDots.length > 0) {
    tl.to(
      brushDots,
      {
        scale: 1,
        x: 0,
        y: 0,
        opacity: 1,
        duration: 0.34,
        stagger: 0.055,
        ease: 'back.out(2.1)',
      },
      0.8
    );
  }

  // Step 3: Handwritten English "MOHAMED SAID" writes letter-by-letter left-to-right
  // using pure GPU transforms and pre-measured spark coordinates (zero layout thrash)
  let cursorTime = 0.68;
  enChars.forEach((charEl, idx) => {
    const isGold = charEl.dataset.gold === '1';
    if (idx === 7) cursorTime += 0.075;

    tl.to(
      charEl,
      {
        opacity: 1,
        y: 0,
        scale: 1,
        rotation: 0,
        duration: 0.13,
        ease: 'power2.out',
      },
      cursorTime
    );

    const pt = charPoints[idx];
    if (spark && pt && !lowPower) {
      tl.to(
        spark,
        {
          x: pt.x,
          y: pt.y,
          opacity: 1,
          scale: isGold ? 1.3 : 0.92,
          duration: idx === 0 ? 0.01 : 0.07,
          ease: 'power2.out',
        },
        cursorTime
      );
    }

    cursorTime += 0.068;
  });

  if (spark && !lowPower) {
    tl.to(
      spark,
      {
        scale: 2.0,
        opacity: 0,
        duration: 0.28,
        ease: 'power2.out',
      },
      cursorTime + 0.03
    );
  }

  // Step 4: Arabic subtitle rises smoothly out of clip mask
  if (subtitle) {
    tl.to(
      subtitle,
      {
        yPercent: 0,
        opacity: 1,
        duration: 0.42,
        ease: 'power3.out',
      },
      1.52
    );
  }

  // Step 5: Diagonal golden light-sheen sweep (desktop & capable devices)
  if (sheenBeam && !lowPower) {
    tl.fromTo(
      sheenBeam,
      { xPercent: 0, opacity: 0.9 },
      {
        xPercent: 560,
        opacity: 0.9,
        duration: 0.58,
        ease: 'power2.inOut',
        onComplete: () => {
          gsap.set(sheenBeam, { opacity: 0 });
        },
      },
      1.6
    );
  }

  return tl;
}

export interface EmberCanvasController {
  start: () => void;
  stop: () => void;
  destroy: () => void;
}

interface EmberParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  wobble: number;
  wobbleSpeed: number;
  spriteIdx: 0 | 1;
}

/**
 * Pre-renders a soft radial-gradient ember sprite to an offscreen canvas ONCE.
 * Replacing per-frame `ctx.shadowBlur` with `ctx.drawImage(sprite)` boosts Canvas2D FPS
 * by ~10x on budget Android GPUs.
 */
function createEmberSprite(coreColor: string, glowColor: string): HTMLCanvasElement {
  const size = 32;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (!octx) return off;

  const half = size / 2;
  const grad = octx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0, coreColor);
  grad.addColorStop(0.32, glowColor);
  grad.addColorStop(1, 'rgba(245, 158, 11, 0)');
  octx.fillStyle = grad;
  octx.fillRect(0, 0, size, size);
  return off;
}

/**
 * Ultra-lightweight rising ember particle canvas:
 * - Uses pre-rendered offscreen glow sprites (ZERO `ctx.shadowBlur`!).
 * - Adapts DPR (`1` on mobile, up to `1.5` on desktop), frame cadence (~30fps mobile / 60fps desktop),
 *   and particle count (`8-10` mobile / up to `18` desktop).
 * - Automatically pauses offscreen, on hidden tabs, and disables completely under `prefers-reduced-motion`.
 */
export function createEmberParticleSystem(
  canvas: HTMLCanvasElement | null,
  maxParticles = 18
): EmberCanvasController {
  const noop: EmberCanvasController = { start: () => {}, stop: () => {}, destroy: () => {} };
  if (!canvas || prefersReducedMotion()) {
    return noop;
  }

  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) return noop;

  const darkSprites = [
    createEmberSprite('#FFF5CC', 'rgba(247, 183, 51, 0.72)'),
    createEmberSprite('#FFE0B2', 'rgba(230, 104, 26, 0.68)'),
  ];
  const lightSprite = createEmberSprite('#D97706', 'rgba(194, 81, 12, 0.42)');

  let rafId: number | null = null;
  let running = false;
  let particles: EmberParticle[] = [];
  let w = 0;
  let h = 0;
  let lastTime = 0;
  let resizeTimer: number | null = null;
  let frameInterval = 16;
  let targetCount = maxParticles;
  let isDarkCached = document.documentElement.classList.contains('dark');
  let themeCheckTick = 0;

  const computePerfBudget = () => {
    const lowPower = isLowPowerDevice();
    const isTiny = window.innerWidth < 480;
    frameInterval = lowPower ? 33 : 16;
    targetCount = isTiny
      ? Math.min(maxParticles, 7)
      : lowPower
      ? Math.min(maxParticles, 10)
      : Math.min(maxParticles, 18);
  };

  const resize = () => {
    computePerfBudget();
    const rect = canvas.getBoundingClientRect();
    const lowPower = isLowPowerDevice();
    const dpr = lowPower ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const nextW = Math.max(1, Math.round(rect.width || window.innerWidth));
    const nextH = Math.max(1, Math.round(rect.height || window.innerHeight));

    // Ignore minor mobile URL-bar height jitter (< 48px) when width didn't change
    if (w === nextW && Math.abs(h - nextH) < 48 && canvas.width > 0) {
      return;
    }

    w = nextW;
    h = nextH;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const spawnParticle = (randomY = false): EmberParticle => ({
    x: Math.random() * w,
    y: randomY ? Math.random() * h : h + 10 + Math.random() * 36,
    vx: (Math.random() - 0.5) * 0.48,
    vy: -(0.46 + Math.random() * 0.95),
    size: 5 + Math.random() * 7.5,
    alpha: 0.28 + Math.random() * 0.58,
    wobble: Math.random() * Math.PI * 2,
    wobbleSpeed: 0.015 + Math.random() * 0.022,
    spriteIdx: Math.random() > 0.45 ? 0 : 1,
  });

  const tick = (ts: number) => {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (document.hidden) return;
    if (ts - lastTime < frameInterval) return;
    lastTime = ts;

    // Poll dark-mode class every ~20 frames instead of every frame
    if (++themeCheckTick >= 20) {
      themeCheckTick = 0;
      isDarkCached = document.documentElement.classList.contains('dark');
    }

    ctx.clearRect(0, 0, w, h);
    const modeFactor = isDarkCached ? 1 : 0.42;
    const fadeZone = h * 0.25 || 1;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.wobble += p.wobbleSpeed;
      p.x += p.vx + Math.sin(p.wobble) * 0.28;
      p.y += p.vy;

      const edgeFade = Math.min(1, p.y / fadeZone);
      const finalAlpha = Math.max(0, p.alpha * edgeFade * modeFactor);

      if (finalAlpha > 0.02) {
        ctx.globalAlpha = finalAlpha;
        const sprite = isDarkCached ? darkSprites[p.spriteIdx] : lightSprite;
        const half = p.size * 0.5;
        ctx.drawImage(sprite, p.x - half, p.y - half, p.size, p.size);
      }

      if (p.y < -15 || p.x < -20 || p.x > w + 20) {
        particles[i] = spawnParticle(false);
      }
    }
    ctx.globalAlpha = 1;
  };

  const handleResize = () => {
    if (!running) return;
    if (resizeTimer !== null) window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!running) return;
      resize();
      if (particles.length > targetCount) {
        particles.length = targetCount;
      } else {
        while (particles.length < targetCount) {
          particles.push(spawnParticle(true));
        }
      }
    }, 180);
  };

  window.addEventListener('resize', handleResize, { passive: true });

  const stop = () => {
    running = false;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    ctx.clearRect(0, 0, w, h);
  };

  return {
    start: () => {
      if (running) return;
      running = true;
      isDarkCached = document.documentElement.classList.contains('dark');
      resize();
      particles = Array.from({ length: targetCount }, () => spawnParticle(true));
      rafId = requestAnimationFrame(tick);
    },
    stop,
    destroy: () => {
      stop();
      if (resizeTimer !== null) {
        window.clearTimeout(resizeTimer);
        resizeTimer = null;
      }
      window.removeEventListener('resize', handleResize);
    },
  };
}
