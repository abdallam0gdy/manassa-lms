import React, { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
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
import { normalizeEgyptianPhone } from '@/core/utils/egyptianAcademic';
import { ElmourakhSignatureLogo } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';
import {
  ElmourakhIntroOverlay,
  hasPlayedElmourakhIntro,
} from '@/themes/elmourakh/components/ElmourakhIntroOverlay';

interface ElmourakhThemeShellProps {
  children: React.ReactNode;
  enableIntro?: boolean;
  onIntroFinished?: () => void;
}

const SECTION_LINKS = [
  { href: '#sec-start', roman: 'I', label: 'البداية' },
  { href: '#sec-method', roman: 'II', label: 'منهجية السرد' },
  { href: '#sec-courses', roman: 'III', label: 'المراحل الدراسية' },
  { href: '#sec-join', roman: 'IV', label: 'انضم الآن' },
];

export const ThemeShell: React.FC<ElmourakhThemeShellProps> = ({
  children,
  enableIntro = false,
  onIntroFinished,
}) => {
  const { tenant } = useTenant();
  const { isAuthenticated, isStaff, signOut } = useAuth();
  const { isDark, toggleMode } = useColorMode();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [introVisible, setIntroVisible] = useState<boolean>(
    () => enableIntro && !hasPlayedElmourakhIntro()
  );

  const isLandingRoute = location.pathname === '/';

  const handleIntroComplete = useCallback(() => {
    setIntroVisible(false);
    onIntroFinished?.();
  }, [onIntroFinished]);

  const handleSignOut = async () => {
    setMobileMenuOpen(false);
    await signOut();
    navigate('/');
  };

  const rawWhatsapp = tenant.hero_config.whatsapp_number || '01221946622';
  const cleanDigits = normalizeEgyptianPhone(rawWhatsapp).replace(/\D/g, '');
  const whatsappUrl = cleanDigits
    ? `https://wa.me/${cleanDigits.startsWith('0') ? `2${cleanDigits}` : cleanDigits}`
    : null;

  const teacherSubtitle =
    tenant.hero_config.teacher_title || 'أستاذ الدراسات الاجتماعية والتاريخ';

  return (
    <div className="min-h-screen flex flex-col relative bg-[var(--bg-canvas)] text-[var(--text-primary)] font-cairo antialiased selection:bg-[#F59E0B]/30">
      {/* Subtle Fixed Antique Cartography Contour Lines Backdrop */}
      <div
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden cartography-bg"
        aria-hidden="true"
      >
        <svg
          className="w-full h-full"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          fill="none"
        >
          <g stroke="#F59E0B" strokeWidth="1">
            <circle cx="720" cy="450" r="240" strokeDasharray="4 8" />
            <circle cx="720" cy="450" r="420" />
            <circle cx="720" cy="450" r="610" strokeDasharray="2 10" />
            <path d="M -80 190 Q 720 350 1520 190" />
            <path d="M -80 710 Q 720 550 1520 710" />
            <line x1="720" y1="0" x2="720" y2="900" strokeDasharray="3 10" />
            <line x1="0" y1="450" x2="1440" y2="450" strokeDasharray="3 10" />
            <path
              className="hidden sm:block"
              d="M -40 90 C 190 150, 290 270, 150 430 C 30 560, 210 740, 440 920"
              strokeWidth="1.2"
            />
            <path
              className="hidden sm:block"
              d="M 1490 70 C 1250 160, 1170 320, 1310 470 C 1430 600, 1230 770, 1010 920"
              strokeWidth="1.2"
            />
          </g>
        </svg>
      </div>

      {/* Once-per-session Cinematic Signature Intro Overlay (Landing Page only) */}
      {enableIntro && (
        <ElmourakhIntroOverlay
          visible={introVisible}
          subtitle={teacherSubtitle}
          onComplete={handleIntroComplete}
        />
      )}

      {/* Top Glassmorphic Navigation Bar */}
      <header className="no-print fixed top-0 inset-x-0 z-50 px-2.5 sm:px-6 pt-2.5 sm:pt-4 pointer-events-none">
        <nav className="max-w-7xl mx-auto surface-glass rounded-2xl px-3 sm:px-6 py-1.5 sm:py-2 flex items-center justify-between gap-2 sm:gap-3 pointer-events-auto shadow-lg sm:shadow-xl">
          {/* Compact Signature Brand Mark */}
          <Link
            to="/"
            className="flex items-center gap-2.5 group shrink-0 min-w-0"
            aria-label={tenant.brand_name}
          >
            {tenant.logo_url ? (
              <img
                src={tenant.logo_url}
                alt={tenant.brand_name}
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border border-[#F59E0B]/35 shrink-0"
              />
            ) : (
              <div className="transition-transform duration-300 group-hover:scale-[1.04]">
                <ElmourakhSignatureLogo size="nav" />
              </div>
            )}
          </Link>

          {/* Desktop Chapter Links (Landing Page) */}
          {isLandingRoute && (
            <div className="hidden lg:flex items-center gap-7 text-sm font-bold text-sub">
              {SECTION_LINKS.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  className="hover:text-ember-adaptive transition-colors flex items-center gap-1.5"
                >
                  <span dir="ltr" className="font-mono text-[10px] text-[#F59E0B]">
                    {item.roman}
                  </span>
                  <span>{item.label}</span>
                </a>
              ))}
            </div>
          )}

          {/* Right Controls: Theme Toggle + Real Auth Navigation */}
          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <button
              type="button"
              onClick={toggleMode}
              className="flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-[#F59E0B]/30 hover:border-[#F59E0B] bg-[#F59E0B]/5 hover:bg-[#F59E0B]/15 text-ember-adaptive transition-all active:scale-95 cursor-pointer"
              aria-label="تبديل المظهر الداكن والفاتح"
              title="تبديل الوضع الداكن / الفاتح"
            >
              {isDark ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            <div className="hidden sm:flex items-center gap-2">
              {isAuthenticated ? (
                <>
                  <Link
                    to={isStaff ? '/teacher' : '/student'}
                    className="btn-ember inline-flex items-center gap-2 px-4 h-10 rounded-xl text-xs sm:text-sm"
                  >
                    {isStaff ? (
                      <LayoutDashboard className="w-4 h-4" />
                    ) : (
                      <BookOpen className="w-4 h-4" />
                    )}
                    <span>{isStaff ? 'لوحة التحكم' : 'كورساتي'}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="inline-flex items-center justify-center w-10 h-10 rounded-xl border border-rose-500/25 bg-rose-500/10 text-rose-500 hover:bg-rose-500/20 transition-colors cursor-pointer"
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
                    className="btn-outline-ember inline-flex items-center gap-1.5 px-4 h-10 rounded-xl text-xs sm:text-sm"
                  >
                    <LogIn className="w-4 h-4 text-[#F59E0B]" />
                    <span>تسجيل الدخول</span>
                  </Link>
                  <Link
                    to="/register"
                    className="btn-ember inline-flex items-center gap-1.5 px-4 h-10 rounded-xl text-xs sm:text-sm"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>حساب جديد</span>
                  </Link>
                </>
              )}
            </div>

            {/* Mobile Menu Button */}
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="sm:hidden flex items-center justify-center w-9 h-9 rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/5 text-ember-adaptive"
              aria-label="فتح القائمة"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </nav>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="sm:hidden max-w-7xl mx-auto mt-2 surface-glass rounded-2xl p-4 space-y-3 pointer-events-auto shadow-2xl">
            {isLandingRoute && (
              <div className="grid grid-cols-2 gap-2 pb-3 border-b border-[#F59E0B]/20">
                {SECTION_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#F59E0B]/[0.07] text-xs font-extrabold text-main"
                  >
                    <span dir="ltr" className="font-mono text-[10px] text-[#F59E0B]">
                      {item.roman}
                    </span>
                    <span>{item.label}</span>
                  </a>
                ))}
              </div>
            )}

            <div className="flex flex-col gap-2">
              {isAuthenticated ? (
                <>
                  <Link
                    to={isStaff ? '/teacher' : '/student'}
                    onClick={() => setMobileMenuOpen(false)}
                    className="btn-ember w-full h-11 rounded-xl inline-flex items-center justify-center gap-2 text-sm"
                  >
                    {isStaff ? (
                      <LayoutDashboard className="w-4 h-4" />
                    ) : (
                      <BookOpen className="w-4 h-4" />
                    )}
                    <span>{isStaff ? 'لوحة تحكم المعلم' : 'الدخول لكورساتي'}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="w-full h-10 rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-500 text-xs font-extrabold inline-flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>تسجيل الخروج</span>
                  </button>
                </>
              ) : (
                <>
                  <Link
                    to="/register"
                    onClick={() => setMobileMenuOpen(false)}
                    className="btn-ember w-full h-11 rounded-xl inline-flex items-center justify-center gap-2 text-sm"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>إنشاء حساب جديد</span>
                  </Link>
                  <Link
                    to="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="btn-outline-ember w-full h-11 rounded-xl inline-flex items-center justify-center gap-2 text-sm"
                  >
                    <LogIn className="w-4 h-4 text-[#F59E0B]" />
                    <span>تسجيل الدخول</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content Slot (pads top on non-landing routes like /login, /register, /course/:id) */}
      <div className={`relative z-10 flex-1 ${isLandingRoute ? '' : 'pt-20 sm:pt-24'}`}>
        {children}
      </div>

      {/* Floating WhatsApp Support Button anchored Bottom-Right (never overlaps Bottom-Left HUD!) */}
      {whatsappUrl && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="no-print fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-40 inline-flex items-center justify-center gap-2 w-11 h-11 sm:w-auto sm:px-4 sm:h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold shadow-xl shadow-emerald-600/30 transition-transform hover:scale-105 active:scale-95"
          aria-label="تواصل معنا عبر واتساب"
          title="تواصل عبر واتساب"
        >
          <MessageCircle className="w-5 h-5" />
          <span className="hidden sm:inline">تواصل عبر واتساب</span>
        </a>
      )}
    </div>
  );
};

export default ThemeShell;

