import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import gsap from 'gsap';
import {
  BookOpen,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  Sun,
  UserPlus,
  X,
} from 'lucide-react';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { useColorMode } from '@/core/hooks/useColorMode';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import {
  CompassIntroOverlay,
  hasShazlyIntroPlayed,
} from '@/themes/shazly/components/CompassIntroOverlay';

interface ShazlyIntroContextValue {
  introDone: boolean;
}

const ShazlyIntroContext = createContext<ShazlyIntroContextValue>({
  introDone: true,
});

export function useShazlyIntro(): ShazlyIntroContextValue {
  return useContext(ShazlyIntroContext);
}

interface ThemeShellProps {
  children: React.ReactNode;
}

export const ThemeShell: React.FC<ThemeShellProps> = ({ children }) => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff, signOut } = useAuth();
  const { isDark, toggleMode } = useColorMode();
  const location = useLocation();
  const navigate = useNavigate();

  const isLandingRoute = location.pathname === '/';
  const shellRef = useRef<HTMLDivElement | null>(null);
  const toggleIconRef = useRef<HTMLSpanElement | null>(null);
  const hasMountedToggleRef = useRef(false);

  const [introDone, setIntroDone] = useState<boolean>(() => {
    if (!isLandingRoute) return true;
    return hasShazlyIntroPlayed();
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const handleIntroComplete = useCallback(() => {
    setIntroDone(true);
  }, []);

  // Animate Dark/Light icon rotation cleanly inside gsap.context
  useEffect(() => {
    if (!hasMountedToggleRef.current) {
      hasMountedToggleRef.current = true;
      return;
    }
    if (!toggleIconRef.current) return;

    const ctx = gsap.context(() => {
      gsap.fromTo(
        toggleIconRef.current,
        { rotation: isDark ? 90 : -90, scale: 0.6 },
        { rotation: 0, scale: 1, duration: 0.45, ease: 'back.out(1.7)' }
      );
    }, shellRef);

    return () => ctx.revert();
  }, [isDark]);

  const whatsappRaw = (tenant.hero_config.whatsapp_number || '').replace(/\D/g, '');
  const whatsappLink = whatsappRaw
    ? `https://wa.me/${whatsappRaw.startsWith('0') ? `2${whatsappRaw}` : whatsappRaw}`
    : null;

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  const navLinks = [
    { id: 'sec-north', letter: 'N', label: 'البداية' },
    { id: 'sec-east', letter: 'E', label: 'منهجية البوصلة' },
    { id: 'sec-south', letter: 'S', label: 'الوجهات الدراسية' },
    { id: 'sec-west', letter: 'W', label: 'ابدأ رحلتك' },
  ];

  const teacherShortName = tenant.hero_config.teacher_name || 'مستر الشاذلي';

  return (
    <ShazlyIntroContext.Provider value={{ introDone }}>
      <div
        ref={shellRef}
        className="relative min-h-screen flex flex-col overflow-x-clip text-main"
      >
        {/* Fixed Full-Viewport Topographic & Meridian Arc Backdrop */}
        <div
          className="fixed inset-0 pointer-events-none z-0 overflow-hidden meridian-bg"
          aria-hidden="true"
        >
          <svg
            className="w-full h-full"
            viewBox="0 0 1440 900"
            preserveAspectRatio="xMidYMid slice"
            fill="none"
          >
            <g stroke="#C2A673" strokeWidth="1">
              <circle cx="720" cy="450" r="220" strokeDasharray="4 8" />
              <circle cx="720" cy="450" r="390" />
              <circle cx="720" cy="450" r="560" strokeDasharray="2 10" />
              <circle cx="720" cy="450" r="740" />
              <path d="M -100 180 Q 720 340 1540 180" />
              <path d="M -100 720 Q 720 560 1540 720" />
              <path d="M 320 -100 Q 520 450 320 1000" strokeDasharray="5 9" />
              <path d="M 1120 -100 Q 920 450 1120 1000" strokeDasharray="5 9" />
              <line x1="720" y1="0" x2="720" y2="900" strokeDasharray="3 9" />
              <line x1="0" y1="450" x2="1440" y2="450" strokeDasharray="3 9" />
              <path
                d="M -60 40 C 180 120, 260 280, 120 420 C -10 550, 180 760, 420 920"
                strokeWidth="1.2"
              />
              <path
                d="M 1500 60 C 1240 160, 1180 340, 1320 480 C 1440 600, 1240 780, 1020 930"
                strokeWidth="1.2"
              />
            </g>
          </svg>
        </div>

        {/* After Effects Layered SVG Intro Overlay (Auto-plays once per session on /) */}
        <CompassIntroOverlay autoPlay={isLandingRoute} onComplete={handleIntroComplete} />

        {/* Glassmorphic Floating Navbar */}
        <header
          className={`no-print ${
            isLandingRoute ? 'fixed top-0 inset-x-0' : 'sticky top-0'
          } z-50 px-3 sm:px-6 pt-3 sm:pt-4 pointer-events-none`}
        >
          <nav className="max-w-7xl mx-auto surface-glass rounded-2xl px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 sm:gap-3 pointer-events-auto shadow-lg">
            {/* Brand Compact SVG Lockup */}
            <Link
              to="/"
              className="flex items-center gap-2.5 sm:gap-3 group shrink-0 min-w-0"
              aria-label="THE COMPASS IN ENGLISH"
            >
              {tenant.logo_url ? (
                <img
                  src={tenant.logo_url}
                  alt={tenant.brand_name}
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl object-cover border border-[#C2A673]/30 shrink-0"
                />
              ) : (
                <div
                  dir="ltr"
                  className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 transition-transform duration-300 group-hover:scale-105 flex items-center justify-center"
                >
                  <CompassLogoSVG className="w-full h-auto" />
                </div>
              )}
              <div className="hidden sm:flex flex-col leading-tight min-w-0">
                <span
                  dir="ltr"
                  className="text-xs font-extrabold tracking-[0.14em] text-main truncate"
                >
                  THE COMPASS
                </span>
                <span className="text-[11px] font-semibold text-[#C2A673] truncate">
                  {teacherShortName} · الإنجليزية
                </span>
              </div>
            </Link>

            {/* Cardinal Navigation Links */}
            <div className="hidden xl:flex items-center gap-6 text-sm font-bold text-sub">
              {navLinks.map((item) =>
                isLandingRoute ? (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    className="hover:text-[#C2A673] transition-colors flex items-center gap-1.5"
                  >
                    <span dir="ltr" className="font-mono text-[10px] text-[#C2A673]/80">
                      {item.letter}
                    </span>
                    <span>{item.label}</span>
                  </a>
                ) : (
                  <Link
                    key={item.id}
                    to={`/#${item.id}`}
                    className="hover:text-[#C2A673] transition-colors flex items-center gap-1.5"
                  >
                    <span dir="ltr" className="font-mono text-[10px] text-[#C2A673]/80">
                      {item.letter}
                    </span>
                    <span>{item.label}</span>
                  </Link>
                )
              )}
            </div>

            {/* Theme & Auth Controls */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              {/* Dark / Light Mode Toggle */}
              <button
                type="button"
                onClick={toggleMode}
                className="flex items-center justify-center w-9 h-9 rounded-xl border border-[#C2A673]/30 hover:border-[#C2A673] bg-[#C2A673]/5 hover:bg-[#C2A673]/15 text-[#C2A673] transition-all active:scale-95"
                aria-label="تبديل الوضع الليلي والنهاري"
                title="تبديل المظهر (داكن / فاتح)"
              >
                <span ref={toggleIconRef} className="inline-flex items-center justify-center">
                  {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                </span>
              </button>

              {/* Real Auth Navigation Buttons */}
              {isAuthenticated ? (
                <>
                  <Link
                    to={isStaff ? '/teacher' : '/student'}
                    className="btn-gold inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-[13px]"
                  >
                    {isStaff ? (
                      <>
                        <LayoutDashboard className="w-3.5 h-3.5" />
                        <span>لوحة التحكم</span>
                      </>
                    ) : (
                      <>
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>كورساتي</span>
                      </>
                    )}
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center justify-center w-9 h-9 rounded-xl border border-[#C2A673]/25 hover:border-rose-500/50 hover:bg-rose-500/10 text-sub hover:text-rose-400 transition-colors"
                    title="تسجيل الخروج"
                    aria-label="تسجيل الخروج"
                  >
                    <LogOut className="w-4 h-4" />
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/login"
                    className="btn-outline-gold inline-flex items-center gap-1.5 px-3 sm:px-3.5 py-2 rounded-xl text-xs sm:text-[13px]"
                  >
                    <LogIn className="w-3.5 h-3.5 text-[#C2A673]" />
                    <span className="hidden sm:inline">تسجيل الدخول</span>
                    <span className="sm:hidden">دخول</span>
                  </Link>
                  <Link
                    to="/register"
                    className="btn-gold inline-flex items-center gap-1.5 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-[13px]"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">حساب جديد</span>
                    <span className="sm:hidden">اشتراك</span>
                  </Link>
                </>
              )}
              {/* Mobile Cardinal Menu Toggle */}
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                className="xl:hidden flex items-center justify-center w-9 h-9 rounded-xl border border-[#C2A673]/30 hover:border-[#C2A673] bg-[#C2A673]/5 text-[#C2A673] transition-all active:scale-95"
                aria-label="قائمة أقسام الصفحة"
              >
                {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              </button>
            </div>
          </nav>

          {/* Collapsible Mobile / Tablet Cardinal Navigation Drawer */}
          {mobileNavOpen && (
            <div className="xl:hidden max-w-7xl mx-auto mt-2 surface-glass rounded-2xl p-3 pointer-events-auto shadow-xl grid grid-cols-2 gap-2">
              {navLinks.map((item) =>
                isLandingRoute ? (
                  <a
                    key={item.id}
                    href={`#${item.id}`}
                    onClick={() => setMobileNavOpen(false)}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#C2A673]/[0.08] border border-[#C2A673]/20 text-xs font-extrabold text-main hover:border-[#C2A673]"
                  >
                    <span dir="ltr" className="font-mono text-[10px] text-[#C2A673]">
                      {item.letter}
                    </span>
                    <span>{item.label}</span>
                  </a>
                ) : (
                  <Link
                    key={item.id}
                    to={`/#${item.id}`}
                    onClick={() => setMobileNavOpen(false)}
                    className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[#C2A673]/[0.08] border border-[#C2A673]/20 text-xs font-extrabold text-main hover:border-[#C2A673]"
                  >
                    <span dir="ltr" className="font-mono text-[10px] text-[#C2A673]">
                      {item.letter}
                    </span>
                    <span>{item.label}</span>
                  </Link>
                )
              )}
            </div>
          )}
        </header>

        {/* Main View */}
        <div className={`relative z-10 flex-1 ${isLandingRoute ? '' : 'pt-4 sm:pt-6'}`}>
          {children}
        </div>

        {/* Floating WhatsApp Support Button (Compact circle on mobile so it never crowds Mini HUD) */}
        {whatsappLink && (
          <a
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            className="no-print fixed bottom-4 right-4 sm:bottom-5 sm:right-5 z-40 inline-flex items-center justify-center gap-2 w-12 h-12 sm:w-auto sm:h-auto rounded-full bg-emerald-600 hover:bg-emerald-500 text-white sm:px-4 sm:py-3 shadow-lg shadow-emerald-950/35 transition-all hover:scale-105 active:scale-95"
            aria-label="تواصل عبر واتساب للدعم"
            title="تواصل عبر واتساب"
          >
            <MessageCircle className="w-5 h-5" />
            <span className="hidden sm:inline text-xs font-extrabold">الدعم عبر واتساب</span>
          </a>
        )}
      </div>
    </ShazlyIntroContext.Provider>
  );
};

export default ThemeShell;
