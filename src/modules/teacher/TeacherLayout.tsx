import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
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
  Users,
  X,
} from 'lucide-react';
import { supabase } from '@/core/supabase';
import { useTenant } from '@/core/tenant/TenantProvider';
import { useAuth } from '@/core/security/AuthProvider';
import { useColorMode } from '@/core/hooks/useColorMode';

export const TeacherLayout: React.FC = () => {
  const { tenant } = useTenant();
  const { profile, signOut } = useAuth();
  const { isDark, toggleMode } = useColorMode();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const { data: pendingEssaysCount = 0 } = useQuery<number>({
    queryKey: ['pending-essays-count', tenant.id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_pending_essay_reviews');
      if (error || !Array.isArray(data)) return 0;
      return data.length;
    },
    refetchInterval: 30000,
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
  ];

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex print:block bg-slate-50 dark:bg-slate-950 print:bg-white text-slate-900 dark:text-slate-100 print:text-black">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex lg:flex-col lg:w-72 bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shrink-0 sticky top-0 h-screen">
        <div className="h-20 px-6 flex items-center gap-3 border-b border-slate-100 dark:border-slate-800">
          {tenant.logo_url ? (
            <img
              src={tenant.logo_url}
              alt={tenant.brand_name}
              className="w-10 h-10 rounded-xl object-cover border border-slate-200 dark:border-slate-700"
            />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-brand-primary text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
          )}
          <div className="min-w-0">
            <p className="font-black text-sm text-slate-900 dark:text-white truncate">
              {tenant.brand_name}
            </p>
            <p className="text-[11px] font-bold text-brand-primary">لوحة تحكم المعلم</p>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-sm font-bold transition-all ${
                    isActive
                      ? 'bg-brand-primary text-white shadow-md shadow-brand-primary/20'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`
                }
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-black">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <Link
            to="/"
            className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
          >
            <span>معاينة الصفحة الرئيسية</span>
            <ExternalLink className="w-3.5 h-3.5 text-brand-primary" />
          </Link>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Overlay */}
      {mobileMenuOpen && (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden bg-slate-950/60 backdrop-blur-sm"
          onClick={() => setMobileMenuOpen(false)}
        >
          <aside
            className="w-72 h-full bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 p-4 flex flex-col justify-between"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-slate-100 dark:border-slate-800">
                <span className="font-black text-base text-slate-900 dark:text-white">
                  {tenant.brand_name}
                </span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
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
                        `flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-sm font-bold ${
                          isActive
                            ? 'bg-brand-primary text-white'
                            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`
                      }
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[11px] font-black">
                          {item.badge}
                        </span>
                      )}
                    </NavLink>
                  );
                })}
              </nav>
            </div>

            <div className="space-y-2 pt-4 border-t border-slate-100 dark:border-slate-800">
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                <span>معاينة الموقع العام</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold text-rose-600"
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
        <header className="no-print sticky top-0 z-30 h-16 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 dark:border-slate-800"
              aria-label="فتح القائمة"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
              إدارة المنصة التعليمية
            </h2>
          </div>

          <div className="flex items-center gap-2.5">
            {profile && (
              <div className="hidden sm:block text-left">
                <p className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {profile.full_name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{profile.phone}</p>
              </div>
            )}
            <button
              type="button"
              onClick={toggleMode}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-brand-primary transition-colors"
              aria-label="تبديل الوضع الليلي"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto print:p-0 print:max-w-none print:block">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

