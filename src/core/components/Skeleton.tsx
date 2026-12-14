import React from 'react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`rounded-xl bg-zinc-200/70 dark:bg-zinc-800/70 animate-pulse ${className}`} />
);

export const StatsSkeletonGrid: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="surface-card rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <SkeletonBlock className="h-3.5 w-28" />
          <SkeletonBlock className="h-10 w-10 rounded-xl" />
        </div>
        <SkeletonBlock className="h-8 w-20" />
        <SkeletonBlock className="h-3 w-32" />
      </div>
    ))}
  </div>
);

export const CardSkeletonGrid: React.FC<{ count?: number; columns?: 2 | 3 }> = ({
  count = 3,
  columns = 3,
}) => (
  <div
    className={`grid grid-cols-1 md:grid-cols-2 ${
      columns === 3 ? 'lg:grid-cols-3' : ''
    } gap-6`}
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="surface-card rounded-2xl overflow-hidden">
        <SkeletonBlock className="aspect-video w-full rounded-none" />
        <div className="p-5 space-y-3.5">
          <div className="flex items-center gap-2">
            <SkeletonBlock className="h-5 w-16 rounded-full" />
            <SkeletonBlock className="h-5 w-20 rounded-full" />
          </div>
          <SkeletonBlock className="h-5 w-4/5" />
          <SkeletonBlock className="h-3.5 w-full" />
          <div className="pt-3 border-t border-zinc-100 dark:border-white/[0.06] flex items-center justify-between">
            <SkeletonBlock className="h-3.5 w-20" />
            <SkeletonBlock className="h-3.5 w-24" />
          </div>
          <SkeletonBlock className="h-10 w-full rounded-xl" />
        </div>
      </div>
    ))}
  </div>
);

export const TableSkeletonRows: React.FC<{ rows?: number; columns?: number }> = ({
  rows = 5,
  columns = 5,
}) => (
  <div className="surface-card rounded-2xl overflow-hidden divide-y divide-zinc-100 dark:divide-white/[0.06]">
    <div className="bg-zinc-50/80 dark:bg-zinc-900/60 px-5 py-3.5 flex items-center gap-4">
      {Array.from({ length: columns }).map((_, c) => (
        <SkeletonBlock key={c} className="h-3.5 flex-1" />
      ))}
    </div>
    {Array.from({ length: rows }).map((_, r) => (
      <div key={r} className="px-5 py-4 flex items-center gap-4">
        {Array.from({ length: columns }).map((_, c) => (
          <SkeletonBlock
            key={c}
            className={`h-4 flex-1 ${c === 0 ? 'max-w-[180px]' : ''}`}
          />
        ))}
      </div>
    ))}
  </div>
);

export const CourseViewerSkeleton: React.FC = () => (
  <div className="space-y-6">
    <div className="space-y-2">
      <SkeletonBlock className="h-4 w-32" />
      <SkeletonBlock className="h-7 w-72" />
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8 space-y-5">
        <SkeletonBlock className="aspect-video w-full rounded-3xl" />
        <div className="surface-card rounded-2xl p-6 space-y-3">
          <SkeletonBlock className="h-4 w-28" />
          <SkeletonBlock className="h-6 w-2/3" />
          <SkeletonBlock className="h-4 w-full" />
        </div>
      </div>
      <div className="lg:col-span-4 surface-card rounded-2xl p-4 space-y-3">
        <SkeletonBlock className="h-5 w-40" />
        {Array.from({ length: 5 }).map((_, idx) => (
          <SkeletonBlock key={idx} className="h-14 w-full rounded-xl" />
        ))}
      </div>
    </div>
  </div>
);

