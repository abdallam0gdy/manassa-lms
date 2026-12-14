import React from 'react';
import { Loader2 } from 'lucide-react';

interface LoadingScreenProps {
  message?: string;
  fullScreen?: boolean;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({
  message = 'جاري التحميل...',
  fullScreen = true,
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-4 ${
        fullScreen ? 'min-h-screen bg-[#fafafa] dark:bg-[#09090b] bg-brand-glow' : 'py-16'
      }`}
    >
      <div className="relative flex items-center justify-center w-14 h-14 rounded-2xl bg-white dark:bg-[#111114] border border-zinc-200/80 dark:border-white/[0.08] shadow-lg shadow-brand-primary/10">
        <Loader2 className="w-7 h-7 animate-spin text-brand-primary" />
      </div>
      <p className="text-sm font-semibold text-zinc-500 dark:text-zinc-400 tracking-tight">
        {message}
      </p>
    </div>
  );
};
