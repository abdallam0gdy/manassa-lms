import React, { useId } from 'react';

export type SignatureSizePreset = 'intro' | 'hero' | 'nav' | 'sidebar' | 'footer';

interface ElmourakhSignatureLogoProps {
  size?: SignatureSizePreset;
  subtitle?: string;
  forceLightInk?: boolean;
  className?: string;
  lockupRef?: React.Ref<HTMLDivElement>;
}

const EN_FIRST_CHARS = 'MOHAMED'.split('');
const EN_SECOND_CHARS = 'SAID'.split('');

/**
 * Multi-layered real-font typographic signature lockup for Mr. Mohamed Saeed ("المؤرخ"):
 *  - Layer A (Back): Bold Arabic Ruqaa calligraphy ("محمد" + Fire Amber "سعيد")
 *  - Layer B (Front): Handwritten brush script ("MOHAMED SAID") split per letter for GSAP choreography
 *  - Layer C (Bottom): Two slanted golden brush accents + Arabic title subtitle
 */
export const ElmourakhSignatureLogo: React.FC<ElmourakhSignatureLogoProps> = ({
  size = 'hero',
  subtitle = 'أستاذ الدراسات الاجتماعية والتاريخ',
  forceLightInk = false,
  className = '',
  lockupRef,
}) => {
  return (
    <div
      ref={lockupRef}
      className={`sig-lockup sig-size-${size} ${forceLightInk ? 'sig-force-light' : ''} ${className}`}
      aria-label={`MOHAMED SAID — محمد سعيد ${subtitle}`}
    >
      <div className="sig-stage">
        {/* Layer A (Back): Bold Arabic Ruqaa Calligraphy */}
        <div className="sig-ar-layer">
          <span className="sig-ar-mohamed">محمد</span>
          <span className="sig-ar-said">سعيد</span>
        </div>

        {/* Layer B (Front): Handwritten English Brush Script (Letter-by-Letter) */}
        <div className="sig-en-layer" dir="ltr">
          <span className="sig-en-mohamed">
            {EN_FIRST_CHARS.map((ch, idx) => (
              <span key={`m-${idx}`} className="sig-en-char" data-gold="0">
                {ch}
              </span>
            ))}
          </span>
          <span className="sig-en-said">
            {EN_SECOND_CHARS.map((ch, idx) => (
              <span key={`s-${idx}`} className="sig-en-char" data-gold="1">
                {ch}
              </span>
            ))}
          </span>
        </div>

        {/* Live Glowing Pen-Tip Ember Spark (Animated by GSAP) */}
        <div className="sig-spark" aria-hidden="true" />

        {/* Diagonal Golden Light-Sheen Sweep (Animated by GSAP) */}
        <div className="sig-sheen-wrap" aria-hidden="true">
          <div className="sig-sheen-beam" />
        </div>
      </div>

      {/* Layer C (Bottom): Slanted Golden Brush Accents + Arabic Subtitle */}
      <div className="sig-bottom-row">
        <div className="sig-brush-dots" aria-hidden="true">
          <span className="sig-brush-dot" />
          <span className="sig-brush-dot" />
        </div>
        <div className="sig-subtitle-mask">
          <span className="sig-subtitle-text">{subtitle}</span>
        </div>
      </div>
    </div>
  );
};

/**
 * Compact square MS Ember Monogram Emblem for collapsed sidebars, mobile headers & print cards.
 * Uses React useId() so multiple instances (e.g. 18 printed access cards per page) never collide.
 */
export const ElmourakhMonogramBadge: React.FC<{
  className?: string;
  variant?: 'color' | 'bw';
}> = ({ className = 'w-10 h-10', variant = 'color' }) => {
  const rawId = useId();
  const idPrefix = `em-badge-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const bgId = `${idPrefix}-bg`;
  const emberId = `${idPrefix}-ember`;
  const isBw = variant === 'bw';

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      className={className}
      aria-label="المؤرخ — أ. محمد سعيد"
    >
      {!isBw && (
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1A1410" />
            <stop offset="100%" stopColor="#0C0A09" />
          </linearGradient>
          <linearGradient
            id={emberId}
            x1="10"
            y1="10"
            x2="54"
            y2="54"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#FFE28A" />
            <stop offset="48%" stopColor="#F59E0B" />
            <stop offset="100%" stopColor="#E6681A" />
          </linearGradient>
        </defs>
      )}
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="16"
        fill={isBw ? '#FFFFFF' : `url(#${bgId})`}
        stroke={isBw ? '#000000' : `url(#${emberId})`}
        strokeWidth="2.6"
      />
      <circle
        cx="32"
        cy="32"
        r="23"
        stroke={isBw ? '#000000' : '#F59E0B'}
        strokeOpacity={isBw ? '0.28' : '0.24'}
        strokeWidth="1"
        strokeDasharray="3 4"
      />
      <path
        d="M13 43V21L22.5 34L32 21V43"
        stroke={isBw ? '#000000' : '#FFF8EE'}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M50 24.5C48.2 22 44.5 21 41.2 21.8C37.6 22.6 36.2 25.4 37.6 28.1C39 30.8 45.8 31.3 48.2 33.8C50.6 36.3 49.4 40.8 45.4 42.3C41.8 43.6 37.8 42.6 35.8 40"
        stroke={isBw ? '#000000' : `url(#${emberId})`}
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="23"
        y="48"
        width="7"
        height="4.5"
        rx="1.2"
        transform="skewX(-18) translate(16 0)"
        fill={isBw ? '#000000' : `url(#${emberId})`}
      />
      <rect
        x="32.5"
        y="48"
        width="7"
        height="4.5"
        rx="1.2"
        transform="skewX(-18) translate(16 0)"
        fill={isBw ? '#000000' : `url(#${emberId})`}
      />
    </svg>
  );
};

