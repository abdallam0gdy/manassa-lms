import React from 'react';
import { QrCode } from 'lucide-react';
import { useTenant } from '@/core/tenant/TenantProvider';

export const AttendancePlaceholderCard: React.FC = () => {
  const { tenant } = useTenant();

  if (!tenant.features.enable_qr_attendance) {
    return null;
  }

  return (
    <div className="rounded-2xl border border-dashed border-brand-primary/40 bg-brand-primary/5 p-5 flex items-center gap-4">
      <div className="w-12 h-12 rounded-xl bg-brand-primary/15 text-brand-primary flex items-center justify-center shrink-0">
        <QrCode className="w-6 h-6" />
      </div>
      <div>
        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
          وحدة حضور السنتر عبر رمز QR
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          مفعلة تجريبياً على هذه المنصة وجاهزة لربط ماسح الحضور بدون إنترنت (Offline-First QR).
        </p>
      </div>
    </div>
  );
};

