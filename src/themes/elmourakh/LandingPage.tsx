import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowLeft,
  BookOpen,
  FileCheck2,
  Filter,
  PlayCircle,
  Sparkles,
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
  getTenantGradeOptions,
  getTrackLabel,
  gradeSupportsTracks,
} from '@/core/utils/egyptianAcademic';
import { ElmourakhSignatureLogo } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';
import { hasPlayedElmourakhIntro } from '@/themes/elmourakh/components/ElmourakhIntroOverlay';
import {
  buildSignatureRevealTimeline,
  createEmberParticleSystem,
} from '@/themes/elmourakh/utils/signatureTimeline';
import ThemeShell from '@/themes/elmourakh/ThemeShell';
import teacherPortraitCutout from '@/themes/elmourakh/assets/teacher-portrait.webp';

gsap.registerPlugin(ScrollTrigger);

const GRADE_ROMAN_BADGES: Record<GradeLevel, { roman: string; code: string }> = {
  '1prep': { roman: 'I', code: '1PREP' },
  '2prep': { roman: 'II', code: '2PREP' },
  '3prep': { roman: 'III', code: '3PREP' },
  '1sec': { roman: 'IV', code: '1SEC' },
  '2sec': { roman: 'V', code: '2SEC' },
  '3sec': { roman: 'VI', code: '3SEC' },
};

const MapWatermark: React.FC<{ featured?: boolean }> = ({ featured = false }) => (
  <svg
    className={`map-watermark absolute -bottom-12 -left-12 w-44 h-44 text-[#F59E0B] pointer-events-none ${
      featured ? 'opacity-[0.09]' : 'opacity-[0.06]'
    }`}
    viewBox="0 0 120 120"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    aria-hidden="true"
  >
    <circle cx="60" cy="60" r="50" />
    <circle cx="60" cy="60" r="36" strokeDasharray="4 4" />
    <ellipse cx="60" cy="60" rx="50" ry="22" />
    <ellipse cx="60" cy="60" rx="22" ry="50" />
    <line x1="10" y1="60" x2="110" y2="60" />
    <line x1="60" y1="10" x2="60" y2="110" />
  </svg>
);

