import React, { useId } from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingScreenProps {
  message?: string;
  fullScreen?: boolean;
  themeSkin?: string;
}

const LOADER_INNER_TICKS = Array.from({ length: 32 }, (_, i) => {
  const rad = (i * 11.25 * Math.PI) / 180;
  return {
    x1: (Math.cos(rad) * 37.5).toFixed(2),
    y1: (Math.sin(rad) * 37.5).toFixed(2),
    x2: (Math.cos(rad) * 45.2).toFixed(2),
    y2: (Math.sin(rad) * 45.2).toFixed(2),
  };
});

const DIAGONAL_ANGLES = [45, 135, 225, 315] as const;
const CARDINAL_ANGLES = [0, 90, 180, 270] as const;

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  message = 'جاري التحميل...',
  fullScreen = true,
  themeSkin,
}) => {
  const rawId = useId();
  const maskId = `loader-hub-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const activeSkin =
    themeSkin ||
    (typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-theme-skin') || ''
      : '');
  const isShazly = activeSkin === 'shazly';
  const isElmourakh = activeSkin === 'elmourakh';

  // On the main landing page `/` before the GSAP intro overlay plays, render a seamless
  // quiet backdrop matching the theme intro so two animations never play back-to-back.
  const isAwaitingShazlyIntro =
    isShazly &&
    fullScreen &&
    typeof window !== 'undefined' &&
    window.location.pathname === '/' &&
    !(window as Window & { __shazlyIntroPlayed?: boolean }).__shazlyIntroPlayed;

  const isAwaitingElmourakhIntro =
    isElmourakh &&
    fullScreen &&
    typeof window !== 'undefined' &&
    window.location.pathname === '/' &&
    !(window as Window & { __elmourakhIntroPlayed?: boolean }).__elmourakhIntroPlayed;

  if (isAwaitingShazlyIntro) {
    return (
      <div
        className="relative overflow-hidden min-h-screen flex items-center justify-center bg-[#FAF8F4] dark:bg-[#0B0B0D]"
        aria-label="جاري تحميل المنصة"
      >
        <svg
          className="w-[min(90vw,640px)] h-[min(90vw,640px)] pointer-events-none opacity-[0.08]"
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
      </div>
    );
  }

  if (isAwaitingElmourakhIntro) {
    return (
      <div
        className="relative overflow-hidden min-h-screen flex items-center justify-center bg-[#FAF6F0] dark:bg-[#0C0A09]"
        aria-label="جاري تحميل منصة المؤرخ"
      >
        <svg
          className="w-[min(90vw,640px)] h-[min(90vw,640px)] pointer-events-none opacity-[0.08]"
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
      </div>
    );
  }

  if (isElmourakh) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center gap-6 px-4 select-none ${
          fullScreen ? 'min-h-screen bg-[#FAF6F0] dark:bg-[#0C0A09]' : 'py-16'
        }`}
      >
        <div
          className="pointer-events-none absolute w-80 h-80 rounded-full bg-[#F59E0B]/15 blur-3xl elmourakh-loader-pulse"
          aria-hidden="true"
        />

        <div
          dir="ltr"
          className="relative z-10 flex flex-col items-center"
          role="status"
          aria-label="MOHAMED SAID — Loading"
        >
          <div className="relative w-28 h-28 sm:w-32 sm:h-32 flex items-center justify-center">
            <svg
              className="absolute inset-0 w-full h-full elmourakh-loader-ring"
              viewBox="0 0 120 120"
              fill="none"
            >
              <circle
                cx="60"
                cy="60"
                r="54"
                stroke="#F59E0B"
                strokeOpacity="0.25"
                strokeWidth="1.5"
                strokeDasharray="4 6"
              />
              <circle
                cx="60"
                cy="60"
                r="46"
                stroke="#F7B733"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeDasharray="75 220"
              />
            </svg>

            <div className="relative flex flex-col items-center justify-center">
              <span
                className="text-2xl sm:text-3xl font-bold leading-none text-[#1A1410] dark:text-[#FFF8EE]"
                style={{ fontFamily: "'Aref Ruqaa', serif" }}
              >
                المؤرخ
              </span>
              <span
                className="text-[11px] font-bold tracking-[0.18em] text-[#D97706] dark:text-[#F7B733] mt-1"
                style={{ fontFamily: "'Sedgwick Ave', cursive" }}
              >
                MOHAMED SAID
              </span>
            </div>
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            <span className="inline-block w-2.5 h-3.5 rounded-[2px] -skew-x-[20deg] bg-gradient-to-br from-[#FFE082] via-[#F59E0B] to-[#E6681A]" />
            <span className="inline-block w-2.5 h-3.5 rounded-[2px] -skew-x-[20deg] bg-gradient-to-br from-[#FFE082] via-[#F59E0B] to-[#E6681A]" />
          </div>
        </div>

        <div className="relative z-10 text-center space-y-1.5">
          <p className="text-xs sm:text-sm font-bold text-[#5C4E42] dark:text-[#B9AA9A] tracking-tight">
            {message === 'جاري تحميل بيانات المنصة...'
              ? 'جاري تجهيز سجل المنصة التعليمية...'
              : message}
          </p>
          <div
            dir="ltr"
            className="inline-flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.22em] text-[#D97706] dark:text-[#F7B733]/85 uppercase"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] animate-pulse" />
            <span>CHRONICLE · LOADING</span>
          </div>
        </div>
      </div>
    );
  }

  if (isShazly) {
    return (
      <div
        className={`relative overflow-hidden flex flex-col items-center justify-center gap-6 px-4 select-none ${
          fullScreen ? 'min-h-screen bg-[#FAF8F4] dark:bg-[#0B0B0D]' : 'py-16'
        }`}
      >
        {/* Subtle Ambient Gold Radial Glow + Faint Meridian Hairlines */}
        <div
          className="pointer-events-none absolute w-80 h-80 rounded-full bg-[#C2A673]/14 blur-3xl"
          aria-hidden="true"
        />

        {/* Exact Ornate 8-Point Carved Nautical Compass Emblem from THE COMPASS IN ENGLISH Logo */}
        <div
          dir="ltr"
          className="relative z-10 flex flex-col items-center"
          role="status"
          aria-label="THE COMPASS IN ENGLISH Loading"
        >
          <div className="relative w-32 h-32 sm:w-36 sm:h-36 flex items-center justify-center">
            {/* Outer Halo Pulse */}
            <div className="absolute inset-2 rounded-full border border-[#C2A673]/20 shazly-loader-halo" />

            <svg
              style={{ direction: 'ltr' }}
              className="w-full h-full overflow-visible drop-shadow-[0_12px_28px_rgba(194,166,115,0.22)]"
              viewBox="0 0 200 200"
              fill="none"
            >
              <defs>
                <mask id={maskId}>
                  <rect x="-100" y="-100" width="200" height="200" fill="white" />
                  <circle cx="0" cy="0" r="5.6" fill="black" />
                </mask>
              </defs>

              {/* Centered at (100, 100) so inner (0, 0) rotations are 100% wobble-free in all browsers */}
              <g transform="translate(100 100)">
                {/* Layer 1: Ornate Nautical Wheel Ring (Triple rings + 32 radial ticks + 4 diagonal pins) */}
                <g className="shazly-loader-wheel">
                  <circle cx="0" cy="0" r="60" stroke="#C2A673" strokeWidth="8.5" />
                  <circle cx="0" cy="0" r="45.5" stroke="#C2A673" strokeWidth="3" />
                  <circle cx="0" cy="0" r="37.5" stroke="#C2A673" strokeWidth="2" />
                  {LOADER_INNER_TICKS.map((t, idx) => (
                    <line
                      key={idx}
                      x1={t.x1}
                      y1={t.y1}
                      x2={t.x2}
                      y2={t.y2}
                      stroke="#C2A673"
                      strokeWidth="2.3"
                      strokeLinecap="round"
                    />
                  ))}
                  {DIAGONAL_ANGLES.map((deg) => (
                    <g key={`pin-${deg}`} transform={`rotate(${deg})`}>
                      <path
                        d="M -2.3 -58 L -1.1 -76 Q 0 -78.5 1.1 -76 L 2.3 -58 Z"
                        fill="#C2A673"
                      />
                    </g>
                  ))}
                </g>

                {/* Layer 2: Carved 8-Point Star Compass Rose + Hollow Center Hub */}
                <g className="shazly-loader-star" mask={`url(#${maskId})`}>
                  {DIAGONAL_ANGLES.map((deg) => (
                    <g key={`inter-${deg}`} transform={`rotate(${deg})`}>
                      <path
                        fillRule="evenodd"
                        fill="#C2A673"
                        d="M 0 -49 L 10.5 -10.5 L 0 0 L -10.5 -10.5 Z M 0 -34 L 4.4 -13 L -4.4 -13 Z"
                      />
                    </g>
                  ))}
                  {CARDINAL_ANGLES.map((deg) => (
                    <g key={`card-${deg}`} transform={`rotate(${deg})`}>
                      <path
                        fillRule="evenodd"
                        fill={deg === 0 ? '#EAD9B4' : '#C2A673'}
                        d="M 0 -79 L 10.5 -13 L 0 0 L -10.5 -13 Z M 0 -48 L 4.2 -16 L -4.2 -16 Z"
                      />
                    </g>
                  ))}
                  <circle cx="0" cy="0" r="11.5" fill="#C2A673" />
                </g>
              </g>
            </svg>
          </div>

          {/* Matching Brand Lockup Echoing the Logo's Typography & Gold Pill */}
          <div className="mt-2 flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-2">
              <span className="text-xs font-black tracking-[0.22em] text-[#121215] dark:text-[#F5F2EB]">
                THE
              </span>
              <span className="w-10 h-1 rounded-full bg-[#121215] dark:bg-[#F5F2EB] opacity-85" />
              <span className="text-xs font-black tracking-[0.18em] text-[#C2A673]">
                COMPASS
              </span>
            </div>
            <span className="px-3.5 py-0.5 rounded-md bg-[#C2A673] text-white text-[10px] font-extrabold tracking-[0.28em]">
              IN ENGLISH
            </span>
          </div>
        </div>

        {/* Telemetry & Arabic Loading Message */}
        <div className="relative z-10 text-center space-y-1.5">
          <p className="text-xs sm:text-sm font-bold text-[#524F48] dark:text-[#A6A196] tracking-tight">
            {message === 'جاري تحميل بيانات المنصة...'
              ? 'جاري ضبط البوصلة وتجهيز المنصة...'
              : message}
          </p>
          <div
            dir="ltr"
            className="inline-flex items-center gap-2 font-mono text-[10px] font-bold tracking-[0.24em] text-[#C2A673]/80 uppercase"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#C2A673] animate-pulse" />
            <span>000° N · CALIBRATING</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 ${
        fullScreen ? 'min-h-screen bg-[#fafafa] dark:bg-[#09090b] bg-brand-glow' : 'py-16'
      }`}
    >
      <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200/80 dark:border-white/[0.08] shadow-lg shadow-brand-primary/10">
        <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
      </div>
      <p className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 tracking-tight">
        {message}
      </p>
    </div>
  );
};
