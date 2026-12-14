import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Facebook,
  GraduationCap,
  LayoutDashboard,
  LogIn,
  LogOut,
  MessageCircle,
  Moon,
  Sun,
  UserPlus,
  Youtube,
} from 'lucide-react';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { useColorMode } from '@/core/hooks/useColorMode';

interface ThemeShellProps {
  children: React.ReactNode;
}

export const ThemeShell: React.FC<ThemeShellProps> = ({ children }) => {
  const { tenant } = useTenant();
  const { profile, isAuthenticated, isStaff, signOut } = useAuth();
  const { isDark, toggleMode } = useColorMode();
  const navigate = useNavigate();

  const whatsappRaw = (tenant.hero_config.whatsapp_number || '').replace(/\D/g, '');
  const whatsappLink = whatsappRaw
    ? `https://wa.me/${whatsappRaw.startsWith('0') ? `2${whatsappRaw}` : whatsappRaw}`
    : null;

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#fafafa] dark:bg-[#09090b] text-zinc-900 dark:text-zinc-100">
      {/* Floating Glassmorphic Navbar */}
      <header className="no-print sticky top-0 z-40 bg-white/80 dark:bg-[#09090b]/80 backdrop-blur-xl border-b border-zinc-200/80 dark:border-white/[0.08]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[72px] flex items-center justify-between gap-3">
          <Link to="/" className="flex items-center gap-3 min-w-0 group">
            {tenant.logo_url ? (
              <img
                src={tenant.logo_url}
                alt={tenant.brand_name}
                className="w-10 h-10 rounded-xl object-cover border border-zinc-200/80 dark:border-white/10 shrink-0 shadow-sm"
              />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-brand-primary text-white flex items-center justify-center shadow-md shadow-brand-primary/20 shrink-0 group-hover:scale-[1.03] transition-transform">
                <GraduationCap className="w-5 h-5" />
              </div>
            )}
            <div className="truncate">
              <span className="block text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 truncate">
                {tenant.brand_name}
              </span>
              {tenant.hero_config.teacher_name && (
                <span className="hidden sm:block text-xs text-zinc-500 dark:text-zinc-400 truncate">
                  {tenant.hero_config.teacher_name}
                </span>
              )}
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <button
              type="button"
              onClick={toggleMode}
              className="w-10 h-10 rounded-full border border-zinc-200/80 dark:border-white/10 bg-zinc-100/70 dark:bg-white/[0.04] text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:border-zinc-300 dark:hover:border-white/20 flex items-center justify-center transition-colors"
              aria-label="تبديل المظهر الفاتح والداكن"
              title={isDark ? 'الوضع النهاري' : 'الوضع الليلي'}
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {isAuthenticated && profile ? (
              <>
                <Link
                  to={isStaff ? '/teacher' : '/student'}
                  className="inline-flex items-center gap-2 px-4 sm:px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
                >
                  {isStaff ? (
                    <>
                      <LayoutDashboard className="w-4 h-4" />
                      <span>لوحة المعلم</span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="w-4 h-4" />
                      <span>كورساتي</span>
                    </>
                  )}
                </Link>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3.5 h-10 rounded-full border border-zinc-200/80 dark:border-white/10 text-zinc-600 dark:text-zinc-300 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-200 dark:hover:border-rose-500/30 text-xs sm:text-sm font-semibold transition-colors"
                  title="تسجيل الخروج"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden md:inline">خروج</span>
                </button>
              </>
            ) : (
              <>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 px-4 h-10 rounded-full border border-zinc-200/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.04] hover:border-zinc-300 dark:hover:border-white/20 text-zinc-800 dark:text-zinc-100 text-xs sm:text-sm font-bold transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5 text-brand-primary" />
                  <span>تسجيل الدخول</span>
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center gap-1.5 px-4 sm:px-5 h-10 rounded-full bg-brand-primary text-white text-xs sm:text-sm font-bold shadow-md shadow-brand-primary/20 hover:opacity-95 transition-opacity"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>إنشاء حساب</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1">{children}</main>

      {/* Minimal Elevated Footer */}
      <footer className="no-print bg-white dark:bg-[#111114] border-t border-zinc-200/80 dark:border-white/[0.08] py-9 mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-5">
          <div className="text-center sm:text-right">
            <p className="font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50">
              {tenant.brand_name}
            </p>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 tabular-nums">
              جميع الحقوق محفوظة © {new Date().getFullYear()} — منصة تعليمية ذكية لطلاب المرحلة
              الثانوية
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            {tenant.hero_config.facebook_url && (
              <a
                href={tenant.hero_config.facebook_url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.03] text-zinc-600 dark:text-zinc-300 hover:text-brand-primary hover:border-brand-primary/40 flex items-center justify-center transition-colors"
                aria-label="فيسبوك"
              >
                <Facebook className="w-4 h-4" />
              </a>
            )}
            {tenant.hero_config.youtube_url && (
              <a
                href={tenant.hero_config.youtube_url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full border border-zinc-200/80 dark:border-white/10 bg-zinc-50 dark:bg-white/[0.03] text-zinc-600 dark:text-zinc-300 hover:text-rose-500 hover:border-rose-500/40 flex items-center justify-center transition-colors"
                aria-label="يوتيوب"
              >
                <Youtube className="w-4 h-4" />
              </a>
            )}
            {whatsappLink && (
              <a
                href={whatsappLink}
                target="_blank"
                rel="noopener noreferrer"
                className="w-10 h-10 rounded-full border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 flex items-center justify-center transition-colors"
                aria-label="واتساب"
              >
                <MessageCircle className="w-4 h-4" />
              </a>
            )}
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Support Pill */}
      {whatsappLink && (
        <a
          href={whatsappLink}
          target="_blank"
          rel="noopener noreferrer"
          className="no-print fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs sm:text-sm shadow-xl shadow-emerald-600/25 ring-1 ring-white/20 transition-all hover:-translate-y-0.5"
          aria-label="تواصل معنا عبر واتساب"
        >
          <MessageCircle className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
          <span className="hidden sm:inline">تواصل واتساب</span>
        </a>
      )}
    </div>
  );
};

export default ThemeShell;

