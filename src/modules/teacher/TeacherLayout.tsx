import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Settings,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { useColorMode } from '@/core/hooks/useColorMode';
import { useTeacherRealtime } from '@/core/hooks/useRealtimeSync';
import { CompassLogoSVG } from '@/themes/shazly/components/CompassLogoSVG';
import { ElmourakhMonogramBadge } from '@/themes/elmourakh/components/ElmourakhSignatureLogo';

export const TeacherLayout: React.FC = () => {
  const { tenant } = useTenant();
  const { profile, signOut } = useAuth();
  const { isDark, toggleMode } = useColorMode();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('manassa_teacher_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleDesktopSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('manassa_teacher_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  useTeacherRealtime();

  const { data: pendingEssaysCount = 0 } = useQuery<number>({
    queryKey: ['pending-essays-count', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_pending_essay_reviews');
      if (error || !Array.isArray(data)) return 0;
      return data.length;
    },
    refetchInterval: 60000,
  });

  const navItems = [
    { to: '/teacher', label: 'نظرة عامة', icon: LayoutDashboard, end: true },
    { to: '/teacher/courses', label: 'الكورسات والمحاضرات', icon: BookOpen, end: false },
    {
      to: '/teacher/assessments',
      label: 'الامتحانات وتصحيح المقالي',
      icon: ClipboardCheck,
      badge: pendingEssaysCount > 0 ? pendingEssaysCount : undefined,
      end: false,
    },
    { to: '/teacher/codes', label: 'أكواد التفعيل والطباعة', icon: KeyRound, end: false },
    { to: '/teacher/students', label: 'الطلاب وإدارة الأجهزة', icon: Users, end: false },
    { to: '/teacher/settings', label: 'إعدادات المنصة والشُعب', icon: Settings, end: false },
    { to: '/teacher/profile', label: 'الملف الشخصي', icon: User, end: false },
  ];

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex print:block bg-[#fafafa] dark:bg-[#09090b] print:bg-white text-zinc-900 dark:text-zinc-100 print:text-black">
      {/* Desktop Collapsible Sticky Sidebar */}
      <aside
        className={`no-print hidden lg:flex lg:flex-col relative z-40 bg-white dark:bg-[#111114] border-l border-zinc-200/80 dark:border-white/[0.08] shrink-0 sticky top-0 self-start h-screen transition-[width] duration-300 ease-out ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-72'
        }`}
      >
        {/* Sleek Floating Edge Collapse/Expand Arrow Button */}
        <button
          type="button"
          onClick={toggleDesktopSidebar}
          className="hidden lg:flex items-center justify-center absolute top-[22px] -left-3.5 z-40 w-7 h-7 rounded-full bg-white dark:bg-[#18181d] border border-zinc-200/90 dark:border-white/15 text-zinc-500 dark:text-zinc-300 hover:text-brand-primary hover:border-brand-primary/60 hover:bg-brand-primary/[0.06] dark:hover:bg-[#202026] shadow-md shadow-black/5 dark:shadow-black/40 hover:scale-105 active:scale-95 transition-all"
          title={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'تصغير القائمة الجانبية'}
          aria-label={sidebarCollapsed ? 'توسيع القائمة الجانبية' : 'تصغير القائمة الجانبية'}
        >
          <ChevronRight
            className={`w-4 h-4 transition-transform duration-300 ease-out ${
              sidebarCollapsed ? 'rotate-180' : ''
            }`}
          />
        </button>

        <div
          className={`h-[72px] flex items-center border-b border-zinc-100 dark:border-white/[0.06] ${
            sidebarCollapsed ? 'justify-center px-2' : 'px-5'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {tenant.logo_url ? (
              <img
                src={tenant.logo_url}
                alt={tenant.brand_name}
                className="w-10 h-10 rounded-xl object-cover border border-zinc-200/80 dark:border-white/10 shrink-0"
              />
            ) : tenant.theme_key === 'shazly' ? (
              <div className="w-10 h-10 shrink-0 flex items-center justify-center">
                <CompassLogoSVG className="w-full h-auto" />
              </div>
            ) : tenant.theme_key === 'elmourakh' ? (
              <ElmourakhMonogramBadge className="w-10 h-10 shrink-0" />
            ) : (
              <div className="w-10 h-10 rounded-xl bg-brand-primary text-white flex items-center justify-center shrink-0 shadow-md shadow-brand-primary/20">
                <GraduationCap className="w-5 h-5" />
              </div>
            )}
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="font-extrabold tracking-tight text-sm text-zinc-900 dark:text-zinc-50 truncate">
                  {tenant.brand_name}
                </p>
                <p className="text-[11px] font-bold text-brand-primary">لوحة تحكم المعلم</p>
              </div>
            )}
          </div>
        </div>

        <nav className={`flex-1 space-y-1.5 overflow-y-auto ${sidebarCollapsed ? 'p-2.5' : 'p-4'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={sidebarCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={({ isActive }) =>
                  `relative flex items-center rounded-xl text-sm font-bold transition-all ${
                    sidebarCollapsed
                      ? 'justify-center p-3'
                      : 'justify-between gap-3 px-4 py-3'
                  } ${
                    isActive
                      ? 'bg-brand-primary/[0.09] text-brand-primary ring-1 ring-inset ring-brand-primary/20'
                      : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100/70 dark:hover:bg-white/[0.04]'
                  }`
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {item.badge !== undefined &&
                  (sidebarCollapsed ? (
                    <span className="absolute top-1.5 left-1.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[9px] font-black flex items-center justify-center tabular-nums">
                      {item.badge > 9 ? '9+' : item.badge}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25 text-[11px] font-extrabold tabular-nums">
                      {item.badge}
                    </span>
                  ))}
              </NavLink>
            );
          })}
        </nav>

        <div
          className={`border-t border-zinc-100 dark:border-white/[0.06] space-y-2 ${
            sidebarCollapsed ? 'p-2.5' : 'p-4'
          }`}
        >
          <Link
            to="/"
            title={sidebarCollapsed ? 'معاينة الصفحة الرئيسية' : undefined}
            aria-label="معاينة الصفحة الرئيسية"
            className={`w-full flex items-center rounded-xl bg-zinc-50 dark:bg-white/[0.04] hover:bg-zinc-100 dark:hover:bg-white/[0.08] text-xs font-bold text-zinc-700 dark:text-zinc-200 transition-colors ${
              sidebarCollapsed ? 'justify-center p-2.5' : 'justify-between px-4 py-2.5'
            }`}
          >
            {!sidebarCollapsed && <span>معاينة الصفحة الرئيسية</span>}
            <ExternalLink className="w-4 h-4 text-brand-primary shrink-0" />
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            title={sidebarCollapsed ? 'تسجيل الخروج' : undefined}
            aria-label="تسجيل الخروج"
            className={`w-full flex items-center rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors ${
              sidebarCollapsed ? 'justify-center p-2.5' : 'gap-2.5 px-4 py-2.5'
            }`}
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!sidebarCollapsed && <span>تسجيل الخروج</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden bg-black/60 backdrop-blur-sm"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-72 h-full bg-white dark:bg-[#111114] border-l border-zinc-200/80 dark:border-white/[0.08] p-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-zinc-100 dark:border-white/[0.06]">
                <div className="flex items-center gap-2.5 min-w-0">
                  {tenant.theme_key === 'shazly' && !tenant.logo_url && (
                    <div className="w-9 h-9 shrink-0 flex items-center justify-center">
                      <CompassLogoSVG className="w-full h-auto" />
                    </div>
                  )}
                  {tenant.theme_key === 'elmourakh' && !tenant.logo_url && (
                    <ElmourakhMonogramBadge className="w-9 h-9 shrink-0" />
                  )}
                  <span className="font-extrabold tracking-tight text-base text-zinc-900 dark:text-white truncate">
                    {tenant.brand_name}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="space-y-1.5">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setMobileMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${
                          isActive
                            ? 'bg-brand-primary/[0.09] text-brand-primary ring-1 ring-inset ring-brand-primary/20'
                            : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.04]'
                        }`
                      }
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-1 ring-inset ring-amber-500/25 text-[11px] font-extrabold tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2 pt-4 border-t border-zinc-100 dark:border-white/[0.06]">
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-zinc-100 dark:bg-white/[0.05] text-xs font-bold"
              >
                <span>معاينة الموقع العام</span>
                <ExternalLink className="w-3.5 h-3.5 text-brand-primary" />
              </Link>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 print:block">
        <header className="no-print sticky top-0 z-30 h-14 lg:h-[72px] bg-white/80 dark:bg-[#09090b]/80 backdrop-blur-xl border-b border-zinc-200/80 dark:border-white/[0.08] px-3.5 sm:px-8 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-zinc-200/80 dark:border-white/10 bg-white dark:bg-[#111114] shrink-0"
              aria-label="فتح القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-sm sm:text-base font-extrabold tracking-tight text-zinc-900 dark:text-zinc-50 truncate">
              إدارة المنصة التعليمية
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {profile && (
              <Link
                to="/teacher/profile"
                className="hidden sm:flex items-center gap-2.5 pl-3 border-l border-zinc-200/80 dark:border-white/[0.08] hover:opacity-80 transition-opacity"
                title="عرض وتعديل الملف الشخصي"
              >
                <div className="text-left">
                  <p className="text-xs font-extrabold text-zinc-900 dark:text-zinc-50">
                    {profile.full_name}
                  </p>
                  <p className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">
                    {profile.phone}
                  </p>
                </div>
                <span className="w-8 h-8 rounded-full bg-brand-primary/15 text-brand-primary ring-1 ring-inset ring-brand-primary/25 flex items-center justify-center text-xs font-black shrink-0">
                  {profile.full_name.trim().charAt(0)}
                </span>
              </Link>
            )}
            <button
              type="button"
              onClick={toggleMode}
              className="w-9 h-9 rounded-full border border-zinc-200/80 dark:border-white/10 bg-zinc-100/70 dark:bg-white/[0.04] hover:border-brand-primary/50 flex items-center justify-center transition-colors"
              aria-label="تبديل الوضع الليلي"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 px-3.5 py-4 sm:p-6 lg:p-8 pb-24 lg:pb-8 max-w-7xl w-full mx-auto print:p-0 print:max-w-none print:block">
          <Outlet />
        </main>
      </div>

      {/* Native-Style Mobile Bottom Navigation Bar */}
      <nav
        aria-label="التنقل السفلي للمعلم"
        className="no-print lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-[#0B0B0D]/95 backdrop-blur-xl border-t border-zinc-200/80 dark:border-white/[0.08] pb-safe"
      >
        <div className="grid grid-cols-5 h-16 px-1">
          <NavLink
            to="/teacher"
            end
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-extrabold transition-colors ${
                isActive ? 'text-brand-primary' : 'text-zinc-500 dark:text-zinc-400'
              }`
            }
          >
            <LayoutDashboard className="w-5 h-5" />
            <span>الرئيسية</span>
          </NavLink>
          <NavLink
            to="/teacher/courses"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-extrabold transition-colors ${
                isActive ? 'text-brand-primary' : 'text-zinc-500 dark:text-zinc-400'
              }`
            }
          >
            <BookOpen className="w-5 h-5" />
            <span>الكورسات</span>
          </NavLink>
          <NavLink
            to="/teacher/assessments"
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-extrabold transition-colors ${
                isActive ? 'text-brand-primary' : 'text-zinc-500 dark:text-zinc-400'
              }`
            }
          >
            <span className="relative">
              <ClipboardCheck className="w-5 h-5" />
              {pendingEssaysCount > 0 && (
                <span className="absolute -top-1 -left-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-black text-[9px] font-black flex items-center justify-center tabular-nums">
                  {pendingEssaysCount > 9 ? '9+' : pendingEssaysCount}
                </span>
              )}
            </span>
            <span>الامتحانات</span>
          </NavLink>
          <NavLink
            to="/teacher/students"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-extrabold transition-colors ${
                isActive ? 'text-brand-primary' : 'text-zinc-500 dark:text-zinc-400'
              }`
            }
          >
            <Users className="w-5 h-5" />
            <span>الطلاب</span>
          </NavLink>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-1 rounded-xl text-[10px] font-extrabold text-zinc-500 dark:text-zinc-400 active:text-brand-primary transition-colors"
          >
            <Menu className="w-5 h-5" />
            <span>المزيد</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