export const LandingPage: React.FC = () => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff } = useAuth();

  const pageRef = useRef<HTMLElement>(null);
  const heroEmberCanvasRef = useRef<HTMLCanvasElement>(null);
  const bgMohamedRef = useRef<HTMLDivElement>(null);
  const bgSaidRef = useRef<HTMLDivElement>(null);
  const heroLockupRef = useRef<HTMLDivElement>(null);

  // Floating Chronometer HUD Refs
  const hudRingRef = useRef<SVGCircleElement>(null);
  const hudAstrolabeRef = useRef<SVGGElement>(null);
  const hudRomanRef = useRef<HTMLSpanElement>(null);
  const hudCenterRomanRef = useRef<HTMLSpanElement>(null);
  const hudTitleRef = useRef<HTMLSpanElement>(null);
  const hudPctRef = useRef<HTMLSpanElement>(null);
  const activeChapterIdxRef = useRef<number>(0);

  const [introDone, setIntroDone] = useState<boolean>(() => hasPlayedElmourakhIntro());
  const [gradeFilter, setGradeFilter] = useState<GradeLevel | 'all'>('all');
  const [eduFilter, setEduFilter] = useState<EducationType | 'all'>('all');
  const [trackFilter, setTrackFilter] = useState<string>('all');

  usePageSeo({
    title:
      tenant.settings.seo?.meta_title?.trim() ||
      `${tenant.brand_name} — أستاذ الدراسات الاجتماعية والتاريخ`,
    description:
      tenant.settings.seo?.meta_description?.trim() ||
      tenant.hero_config.bio?.trim() ||
      `المنصة الرسمية للأستاذ محمد سعيد (المؤرخ) لتدريس الدراسات الاجتماعية والتاريخ من الصف الأول الإعدادي حتى الثاني الثانوي.`,
    canonicalOrigin: resolveTenantCanonicalOrigin(tenant),
    canonicalPath: '/',
  });

  const tenantGradeOptions = useMemo(
    () => getTenantGradeOptions(tenant.settings.grade_levels),
    [tenant.settings.grade_levels]
  );

  const { data: courses = [], isLoading: coursesLoading } = useQuery<PublicCourseCatalogItem[]>({
    queryKey: ['public-courses-catalog', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_public_courses_catalog', {
        p_tenant_id: tenant.id,
      });
      if (error || !Array.isArray(data)) return [];
      return data as PublicCourseCatalogItem[];
    },
    staleTime: 60_000,
  });

  const activeTrackOptions = useMemo(() => {
    if (gradeFilter === 'all' || !gradeSupportsTracks(gradeFilter)) return [];
    return (tenant.settings.academic_tracks || []).filter(
      (t) => t.active && Array.isArray(t.grades) && t.grades.includes(gradeFilter)
    );
  }, [tenant.settings.academic_tracks, gradeFilter]);

  useEffect(() => {
    if (trackFilter !== 'all' && !activeTrackOptions.some((t) => t.id === trackFilter)) {
      setTrackFilter('all');
    }
  }, [activeTrackOptions, trackFilter]);

  const filteredCourses = useMemo(() => {
    return courses.filter((course) => {
      if (gradeFilter !== 'all' && course.grade_level !== gradeFilter) return false;
      if (eduFilter !== 'all' && course.education_type && course.education_type !== eduFilter) {
        return false;
      }
      if (
        trackFilter !== 'all' &&
        course.academic_track &&
        course.academic_track !== trackFilter
      ) {
        return false;
      }
      return true;
    });
  }, [courses, gradeFilter, eduFilter, trackFilter]);

  // Animate Hero entrance + Hero signature reveal right when intro completes (or immediately if returning visitor)
  useEffect(() => {
    if (!introDone || !pageRef.current) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        '.hero-stagger',
        { y: 26, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.78,
          stagger: 0.09,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );

      gsap.fromTo(
        '.hero-portrait-reveal',
        { y: 34, scale: 0.96, opacity: 0 },
        {
          y: 0,
          scale: 1,
          opacity: 1,
          duration: 0.95,
          delay: 0.1,
          ease: 'power3.out',
          clearProps: 'transform',
        }
      );

      if (heroLockupRef.current) {
        const tl = buildSignatureRevealTimeline(heroLockupRef.current);
        tl.delay(0.18);
      }
    }, pageRef);

    return () => ctx.revert();
  }, [introDone]);

  // Main GSAP ScrollTrigger Choreography, Parallax, Magnetic Buttons, Chronometer HUD & Embers
  useEffect(() => {
    const pageEl = pageRef.current;
    if (!pageEl) return;

    const embers = createEmberParticleSystem(heroEmberCanvasRef.current, 24);
    const isTouch = window.matchMedia('(pointer: coarse)').matches;
    const cleanups: Array<() => void> = [];

    const ctx = gsap.context(() => {
      // 1. Monumental Background Typography Pointer Parallax (Desktop)
      if (!isTouch && bgMohamedRef.current && bgSaidRef.current) {
        const moveMohX = gsap.quickTo(bgMohamedRef.current, 'x', {
          duration: 0.9,
          ease: 'power3.out',
        });
        const moveMohY = gsap.quickTo(bgMohamedRef.current, 'y', {
          duration: 0.9,
          ease: 'power3.out',
        });
        const moveSaidX = gsap.quickTo(bgSaidRef.current, 'x', {
          duration: 1.05,
          ease: 'power3.out',
        });
        const moveSaidY = gsap.quickTo(bgSaidRef.current, 'y', {
          duration: 1.05,
          ease: 'power3.out',
        });

        const handlePointerMove = (e: PointerEvent) => {
          if (window.scrollY > window.innerHeight * 1.15) return;
          const nx = e.clientX / window.innerWidth - 0.5;
          const ny = e.clientY / window.innerHeight - 0.5;
          moveMohX(nx * -34);
          moveMohY(ny * -18);
          moveSaidX(nx * 44);
          moveSaidY(ny * 22);
        };

        window.addEventListener('pointermove', handlePointerMove, { passive: true });
        cleanups.push(() => window.removeEventListener('pointermove', handlePointerMove));
      }

      // 2. Hero Ember Canvas Auto-Pause Offscreen
      embers.start();
      ScrollTrigger.create({
        trigger: '#sec-start',
        start: 'top bottom',
        end: 'bottom top',
        onEnter: () => embers.start(),
        onEnterBack: () => embers.start(),
        onLeave: () => embers.stop(),
        onLeaveBack: () => embers.stop(),
      });

      // 3. Magnetic CTA Buttons (Desktop)
      if (!isTouch) {
        pageEl.querySelectorAll<HTMLElement>('.magnetic-cta').forEach((btn) => {
          const moveX = gsap.quickTo(btn, 'x', { duration: 0.4, ease: 'power3.out' });
          const moveY = gsap.quickTo(btn, 'y', { duration: 0.4, ease: 'power3.out' });

          const onMove = (e: MouseEvent) => {
            const rect = btn.getBoundingClientRect();
            const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
            const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
            moveX(relX * 6);
            moveY(relY * 5);
          };
          const onLeave = () => {
            moveX(0);
            moveY(0);
          };

          btn.addEventListener('mousemove', onMove);
          btn.addEventListener('mouseleave', onLeave);
          cleanups.push(() => {
            btn.removeEventListener('mousemove', onMove);
            btn.removeEventListener('mouseleave', onLeave);
          });
        });
      }

      // 4. Floating Scroll-Driven Historical Chronometer HUD
      const hudRing = hudRingRef.current;
      const hudAstrolabe = hudAstrolabeRef.current;
      if (hudRing) {
        const ringLen = hudRing.getTotalLength();
        gsap.set(hudRing, { strokeDasharray: ringLen, strokeDashoffset: ringLen });
        gsap.to(hudRing, {
          strokeDashoffset: 0,
          ease: 'none',
          scrollTrigger: {
            trigger: pageEl,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 1,
            onUpdate: (self) => {
              if (hudPctRef.current) {
                hudPctRef.current.textContent = `${String(Math.round(self.progress * 100)).padStart(
                  2,
                  '0'
                )}%`;
              }
            },
          },
        });
      }

      if (hudAstrolabe) {
        gsap.set(hudAstrolabe, { svgOrigin: '30 30' });
        gsap.to(hudAstrolabe, {
          rotation: 180,
          ease: 'none',
          scrollTrigger: {
            trigger: pageEl,
            start: 'top top',
            end: 'bottom bottom',
            scrub: 1,
          },
        });
      }

      const chapters = Array.from(
        pageEl.querySelectorAll<HTMLElement>('section[data-roman]')
      );
      const updateChapterHud = (sec: HTMLElement, idx: number) => {
        activeChapterIdxRef.current = idx;
        const roman = sec.dataset.roman || 'I';
        const title = sec.dataset.title || 'البداية';
        if (hudRomanRef.current && hudRomanRef.current.textContent !== roman) {
          const targets = [hudRomanRef.current, hudTitleRef.current, hudCenterRomanRef.current].filter(
            Boolean
          );
          gsap.fromTo(
            targets,
            { y: 6, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.3, ease: 'power2.out' }
          );
        }
        if (hudRomanRef.current) hudRomanRef.current.textContent = roman;
        if (hudCenterRomanRef.current) hudCenterRomanRef.current.textContent = roman;
        if (hudTitleRef.current) hudTitleRef.current.textContent = title;
      };

      chapters.forEach((sec, idx) => {
        ScrollTrigger.create({
          trigger: sec,
          start: 'top 52%',
          end: 'bottom 52%',
          onEnter: () => updateChapterHud(sec, idx),
          onEnterBack: () => updateChapterHud(sec, idx),
        });
      });

      // 5. Methodology Bento Cards Reveal
      gsap.from('.bento-card', {
        y: 40,
        scale: 0.96,
        opacity: 0,
        duration: 0.78,
        stagger: 0.11,
        ease: 'power3.out',
        clearProps: 'transform',
        scrollTrigger: { trigger: '#sec-method', start: 'top 78%', once: true },
      });

      // 6. Fiery Gold Brush Divider Reveal in CTA
      const brushDivider = pageEl.querySelector('#cta-brush-divider');
      if (brushDivider) {
        gsap.fromTo(
          brushDivider,
          { scaleX: 0, svgOrigin: '0 9' },
          {
            scaleX: 1,
            duration: 1.15,
            ease: 'power3.inOut',
            scrollTrigger: { trigger: '#sec-join', start: 'top 80%', once: true },
          }
        );
      }
    }, pageRef);

    return () => {
      cleanups.forEach((fn) => fn());
      embers.destroy();
      ctx.revert();
    };
  }, []);

  // Sync ScrollTrigger whenever dynamic courses or filters change page height
  useEffect(() => {
    const timer = window.setTimeout(() => {
      ScrollTrigger.refresh();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [filteredCourses.length, coursesLoading, gradeFilter, eduFilter, trackFilter]);

  const handleHudClick = useCallback(() => {
    const pageEl = pageRef.current;
    if (!pageEl) return;
    const chapters = Array.from(pageEl.querySelectorAll<HTMLElement>('section[data-roman]'));
    if (chapters.length === 0) return;
    const nextIdx = (activeChapterIdxRef.current + 1) % chapters.length;
    chapters[nextIdx].scrollIntoView({ behavior: 'smooth' });
  }, []);

  const heroTeacherName = tenant.hero_config.teacher_name || 'أ. محمد سعيد — المؤرخ';
  const heroTeacherTitle =
    tenant.hero_config.teacher_title || 'أستاذ الدراسات الاجتماعية والتاريخ';
  const heroBio =
    tenant.hero_config.bio ||
    'مع أ. محمد سعيد (المؤرخ)، تتحول دروس الدراسات الاجتماعية والتاريخ من الصف الأول الإعدادي حتى الثاني الثانوي إلى رحلة بصرية وقصصية مشوّقة تربط الأحداث بالخرائط بوضوح تام لتصل إلى الدرجة النهائية بثقة.';
  const portraitSrc =
    tenant.hero_config.teacher_photo_url?.trim() || teacherPortraitCutout;
  const facebookUrl =
    tenant.hero_config.facebook_url?.trim() ||
    'https://www.facebook.com/profile.php?id=100071533150036';

  return (
    <ThemeShell enableIntro onIntroFinished={() => setIntroDone(true)}>
      {/* Floating Scroll-Driven Historical Chronometer HUD (Bottom-Left) */}
      <aside
        id="timeline-hud"
        onClick={handleHudClick}
        className="no-print fixed bottom-4 left-4 sm:bottom-6 sm:left-6 z-40 surface-glass rounded-2xl p-2 sm:p-2.5 pr-3.5 sm:pr-4 flex items-center gap-3 shadow-2xl cursor-pointer select-none group"
        title="انقر للانتقال إلى الفصل التالي"
      >
        <div className="flex flex-col text-right min-w-[96px] sm:min-w-[116px]">
          <div className="flex items-center justify-end gap-1.5">
            <span
              ref={hudRomanRef}
              dir="ltr"
              className="font-mono text-xs font-bold text-ember-adaptive"
            >
              I
            </span>
            <span className="text-[#F59E0B]/50 text-xs">·</span>
            <span ref={hudTitleRef} className="text-xs sm:text-[13px] font-extrabold text-main">
              البداية
            </span>
          </div>
          <div
            dir="ltr"
            className="flex items-center justify-end gap-1.5 mt-0.5 font-mono text-[10px] text-dim"
          >
            <span ref={hudPctRef}>00%</span>
            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B]" />
          </div>
        </div>

        <div
          dir="ltr"
          className="relative w-11 h-11 sm:w-[52px] sm:h-[52px] shrink-0 flex items-center justify-center"
        >
          <svg className="w-full h-full -rotate-90" viewBox="0 0 60 60" fill="none">
            <circle cx="30" cy="30" r="24" stroke="#F59E0B" strokeOpacity="0.2" strokeWidth="2.5" />
            <g
              ref={hudAstrolabeRef}
              stroke="#F59E0B"
              strokeOpacity="0.45"
              strokeWidth="1.2"
              strokeLinecap="round"
            >
              <line x1="30" y1="10" x2="30" y2="13.5" />
              <line x1="50" y1="30" x2="46.5" y2="30" />
              <line x1="30" y1="50" x2="30" y2="46.5" />
              <line x1="10" y1="30" x2="13.5" y2="30" />
              <line x1="44.1" y1="15.9" x2="41.8" y2="18.2" strokeOpacity="0.3" />
              <line x1="44.1" y1="44.1" x2="41.8" y2="41.8" strokeOpacity="0.3" />
              <line x1="15.9" y1="44.1" x2="18.2" y2="41.8" strokeOpacity="0.3" />
              <line x1="15.9" y1="15.9" x2="18.2" y2="18.2" strokeOpacity="0.3" />
            </g>
            <circle
              ref={hudRingRef}
              cx="30"
              cy="30"
              r="24"
              stroke="url(#hudRingGradEm)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <defs>
              <linearGradient
                id="hudRingGradEm"
                x1="0"
                y1="0"
                x2="60"
                y2="60"
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0%" stopColor="#FFE082" />
                <stop offset="50%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#E6681A" />
              </linearGradient>
            </defs>
          </svg>
          <span
            ref={hudCenterRomanRef}
            className="absolute font-mono text-[11px] font-bold text-ember-adaptive"
          >
            I
          </span>
        </div>
      </aside>

      <main ref={pageRef} id="page-wrapper" className="relative z-10">
        {/* ==================================================================== */}
        {/* SECTION A: CINEMATIC HERO (I · البداية) — BORDERLESS PORTRAIT        */}
        {/* ==================================================================== */}
        <section
          id="sec-start"
          data-roman="I"
          data-title="البداية"
          className="relative min-h-[94vh] flex items-center pt-28 pb-16 sm:pt-32 sm:pb-24 px-4 sm:px-6 overflow-hidden"
        >
          <div className="absolute inset-0 hero-ambient-glow pointer-events-none" />
          <canvas
            ref={heroEmberCanvasRef}
            className="absolute inset-0 w-full h-full pointer-events-none z-[1]"
            aria-hidden="true"
          />

          {/* Monumental Stacked Background Typography (Pointer Parallax) */}
          <div
            dir="ltr"
            className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none overflow-hidden z-[2]"
            aria-hidden="true"
          >
            <div
              ref={bgMohamedRef}
              className="hero-mono-white font-black tracking-[0.06em] text-[22vw] sm:text-[17vw] lg:text-[14.5vw] leading-[0.82] uppercase will-change-transform"
            >
              MOHAMED
            </div>
            <div
              ref={bgSaidRef}
              className="hero-mono-gold font-black tracking-[0.12em] text-[24vw] sm:text-[18.5vw] lg:text-[16vw] leading-[0.82] uppercase will-change-transform"
            >
              SAID
            </div>
          </div>

          <div className="max-w-7xl mx-auto w-full relative z-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">
            {/* Right Column (RTL Primary): Headline, Bio, CTAs & Metrics */}
            <div className="lg:col-span-6 space-y-6 sm:space-y-7 text-right order-2 lg:order-1">
              <div className="hero-stagger inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/10">
                <span className="w-2 h-2 rounded-full bg-[#F59E0B] animate-pulse" />
                <span className="text-xs sm:text-[13px] font-extrabold text-ember-adaptive">
                  المؤرخ في الدراسات الاجتماعية والتاريخ
                </span>
                <span
                  dir="ltr"
                  className="font-mono text-[10px] text-dim border-r border-[#F59E0B]/30 pr-2"
                >
                  CH. I
                </span>
              </div>

              <h1 className="hero-stagger text-3xl sm:text-5xl xl:text-[3.4rem] font-black leading-[1.24] tracking-tight text-main">
                {tenant.hero_config.headline ? (
                  tenant.hero_config.headline
                ) : (
                  <>
                    التاريخ لا يُحفظ..
                    <span className="block mt-1 ember-gradient-text">
                      بل يُعاش وتُفهم تفاصيله
                    </span>
                  </>
                )}
              </h1>

              <p className="hero-stagger text-sm sm:text-lg text-sub leading-relaxed max-w-xl font-medium">
                {heroBio}
              </p>

              <div className="hero-stagger flex flex-wrap items-center gap-3.5 sm:gap-4 pt-1">
                {isAuthenticated ? (
                  <Link
                    to={isStaff ? '/teacher' : '/student'}
                    className="magnetic-cta btn-ember px-7 py-3.5 sm:py-4 rounded-2xl inline-flex items-center gap-3 text-sm sm:text-base cursor-pointer"
                  >
                    <span>{isStaff ? 'الدخول إلى لوحة المعلم' : 'الدخول إلى كورساتي'}</span>
                    <ArrowLeft className="w-5 h-5" />
                  </Link>
                ) : (
                  <Link
                    to="/register"
                    className="magnetic-cta btn-ember px-7 py-3.5 sm:py-4 rounded-2xl inline-flex items-center gap-3 text-sm sm:text-base cursor-pointer"
                  >
                    <span>ابدأ رحلتك الدراسية الآن</span>
                    <ArrowLeft className="w-5 h-5" />
                  </Link>
                )}

                <a
                  href="#sec-courses"
                  className="magnetic-cta btn-outline-ember px-6 py-3.5 sm:py-4 rounded-2xl inline-flex items-center gap-2.5 text-sm sm:text-base cursor-pointer"
                >
                  <span>استكشف الكورسات</span>
                  <PlayCircle className="w-4 h-4 text-[#F59E0B]" />
                </a>
              </div>

              <div className="hero-stagger grid grid-cols-3 gap-4 pt-6 border-t border-[#F59E0B]/20 max-w-lg tabular-nums">
                <div>
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-ember-adaptive text-right"
                  >
                    1ع – 2ث
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    إعدادي وثانوي
                  </div>
                </div>
                <div className="border-r border-[#F59E0B]/20 pr-4">
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-ember-adaptive text-right"
                  >
                    100%
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    خرائط وسرد بصري
                  </div>
                </div>
                <div className="border-r border-[#F59E0B]/20 pr-4">
                  <div
                    dir="ltr"
                    className="font-mono text-xl sm:text-3xl font-bold text-ember-adaptive text-right"
                  >
                    {courses.length > 0 ? `+${courses.length}` : 'LIVE'}
                  </div>
                  <div className="text-[11px] sm:text-sm font-semibold text-sub mt-0.5">
                    {courses.length > 0 ? 'كورس متاح الآن' : 'متابعة واختبارات'}
                  </div>
                </div>
              </div>
            </div>

            {/* Left Column (RTL Secondary): Free-Standing Borderless Cutout Portrait + Floating Signature */}
            <div className="lg:col-span-6 flex flex-col items-center justify-center relative order-1 lg:order-2">
              <div className="hero-portrait-reveal relative w-full max-w-[520px] flex flex-col items-center">
                {/* Warm Fiery Ember Rim Halo Behind the Teacher's Shoulders */}
                <div
                  className="pointer-events-none absolute top-10 sm:top-14 left-1/2 -translate-x-1/2 w-[280px] sm:w-[390px] h-[280px] sm:h-[390px] rounded-full bg-gradient-to-tr from-[#E6681A]/30 via-[#F59E0B]/22 to-[#FFE082]/15 blur-3xl"
                  aria-hidden="true"
                />

                {/* Faint Antique Cartographic Ring Behind Silhouette */}
                <svg
                  className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 w-[310px] sm:w-[440px] h-[310px] sm:h-[440px] text-[#F59E0B] opacity-[0.14]"
                  viewBox="0 0 240 240"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="0.9"
                  aria-hidden="true"
                >
                  <circle cx="120" cy="120" r="108" strokeDasharray="3 7" />
                  <circle cx="120" cy="120" r="84" strokeOpacity="0.6" />
                  <line x1="120" y1="8" x2="120" y2="232" strokeDasharray="3 8" strokeOpacity="0.4" />
                  <line x1="8" y1="120" x2="232" y2="120" strokeDasharray="3 8" strokeOpacity="0.4" />
                </svg>

                {/* Borderless Free-Standing Transparent Portrait */}
                <img
                  src={portraitSrc}
                  alt={heroTeacherName}
                  loading="eager"
                  fetchPriority="high"
                  className="relative z-10 w-[290px] sm:w-[390px] lg:w-[445px] h-auto object-contain select-none pointer-events-none drop-shadow-[0_26px_42px_rgba(0,0,0,0.55)]"
                />

                {/* Layered Animated Signature Lockup Floating Directly Below / Over Lower Fade */}
                <div className="relative z-20 -mt-16 sm:-mt-20 flex flex-col items-center">
                  <ElmourakhSignatureLogo
                    size="hero"
                    subtitle={heroTeacherTitle}
                    lockupRef={heroLockupRef}
                  />

                  {/* Subtle Subject Pillars Strip */}
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] sm:text-xs font-extrabold">
                    <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10 border border-[#F59E0B]/25 text-main">
                      تاريخ
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10 border border-[#F59E0B]/25 text-main">
                      جغرافيا
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10 border border-[#F59E0B]/25 text-main">
                      خرائط تفاعلية
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-ember-adaptive">
                      مراجعات نهائية
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION B: METHODOLOGY BENTO GRID (II · أسلوب السرد)                  */}
        {/* ==================================================================== */}
        <section
          id="sec-method"
          data-roman="II"
          data-title="أسلوب السرد"
          className="relative py-20 sm:py-28 px-4 sm:px-6"
        >
          <div className="max-w-7xl mx-auto">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 sm:mb-14">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2.5 px-3.5 py-1 rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/10">
                  <span dir="ltr" className="font-mono text-xs font-bold text-ember-adaptive">
                    CHAPTER II · STORYTELLING
                  </span>
                </div>
                <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-main">
                  منهجية <span className="ember-gradient-text">السرد والخرائط</span>
                </h2>
              </div>
              <p className="text-sub max-w-md text-sm sm:text-base leading-relaxed font-medium">
                نحوّل المعلومة التاريخية والجغرافية من سطور جافة إلى مشاهد حية مترابطة، تُفهم من أول
                مرة وتُستحضر فوراً في الامتحان.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-5 sm:gap-6">
              <article className="bento-card md:col-span-7 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-ember-adaptive">
                    <BookOpen className="w-6 h-6" />
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-ember-adaptive/85 px-3 py-1 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20"
                  >
                    01 · NARRATIVE
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  السرد القصصي للأحداث والمعارك
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed max-w-xl">
                  تحويل كل درس تاريخي إلى قصة سينمائية متماسكة الأسباب والنتائج، لتعيش تفاصيل المعارك
                  والقرارات بدل الحفظ الصمّ الذي يُنسى قبل الامتحان.
                </p>
                <div className="mt-6 pt-5 border-t border-[#F59E0B]/15 flex flex-wrap gap-2.5 text-xs font-bold text-ember-adaptive">
                  <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10">ربط السبب بالنتيجة</span>
                  <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10">مشاهد بصرية شارحة</span>
                  <span className="px-3 py-1 rounded-full bg-[#F59E0B]/10">فهم عميق للمقالي</span>
                </div>
              </article>

              <article className="bento-card md:col-span-5 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-ember-adaptive">
                    <svg
                      className="w-6 h-6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
                      <line x1="9" y1="3" x2="9" y2="18" />
                      <line x1="15" y1="6" x2="15" y2="21" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-ember-adaptive/85 px-3 py-1 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20"
                  >
                    02 · CARTOGRAPHY
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  خرائط جغرافية تفاعلية ومبصّرة
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed">
                  تثبيت المواقع والتضاريس والأقاليم المناخية بالعين عبر خرائط ملونة وواضحة تضمن لك
                  الدرجة الكاملة في سؤال الخريطة بكل سهولة.
                </p>
              </article>

              <article className="bento-card md:col-span-5 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-ember-adaptive">
                    <svg
                      className="w-6 h-6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="9.5" />
                      <polyline points="12 7 12 12 15.5 14" />
                    </svg>
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-ember-adaptive/85 px-3 py-1 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20"
                  >
                    03 · TIMELINES
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  خطوط زمنية وملازم ذكية
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed">
                  مذكرات PDF منظّمة بخطوط زمنية ومقارنات مركّزة تربط التواريخ والشخصيات التاريخية
                  ببعضها في صفحات معدودة وسريعة المراجعة.
                </p>
              </article>

              <article className="bento-card md:col-span-7 surface-card rounded-3xl p-7 sm:p-8 relative overflow-hidden">
                <div className="flex items-start justify-between gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-[#F59E0B]/15 border border-[#F59E0B]/30 flex items-center justify-center text-ember-adaptive">
                    <FileCheck2 className="w-6 h-6" />
                  </div>
                  <span
                    dir="ltr"
                    className="font-mono text-xs font-bold text-ember-adaptive/85 px-3 py-1 rounded-lg bg-[#F59E0B]/10 border border-[#F59E0B]/20"
                  >
                    04 · ASSESSMENT
                  </span>
                </div>
                <h3 className="text-xl sm:text-2xl font-extrabold text-main mb-3">
                  اختبارات إلكترونية ومتابعة دورية
                </h3>
                <p className="text-sub text-sm sm:text-base leading-relaxed max-w-xl">
                  امتحانات دورية بعد كل درس ووحدة بنظام الامتحانات الحديثة مع تصحيح فوري وتصحيح
                  دقيق للأسئلة المقالية وتقارير متابعة لولي الأمر.
                </p>
                <div className="mt-6 pt-5 border-t border-[#F59E0B]/15 flex items-center justify-between text-xs font-bold text-sub">
                  <span>متابعة أسبوعية + بنوك أسئلة شاملة</span>
                  <span dir="ltr" className="font-mono text-ember-adaptive">
                    LIVE TRACKING
                  </span>
                </div>
              </article>
            </div>
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION C: LIVE SUPABASE COURSES CATALOG (III · الصفوف الدراسية)      */}
        {/* ==================================================================== */}
        <section
          id="sec-courses"
          data-roman="III"
          data-title="الصفوف الدراسية"
          className="relative py-20 sm:py-28 px-4 sm:px-6"
        >
          <div className="max-w-7xl mx-auto">
            <div className="text-center max-w-2xl mx-auto mb-10 sm:mb-12 space-y-4">
              <div className="inline-flex items-center gap-2.5 px-3.5 py-1 rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/10">
                <span dir="ltr" className="font-mono text-xs font-bold text-ember-adaptive">
                  CHAPTER III · ACADEMIC COURSES
                </span>
              </div>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-main">
                اختر <span className="ember-gradient-text">صفّك الدراسي</span>
              </h2>
              <p className="text-sub text-sm sm:text-base leading-relaxed font-medium">
                مسارات متكاملة من الصف الأول الإعدادي حتى الثاني الثانوي — شرح تفصيلي، خرائط،
                مذكرات، واختبارات إلكترونية شاملة.
              </p>
            </div>

            {/* Dynamic Grade, Education Type & Track Filters */}
            <div className="surface-card rounded-2xl p-4 sm:p-5 mb-8 sm:mb-10 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sub ml-1">
                  <Filter className="w-3.5 h-3.5 text-[#F59E0B]" />
                  <span>الصف الدراسي:</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGradeFilter('all');
                    setTrackFilter('all');
                  }}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                    gradeFilter === 'all'
                      ? 'btn-ember'
                      : 'border border-[#F59E0B]/25 text-sub hover:border-[#F59E0B]/60 hover:text-main'
                  }`}
                >
                  جميع الصفوف
                </button>
                {tenantGradeOptions.map((g) => (
                  <button
                    key={g.value}
                    type="button"
                    onClick={() => {
                      setGradeFilter(g.value);
                      if (!gradeSupportsTracks(g.value)) setTrackFilter('all');
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold transition-all cursor-pointer ${
                      gradeFilter === g.value
                        ? 'btn-ember'
                        : 'border border-[#F59E0B]/25 text-sub hover:border-[#F59E0B]/60 hover:text-main'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#F59E0B]/15">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold text-dim">النظام:</span>
                  <button
                    type="button"
                    onClick={() => setEduFilter('all')}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      eduFilter === 'all'
                        ? 'bg-[#F59E0B]/20 text-ember-adaptive border border-[#F59E0B]/40'
                        : 'text-sub hover:text-main border border-transparent'
                    }`}
                  >
                    الكل
                  </button>
                  {EDUCATION_TYPE_OPTIONS.map((edu) => (
                    <button
                      key={edu.value}
                      type="button"
                      onClick={() => setEduFilter(edu.value)}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        eduFilter === edu.value
                          ? 'bg-[#F59E0B]/20 text-ember-adaptive border border-[#F59E0B]/40'
                          : 'text-sub hover:text-main border border-transparent'
                      }`}
                    >
                      {edu.label}
                    </button>
                  ))}
                </div>

                {activeTrackOptions.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-dim">الشعبة:</span>
                    <button
                      type="button"
                      onClick={() => setTrackFilter('all')}
                      className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        trackFilter === 'all'
                          ? 'bg-[#F59E0B]/20 text-ember-adaptive border border-[#F59E0B]/40'
                          : 'text-sub hover:text-main'
                      }`}
                    >
                      الكل
                    </button>
                    {activeTrackOptions.map((track) => (
                      <button
                        key={track.id}
                        type="button"
                        onClick={() => setTrackFilter(track.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                          trackFilter === track.id
                            ? 'bg-[#F59E0B]/20 text-ember-adaptive border border-[#F59E0B]/40'
                            : 'text-sub hover:text-main'
                        }`}
                      >
                        {track.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Live Courses Grid */}
            {coursesLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="surface-card rounded-3xl p-6 space-y-4 animate-pulse"
                  >
                    <div className="aspect-video rounded-2xl bg-[#F59E0B]/10" />
                    <div className="h-5 w-2/3 rounded-lg bg-[#F59E0B]/10" />
                    <div className="h-4 w-full rounded-lg bg-[#F59E0B]/5" />
                    <div className="h-10 w-full rounded-xl bg-[#F59E0B]/10" />
                  </div>
                ))}
              </div>
            ) : filteredCourses.length === 0 ? (
              <div className="surface-card rounded-3xl p-10 sm:p-14 text-center space-y-4">
                <div className="w-16 h-16 rounded-2xl bg-[#F59E0B]/10 border border-[#F59E0B]/25 text-ember-adaptive flex items-center justify-center mx-auto">
                  <BookOpen className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-black text-main">
                  {courses.length === 0
                    ? 'جاري تجهيز ونشر الكورسات قريباً'
                    : 'لا توجد كورسات مطابقة للفلاتر المختارة'}
                </h3>
                <p className="text-sm text-sub max-w-md mx-auto">
                  {courses.length === 0
                    ? 'أنشئ حسابك الآن لتصلك فور نزول أولى محاضرات أ. محمد سعيد (المؤرخ).'
                    : 'جرّب اختيار صف دراسي آخر أو عرض جميع الصفوف المتاحة.'}
                </p>
                {courses.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setGradeFilter('all');
                      setEduFilter('all');
                      setTrackFilter('all');
                    }}
                    className="btn-ember px-6 h-11 rounded-xl inline-flex items-center gap-2 text-sm cursor-pointer"
                  >
                    عرض جميع الكورسات
                  </button>
                ) : (
                  <Link
                    to={isAuthenticated ? (isStaff ? '/teacher/courses' : '/student') : '/register'}
                    className="btn-ember px-6 h-11 rounded-xl inline-flex items-center gap-2 text-sm"
                  >
                    <span>
                      {isStaff
                        ? 'إضافة أول كورس من لوحة المعلم'
                        : isAuthenticated
                        ? 'الذهاب إلى بوابة الطالب'
                        : 'سجّل حسابك الآن'}
                    </span>
                    <ArrowLeft className="w-4 h-4" />
                  </Link>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-7 items-stretch">
                {filteredCourses.map((course) => {
                  const isFeatured = course.grade_level === '3prep';
                  const badgeMeta = GRADE_ROMAN_BADGES[course.grade_level] || {
                    roman: 'I',
                    code: course.grade_level.toUpperCase(),
                  };
                  const courseHref = isStaff
                    ? `/teacher/courses/${course.id}`
                    : isAuthenticated
                    ? `/student/courses/${course.id}`
                    : `/course/${course.id}`;

                  return (
                    <article
                      key={course.id}
                      className={`course-card surface-card rounded-3xl p-6 flex flex-col justify-between relative overflow-hidden ${
                        isFeatured ? 'ring-1 ring-[#F59E0B]/55' : ''
                      }`}
                    >
                      {isFeatured && (
                        <div className="absolute top-0 inset-x-0 h-1.5 bg-gradient-to-r from-[#E6681A] via-[#F7B733] to-[#E6681A]" />
                      )}

                      <MapWatermark featured={isFeatured} />

                      <div className="relative z-10 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            dir="ltr"
                            className={`font-mono text-[11px] font-bold px-3 py-1 rounded-xl ${
                              isFeatured
                                ? 'bg-gradient-to-r from-[#F7B733] to-[#E6681A] text-[#0C0A09]'
                                : 'bg-[#F59E0B]/15 border border-[#F59E0B]/35 text-ember-adaptive'
                            }`}
                          >
                            {badgeMeta.roman} · {badgeMeta.code}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {course.has_free_preview && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-500 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/25">
                                <Sparkles className="w-3 h-3" />
                                <span>حصة مجانية</span>
                              </span>
                            )}
                            <span className="text-[11px] font-bold text-sub">
                              {getGradeLabel(course.grade_level, true)}
                            </span>
                          </div>
                        </div>

                        {course.thumbnail_url && (
                          <div className="aspect-video rounded-2xl overflow-hidden border border-[#F59E0B]/20 bg-black/40 relative">
                            <img
                              src={course.thumbnail_url}
                              alt={course.title}
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent pointer-events-none" />
                          </div>
                        )}

                        <div>
                          <h3 className="text-xl font-black text-main leading-snug">
                            {course.title}
                          </h3>
                          {course.description && (
                            <p className="text-xs sm:text-sm text-sub leading-relaxed mt-2 line-clamp-3">
                              {course.description}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-sub tabular-nums">
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F59E0B]/[0.08] border border-[#F59E0B]/20">
                            <PlayCircle className="w-3.5 h-3.5 text-[#F59E0B]" />
                            <span>{course.lessons_count} محتوى</span>
                          </span>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F59E0B]/[0.08] border border-[#F59E0B]/20">
                            <FileCheck2 className="w-3.5 h-3.5 text-[#F59E0B]" />
                            <span>{course.assessments_count} اختبار</span>
                          </span>
                          {course.education_type && (
                            <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/[0.06] text-dim">
                              {getEducationTypeLabel(course.education_type)}
                            </span>
                          )}
                          {course.academic_track && (
                            <span className="px-2.5 py-1 rounded-lg bg-[#F59E0B]/[0.06] text-dim">
                              {getTrackLabel(
                                course.academic_track,
                                tenant.settings.academic_tracks
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="relative z-10 mt-6 pt-4 border-t border-[#F59E0B]/15 flex items-center justify-between gap-3">
                        <div>
                          <div className="text-[11px] text-dim font-semibold">قيمة الكورس</div>
                          <div className="text-lg font-black text-ember-adaptive tabular-nums">
                            {formatEgyptianCurrency(course.price)}
                          </div>
                        </div>
                        <Link
                          to={courseHref}
                          className={`magnetic-cta px-4 py-2.5 rounded-xl inline-flex items-center gap-2 text-xs sm:text-sm ${
                            isFeatured ? 'btn-ember' : 'btn-outline-ember'
                          }`}
                        >
                          <span>
                            {isStaff
                              ? 'إدارة الكورس'
                              : isAuthenticated
                              ? 'دخول الكورس'
                              : 'عرض التفاصيل'}
                          </span>
                          <ArrowLeft className="w-4 h-4" />
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* ==================================================================== */}
        {/* SECTION D: BOLD CTA (IV · اصنع تاريخك) & SIGNATURE FOOTER            */}
        {/* ==================================================================== */}
        <section
          id="sec-join"
          data-roman="IV"
          data-title="اصنع تاريخك"
          className="relative pt-16 pb-20 sm:pt-24 sm:pb-24 px-4 sm:px-6"
        >
          <div className="max-w-5xl mx-auto">
            <div className="surface-card relative rounded-[2rem] p-7 sm:p-12 md:p-16 overflow-hidden">
              <span className="corner-bracket corner-tl" />
              <span className="corner-bracket corner-tr" />
              <span className="corner-bracket corner-bl" />
              <span className="corner-bracket corner-br" />

              <div className="absolute -bottom-24 left-1/2 -translate-x-1/2 w-[540px] h-[220px] bg-gradient-to-r from-[#E6681A]/20 via-[#F59E0B]/20 to-[#F7B733]/15 blur-3xl rounded-full pointer-events-none" />

              <div className="relative z-10 space-y-8">
                {/* ScrollTrigger-Animated Fiery Gold Brush Divider */}
                <div dir="ltr" className="flex items-center gap-4">
                  <span className="font-mono text-xs sm:text-sm font-bold tracking-[0.2em] text-ember-adaptive shrink-0">
                    CHAPTER IV · MAKE HISTORY
                  </span>
                  <div className="flex-1 overflow-hidden">
                    <svg
                      className="w-full h-5 block"
                      viewBox="0 0 400 18"
                      preserveAspectRatio="none"
                      fill="none"
                    >
                      <defs>
                        <linearGradient
                          id="ctaBrushGradEm"
                          x1="0"
                          y1="0"
                          x2="400"
                          y2="0"
                          gradientUnits="userSpaceOnUse"
                        >
                          <stop offset="0%" stopColor="#FFE082" />
                          <stop offset="48%" stopColor="#F59E0B" />
                          <stop offset="100%" stopColor="#E6681A" />
                        </linearGradient>
                      </defs>
                      <path
                        id="cta-brush-divider"
                        d="M 2 10 C 70 4, 155 6, 250 8 C 315 9.5, 365 7, 398 10 C 355 13.5, 290 13, 215 12 C 135 11, 60 15, 2 10 Z"
                        fill="url(#ctaBrushGradEm)"
                      />
                    </svg>
                  </div>
                </div>

                <div className="text-right space-y-4 max-w-2xl">
                  <h2 className="text-3xl sm:text-4xl md:text-5xl font-black text-main leading-tight">
                    ابدأ رحلتك نحو
                    <span className="block ember-gradient-text mt-1">
                      الدرجة النهائية في الدراسات والتاريخ
                    </span>
                  </h2>
                  <p className="text-sub text-sm sm:text-lg leading-relaxed font-medium">
                    انضم الآن لمنصة <strong className="text-main">{heroTeacherName}</strong> واستمتع
                    بشرح سينمائي متكامل، خرائط تفاعلية، ومتابعة دقيقة من أول حصة حتى ليلة الامتحان.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3.5 sm:gap-4 pt-2">
                  <Link
                    to={isAuthenticated ? (isStaff ? '/teacher' : '/student') : '/register'}
                    className="magnetic-cta btn-ember px-8 py-4 rounded-2xl inline-flex items-center gap-3 text-sm sm:text-lg"
                  >
                    <span>
                      {isAuthenticated
                        ? isStaff
                          ? 'الذهاب إلى لوحة المعلم'
                          : 'الذهاب إلى كورساتي'
                        : 'سجّل حسابك الآن مجاناً'}
                    </span>
                    <ArrowLeft className="w-5 h-5" />
                  </Link>

                  {facebookUrl && (
                    <a
                      href={facebookUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="magnetic-cta btn-outline-ember px-6 py-4 rounded-2xl inline-flex items-center gap-2.5 text-sm sm:text-base"
                    >
                      <span>صفحة فيسبوك الرسمية</span>
                    </a>
                  )}
                </div>
              </div>
            </div>

            {/* Signature Footer */}
            <footer className="mt-14 pt-8 border-t border-[#F59E0B]/20 flex flex-col sm:flex-row items-center justify-between gap-6">
              <ElmourakhSignatureLogo size="footer" subtitle={heroTeacherTitle} />

              <div className="text-center sm:text-left space-y-1.5">
                <div className="text-xs font-bold text-sub">
                  {tenant.brand_name} — {heroTeacherTitle} © {new Date().getFullYear()}
                </div>
                <div
                  dir="ltr"
                  className="font-mono text-[10px] text-dim flex items-center justify-center sm:justify-end gap-2.5"
                >
                  <span>I · START</span>
                  <span className="text-[#F59E0B]/40">·</span>
                  <span>II · STORY</span>
                  <span className="text-[#F59E0B]/40">·</span>
                  <span>III · COURSES</span>
                  <span className="text-[#F59E0B]/40">·</span>
                  <span>IV · HISTORY</span>
                </div>
              </div>
            </footer>
          </div>
        </section>
      </main>
    </ThemeShell>
  );
};

export default LandingPage;

