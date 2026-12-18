import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImageOff, Loader2, RefreshCw } from 'lucide-react';
import { fetchPrivateImageBlobUrl, isPrivateR2Key } from '@/core/storage/r2Client';

interface PrivateImageProps {
  srcOrKey: string;
  alt: string;
  className?: string;
  placeholderClassName?: string;
  lessonId?: string;
  onClickResolved?: (resolvedUrl: string) => void;
  onResolvedUrl?: (resolvedUrl: string) => void;
}

/**
 * Seamlessly renders either a legacy public HTTPS image URL OR a private Cloudflare R2 key.
 * For private R2 keys, streams bytes strictly via authenticated same-origin `POST /api/storage/stream`
 * into an ephemeral memory-only `blob:` URL (zero shareable links, impossible to open in Incognito!).
 */
export const PrivateImage: React.FC<PrivateImageProps> = ({
  srcOrKey,
  alt,
  className = '',
  placeholderClassName = 'w-24 h-24 rounded-xl',
  lessonId,
  onClickResolved,
  onResolvedUrl,
}) => {
  const isR2Key = isPrivateR2Key(srcOrKey);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(isR2Key ? null : srcOrKey);
  const [loading, setLoading] = useState<boolean>(isR2Key);
  const [error, setError] = useState<string | null>(null);
  const blobUrlRef = useRef<string | null>(null);
  const onResolvedUrlRef = useRef(onResolvedUrl);
  onResolvedUrlRef.current = onResolvedUrl;

  const revokeCurrentBlob = () => {
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
  };

  const loadProtectedImage = useCallback(async () => {
    revokeCurrentBlob();

    if (!isPrivateR2Key(srcOrKey)) {
      setResolvedUrl(srcOrKey);
      setLoading(false);
      setError(null);
      onResolvedUrlRef.current?.(srcOrKey);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const objectUrl = await fetchPrivateImageBlobUrl(srcOrKey, { lessonId });
      blobUrlRef.current = objectUrl;
      setResolvedUrl(objectUrl);
      onResolvedUrlRef.current?.(objectUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الصورة المحمية');
    } finally {
      setLoading(false);
    }
  }, [lessonId, srcOrKey]);

  useEffect(() => {
    void loadProtectedImage();
    return () => {
      revokeCurrentBlob();
    };
  }, [loadProtectedImage]);

  if (loading) {
    return (
      <div
        className={`flex items-center justify-center bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200 dark:border-white/10 ${placeholderClassName}`}
      >
        <Loader2 className="w-4 h-4 animate-spin text-brand-primary" />
      </div>
    );
  }

  if (error || !resolvedUrl) {
    return (
      <button
        type="button"
        onClick={() => void loadProtectedImage()}
        title={error || 'إعادة المحاولة'}
        className={`flex flex-col items-center justify-center gap-1 p-2 text-center bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-100/70 transition-colors ${placeholderClassName}`}
      >
        <ImageOff className="w-4 h-4" />
        <span className="text-[10px] font-bold inline-flex items-center gap-1">
          <RefreshCw className="w-2.5 h-2.5" />
          إعادة التحميل
        </span>
      </button>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      loading="lazy"
      draggable={false}
      onContextMenu={(e) => e.preventDefault()}
      onError={() => setError('تعذر عرض الصورة')}
      onClick={onClickResolved ? () => onClickResolved(resolvedUrl) : undefined}
      className={className}
    />
  );
};
