import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  BookOpen,
  CheckCircle2,
  ClipboardCheck,
  Facebook,
  Filter,
  RotateCcw,
  Sparkles,
  Youtube,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { resolveTenantCanonicalOrigin, usePageSeo } from '@/core/hooks/usePageSeo';
import type {
  EducationType,
  GradeLevel,
  PublicCourseCatalogItem,
} from '@/core/types/database';
import {
  EDUCATION_TYPE_OPTIONS,
  formatEgyptianCurrency,
  getEducationTypeLabel,
  getGradeLabel,
  getTrackLabel,
  GRADE_LEVEL_OPTIONS,
} from '@/core/utils/egyptianAcademic';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import ThemeShell, { useShazlyIntro } from '@/themes/shazly/ThemeShell';

gsap.registerPlugin(ScrollTrigger);

interface DialTick {
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  strokeWidth: number;
  strokeOpacity: number;
}

const DIAL_TICKS: DialTick[] = (() => {
  const ticks: DialTick[] = [];
  for (let deg = 0; deg < 360; deg += 5) {
    const isMajor = deg % 30 === 0;
    const isMid = deg % 15 === 0 && !isMajor;
    const rOuter = 264;
    const rInner = isMajor ? 244 : isMid ? 250 : 256;
    const rad = ((deg - 90) * Math.PI) / 180;
    ticks.push({
      x1: (300 + Math.cos(rad) * rOuter).toFixed(2),
      y1: (300 + Math.sin(rad) * rOuter).toFixed(2),
      x2: (300 + Math.cos(rad) * rInner).toFixed(2),
      y2: (300 + Math.sin(rad) * rInner).toFixed(2),
      strokeWidth: isMajor ? 2 : isMid ? 1.3 : 0.85,
      strokeOpacity: isMajor ? 0.8 : isMid ? 0.5 : 0.28,
    });
  }
  return ticks;
})();

function getShortestAngle(current: number, target: number): number {
  const delta = ((((target - current) % 360) + 540) % 360) - 180;
  return current + delta;
}

function formatBearing(angle: number): string {
  const normalized = ((Math.round(angle) % 360) + 360) % 360;
  return `${String(normalized).padStart(3, '0')}°`;
}

function getGradeCoordinateBadge(grade: GradeLevel): string {
  if (grade === '1sec') return '165° S · 1SEC';
  if (grade === '2sec') return '180° S · 2SEC';
  return '195° S · 3SEC';
}

const CompassWatermark: React.FC<{ featured?: boolean }> = ({ featured = false }) => (
  <svg
    className={`card-compass-watermark absolute -bottom-12 -left-12 w-44 h-44 text-[#C2A673] ${
      featured ? 'opacity-[0.09]' : 'opacity-[0.06]'
    } pointer-events-none`}
    viewBox="0 0 100 100"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    aria-hidden="true"
  >
    <circle cx="50" cy="50" r="42" />
    <circle cx="50" cy="50" r="30" strokeDasharray="3 4" />
    <polygon points="50,6 56,50 50,94 44,50" fill="currentColor" stroke="none" />
    <polygon points="6,50 50,44 94,50 50,56" fill="currentColor" stroke="none" />
  </svg>
);

const CtaCompassIcon: React.FC<{ subtleBg?: boolean }> = ({ subtleBg = false }) => (
  <span
    className={`cta-compass-icon inline-flex items-center justify-center ${
      subtleBg ? 'w-6 h-6 rounded-full bg-[#0B0B0D]/15' : 'text-[#C2A673]'
    }`}
  >
    <svg
      className="w-4 h-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="9.5" />
      <polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" fill="currentColor" stroke="none" />
    </svg>
  </span>
);

