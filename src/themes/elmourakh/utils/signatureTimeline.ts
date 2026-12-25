import gsap from 'gsap';

/**
 * Builds the 5-step After Effects-style calligraphy & handwritten signature reveal
 * timeline for any mounted `<ElmourakhSignatureLogo />` element.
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

  if (arMohamed) {
    gsap.set(arMohamed, {
      clipPath: 'inset(-15% -15% -15% 110%)',
      x: 16,
      scale: 1.06,
      opacity: 0.4,
    });
  }
  if (arSaid) {
    gsap.set(arSaid, {
      clipPath: 'inset(-15% -15% -15% 110%)',
      x: 18,
      scale: 1.06,
      opacity: 0.4,
    });
  }
  if (brushDots.length > 0) {
    gsap.set(brushDots, {
      scale: 0,
      x: 16,
      y: -10,
      opacity: 0,
    });
  }
  if (enChars.length > 0) {
    gsap.set(enChars, {
      opacity: 0,
      y: 12,
      scale: 1.18,
      rotation: -8,
      clipPath: 'inset(0% 100% 0% 0%)',
      filter: 'blur(3px)',
    });
  }
  if (spark) {
    gsap.set(spark, { opacity: 0, scale: 0.4 });
  }
  if (subtitle) {
    gsap.set(subtitle, { yPercent: 115, opacity: 0 });
  }
  if (sheenBeam) {
    gsap.set(sheenBeam, { xPercent: 0, opacity: 0 });
  }

  const tl = gsap.timeline();

  // Step 1: Arabic "محمد" sweeps smoothly right-to-left
  if (arMohamed) {
    tl.to(
      arMohamed,
      {
        clipPath: 'inset(-15% -15% -15% -15%)',
        x: 0,
        scale: 1,
        opacity: 1,
        duration: 0.72,
        ease: 'power3.inOut',
      },
      0.08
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
        duration: 0.74,
        ease: 'power3.inOut',
      },
      0.42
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
        duration: 0.38,
        stagger: 0.065,
        ease: 'back.out(2.3)',
      },
      0.95
    );
  }

  // Step 3: Handwritten English "MOHAMED SAID" writes letter-by-letter left-to-right
  // with the glowing ember spark tracking each live letter position!
  let cursorTime = 0.82;
  enChars.forEach((charEl, idx) => {
    const isGold = charEl.dataset.gold === '1';
    if (idx === 7) cursorTime += 0.09;

    tl.to(
      charEl,
      {
        opacity: 1,
        y: 0,
        scale: 1,
        rotation: 0,
        clipPath: 'inset(0% 0% 0% 0%)',
        filter: 'blur(0px)',
        duration: 0.14,
        ease: 'power2.out',
        onStart: () => {
          if (!stage || !spark) return;
          const stageRect = stage.getBoundingClientRect();
          const chRect = charEl.getBoundingClientRect();
          if (stageRect.width > 0) {
            const targetX = chRect.left - stageRect.left + chRect.width * 0.78;
            const targetY = chRect.top - stageRect.top + chRect.height * 0.48;
            gsap.to(spark, {
              x: targetX,
              y: targetY,
              opacity: 1,
              scale: isGold ? 1.35 : 0.95,
              duration: idx === 0 ? 0.01 : 0.085,
              ease: 'power2.out',
              overwrite: 'auto',
            });
          }
        },
      },
      cursorTime
    );

    cursorTime += 0.082;
  });

  if (spark) {
    tl.to(
      spark,
      {
        scale: 2.2,
        opacity: 0,
        duration: 0.34,
        ease: 'power2.out',
      },
      cursorTime + 0.04
    );
  }

  // Step 4: Arabic subtitle rises smoothly out of clip mask
  if (subtitle) {
    tl.to(
      subtitle,
      {
        yPercent: 0,
        opacity: 1,
        duration: 0.48,
        ease: 'power3.out',
      },
      1.88
    );
  }

  // Step 5: Diagonal golden light-sheen sweep
  if (sheenBeam) {
    tl.fromTo(
      sheenBeam,
      { xPercent: 0, opacity: 0.95 },
      {
        xPercent: 560,
        opacity: 0.95,
        duration: 0.65,
        ease: 'power2.inOut',
        onComplete: () => {
          gsap.set(sheenBeam, { opacity: 0 });
        },
      },
      1.98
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
  hue: string;
}

/**
 * Lightweight GPU-friendly rising ember particle canvas (<= 24 particles, auto-pausable).
 */
export function createEmberParticleSystem(
  canvas: HTMLCanvasElement | null,
  maxParticles = 24
): EmberCanvasController {
  if (!canvas) {
    return { start: () => {}, stop: () => {}, destroy: () => {} };
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { start: () => {}, stop: () => {}, destroy: () => {} };
  }

  let rafId: number | null = null;
  let running = false;
  let particles: EmberParticle[] = [];
  let w = 0;
  let h = 0;
  let lastTime = 0;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = rect.width || window.innerWidth;
    h = rect.height || window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const spawnParticle = (randomY = false): EmberParticle => ({
    x: Math.random() * w,
    y: randomY ? Math.random() * h : h + 10 + Math.random() * 40,
    vx: (Math.random() - 0.5) * 0.52,
    vy: -(0.48 + Math.random() * 1.05),
    size: 1.1 + Math.random() * 2.1,
    alpha: 0.24 + Math.random() * 0.62,
    wobble: Math.random() * Math.PI * 2,
    wobbleSpeed: 0.015 + Math.random() * 0.025,
    hue: Math.random() > 0.45 ? '#F7B733' : '#E6681A',
  });

  const tick = (ts: number) => {
    if (!running) return;
    rafId = requestAnimationFrame(tick);
    if (ts - lastTime < 16) return;
    lastTime = ts;

    ctx.clearRect(0, 0, w, h);
    const isDark = document.documentElement.classList.contains('dark');
    const modeFactor = isDark ? 1 : 0.36;

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.wobble += p.wobbleSpeed;
      p.x += p.vx + Math.sin(p.wobble) * 0.3;
      p.y += p.vy;

      const edgeFade = Math.min(1, p.y / (h * 0.25));
      const finalAlpha = Math.max(0, p.alpha * edgeFade * modeFactor);

      ctx.save();
      ctx.globalAlpha = finalAlpha;
      ctx.fillStyle = isDark ? p.hue : '#C2510C';
      ctx.shadowColor = isDark ? '#F59E0B' : 'transparent';
      ctx.shadowBlur = isDark ? 8 : 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (p.y < -15 || p.x < -20 || p.x > w + 20) {
        particles[i] = spawnParticle(false);
      }
    }
  };

  const handleResize = () => {
    if (running) resize();
  };
  window.addEventListener('resize', handleResize);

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
      resize();
      particles = Array.from({ length: maxParticles }, () => spawnParticle(true));
      rafId = requestAnimationFrame(tick);
    },
    stop,
    destroy: () => {
      stop();
      window.removeEventListener('resize', handleResize);
    },
  };
}

