import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { RotateCcw, RotateCw, X, ZoomIn, ZoomOut } from 'lucide-react';

interface ImageLightboxProps {
  imageUrl: string | null;
  alt?: string;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({
  imageUrl,
  alt = 'صورة مرفقة',
  onClose,
}) => {
  const [scale, setScale] = useState(1);
  const [rotation, setRotation] = useState(0);

  // Reset zoom & rotation whenever a different image is opened
  useEffect(() => {
    setScale(1);
    setRotation(0);
  }, [imageUrl]);

  // Keyboard shortcuts (Escape to close, +/- to zoom) & body scroll lock
  useEffect(() => {
    if (!imageUrl) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(3.5, Number((s + 0.25).toFixed(2))));
      } else if (e.key === '-') {
        setScale((s) => Math.max(0.5, Number((s - 0.25).toFixed(2))));
      } else if (e.key === '0') {
        setScale(1);
        setRotation(0);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [imageUrl, onClose]);

  if (!imageUrl || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="no-print !m-0 fixed inset-0 z-[90] bg-slate-950/92 backdrop-blur-md flex flex-col"
      onClick={onClose}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-slate-900/90 border-b border-slate-800 text-white shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="text-xs sm:text-sm font-bold truncate max-w-[45%]">{alt}</span>
        <div className="flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setScale((s) => Math.max(0.5, Number((s - 0.25).toFixed(2))))}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
            title="تصغير (-)"
            aria-label="تصغير"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="text-xs font-mono px-1.5 min-w-[3.2rem] text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(3.5, Number((s + 0.25).toFixed(2))))}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
            title="تكبير (+)"
            aria-label="تكبير"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 transition-colors"
            title="تدوير الصورة 90°"
            aria-label="تدوير الصورة"
          >
            <RotateCw className="w-4 h-4" />
          </button>
          {(scale !== 1 || rotation !== 0) && (
            <button
              type="button"
              onClick={() => {
                setScale(1);
                setRotation(0);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold transition-colors"
              title="إعادة الحجم الافتراضي (0)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">إعادة ضبط</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-rose-600 hover:bg-rose-500 transition-colors mr-1"
            title="إغلاق (Esc)"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Use flex + margin-auto so zoomed images pan cleanly to all edges without clipping */}
      <div
        className="flex-1 overflow-auto flex p-6"
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.25 : -0.25;
            setScale((s) => Math.min(3.5, Math.max(0.5, Number((s + delta).toFixed(2)))));
          }
        }}
      >
        <div className="m-auto" onClick={(e) => e.stopPropagation()}>
          <img
            src={imageUrl}
            alt={alt}
            onDoubleClick={() => setScale((s) => (s > 1 ? 1 : 2))}
            style={{
              height: scale > 1 ? `${Math.round(scale * 78)}vh` : undefined,
              width: scale > 1 ? 'auto' : undefined,
              transform:
                scale <= 1
                  ? `scale(${scale}) rotate(${rotation}deg)`
                  : `rotate(${rotation}deg)`,
              transition: 'transform 150ms ease-out',
            }}
            className={`${
              scale > 1 ? 'max-w-none max-h-none cursor-zoom-out' : 'max-w-[90vw] max-h-[82vh] cursor-zoom-in'
            } object-contain rounded-lg shadow-2xl bg-white select-none`}
          />
        </div>
      </div>
    </div>,
    document.body
  );
};
