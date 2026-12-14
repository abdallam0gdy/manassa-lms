import React, { useId } from 'react';

interface CompassLogoSVGProps {
  className?: string;
  inkColor?: string;
  goldColor?: string;
}

const CX = 228;
const CY = 170;

const INNER_TICKS = Array.from({ length: 32 }, (_, i) => {
  const rad = (i * 11.25 * Math.PI) / 180;
  return {
    x1: (CX + Math.cos(rad) * 37.5).toFixed(2),
    y1: (CY + Math.sin(rad) * 37.5).toFixed(2),
    x2: (CX + Math.cos(rad) * 45.2).toFixed(2),
    y2: (CY + Math.sin(rad) * 45.2).toFixed(2),
  };
});

const DIAGONAL_ANGLES = [45, 135, 225, 315] as const;
const CARDINAL_ANGLES = [0, 90, 180, 270] as const;

const PILL_CHARS = [
  { ch: 'I', x: 52 },
  { ch: 'N', x: 92 },
  { ch: 'E', x: 158 },
  { ch: 'N', x: 198 },
  { ch: 'G', x: 240 },
  { ch: 'L', x: 282 },
  { ch: 'I', x: 320 },
  { ch: 'S', x: 358 },
  { ch: 'H', x: 400 },
] as const;

/**
 * Multi-layered vector emblem for "THE COMPASS IN ENGLISH" (zero GSAP dependency).
 * Uses sanitized React useId() prefixes so multiple instances coexist without SVG ID collisions.
 */