const ShazlyLandingContent: React.FC = () => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff } = useAuth();
  const { introDone } = useShazlyIntro();
  const location = useLocation();

  const pageRef = useRef<HTMLDivElement | null>(null);
  const heroCompassSvgRef = useRef<SVGSVGElement | null>(null);
  const heroNeedleRef = useRef<SVGGElement | null>(null);
  const heroBearingRef = useRef<HTMLSpanElement | null>(null);
  const hudNeedleRef = useRef<SVGGElement | null>(null);
  const hudOuterRingRef = useRef<SVGGElement | null>(null);
  const hudDirRef = useRef<HTMLSpanElement | null>(null);
  const hudLabelRef = useRef<HTMLSpanElement | null>(null);
  const hudDegRef = useRef<HTMLSpanElement | null>(null);
  const activeSectionIdxRef = useRef<number>(0);
  const hasPlayedHeroRef = useRef<boolean>(false);

  const [selectedGrade, setSelectedGrade] = useState<GradeLevel | 'all'>('all');
  const [selectedEduType, setSelectedEduType] = useState<EducationType | 'all'>('all');
  const [selectedTrack, setSelectedTrack] = useState<string>('all');

  const { data: courses = [], isLoading } = useQuery<PublicCourseCatalogItem[]>({
    queryKey: ['public-courses-catalog', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_courses_catalog', {
        p_tenant_id: tenant.id,
      });
      if (error || !data) return [];
      return (data as PublicCourseCatalogItem[]).map((item) => ({
        ...item,
        price: Number(item.price || 0),
        lessons_count: Number(item.lessons_count || 0),
        assessments_count: Number(item.assessments_count || 0),
      }));
    },
  });

  const activeTracks = useMemo(() => {
    return (tenant.settings.academic_tracks || []).filter((track) => {
      if (!track.active) return false;
      if (selectedGrade === 'all') return true;
      if (selectedGrade === '1sec') return false;
      return track.grades.includes(selectedGrade);
    });
  }, [tenant.settings.academic_tracks, selectedGrade]);

  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      if (selectedGrade !== 'all' && course.grade_level !== selectedGrade) {
        return false;
      }
      if (
        selectedEduType !== 'all' &&
        course.education_type &&
        course.education_type !== selectedEduType
      ) {
        return false;
      }
      if (
        selectedTrack !== 'all' &&
        course.academic_track &&
        course.academic_track !== selectedTrack
      ) {
        return false;
      }
      return true;
    });
  }, [courses, selectedGrade, selectedEduType, selectedTrack]);

  const totalLessonsCount = useMemo(
    () => courses.reduce((sum, c) => sum + c.lessons_count, 0),
    [courses]
  );

  const totalAssessmentsCount = useMemo(
    () => courses.reduce((sum, c) => sum + c.assessments_count, 0),
    [courses]
  );

  const hero = tenant.hero_config;
  const teacherPhotoUrl =
    hero.teacher_photo_url?.trim() ||
    (hero as { teacher_image_url?: string }).teacher_image_url?.trim() ||
    '';
  const teacherName = hero.teacher_name || 'مستر الشاذلي';
  const teacherTitle = hero.teacher_title || 'بوصلتك للدرجة النهائية في الإنجليزية';
  const rawHeadline =
    hero.headline || 'لا تبحث عن الطريق.. اجعل البوصلة تقودك للدرجة النهائية';
  const [headlineLead, headlineAccent] = useMemo(() => {
    if (rawHeadline.includes('..')) {
      const idx = rawHeadline.indexOf('..');
      return [rawHeadline.slice(0, idx + 2).trim(), rawHeadline.slice(idx + 2).trim()];
    }
    return [rawHeadline, ''];
  }, [rawHeadline]);

  const heroBio =
    hero.bio ||
    `مع ${teacherName}، تتحول اللغة الإنجليزية من مادة حفظٍ مشتتة إلى خريطة ذهنية دقيقة الإحداثيات — فهم عميق للقواعد، تدريب منهجي على التقييم الحديث، ومسار واضح نحو الدرجة النهائية.`;

  usePageSeo({
    title:
      tenant.settings.seo?.meta_title?.trim() ||
      (hero.teacher_title ? `${tenant.brand_name} | ${hero.teacher_title}` : tenant.brand_name),
    description: tenant.settings.seo?.meta_description?.trim() || heroBio,
    canonicalOrigin: resolveTenantCanonicalOrigin(tenant),
    canonicalPath: '/',
    noindex: false,
  });

  const heroHighlights = Array.isArray(hero.highlights)
    ? hero.highlights.map((h) => h.trim()).filter(Boolean).slice(0, 3)
    : [];

  const hasActiveFilter =
    selectedGrade !== 'all' || selectedEduType !== 'all' || selectedTrack !== 'all';

  // Support hash navigation when arriving from /login or /register
  useEffect(() => {
    if (!location.hash) return;
    const id = location.hash.replace('#', '');
    const timer = window.setTimeout(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [location.hash]);

  // Animate Hero entrance right after the intro overlay finishes (or immediately if already played)
  useEffect(() => {
    if (!introDone || hasPlayedHeroRef.current || !pageRef.current) return;
    hasPlayedHeroRef.current = true;

    const ctx = gsap.context(() => {
      const isCompact = window.innerWidth < 768;
      if (isCompact) {
        // Keep Hero immediately visible (opacity: 1) on mobile for instant LCP (< 2s)
        gsap.fromTo(
          '.hero-stagger',
          { y: 10 },
          {
            y: 0,
            duration: 0.32,
            stagger: 0.04,
            ease: 'power2.out',
            clearProps: 'transform',
          }
        );
        return;
      }

      gsap.fromTo(
        '.hero-stagger',
        { y: 28, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.7,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
      gsap.fromTo(
        '.hero-card-reveal',
        { y: 36, scale: 0.96, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.85,
          delay: 0.12,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );
    }, pageRef);

    return () => ctx.revert();
  }, [introDone]);

  // Core GSAP ScrollTrigger + Hero Compass Needle + Mini HUD + Magnetic CTA motion engine
  useEffect(() => {
    const container = pageRef.current;
    if (!container) return;

    const cleanups: Array<() => void> = [];

    const ctx = gsap.context(() => {
      const isTouchDevice = window.matchMedia('(pointer: coarse)').matches;

      // 1. Hero Interactive Compass Needle (Shortest-angle tracking or ambient sway on touch)
      const heroNeedle = heroNeedleRef.current;
      const heroSvg = heroCompassSvgRef.current;
      const bearingEl = heroBearingRef.current;

      if (heroNeedle && heroSvg) {
        gsap.set(heroNeedle, { svgOrigin: '300 300', rotation: 0 });

        if (isTouchDevice) {
          const swayObj = { angle: -18 };
          gsap.to(swayObj, {
            angle: 22,
            duration: 3.4,
            repeat: -1,
            yoyo: true,
            ease: 'sine.inOut',
            onUpdate: () => {
              gsap.set(heroNeedle, { rotation: swayObj.angle, svgOrigin: '300 300' });
              if (bearingEl) {
                bearingEl.textContent = formatBearing(swayObj.angle);
              }
            },
          });
        } else {
          const rotateHeroNeedle = gsap.quickTo(heroNeedle, 'rotation', {
            duration: 0.8,
            ease: 'power3.out',
          });
          let currentHeroAngle = 0;

          const onPointerMove = (e: PointerEvent) => {
            const rect = heroSvg.getBoundingClientRect();
            if (rect.bottom < -120 || rect.top > window.innerHeight + 120) return;

            const centerX = rect.left + rect.width / 2;
            const centerY = rect.top + rect.height / 2;
            const rawAngle =
              (Math.atan2(e.clientY - centerY, e.clientX - centerX) * 180) / Math.PI + 90;
            currentHeroAngle = getShortestAngle(currentHeroAngle, rawAngle);
            rotateHeroNeedle(currentHeroAngle);
            if (bearingEl) {
              bearingEl.textContent = formatBearing(currentHeroAngle);
            }
          };

          window.addEventListener('pointermove', onPointerMove, { passive: true });
          cleanups.push(() => window.removeEventListener('pointermove', onPointerMove));
        }
      }

      // 2. Floating Scroll-Driven Mini Compass HUD (N / E / S / W)
      const hudNeedle = hudNeedleRef.current;
      const hudOuterRing = hudOuterRingRef.current;
      const hudDir = hudDirRef.current;
      const hudLabel = hudLabelRef.current;
      const hudDeg = hudDegRef.current;

      if (hudNeedle && hudOuterRing) {
        gsap.set([hudNeedle, hudOuterRing], { svgOrigin: '40 40' });

        gsap.to(hudNeedle, {
          rotation: 270,
          ease: 'none',
          scrollTrigger: {
            trigger: '#page-wrapper',
            start: 'top top',
            end: 'bottom bottom',
            scrub: 1,
            onUpdate: (self) => {
              if (hudDeg) {
                const deg = Math.round(self.progress * 270);
                hudDeg.textContent = `${String(deg).padStart(3, '0')}°`;
              }
            },
          },
        });

        gsap.to(hudOuterRing, {
          rotation: -60,
          ease: 'none',
          scrollTrigger: {
            trigger: '#page-wrapper',
            start: 'top top',
            end: 'bottom bottom',
            scrub: 1,
          },
        });
      }

      const sections = Array.from(
        container.querySelectorAll<HTMLElement>('main > section[data-dir]')
      );

      const updateHudLabel = (sec: HTMLElement, idx: number) => {
        activeSectionIdxRef.current = idx;
        const dir = sec.dataset.dir || 'N';
        const label = sec.dataset.label || 'البداية';
        if (hudDir && hudLabel && hudDir.textContent !== dir) {
          gsap.fromTo(
            [hudDir, hudLabel],
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, ease: 'power2.out' }
          );
        }
        if (hudDir) hudDir.textContent = dir;
        if (hudLabel) hudLabel.textContent = label;
      };

      sections.forEach((sec, idx) => {
        ScrollTrigger.create({
          trigger: sec,
          start: 'top 52%',
          end: 'bottom 52%',
          onEnter: () => updateHudLabel(sec, idx),
          onEnterBack: () => updateHudLabel(sec, idx),
        });
      });

      // 3. Bento Cards Staggered Compass-Bearing Reveal
      gsap.from('.bento-card', {
        y: 44,
        scale: 0.96,
        opacity: 0,
        duration: 0.78,
        stagger: 0.11,
        ease: 'power3.out',
        clearProps: 'transform',
        scrollTrigger: {
          trigger: '#sec-east',
          start: 'top 76%',
          once: true,
        },
      });

      container.querySelectorAll<SVGElement>('.bento-needle').forEach((icon) => {
        const targetRot = parseFloat(icon.dataset.targetRot || '0');
        gsap.fromTo(
          icon,
          { rotation: targetRot - 140 },
          {
            rotation: 0,
            duration: 1.15,
            ease: 'elastic.out(1, 0.5)',
            scrollTrigger: {
              trigger: icon.closest('.bento-card'),
              start: 'top 82%',
              once: true,
            },
          }
        );
      });

      // 4. CTA Signature "THE —" Extending Gold Bar
      gsap.fromTo(
        '#cta-extending-bar',
        { scaleX: 0 },
        {
          scaleX: 1,
          duration: 1.1,
          ease: 'power3.inOut',
          scrollTrigger: {
            trigger: '#sec-west',
            start: 'top 78%',
            once: true,
          },
        }
      );

      // 5. Magnetic Micro-Interaction on Static CTAs
      const bindMagnetic = (btn: HTMLElement) => {
        const icon = btn.querySelector('.cta-compass-icon');
        const moveX = gsap.quickTo(btn, 'x', { duration: 0.4, ease: 'power3.out' });
        const moveY = gsap.quickTo(btn, 'y', { duration: 0.4, ease: 'power3.out' });

        const onEnter = () => {
          if (icon) {
            gsap.to(icon, {
              rotation: 45,
              scale: 1.12,
              duration: 0.72,
              ease: 'elastic.out(1.1, 0.45)',
            });
          }
        };

        const onMove = (e: MouseEvent) => {
          if (isTouchDevice) return;
          const rect = btn.getBoundingClientRect();
          const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
          const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
          moveX(relX * 6);
          moveY(relY * 5);
        };

        const onLeave = () => {
          moveX(0);
          moveY(0);
          if (icon) {
            gsap.to(icon, {
              rotation: 0,
              scale: 1,
              duration: 0.65,
              ease: 'elastic.out(1, 0.5)',
            });
          }
        };

        btn.addEventListener('mouseenter', onEnter);
        btn.addEventListener('mousemove', onMove);
        btn.addEventListener('mouseleave', onLeave);

        cleanups.push(() => {
          btn.removeEventListener('mouseenter', onEnter);
          btn.removeEventListener('mousemove', onMove);
          btn.removeEventListener('mouseleave', onLeave);
        });
      };

      container.querySelectorAll<HTMLElement>('.magnetic-cta-static').forEach(bindMagnetic);
    }, container);

    return () => {
      cleanups.forEach((fn) => fn());
      ctx.revert();
    };
  }, []);

  // Sync dynamic Course Cards animations + ScrollTrigger height whenever live courses or filters change
  useEffect(() => {
    const container = pageRef.current;
    if (!container) return;

    let rafId = 0;
    const ctx = gsap.context(() => {
      if (!isLoading && filteredCourses.length > 0) {
        gsap.fromTo(
          '.course-card-anim',
          { y: 28, opacity: 0 },
          {
            y: 0,
            opacity: 1,
            duration: 0.55,
            stagger: 0.08,
            ease: 'power3.out',
            clearProps: 'transform',
          }
        );
      }
    }, container);

    rafId = window.requestAnimationFrame(() => {
      ScrollTrigger.refresh();
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      ctx.revert();
    };
  }, [filteredCourses, isLoading, selectedGrade, selectedEduType, selectedTrack]);

  const handleHudClick = () => {
    const container = pageRef.current;
    if (!container) return;
    const sections = Array.from(
      container.querySelectorAll<HTMLElement>('main > section[data-dir]')
    );
    if (sections.length === 0) return;
    const nextIdx = (activeSectionIdxRef.current + 1) % sections.length;
    sections[nextIdx].scrollIntoView({ behavior: 'smooth' });
  };

  const resetFilters = () => {
    setSelectedGrade('all');
    setSelectedEduType('all');
    setSelectedTrack('all');
  };

  const handleGradeChange = (grade: GradeLevel | 'all') => {
    setSelectedGrade(grade);
    if (grade === '1sec') {
      setSelectedTrack('all');
    } else if (grade !== 'all' && selectedTrack !== 'all') {
      const stillValid = (tenant.settings.academic_tracks || []).some(
        (t) => t.active && t.id === selectedTrack && t.grades.includes(grade)
      );
      if (!stillValid) setSelectedTrack('all');
    }
  };

  return (
    <div ref={pageRef} className="relative">
      {/* Floating Scroll-Driven Mini Compass HUD (Bottom-Left) */}
      <button
        type="button"
        id="mini-compass-hud"
        onClick={handleHudClick}
        aria-label="الانتقال إلى القسم التالي في الصفحة"
        className="no-print fixed bottom-4 left-4 sm:bottom-6 sm:left-6 z-40 surface-glass rounded-2xl p-1.5 sm:p-2.5 sm:pr-4 flex items-center gap-2 sm:gap-3 shadow-2xl cursor-pointer select-none group text-right"
        title="انقر للانتقال إلى الاتجاه التالي"
      >
        <div className="hidden sm:flex flex-col text-right min-w-[96px]">
          <div className="flex items-center justify-end gap-1.5">
            <span
              ref={hudDirRef}
              dir="ltr"
              className="font-mono text-xs font-bold text-[#C2A673]"
            >
              N
            </span>
            <span className="text-[#C2A673]/50 text-xs">·</span>
            <span ref={hudLabelRef} className="text-xs sm:text-[13px] font-extrabold text-main">
              البداية
            </span>
          </div>
          <div
            dir="ltr"
            className="flex items-center justify-end gap-1.5 mt-0.5 font-mono text-[10px] text-dim tabular-nums"
          >
            <span ref={hudDegRef}>000°</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#C2A673]/80" />
          </div>
        </div>

        <div dir="ltr" aria-hidden="true" className="relative w-11 h-11 sm:w-14 sm:h-14 shrink-0">
          <svg className="w-full h-full" viewBox="0 0 80 80" fill="none" aria-hidden="true">
            <g ref={hudOuterRingRef}>
              <circle
                cx="40"
                cy="40"
                r="36"
                stroke="#C2A673"
                strokeOpacity="0.35"
                strokeWidth="1.2"
              />
              <circle
                cx="40"
                cy="40"
                r="31"
                stroke="#C2A673"
                strokeOpacity="0.18"
                strokeWidth="0.8"
                strokeDasharray="2 3.5"
              />
              <g
                stroke="#C2A673"
                strokeOpacity="0.55"
                strokeWidth="1.2"
                strokeLinecap="round"
              >
                <line x1="40" y1="4" x2="40" y2="8.5" />
                <line x1="76" y1="40" x2="71.5" y2="40" />
                <line x1="40" y1="76" x2="40" y2="71.5" />
                <line x1="4" y1="40" x2="8.5" y2="40" />
                <line x1="58" y1="8.8" x2="56.2" y2="12" strokeOpacity="0.35" />
                <line x1="71.2" y1="22" x2="68" y2="23.8" strokeOpacity="0.35" />
                <line x1="71.2" y1="58" x2="68" y2="56.2" strokeOpacity="0.35" />
                <line x1="58" y1="71.2" x2="56.2" y2="68" strokeOpacity="0.35" />
                <line x1="22" y1="71.2" x2="23.8" y2="68" strokeOpacity="0.35" />
                <line x1="8.8" y1="58" x2="12" y2="56.2" strokeOpacity="0.35" />
                <line x1="8.8" y1="22" x2="12" y2="23.8" strokeOpacity="0.35" />
                <line x1="22" y1="8.8" x2="23.8" y2="12" strokeOpacity="0.35" />
              </g>
            </g>

            <g
              fontFamily="JetBrains Mono, monospace"
              fontSize="6.5"
              fontWeight="700"
              textAnchor="middle"
              fill="#C2A673"
            >
              <text x="40" y="16.5">N</text>
              <text x="65" y="42.2" fillOpacity="0.6">E</text>
              <text x="40" y="68" fillOpacity="0.6">S</text>
              <text x="15" y="42.2" fillOpacity="0.6">W</text>
            </g>

            <g ref={hudNeedleRef}>
              <polygon points="40,18 44,40 40,36 36,40" fill="#DCC496" />
              <polygon points="40,62 43.2,40 40,44 36.8,40" fill="#C2A673" fillOpacity="0.35" />
              <circle cx="40" cy="40" r="3" fill="var(--bg-canvas)" stroke="#DCC496" strokeWidth="1.5" />
            </g>
          </svg>
        </div>
      </button>

      {/* MAIN PAGE WRAPPER (4 COMPASS-GUIDED ARABIC RTL SECTIONS) */}
      <main id="page-wrapper" className="relative z-10">
        {/* ==================== SECTION A: HERO — N (000°) ==================== */}
        <section
          id="sec-north"
          data-dir="N"
          data-label="البداية"
          data-deg="000°"
          className="relative min-h-screen flex items-center pt-28 pb-20 sm:pt-32 sm:pb-24 px-4 sm:px-6 overflow-hidden"
        >
          <div className="max-w-7xl mx-auto w-full grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
            {/* Right Column (RTL Primary): Editorial Copy & Magnetic CTAs */}
            <div className="lg:col-span-6 relative z-20 space-y-7 text-right">
              <div className="hero-stagger inline-flex items-center gap-3 px-4 py-1.5 rounded-full border border-[#C2A673]/35 bg-[#C2A673]/10">
                <span className="w-2 h-2 rounded-full bg-[#C2A673] animate-pulse" />
                <span dir="ltr" className="font-mono text-xs font-bold tracking-widest text-gold-adaptive">
                  000° N · TRUE NORTH
                </span>
                <span className="text-xs font-bold text-sub">منصة الثانوية العامة</span>
              </div>

              <h1 className="hero-stagger text-3xl sm:text-5xl xl:text-[3.35rem] font-black leading-[1.38] tracking-tight text-main">
                {headlineLead}
                {headlineAccent && (
                  <span className="block mt-1 gold-gradient-text">{headlineAccent}</span>
                )}
              </h1>

              <p className="hero-stagger text-base sm:text-lg text-sub leading-[1.85] max-w-xl font-medium">
                {heroBio}
              </p>

              {heroHighlights.length > 0 && (
                <ul className="hero-stagger flex flex-wrap gap-2.5 pt-0.5">
                  {heroHighlights.map((item, idx) => (
                    <li
                      key={idx}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#C2A673]/[0.08] border border-[#C2A673]/25 text-xs font-bold text-main"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-gold-adaptive shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              )}

              {/* Magnetic Interactive CTAs */}
              <div className="hero-stagger flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-2">
                <a
                  href="#sec-south"
                  className="magnetic-cta-static btn-gold px-6 sm:px-7 py-3.5 sm:py-4 rounded-2xl inline-flex items-center justify-center gap-3 text-sm sm:text-base cursor-pointer"
                >
                  <span>اكتشف وجهتك الدراسية</span>
                  <CtaCompassIcon subtleBg />
                </a>

                <Link
                  to={isAuthenticated ? (isStaff ? '/teacher' : '/student') : '/register'}
                  className="magnetic-cta-static btn-outline-gold px-5 sm:px-6 py-3.5 sm:py-4 rounded-2xl inline-flex items-center justify-center gap-3 text-sm sm:text-base cursor-pointer"
                >
                  <span>
                    {isAuthenticated
                      ? isStaff
                        ? 'دخول لوحة المعلم'
                        : 'الانتقال إلى كورساتي'
                      : 'أنشئ حسابك مجانًا'}
                  </span>
                  <span className="cta-compass-icon text-[#C2A673]">
                    <svg
                      className="w-4 h-4"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </span>
                </Link>
              </div>

              {/* Precision Academic Metrics Strip */}
              <div className="hero-stagger grid grid-cols-3 gap-2.5 sm:gap-4 pt-6 border-t border-[#C2A673]/20 max-w-lg">
                <div>
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-[#C2A673] text-right tabular-nums"
                  >
                    {courses.length > 0 ? courses.length : '3'}
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    {courses.length > 0 ? 'كورس ومسار متاح' : 'صفوف ثانوية'}
                  </div>
                </div>
                <div className="border-r border-[#C2A673]/20 pr-2.5 sm:pr-4">
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-[#C2A673] text-right tabular-nums"
                  >
                    {totalLessonsCount > 0 ? totalLessonsCount : '360°'}
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    {totalLessonsCount > 0 ? 'محاضرة وشرح' : 'تغطية شاملة للمنهج'}
                  </div>
                </div>
                <div className="border-r border-[#C2A673]/20 pr-2.5 sm:pr-4">
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-[#C2A673] text-right tabular-nums"
                  >
                    {totalAssessmentsCount > 0 ? totalAssessmentsCount : '100%'}
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    {totalAssessmentsCount > 0 ? 'اختبار وواجب' : 'نظام التقييم الحديث'}
                  </div>
                </div>
              </div>
            </div>

            {/* Left Column: Interactive Compass Dial Backdrop + Framed Teacher Showcase Card */}
            <div className="lg:col-span-6 relative flex items-center justify-center py-8 sm:py-12">
              <div
                id="hero-compass-backdrop"
                className="absolute inset-0 flex items-center justify-center pointer-events-none select-none"
                aria-hidden="true"
              >
                <svg
                  ref={heroCompassSvgRef}
                  id="hero-compass-svg"
                  className="w-[290px] h-[290px] sm:w-[520px] sm:h-[520px] xl:w-[590px] xl:h-[590px] overflow-visible"
                  viewBox="0 0 600 600"
                  fill="none"
                >
                  <circle
                    cx="300"
                    cy="300"
                    r="286"
                    stroke="#C2A673"
                    strokeOpacity="0.22"
                    strokeWidth="1"
                    strokeDasharray="3 7"
                  />
                  <circle
                    cx="300"
                    cy="300"
                    r="264"
                    stroke="#C2A673"
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                  />
                  <circle
                    cx="300"
                    cy="300"
                    r="236"
                    stroke="#C2A673"
                    strokeOpacity="0.22"
                    strokeWidth="1"
                  />
                  <circle
                    cx="300"
                    cy="300"
                    r="188"
                    stroke="#C2A673"
                    strokeOpacity="0.16"
                    strokeWidth="1"
                    strokeDasharray="6 6"
                  />
                  <circle
                    cx="300"
                    cy="300"
                    r="118"
                    stroke="#C2A673"
                    strokeOpacity="0.14"
                    strokeWidth="0.9"
                  />

                  <line x1="300" y1="16" x2="300" y2="584" stroke="#C2A673" strokeOpacity="0.14" strokeWidth="1" />
                  <line x1="16" y1="300" x2="584" y2="300" stroke="#C2A673" strokeOpacity="0.14" strokeWidth="1" />
                  <line x1="99" y1="99" x2="501" y2="501" stroke="#C2A673" strokeOpacity="0.08" strokeWidth="1" strokeDasharray="4 8" />
                  <line x1="501" y1="99" x2="99" y2="501" stroke="#C2A673" strokeOpacity="0.08" strokeWidth="1" strokeDasharray="4 8" />

                  <g id="hero-dial-ticks">
                    {DIAL_TICKS.map((t, idx) => (
                      <line
                        key={idx}
                        x1={t.x1}
                        y1={t.y1}
                        x2={t.x2}
                        y2={t.y2}
                        stroke="#C2A673"
                        strokeWidth={t.strokeWidth}
                        strokeOpacity={t.strokeOpacity}
                        strokeLinecap="round"
                      />
                    ))}
                  </g>

                  <g
                    fontFamily="JetBrains Mono, monospace"
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#C2A673"
                  >
                    <text x="300" y="28" fontSize="14" letterSpacing="2">0° N</text>
                    <text x="574" y="305" fontSize="13" fillOpacity="0.75">90° E</text>
                    <text x="300" y="582" fontSize="13" fillOpacity="0.75">180° S</text>
                    <text x="27" y="305" fontSize="13" fillOpacity="0.75">270° W</text>
                  </g>

                  {/* Live Cursor-Tracking Gold Compass Needle */}
                  <g ref={heroNeedleRef} id="hero-live-needle" className="will-change-transform">
                    <line
                      x1="300"
                      y1="54"
                      x2="300"
                      y2="546"
                      stroke="#DCC496"
                      strokeOpacity="0.18"
                      strokeWidth="6"
                      strokeLinecap="round"
                    />
                    <polygon points="300,38 310,300 300,284 290,300" fill="url(#shazlyNeedleNorthGrad)" />
                    <polygon points="300,26 305,40 300,48 295,40" fill="#DCC496" />
                    <polygon points="300,552 308,300 300,316 292,300" fill="#C2A673" fillOpacity="0.32" />
                    <circle cx="300" cy="300" r="14" fill="var(--bg-canvas)" stroke="#C2A673" strokeWidth="2.5" />
                    <circle cx="300" cy="300" r="5" fill="#DCC496" />
                  </g>

                  <defs>
                    <linearGradient
                      id="shazlyNeedleNorthGrad"
                      x1="300"
                      y1="38"
                      x2="300"
                      y2="300"
                      gradientUnits="userSpaceOnUse"
                    >
                      <stop offset="0%" stopColor="#F0DEB5" />
                      <stop offset="55%" stopColor="#C2A673" />
                      <stop offset="100%" stopColor="#8B7144" />
                    </linearGradient>
                  </defs>
                </svg>
              </div>

              {/* Framed Teacher Showcase Card */}
              <div className="hero-card-reveal relative z-10 w-full max-w-[400px] sm:max-w-[430px]">
                <div className="surface-card relative rounded-3xl p-6 sm:p-7 backdrop-blur-md">
                  <span className="corner-bracket corner-tl" />
                  <span className="corner-bracket corner-tr" />
                  <span className="corner-bracket corner-bl" />
                  <span className="corner-bracket corner-br" />

                  <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#C2A673]/20">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span className="text-xs font-bold text-sub">التسجيل متاح للدفعة الجديدة</span>
                    </div>
                    <div
                      dir="ltr"
                      className="font-mono text-[11px] font-bold text-[#C2A673] px-2.5 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/25 tabular-nums"
                    >
                      BRG <span ref={heroBearingRef}>000°</span>
                    </div>
                  </div>

                  {/* Central Portrait (if set) OR Layered Compass Emblem Showcase */}
                  <div className="relative my-6 rounded-2xl p-5 sm:p-6 overflow-hidden border border-[#C2A673]/25 bg-gradient-to-b from-[#C2A673]/10 via-transparent to-[#C2A673]/5 flex flex-col items-center text-center">
                    <div className="absolute -top-16 left-1/2 -translate-x-1/2 w-56 h-56 rounded-full bg-[#C2A673]/15 blur-3xl pointer-events-none" />

                    {teacherPhotoUrl ? (
                      <div className="relative z-10 w-full">
                        <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden border border-[#C2A673]/30 bg-[#0B0B0D]">
                          <img
                            src={teacherPhotoUrl}
                            alt={teacherName}
                            className="w-full h-full object-cover object-top"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/70 via-transparent to-transparent" />
                          <div
                            dir="ltr"
                            className="absolute bottom-2.5 right-2.5 w-14 h-14 p-1.5 rounded-xl bg-[#0B0B0D]/80 backdrop-blur-md border border-[#C2A673]/40"
                          >
                            <CompassLogoSVG className="w-full h-auto" inkColor="#F5F2EB" />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div dir="ltr" className="relative z-10 w-44 sm:w-48">
                        <CompassLogoSVG className="w-full h-auto" />
                      </div>
                    )}

                    <div className="relative z-10 w-full flex items-center gap-3 my-4">
                      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#C2A673]/40 to-transparent" />
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] tracking-[0.22em] text-[#C2A673] uppercase"
                      >
                        CHIEF NAVIGATOR
                      </span>
                      <span className="h-px flex-1 bg-gradient-to-r from-transparent via-[#C2A673]/40 to-transparent" />
                    </div>

                    <h2 className="relative z-10 text-xl sm:text-2xl font-black text-main">
                      {teacherName}
                    </h2>
                    <p className="relative z-10 text-sm font-bold text-[#C2A673] mt-1">
                      {teacherTitle}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-right">
                    <div className="rounded-xl p-3 bg-[#C2A673]/[0.06] border border-[#C2A673]/15">
                      <div className="text-[11px] font-semibold text-dim">المرحلة المستهدفة</div>
                      <div className="text-xs sm:text-sm font-extrabold text-main mt-0.5">
                        1ث · 2ث · 3ث عام
                      </div>
                    </div>
                    <div className="rounded-xl p-3 bg-[#C2A673]/[0.06] border border-[#C2A673]/15">
                      <div className="text-[11px] font-semibold text-dim">منهجية الشرح</div>
                      <div className="text-xs sm:text-sm font-extrabold text-main mt-0.5">
                        فهم · تطبيق · إتقان
                      </div>
                    </div>
                  </div>

                  <p className="hidden lg:flex items-center justify-center gap-2 text-[11px] text-dim mt-4 pt-3 border-t border-[#C2A673]/15">
                    <svg className="w-3.5 h-3.5 text-[#C2A673]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="12" cy="12" r="9" />
                      <path d="M12 7v5l3 2" />
                    </svg>
                    <span>حرّك المؤشر حول البطاقة لمشاهدة استجابة الإبرة المغناطيسية</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="divider-gold" />
        </div>

        {/* ==================== SECTION B: METHODOLOGY — E (090°) ==================== */}
        <section
          id="sec-east"
          data-dir="E"
          data-label="المنهجية"
          data-deg="090°"
          className="relative py-20 sm:py-28 px-4 sm:px-6"
        >
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-14">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2.5 px-3.5 py-1 rounded-full border border-[#C2A673]/35 bg-[#C2A673]/10">
                  <span dir="ltr" className="font-mono text-xs font-bold text-gold-adaptive">
                    090° E · BEARING EAST
                  </span>
                </div>
                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black leading-[1.38] text-main">
                  منهجية <span className="gold-gradient-text">البوصلة</span> في التعليم
                </h2>
              </div>
              <p className="text-sub max-w-md text-sm sm:text-base leading-relaxed font-medium">
                أربعة محاور مترابطة صُممت بعناية لتنقل الطالب من التشتّت إلى الثقة الكاملة أمام أي سؤال في ورقة الامتحان.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6">
              {/* Bento Card 1 (7 cols) */}
              <article className="bento-card md:col-span-7 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden group">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#C2A673]/15 border border-[#C2A673]/30 flex items-center justify-center text-[#C2A673]">
                    <svg
                      className="bento-needle w-6 h-6"
                      data-target-rot="45"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="9.5" />
                      <polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" fill="currentColor" stroke="none" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-[#C2A673]/80 px-3 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20"
                  >
                    075° E · GRAMMAR MAP
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  خرائط القواعد المنطقية بدل الحفظ الصمّ
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed max-w-xl">
                  كل قاعدة لغوية تُشرح كنظام مترابط عبر جداول مقارنة ومخططات بصرية مركّزة، لتفهم سبب اختيار الإجابة بدقة وتتفادى كل فخاخ الأسئلة غير المباشرة.
                </p>
                <div className="mt-6 pt-5 border-t border-[#C2A673]/15 flex flex-wrap items-center gap-3 text-xs font-bold text-[#C2A673]">
                  <span className="px-3 py-1 rounded-full bg-[#C2A673]/10">مخططات تفاعلية</span>
                  <span className="px-3 py-1 rounded-full bg-[#C2A673]/10">تبسيط التركات الامتحانية</span>
                  <span className="px-3 py-1 rounded-full bg-[#C2A673]/10">ملخصات PDF فاخرة</span>
                </div>
              </article>

              {/* Bento Card 2 (5 cols) */}
              <article className="bento-card md:col-span-5 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden group">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#C2A673]/15 border border-[#C2A673]/30 flex items-center justify-center text-[#C2A673]">
                    <svg
                      className="bento-needle w-6 h-6"
                      data-target-rot="90"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
                      <circle cx="12" cy="12" r="5" />
                      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-[#C2A673]/80 px-3 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20"
                  >
                    090° E · RADAR
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  تصحيح مسار فوري بالاختبارات الدورية
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed">
                  امتحانات أسبوعية وشاملة بتصحيح تلقائي وتصحيح مقالي دقيق وملاحظات المعلم التي ترصد نقاط الضعف قبل أن تتراكم.
                </p>
              </article>

              {/* Bento Card 3 (5 cols) */}
              <article className="bento-card md:col-span-5 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden group">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#C2A673]/15 border border-[#C2A673]/30 flex items-center justify-center text-[#C2A673]">
                    <svg
                      className="bento-needle w-6 h-6"
                      data-target-rot="135"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
                      <path d="M9 7h6M9 11h4" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-[#C2A673]/80 px-3 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20"
                  >
                    105° E · SKILLS
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  إتقان القطعة والترجمة والمقال
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed">
                  ورش عمل أسبوعية متخصصة لتفكيك نصوص الفهم الصعبة وبناء مفردات قوية تجعل أسئلة المهارات مضمونة الدرجة.
                </p>
              </article>

              {/* Bento Card 4 (7 cols) */}
              <article className="bento-card md:col-span-7 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden group">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#C2A673]/15 border border-[#C2A673]/30 flex items-center justify-center text-[#C2A673]">
                    <svg
                      className="bento-needle w-6 h-6"
                      data-target-rot="180"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
                      <path d="m9 12 2 2 4-4" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-[#C2A673]/80 px-3 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20"
                  >
                    120° E · PROTECTION
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  مشاهدة محمية وحلول نموذجية منظمة
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed max-w-xl">
                  مشغل فيديو مخصص بعلامة مائية ذكية وبوابة واجبات مرتبطة بشرط اجتياز المحاضرة لضمان التسلسل التعليمي الصحيح، ومتاح لك في أي وقت.
                </p>
                <div className="mt-6 pt-5 border-t border-[#C2A673]/15 flex items-center justify-between text-xs font-bold text-sub">
                  <span>متاح على مدار الساعة عبر المنصة</span>
                  <span dir="ltr" className="font-mono text-[#C2A673]">24/7 ONLINE ACCESS</span>
                </div>
              </article>
            </div>
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="divider-gold" />
        </div>

        {/* ==================== SECTION C: LIVE COURSES CATALOG — S (180°) ==================== */}
        <section
          id="sec-south"
          data-dir="S"
          data-label="الوجهات"
          data-deg="180°"
          className="relative py-20 sm:py-28 px-4 sm:px-6"
        >
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-12 space-y-4">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1 rounded-full border border-[#C2A673]/35 bg-[#C2A673]/10">
                <span dir="ltr" className="font-mono text-xs font-bold text-gold-adaptive">
                  180° S · DESTINATIONS
                </span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black leading-[1.38] text-main">
                اختر <span className="gold-gradient-text">وجهتك الدراسية</span>
              </h2>
              <p className="text-sub text-sm sm:text-base leading-relaxed font-medium">
                مسارات أكاديمية مصممة بدقة لكل صف ثانوي، بمحتوى متكامل يواكب أحدث مواصفات الورقة الامتحانية.
              </p>
            </div>

            {/* Luxury Gold Filter Pills (Grade / Education Type / Dynamic Academic Track) */}
            <div className="surface-card rounded-3xl p-4 sm:p-5 mb-10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#C2A673]">
                  <Filter className="w-4 h-4" />
                  <span>تصفية الوجهات الدراسية</span>
                </div>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-sub hover:text-[#C2A673] transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>إعادة ضبط الفلاتر</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleGradeChange('all')}
                  className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-all border ${
                    selectedGrade === 'all'
                      ? 'btn-gold border-transparent'
                      : 'border-[#C2A673]/25 bg-[#C2A673]/[0.06] text-sub hover:border-[#C2A673]/60 hover:text-main'
                  }`}
                >
                  جميع الصفوف
                </button>
                {GRADE_LEVEL_OPTIONS.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => handleGradeChange(g.value)}
                    className={`px-4 py-2 rounded-xl text-xs font-extrabold transition-all border ${
                      selectedGrade === g.value
                        ? 'btn-gold border-transparent'
                        : 'border-[#C2A673]/25 bg-[#C2A673]/[0.06] text-sub hover:border-[#C2A673]/60 hover:text-main'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[#C2A673]/15">
                <span className="text-[11px] font-bold text-dim ml-1">نوع التعليم:</span>
                <button
                  type="button"
                  onClick={() => setSelectedEduType('all')}
                  className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                    selectedEduType === 'all'
                      ? 'bg-[#C2A673]/20 border-[#C2A673] text-main'
                      : 'border-[#C2A673]/20 text-sub hover:border-[#C2A673]/50'
                  }`}
                >
                  الكل
                </button>
                {EDUCATION_TYPE_OPTIONS.map((e) => (
                  <button
                    key={e.value}
                    type="button"
                    onClick={() => setSelectedEduType(e.value)}
                    className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                      selectedEduType === e.value
                        ? 'bg-[#C2A673]/20 border-[#C2A673] text-main'
                        : 'border-[#C2A673]/20 text-sub hover:border-[#C2A673]/50'
                    }`}
                  >
                    {e.label}
                  </button>
                ))}

                {activeTracks.length > 0 && selectedGrade !== '1sec' && (
                  <>
                    <span className="hidden sm:inline-block h-4 w-px bg-[#C2A673]/25 mx-1.5" />
                    <span className="text-[11px] font-bold text-dim ml-1">الشعبة:</span>
                    <button
                      type="button"
                      onClick={() => setSelectedTrack('all')}
                      className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                        selectedTrack === 'all'
                          ? 'bg-[#C2A673]/20 border-[#C2A673] text-main'
                          : 'border-[#C2A673]/20 text-sub hover:border-[#C2A673]/50'
                      }`}
                    >
                      كل الشُعب
                    </button>
                    {activeTracks.map((track) => (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => setSelectedTrack(track.id)}
                        className={`px-3.5 py-1.5 rounded-lg text-[11px] font-bold transition-all border ${
                          selectedTrack === track.id
                            ? 'bg-[#C2A673]/20 border-[#C2A673] text-main'
                            : 'border-[#C2A673]/20 text-sub hover:border-[#C2A673]/50'
                        }`}
                      >
                        {track.label}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>

            {/* Course Grid / Luxury Gold Skeletons / Empty State */}
            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="surface-card rounded-3xl p-7 animate-pulse space-y-5"
                  >
                    <div className="aspect-video rounded-2xl bg-[#C2A673]/10" />
                    <div className="flex justify-between">
                      <div className="h-6 w-28 rounded-lg bg-[#C2A673]/15" />
                      <div className="h-6 w-16 rounded-lg bg-[#C2A673]/10" />
                    </div>
                    <div className="h-6 w-3/4 rounded-lg bg-[#C2A673]/15" />
                    <div className="h-12 w-full rounded-lg bg-[#C2A673]/10" />
                    <div className="pt-4 border-t border-[#C2A673]/15 flex justify-between items-center">
                      <div className="h-7 w-20 rounded-lg bg-[#C2A673]/15" />
                      <div className="h-10 w-28 rounded-xl bg-[#C2A673]/20" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredCourses.length === 0 ? (
              <div className="surface-card rounded-3xl p-10 sm:p-14 text-center space-y-4">
                <div className="w-16 h-16 mx-auto rounded-2xl bg-[#C2A673]/10 border border-[#C2A673]/30 flex items-center justify-center text-[#C2A673]">
                  <BookOpen className="w-7 h-7" />
                </div>
                <h3 className="text-xl font-black text-main">
                  {hasActiveFilter
                    ? 'لا توجد كورسات مطابقة للفلاتر الحالية'
                    : 'جاري تجهيز الوجهات الدراسية قريبًا'}
                </h3>
                <p className="text-sm text-sub max-w-md mx-auto leading-relaxed">
                  {hasActiveFilter
                    ? 'جرّب تغيير الصف الدراسي أو الشعبة أو إعادة ضبط الفلاتر لعرض جميع الكورسات المتاحة.'
                    : 'سجّل حسابك الآن لتكون أول من يصل إلى المحاضرات التأسيسية فور نشرها.'}
                </p>
                {hasActiveFilter ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="btn-outline-gold px-6 py-2.5 rounded-xl text-sm inline-flex items-center gap-2"
                  >
                    <RotateCcw className="w-4 h-4 text-[#C2A673]" />
                    <span>عرض جميع الكورسات</span>
                  </button>
                ) : (
                  <Link
                    to={isAuthenticated ? (isStaff ? '/teacher/courses' : '/student') : '/register'}
                    className="btn-gold px-6 py-3 rounded-xl text-sm inline-flex items-center gap-2"
                  >
                    <span>
                      {isAuthenticated
                        ? isStaff
                          ? 'إضافة أول كورس'
                          : 'الانتقال إلى بوابة الطالب'
                        : 'أنشئ حسابك مجانًا'}
                    </span>
                    <CtaCompassIcon subtleBg />
                  </Link>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
                {filteredCourses.map((course) => {
                  const isFeatured = course.grade_level === '3sec';
                  const courseHref = isAuthenticated
                    ? `/student/courses/${course.id}`
                    : `/course/${course.id}`;

                  return (
                    <article
                      key={course.id}
                      className={`course-card-anim course-card surface-card rounded-3xl p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden ${
                        isFeatured ? 'ring-1 ring-[#C2A673]/50' : ''
                      }`}
                    >
                      {isFeatured && (
                        <div className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-transparent via-[#C2A673] to-transparent" />
                      )}

                      <CompassWatermark featured={isFeatured} />

                      <div className="relative z-10">
                        {/* Optional Thumbnail */}
                        {course.thumbnail_url && (
                          <div className="relative aspect-video w-full rounded-2xl overflow-hidden mb-5 border border-[#C2A673]/20 bg-[#0B0B0D]">
                            <img
                              src={course.thumbnail_url}
                              alt={course.title}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0B0D]/70 via-transparent to-transparent" />
                          </div>
                        )}

                        {/* Coordinate Badge */}
                        <div className="flex items-center justify-between gap-2 mb-5">
                          <span
                            dir="ltr"
                            className={`font-mono text-xs font-bold px-3 py-1.5 rounded-xl ${
                              isFeatured
                                ? 'bg-[#C2A673] text-[#0B0B0D]'
                                : 'bg-[#C2A673]/15 border border-[#C2A673]/35 text-[#C2A673]'
                            }`}
                          >
                            {getGradeCoordinateBadge(course.grade_level)}
                          </span>
                          <span
                            className={`text-xs font-bold ${
                              isFeatured ? 'text-[#C2A673] font-extrabold' : 'text-dim'
                            }`}
                          >
                            {isFeatured ? 'الأكثر طلبًا ★' : getGradeLabel(course.grade_level)}
                          </span>
                        </div>

                        <h3 className="text-xl sm:text-2xl font-black text-main mb-2 leading-snug">
                          {course.title}
                        </h3>
                        {course.description && (
                          <p className="text-sm text-sub leading-relaxed mb-5 line-clamp-3">
                            {course.description}
                          </p>
                        )}

                        {/* Metadata Pills */}
                        <div className="flex flex-wrap items-center gap-2 mb-6">
                          {course.has_free_preview && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-extrabold px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400">
                              <Sparkles className="w-3 h-3" />
                              <span>حصة مجانية متاحة</span>
                            </span>
                          )}
                          {course.education_type && (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20 text-sub">
                              {getEducationTypeLabel(course.education_type)}
                            </span>
                          )}
                          {course.academic_track && (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#C2A673]/10 border border-[#C2A673]/20 text-gold-adaptive">
                              {getTrackLabel(course.academic_track, tenant.settings.academic_tracks)}
                            </span>
                          )}
                        </div>

                        {/* Counts */}
                        <div className="flex items-center gap-4 text-xs font-bold text-sub mb-6 tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            <BookOpen className="w-4 h-4 text-[#C2A673]" />
                            <span>{course.lessons_count} محاضرة</span>
                          </span>
                          <span className="inline-flex items-center gap-1.5">
                            <ClipboardCheck className="w-4 h-4 text-[#C2A673]" />
                            <span>{course.assessments_count} اختبار وواجب</span>
                          </span>
                        </div>
                      </div>

                      <div className="relative z-10 pt-5 border-t border-[#C2A673]/20 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-dim font-semibold">قيمة الكورس</div>
                          <div
                            className={`text-lg font-black tabular-nums ${
                              isFeatured ? 'text-[#C2A673]' : 'text-main'
                            }`}
                          >
                            {course.price > 0 ? formatEgyptianCurrency(course.price) : 'مجاني'}
                          </div>
                        </div>

                        <Link
                          to={courseHref}
                          className={`${
                            isFeatured ? 'btn-gold' : 'btn-outline-gold'
                          } px-4 py-2.5 rounded-xl inline-flex items-center gap-2 text-sm shrink-0`}
                        >
                          <span>{isAuthenticated ? 'دخول الكورس' : 'استكشف المسار'}</span>
                          <CtaCompassIcon subtleBg={isFeatured} />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="divider-gold" />
        </div>

        {/* ==================== SECTION D: BOLD CTA — W (270°) & FOOTER ==================== */}
        <section
          id="sec-west"
          data-dir="W"
          data-label="ابدأ رحلتك"
          data-deg="270°"
          className="relative pt-20 pb-28 sm:pt-28 sm:pb-24 px-4 sm:px-6"
        >
          <div className="max-w-5xl mx-auto">
            <div className="surface-card relative rounded-[2rem] p-7 sm:p-12 md:p-16 overflow-hidden">
              <span className="corner-bracket corner-tl" />
              <span className="corner-bracket corner-tr" />
              <span className="corner-bracket corner-bl" />
              <span className="corner-bracket corner-br" />

              <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[520px] h-[220px] bg-[#C2A673]/15 blur-3xl rounded-full pointer-events-none" />

              <div className="relative z-10 space-y-8">
                {/* Signature Logo-Inspired "THE —" Animated Gold Divider */}
                <div dir="ltr" className="flex items-center gap-3 sm:gap-5 min-w-0">
                  <span className="font-mono text-[11px] sm:text-sm font-bold tracking-[0.16em] sm:tracking-[0.22em] text-gold-adaptive shrink-0">
                    270° W · THE COMPASS
                  </span>
                  <div className="flex-1 min-w-[40px] h-2 sm:h-2.5 rounded-full bg-[#C2A673]/15 overflow-hidden">
                    <div
                      id="cta-extending-bar"
                      className="w-full h-full rounded-full bg-gradient-to-r from-[#C2A673] via-[#DCC496] to-[#C2A673] origin-left will-change-transform"
                    />
                  </div>
                </div>

                <div className="text-right space-y-4 max-w-2xl">
                  <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-main leading-[1.38]">
                    حدّد وجهتك اليوم..
                    <span className="block gold-gradient-text mt-1">
                      وابدأ رحلتك نحو الدرجة النهائية
                    </span>
                  </h2>
                  <p className="text-sub text-base sm:text-lg leading-relaxed font-medium">
                    انضم الآن إلى طلاب{' '}
                    <strong dir="ltr" className="text-main">
                      THE COMPASS IN ENGLISH
                    </strong>
                    . سجّل حسابك في أقل من دقيقة وابدأ متابعة المحاضرات والاختبارات بخطة واضحة.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <Link
                    to={isAuthenticated ? (isStaff ? '/teacher' : '/student') : '/register'}
                    className="magnetic-cta-static btn-gold px-8 py-4 rounded-2xl inline-flex items-center gap-3 text-base sm:text-lg cursor-pointer"
                  >
                    <span>
                      {isAuthenticated
                        ? isStaff
                          ? 'فتح لوحة المعلم'
                          : 'الانتقال إلى كورساتي'
                        : 'سجّل الآن مجانًا'}
                    </span>
                    <CtaCompassIcon subtleBg />
                  </Link>
                </div>
              </div>
            </div>

            {/* Minimal Brand Signature Footer */}
            <footer className="mt-14 pt-8 border-t border-[#C2A673]/20 flex flex-col sm:flex-row items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div dir="ltr" className="w-16 h-16 shrink-0 flex items-center justify-center">
                  {tenant.logo_url ? (
                    <img
                      src={tenant.logo_url}
                      alt={tenant.brand_name}
                      className="w-14 h-14 rounded-xl object-cover border border-[#C2A673]/30"
                    />
                  ) : (
                    <CompassLogoSVG className="w-full h-auto" />
                  )}
                </div>
                <div className="text-right">
                  <div dir="ltr" className="text-sm font-extrabold tracking-[0.12em] text-main">
                    THE COMPASS IN ENGLISH
                  </div>
                  <div className="text-xs font-semibold text-sub mt-0.5">
                    {teacherName} — جميع الحقوق محفوظة © {new Date().getFullYear()}
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-4">
                {(hero.facebook_url || hero.youtube_url) && (
                  <div className="flex items-center gap-2">
                    {hero.facebook_url && (
                      <a
                        href={hero.facebook_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-9 h-9 rounded-xl border border-[#C2A673]/25 hover:border-[#C2A673] bg-[#C2A673]/5 hover:bg-[#C2A673]/15 text-[#C2A673] flex items-center justify-center transition-colors"
                        aria-label="صفحة فيسبوك"
                      >
                        <Facebook className="w-4 h-4" />
                      </a>
                    )}
                    {hero.youtube_url && (
                      <a
                        href={hero.youtube_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-9 h-9 rounded-xl border border-[#C2A673]/25 hover:border-[#C2A673] bg-[#C2A673]/5 hover:bg-[#C2A673]/15 text-[#C2A673] flex items-center justify-center transition-colors"
                        aria-label="قناة يوتيوب"
                      >
                        <Youtube className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}

                <div dir="ltr" className="font-mono text-[11px] text-dim flex items-center gap-3">
                  <span>N 000°</span>
                  <span className="text-[#C2A673]/40">·</span>
                  <span>E 090°</span>
                  <span className="text-[#C2A673]/40">·</span>
                  <span>S 180°</span>
                  <span className="text-[#C2A673]/40">·</span>
                  <span>W 270°</span>
                </div>
              </div>
            </footer>
          </div>
        </section>
      </main>
    </div>
  );
};

export const LandingPage: React.FC = () => {
  return (
    <ThemeShell>
      <ShazlyLandingContent />
    </ThemeShell>
  );
};

export default LandingPage;
