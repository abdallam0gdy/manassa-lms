import React from 'react';
import type { Tenant } from '@/core/types/database';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import { ElmourakhMonogramBadge } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';

export type PrintCardFinish = 'branded' | 'dark' | 'bw';
export type PrintCardDensity = '12' | '15' | '18';

export interface AccessCodePrintCardProps {
  tenant: Tenant;
  code: string;
  courseTitle: string;
  batchLabel?: string | null;
  serialNumber: number;
  finish: PrintCardFinish;
  density: PrintCardDensity;
  showCutGuides: boolean;
  showSerial: boolean;
  showBatch: boolean;
  showFooterMeta: boolean;
  customNote?: string;
}

function getPlatformDisplayHost(tenant: Tenant): string {
  const custom = tenant.custom_domain?.trim();
  if (custom) {
    return custom.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
  if (typeof window !== 'undefined' && window.location.host) {
    return window.location.host;
  }
  return `${tenant.slug}.pages.dev`;
}

function getCleanBatchText(batchLabel?: string | null): string | null {
  const trimmed = (batchLabel || '').trim();
  if (!trimmed) return null;
  return trimmed;
}

function formatSerial(n: number): string {
  return `#${String(n).padStart(3, '0')}`;
}

/**
 * Tenant-Branded A4 Print Voucher Card.
 * Automatically tailors visual identity, logo mark, watermark, and typography to each teacher:
 *  - `shazly`   : THE COMPASS IN ENGLISH luxury nautical-gold voucher with CompassLogoSVG crest
 *  - `elmourakh`: El-Mourakh heritage scorched-obsidian & fire-amber voucher with MS emblem & cartography rings
 *  - `default`  : Dynamic SaaS voucher adapting to tenant.logo_url + tenant.primary_color / secondary_color
 */
export const AccessCodePrintCard: React.FC<AccessCodePrintCardProps> = ({
  tenant,
  code,
  courseTitle,
  batchLabel,
  serialNumber,
  finish,
  density,
  showCutGuides,
  showSerial,
  showBatch,
  showFooterMeta,
  customNote,
}) => {
  const isCompact = density === '18';
  const isSpacious = density === '12';
  const isBw = finish === 'bw';
  const isDark = finish === 'dark';

  const cleanBatch = showBatch ? getCleanBatchText(batchLabel) : null;
  const hostDisplay = getPlatformDisplayHost(tenant);
  const supportPhone = tenant.hero_config.whatsapp_number?.trim() || '';
  const serialText = formatSerial(serialNumber);
  const densityClass = `print-card-${density}`;
  const cutWrapperClass = showCutGuides
    ? 'p-[2.5px] border border-dashed border-zinc-400 print:border-zinc-500 rounded-[11px]'
    : '';

  // ============================================================================
  // 1. SHAZLY ("THE COMPASS IN ENGLISH") LUXURY NAUTICAL-GOLD VOUCHER
  // ============================================================================
  if (tenant.theme_key === 'shazly') {
    const outerBg = isBw ? '#FFFFFF' : isDark ? '#0C0C0F' : '#FFFDF9';
    const outerBorder = isBw ? '#111111' : isDark ? '#C2A673' : '#C2A673';
    const headerBg = isBw ? '#FFFFFF' : isDark ? '#141419' : '#0E0E12';
    const headerBorder = isBw ? '#111111' : 'rgba(194,166,115,0.45)';
    const headerTitleColor = isBw ? '#000000' : '#F5F2EB';
    const goldAccent = isBw ? '#000000' : '#C2A673';
    const bodyText = isBw ? '#000000' : isDark ? '#F5F2EB' : '#161513';
    const mutedText = isBw ? '#333333' : isDark ? '#A6A196' : '#6A6459';
    const codeBoxBg = isBw ? '#FFFFFF' : isDark ? '#18181F' : '#FBF6EA';
    const codeBoxBorder = isBw ? '#000000' : isDark ? '#C2A673' : '#C2A673';
    const codeColor = isBw ? '#000000' : isDark ? '#F6E7C4' : '#0F0E0D';

    return (
      <div className={`print-card ${densityClass} ${cutWrapperClass}`}>
        <div
          className="relative w-full h-full rounded-[9px] overflow-hidden flex flex-col justify-between"
          style={{
            backgroundColor: outerBg,
            border: `1.5px solid ${outerBorder}`,
            color: bodyText,
          }}
        >
          {/* Subtle Compass Rose Watermark in background */}
          <svg
            className="pointer-events-none absolute -bottom-6 -left-6 w-24 h-24"
            viewBox="0 0 120 120"
            fill="none"
            style={{ opacity: isBw ? 0.06 : isDark ? 0.1 : 0.08 }}
            aria-hidden="true"
          >
            <circle cx="60" cy="60" r="46" stroke={goldAccent} strokeWidth="1.4" strokeDasharray="3 4" />
            <circle cx="60" cy="60" r="30" stroke={goldAccent} strokeWidth="1" />
            <path d="M60 8 L66 54 L112 60 L66 66 L60 112 L54 66 L8 60 L54 54 Z" fill={goldAccent} />
          </svg>

          {/* Architectural Gold Corner Ticks */}
          <span
            className="pointer-events-none absolute bottom-1.5 right-1.5 w-2.5 h-2.5"
            style={{
              borderBottom: `1.5px solid ${goldAccent}`,
              borderRight: `1.5px solid ${goldAccent}`,
              opacity: isBw ? 0.65 : 0.75,
            }}
          />
          <span
            className="pointer-events-none absolute bottom-1.5 left-1.5 w-2.5 h-2.5"
            style={{
              borderBottom: `1.5px solid ${goldAccent}`,
              borderLeft: `1.5px solid ${goldAccent}`,
              opacity: isBw ? 0.65 : 0.75,
            }}
          />

          {/* Top Branded Header Bar */}
          <div
            className={`relative z-10 flex items-center justify-between gap-2 ${
              isCompact ? 'px-2.5 py-1.5' : isSpacious ? 'px-3.5 py-2' : 'px-3 py-1.5'
            }`}
            style={{
              backgroundColor: headerBg,
              borderBottom: `1.5px solid ${headerBorder}`,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {tenant.logo_url ? (
                <img
                  src={tenant.logo_url}
                  alt={tenant.brand_name}
                  className={`${
                    isCompact ? 'w-6 h-6' : isSpacious ? 'w-8 h-8' : 'w-7 h-7'
                  } rounded-md object-cover shrink-0`}
                  style={{ border: `1px solid ${goldAccent}` }}
                />
              ) : (
                <div
                  className={`${
                    isCompact ? 'w-6 h-6' : isSpacious ? 'w-8 h-8' : 'w-7 h-7'
                  } shrink-0 flex items-center justify-center`}
                >
                  <CompassLogoSVG
                    className="w-full h-auto"
                    inkColor={isBw ? '#000000' : '#F5F2EB'}
                    goldColor={isBw ? '#000000' : '#C2A673'}
                  />
                </div>
              )}

              <div className="min-w-0 text-right">
                <p
                  className={`font-black leading-tight truncate ${
                    isCompact ? 'text-[9.5px]' : isSpacious ? 'text-[11.5px]' : 'text-[10.5px]'
                  }`}
                  style={{ color: headerTitleColor }}
                >
                  {tenant.hero_config.teacher_name || 'مستر محمد الشاذلي'}
                </p>
                <p
                  dir="ltr"
                  className="font-mono text-[7px] font-bold tracking-[0.14em] uppercase truncate"
                  style={{ color: goldAccent }}
                >
                  THE COMPASS · IN ENGLISH
                </p>
              </div>
            </div>

            <div className="shrink-0 text-left flex flex-col items-end">
              {showSerial ? (
                <span
                  dir="ltr"
                  className="font-mono text-[8px] font-extrabold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: isBw ? '#FFFFFF' : 'rgba(194,166,115,0.16)',
                    border: `1px solid ${isBw ? '#000000' : 'rgba(194,166,115,0.45)'}`,
                    color: isBw ? '#000000' : '#E5CFA0',
                  }}
                >
                  {serialText}
                </span>
              ) : (
                <span
                  dir="ltr"
                  className="font-mono text-[7px] font-bold tracking-widest"
                  style={{ color: goldAccent }}
                >
                  N 000°
                </span>
              )}
            </div>
          </div>

          {/* Center Voucher Body: Course + Activation Code */}
          <div
            className={`relative z-10 flex-1 flex flex-col justify-center ${
              isCompact ? 'px-2.5 py-1.5 gap-1' : isSpacious ? 'px-3.5 py-2 gap-1.5' : 'px-3 py-2 gap-1.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p
                className={`font-extrabold truncate ${
                  isCompact ? 'text-[9.5px]' : isSpacious ? 'text-xs' : 'text-[10.5px]'
                }`}
                style={{ color: bodyText }}
              >
                {courseTitle || 'كورس اللغة الإنجليزية'}
              </p>
              {cleanBatch && (
                <span
                  className="shrink-0 max-w-[42%] truncate text-[7.5px] font-bold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: isBw ? '#F4F4F5' : isDark ? 'rgba(194,166,115,0.12)' : '#F5EFE1',
                    color: isBw ? '#000000' : isDark ? '#DCC496' : '#7C6233',
                    border: isBw ? '1px solid #999999' : '1px solid rgba(194,166,115,0.32)',
                  }}
                >
                  {cleanBatch}
                </span>
              )}
            </div>

            {/* Activation Code Ticket Box */}
            <div
              className={`rounded-md text-center ${
                isCompact ? 'py-1 px-2' : isSpacious ? 'py-2 px-3' : 'py-1.5 px-2.5'
              }`}
              style={{
                backgroundColor: codeBoxBg,
                border: `1.5px solid ${codeBoxBorder}`,
              }}
            >
              <p
                dir="ltr"
                className={`font-mono font-black tracking-[0.14em] select-all leading-none ${
                  isCompact ? 'text-[12px]' : isSpacious ? 'text-[15.5px]' : 'text-[13.5px]'
                }`}
                style={{ color: codeColor }}
              >
                {code}
              </p>
            </div>

            {customNote && !isCompact && (
              <p
                className="text-[7.5px] font-semibold text-center truncate"
                style={{ color: mutedText }}
              >
                {customNote}
              </p>
            )}
          </div>

          {/* Footer Telemetry Bar */}
          <div
            className={`relative z-10 flex items-center justify-between gap-2 text-[7.5px] font-bold ${
              isCompact ? 'px-2.5 py-1' : 'px-3 py-1.5'
            }`}
            style={{
              borderTop: `1px dashed ${isBw ? '#666666' : 'rgba(194,166,115,0.38)'}`,
              color: mutedText,
            }}
          >
            <span className="truncate">
              {showFooterMeta ? (
                <span dir="ltr" className="font-mono font-bold">
                  {hostDisplay}
                  {supportPhone ? ` • ${supportPhone}` : ''}
                </span>
              ) : (
                'كارت تفعيل شخصي'
              )}
            </span>
            <span className="shrink-0 font-extrabold" style={{ color: bodyText }}>
              صالح لمرة واحدة
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 2. EL-MOURAKH ("المؤرخ — أ. محمد سعيد") SCORCHED OBSIDIAN & FIRE AMBER VOUCHER
  // ============================================================================
  if (tenant.theme_key === 'elmourakh') {
    const outerBg = isBw ? '#FFFFFF' : isDark ? '#100D0B' : '#FFFDF8';
    const outerBorder = isBw ? '#111111' : '#D97706';
    const headerBg = isBw ? '#FFFFFF' : isDark ? '#191310' : '#14100E';
    const headerTitleColor = isBw ? '#000000' : '#FFF8EE';
    const amberAccent = isBw ? '#000000' : isDark ? '#F7B733' : '#D97706';
    const headerAmber = isBw ? '#000000' : '#F7B733';
    const bodyText = isBw ? '#000000' : isDark ? '#FFF8EE' : '#1A1410';
    const mutedText = isBw ? '#333333' : isDark ? '#B9AA9A' : '#6D5D50';
    const codeBoxBg = isBw ? '#FFFFFF' : isDark ? '#1C1612' : '#FEF7EA';
    const codeColor = isBw ? '#000000' : isDark ? '#FFE28A' : '#1A1410';

    return (
      <div className={`print-card ${densityClass} ${cutWrapperClass}`}>
        <div
          className="relative w-full h-full rounded-[9px] overflow-hidden flex flex-col justify-between"
          style={{
            backgroundColor: outerBg,
            border: `1.5px solid ${outerBorder}`,
            color: bodyText,
          }}
        >
          {/* Top Fire-Amber Ribbon Strip */}
          {!isBw && (
            <div
              className="w-full h-[3px] shrink-0"
              style={{
                background: 'linear-gradient(90deg, #E6681A 0%, #F59E0B 50%, #FFE082 100%)',
              }}
            />
          )}

          {/* Subtle Antique Cartography Rings Watermark */}
          <svg
            className="pointer-events-none absolute -bottom-6 -left-6 w-24 h-24"
            viewBox="0 0 120 120"
            fill="none"
            stroke={amberAccent}
            strokeWidth="1.2"
            style={{ opacity: isBw ? 0.08 : isDark ? 0.12 : 0.1 }}
            aria-hidden="true"
          >
            <circle cx="60" cy="60" r="48" strokeDasharray="4 4" />
            <circle cx="60" cy="60" r="32" />
            <ellipse cx="60" cy="60" rx="48" ry="20" />
            <line x1="12" y1="60" x2="108" y2="60" />
            <line x1="60" y1="12" x2="60" y2="108" />
          </svg>

          {/* Heritage Header Bar */}
          <div
            className={`relative z-10 flex items-center justify-between gap-2 ${
              isCompact ? 'px-2.5 py-1.5' : isSpacious ? 'px-3.5 py-2' : 'px-3 py-1.5'
            }`}
            style={{
              backgroundColor: headerBg,
              borderBottom: `1.5px solid ${isBw ? '#111111' : 'rgba(245,158,11,0.45)'}`,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {tenant.logo_url ? (
                <img
                  src={tenant.logo_url}
                  alt={tenant.brand_name}
                  className={`${
                    isCompact ? 'w-6 h-6' : isSpacious ? 'w-8 h-8' : 'w-7 h-7'
                  } rounded-md object-cover shrink-0`}
                  style={{ border: `1px solid ${headerAmber}` }}
                />
              ) : (
                <ElmourakhMonogramBadge
                  variant={isBw ? 'bw' : 'color'}
                  className={`${
                    isCompact ? 'w-6 h-6' : isSpacious ? 'w-8 h-8' : 'w-7 h-7'
                  } shrink-0`}
                />
              )}

              <div className="min-w-0 text-right">
                <div className="flex items-center gap-1.5">
                  <p
                    className={`font-black leading-tight truncate ${
                      isCompact ? 'text-[10px]' : isSpacious ? 'text-xs' : 'text-[11px]'
                    }`}
                    style={{ color: headerTitleColor }}
                  >
                    {tenant.hero_config.teacher_name || 'المؤرخ — أ. محمد سعيد'}
                  </p>
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <span
                    className="inline-block w-1.5 h-2 rounded-[1px]"
                    style={{ backgroundColor: headerAmber, transform: 'skewX(-18deg)' }}
                  />
                  <span
                    className="inline-block w-1.5 h-2 rounded-[1px]"
                    style={{ backgroundColor: headerAmber, transform: 'skewX(-18deg)', opacity: 0.7 }}
                  />
                  <p
                    className="text-[7.5px] font-bold truncate"
                    style={{ color: isBw ? '#333333' : '#DFC092' }}
                  >
                    الدراسات الاجتماعية والتاريخ
                  </p>
                </div>
              </div>
            </div>

            {showSerial && (
              <span
                dir="ltr"
                className="shrink-0 font-mono text-[8px] font-extrabold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: isBw ? '#FFFFFF' : 'rgba(245,158,11,0.16)',
                  border: `1px solid ${isBw ? '#000000' : 'rgba(245,158,11,0.5)'}`,
                  color: isBw ? '#000000' : '#FFE082',
                }}
              >
                {serialText}
              </span>
            )}
          </div>

          {/* Center Body */}
          <div
            className={`relative z-10 flex-1 flex flex-col justify-center ${
              isCompact ? 'px-2.5 py-1.5 gap-1' : isSpacious ? 'px-3.5 py-2 gap-1.5' : 'px-3 py-2 gap-1.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <p
                className={`font-extrabold truncate ${
                  isCompact ? 'text-[9.5px]' : isSpacious ? 'text-xs' : 'text-[10.5px]'
                }`}
                style={{ color: bodyText }}
              >
                {courseTitle || 'كورس الدراسات والتاريخ'}
              </p>
              {cleanBatch && (
                <span
                  className="shrink-0 max-w-[42%] truncate text-[7.5px] font-bold px-1.5 py-0.5 rounded"
                  style={{
                    backgroundColor: isBw ? '#F4F4F5' : isDark ? 'rgba(245,158,11,0.14)' : '#FEF3DC',
                    color: isBw ? '#000000' : isDark ? '#F7B733' : '#9A4809',
                    border: `1px solid ${isBw ? '#999999' : 'rgba(217,119,6,0.35)'}`,
                  }}
                >
                  {cleanBatch}
                </span>
              )}
            </div>

            <div
              className={`rounded-md text-center ${
                isCompact ? 'py-1 px-2' : isSpacious ? 'py-2 px-3' : 'py-1.5 px-2.5'
              }`}
              style={{
                backgroundColor: codeBoxBg,
                border: `1.5px solid ${isBw ? '#000000' : '#D97706'}`,
              }}
            >
              <p
                dir="ltr"
                className={`font-mono font-black tracking-[0.14em] select-all leading-none ${
                  isCompact ? 'text-[12px]' : isSpacious ? 'text-[15.5px]' : 'text-[13.5px]'
                }`}
                style={{ color: codeColor }}
              >
                {code}
              </p>
            </div>

            {customNote && !isCompact && (
              <p
                className="text-[7.5px] font-semibold text-center truncate"
                style={{ color: mutedText }}
              >
                {customNote}
              </p>
            )}
          </div>

          {/* Footer Bar */}
          <div
            className={`relative z-10 flex items-center justify-between gap-2 text-[7.5px] font-bold ${
              isCompact ? 'px-2.5 py-1' : 'px-3 py-1.5'
            }`}
            style={{
              borderTop: `1px dashed ${isBw ? '#666666' : 'rgba(217,119,6,0.4)'}`,
              color: mutedText,
            }}
          >
            <span className="truncate">
              {showFooterMeta ? (
                <span dir="ltr" className="font-mono font-bold">
                  {hostDisplay}
                  {supportPhone ? ` • ${supportPhone}` : ''}
                </span>
              ) : (
                'كارت تفعيل شخصي'
              )}
            </span>
            <span className="shrink-0 font-extrabold" style={{ color: bodyText }}>
              صالح لمرة واحدة
            </span>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // 3. DYNAMIC DEFAULT DESIGN (Adapts Automatically to ANY New Teacher's Brand)
  // ============================================================================
  const primary = tenant.primary_color || '#2563eb';
  const secondary = tenant.secondary_color || '#0f172a';
  const outerBg = isBw ? '#FFFFFF' : isDark ? '#0F1117' : '#FFFFFF';
  const outerBorder = isBw ? '#111111' : primary;
  const headerBg = isBw ? '#FFFFFF' : isDark ? '#171B24' : secondary;
  const headerText = isBw ? '#000000' : '#FFFFFF';
  const bodyText = isBw ? '#000000' : isDark ? '#F4F4F5' : '#18181B';
  const mutedText = isBw ? '#333333' : isDark ? '#A1A1AA' : '#52525B';
  const codeBoxBg = isBw ? '#FFFFFF' : isDark ? '#181C26' : '#F8FAFC';
  const brandInitial = (tenant.brand_name || 'M').trim().slice(0, 1);

  return (
    <div className={`print-card ${densityClass} ${cutWrapperClass}`}>
      <div
        className="relative w-full h-full rounded-[9px] overflow-hidden flex flex-col justify-between"
        style={{
          backgroundColor: outerBg,
          border: `1.5px solid ${outerBorder}`,
          color: bodyText,
        }}
      >
        {!isBw && <div className="w-full h-[3px] shrink-0" style={{ backgroundColor: primary }} />}

        {/* Branded Header */}
        <div
          className={`relative z-10 flex items-center justify-between gap-2 ${
            isCompact ? 'px-2.5 py-1.5' : isSpacious ? 'px-3.5 py-2' : 'px-3 py-1.5'
          }`}
          style={{
            backgroundColor: headerBg,
            borderBottom: `1.5px solid ${isBw ? '#111111' : primary}`,
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            {tenant.logo_url ? (
              <img
                src={tenant.logo_url}
                alt={tenant.brand_name}
                className={`${
                  isCompact ? 'w-6 h-6' : isSpacious ? 'w-8 h-8' : 'w-7 h-7'
                } rounded-md object-cover bg-white shrink-0`}
                style={{ border: `1px solid ${isBw ? '#000000' : primary}` }}
              />
            ) : (
              <div
                className={`${
                  isCompact ? 'w-6 h-6 text-[11px]' : isSpacious ? 'w-8 h-8 text-sm' : 'w-7 h-7 text-xs'
                } rounded-md font-black flex items-center justify-center shrink-0`}
                style={{
                  backgroundColor: isBw ? '#FFFFFF' : primary,
                  color: isBw ? '#000000' : '#FFFFFF',
                  border: isBw ? '1.5px solid #000000' : 'none',
                }}
              >
                {brandInitial}
              </div>
            )}

            <div className="min-w-0 text-right">
              <p
                className={`font-black leading-tight truncate ${
                  isCompact ? 'text-[9.5px]' : isSpacious ? 'text-[11.5px]' : 'text-[10.5px]'
                }`}
                style={{ color: headerText }}
              >
                {tenant.brand_name}
              </p>
              {tenant.hero_config.teacher_name && (
                <p
                  className="text-[7.5px] font-bold truncate opacity-85"
                  style={{ color: headerText }}
                >
                  {tenant.hero_config.teacher_name}
                </p>
              )}
            </div>
          </div>

          {showSerial && (
            <span
              dir="ltr"
              className="shrink-0 font-mono text-[8px] font-extrabold px-1.5 py-0.5 rounded"
              style={{
                backgroundColor: isBw ? '#FFFFFF' : 'rgba(255,255,255,0.14)',
                border: `1px solid ${isBw ? '#000000' : 'rgba(255,255,255,0.3)'}`,
                color: headerText,
              }}
            >
              {serialText}
            </span>
          )}
        </div>

        {/* Center Voucher Body */}
        <div
          className={`relative z-10 flex-1 flex flex-col justify-center ${
            isCompact ? 'px-2.5 py-1.5 gap-1' : isSpacious ? 'px-3.5 py-2 gap-1.5' : 'px-3 py-2 gap-1.5'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className={`font-extrabold truncate ${
                isCompact ? 'text-[9.5px]' : isSpacious ? 'text-xs' : 'text-[10.5px]'
              }`}
              style={{ color: bodyText }}
            >
              {courseTitle || 'كورس تعليمي'}
            </p>
            {cleanBatch && (
              <span
                className="shrink-0 max-w-[42%] truncate text-[7.5px] font-bold px-1.5 py-0.5 rounded"
                style={{
                  backgroundColor: isBw ? '#F4F4F5' : isDark ? 'rgba(255,255,255,0.08)' : '#F4F4F5',
                  color: bodyText,
                  border: `1px solid ${isBw ? '#999999' : 'rgba(161,161,170,0.35)'}`,
                }}
              >
                {cleanBatch}
              </span>
            )}
          </div>

          <div
            className={`rounded-md text-center ${
              isCompact ? 'py-1 px-2' : isSpacious ? 'py-2 px-3' : 'py-1.5 px-2.5'
            }`}
            style={{
              backgroundColor: codeBoxBg,
              border: `1.5px solid ${isBw ? '#000000' : primary}`,
            }}
          >
            <p
              dir="ltr"
              className={`font-mono font-black tracking-[0.14em] select-all leading-none ${
                isCompact ? 'text-[12px]' : isSpacious ? 'text-[15.5px]' : 'text-[13.5px]'
              }`}
              style={{ color: bodyText }}
            >
              {code}
            </p>
          </div>

          {customNote && !isCompact && (
            <p
              className="text-[7.5px] font-semibold text-center truncate"
              style={{ color: mutedText }}
            >
              {customNote}
            </p>
          )}
        </div>

        {/* Footer */}
        <div
          className={`relative z-10 flex items-center justify-between gap-2 text-[7.5px] font-bold ${
            isCompact ? 'px-2.5 py-1' : 'px-3 py-1.5'
          }`}
          style={{
            borderTop: `1px dashed ${isBw ? '#666666' : 'rgba(161,161,170,0.45)'}`,
            color: mutedText,
          }}
        >
          <span className="truncate">
            {showFooterMeta ? (
              <span dir="ltr" className="font-mono font-bold">
                {hostDisplay}
                {supportPhone ? ` • ${supportPhone}` : ''}
              </span>
            ) : (
              'كارت تفعيل شخصي'
            )}
          </span>
          <span className="shrink-0 font-extrabold" style={{ color: bodyText }}>
            صالح لمرة واحدة
          </span>
        </div>
      </div>
    </div>
  );
};