export const CompassLogoSVG: React.FC<CompassLogoSVGProps> = ({
  className = 'w-full h-auto',
  inkColor = 'var(--logo-ink, #F5F2EB)',
  goldColor = '#C2A673',
}) => {
  const rawId = useId();
  const prefix = `compass-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const hubMaskId = `${prefix}-hub-mask`;
  const clipP = `${prefix}-clip-p`;
  const clipA = `${prefix}-clip-a`;
  const clipS1 = `${prefix}-clip-s1`;
  const clipS2 = `${prefix}-clip-s2`;

  return (
    <svg
      style={{ direction: 'ltr' }}
      className={`compass-brand-svg block select-none overflow-visible ${className}`}
      viewBox="0 0 460 448"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="THE COMPASS IN ENGLISH Logo"
    >
      <defs>
        {/* Genuine transparent center hole mask for the compass hub */}
        <mask id={hubMaskId}>
          <rect x="0" y="0" width="460" height="448" fill="white" />
          <circle cx={CX} cy={CY} r="5.6" fill="black" />
        </mask>

        {/* Individual Clip Masks for "P", "A", "S", "S" rise-up reveal */}
        <clipPath id={clipP}>
          <rect x="20" y="262" width="102" height="122" />
        </clipPath>
        <clipPath id={clipA}>
          <rect x="116" y="262" width="112" height="122" />
        </clipPath>
        <clipPath id={clipS1}>
          <rect x="226" y="262" width="106" height="122" />
        </clipPath>
        <clipPath id={clipS2}>
          <rect x="332" y="262" width="110" height="122" />
        </clipPath>
      </defs>

      {/* ================= ROW 1: "THE" + EXTENDED BAR ================= */}
      <g className="logo-row-the">
        <path
          className="logo-the-letter"
          d="M 36 30 L 74 30 M 55 30 L 55 78"
          stroke={inkColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="logo-the-letter"
          d="M 94 30 L 94 78 M 126 30 L 126 78 M 94 54 L 126 54"
          stroke={inkColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          className="logo-the-letter"
          d="M 178 30 L 148 30 L 148 78 L 180 78 M 148 54 L 174 54"
          stroke={inkColor}
          strokeWidth="12"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <rect
          className="logo-the-bar"
          x="196"
          y="48"
          width="232"
          height="12"
          rx="6"
          fill={inkColor}
        />
      </g>

      {/* ================= ROW 2: "C" + [COMPASS O] + "M" ================= */}
      <g className="logo-row-com">
        <g className="logo-letter-c">
          <path
            d="M 132.1 136.7 A 49 58 0 1 0 132.1 203.3"
            stroke={inkColor}
            strokeWidth="26"
            strokeLinecap="round"
            fill="none"
          />
        </g>

        <g className="logo-letter-m">
          <path
            d="M 325 228 L 325 112 L 331 112 L 370 218 L 409 112 L 415 112 L 415 228"
            stroke={inkColor}
            strokeWidth="26"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        </g>

        {/* ORNATE 8-POINT NAUTICAL COMPASS ("O") */}
        <g className="logo-compass-o">
          <g className="logo-compass-ring">
            <circle
              className="logo-ring-draw"
              cx={CX}
              cy={CY}
              r="60"
              stroke={goldColor}
              strokeWidth="8.5"
              fill="none"
            />
            <circle
              className="logo-ring-draw"
              cx={CX}
              cy={CY}
              r="45.5"
              stroke={goldColor}
              strokeWidth="3"
              fill="none"
            />
            <circle
              className="logo-ring-draw"
              cx={CX}
              cy={CY}
              r="37.5"
              stroke={goldColor}
              strokeWidth="2"
              fill="none"
            />
            <g className="logo-compass-ornaments">
              {INNER_TICKS.map((t, idx) => (
                <line
                  key={idx}
                  x1={t.x1}
                  y1={t.y1}
                  x2={t.x2}
                  y2={t.y2}
                  stroke={goldColor}
                  strokeWidth="2.3"
                  strokeLinecap="round"
                />
              ))}
              {DIAGONAL_ANGLES.map((deg) => (
                <g key={`pin-${deg}`} transform={`rotate(${deg} ${CX} ${CY})`}>
                  <path
                    d={`M ${CX - 2.3} ${CY - 58} L ${CX - 1.1} ${CY - 76} Q ${CX} ${CY - 78.5} ${CX + 1.1} ${CY - 76} L ${CX + 2.3} ${CY - 58} Z`}
                    fill={goldColor}
                  />
                </g>
              ))}
            </g>
          </g>

          {/* Inner 8-Point Compass Star Needle + Central Hollow Hub */}
          <g className="logo-compass-needle" mask={`url(#${hubMaskId})`}>
            {DIAGONAL_ANGLES.map((deg) => (
              <g key={`inter-${deg}`} transform={`rotate(${deg} ${CX} ${CY})`}>
                <path
                  fillRule="evenodd"
                  fill={goldColor}
                  d={`M ${CX} ${CY - 49} L ${CX + 10.5} ${CY - 10.5} L ${CX} ${CY} L ${CX - 10.5} ${CY - 10.5} Z M ${CX} ${CY - 34} L ${CX + 4.4} ${CY - 13} L ${CX - 4.4} ${CY - 13} Z`}
                />
              </g>
            ))}
            {CARDINAL_ANGLES.map((deg) => (
              <g key={`card-${deg}`} transform={`rotate(${deg} ${CX} ${CY})`}>
                <path
                  fillRule="evenodd"
                  fill={goldColor}
                  d={`M ${CX} ${CY - 79} L ${CX + 10.5} ${CY - 13} L ${CX} ${CY} L ${CX - 10.5} ${CY - 13} Z M ${CX} ${CY - 48} L ${CX + 4.2} ${CY - 16} L ${CX - 4.2} ${CY - 16} Z`}
                />
              </g>
            ))}
            <circle cx={CX} cy={CY} r="11.5" fill={goldColor} />
          </g>
        </g>
      </g>

      {/* ================= ROW 3: GOLD "PASS" (CLIP-MASKED) ================= */}
      <g className="logo-row-pass">
        <g clipPath={`url(#${clipP})`}>
          <g className="logo-pass-letter">
            <path
              d="M 42.5 366.5 L 42.5 279.5 L 77 279.5 C 105 279.5, 105 329, 77 329 L 42.5 329"
              stroke={goldColor}
              strokeWidth="25"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        </g>

        <g clipPath={`url(#${clipA})`}>
          <g className="logo-pass-letter">
            <path
              d="M 136 366.5 L 171 279.5 L 206 366.5 M 149 339 L 193 339"
              stroke={goldColor}
              strokeWidth="25"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        </g>

        <g clipPath={`url(#${clipS1})`}>
          <g className="logo-pass-letter">
            <path
              d="M 306 295 C 303 282, 292 279.5, 279 279.5 C 261 279.5, 251 288, 251 301 C 251 315, 264 319.5, 282 323.5 C 300 327.5, 311 334.5, 311 347 C 311 360, 298 366.5, 280 366.5 C 265 366.5, 254 361, 250 350"
              stroke={goldColor}
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
          </g>
        </g>

        <g clipPath={`url(#${clipS2})`}>
          <g className="logo-pass-letter">
            <path
              d="M 410 295 C 407 282, 396 279.5, 383 279.5 C 365 279.5, 355 288, 355 301 C 355 315, 368 319.5, 386 323.5 C 404 327.5, 415 334.5, 415 347 C 415 360, 402 366.5, 384 366.5 C 369 366.5, 358 361, 354 350"
              stroke={goldColor}
              strokeWidth="25"
              strokeLinecap="round"
              fill="none"
            />
          </g>
        </g>
      </g>

      {/* ================= ROW 4: GOLD PILL "IN ENGLISH" ================= */}
      <g className="logo-row-pill">
        <rect
          className="logo-pill-bg"
          x="30"
          y="396"
          width="398"
          height="36"
          rx="10"
          fill={goldColor}
        />
        <g className="logo-pill-chars">
          {PILL_CHARS.map((item, idx) => (
            <text
              key={idx}
              className="logo-pill-char"
              data-base-x={item.x}
              x={item.x}
              y="420.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontFamily="Cairo, system-ui, sans-serif"
              fontWeight="700"
              fontSize="18.5"
            >
              {item.ch}
            </text>
          ))}
        </g>
      </g>
    </svg>
  );
};
