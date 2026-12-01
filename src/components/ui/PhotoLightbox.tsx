import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, ChevronLeft, ChevronRight, Download } from 'lucide-react';

export interface LightboxPhoto {
  id: string;
  url: string;
  title?: string;
  caption?: string;
  subtitle?: string;
  downloadable?: boolean;
}

interface PhotoLightboxProps {
  photos: LightboxPhoto[];
  currentIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({
  photos,
  currentIndex,
  onClose,
  onNavigate,
}) => {
  const touchStartXRef = useRef<number | null>(null);
  const isOpen = currentIndex !== null && currentIndex >= 0 && currentIndex < photos.length;
  const activePhoto = isOpen ? photos[currentIndex] : null;

  useEffect(() => {
    if (!isOpen || currentIndex === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowRight' && photos.length > 1) {
        onNavigate((currentIndex + 1) % photos.length);
      } else if (e.key === 'ArrowLeft' && photos.length > 1) {
        onNavigate((currentIndex - 1 + photos.length) % photos.length);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, currentIndex, photos.length, onClose, onNavigate]);

  if (!isOpen || !activePhoto || currentIndex === null || typeof document === 'undefined') return null;

  const hasMultiple = photos.length > 1;
  const goPrev = () => onNavigate((currentIndex - 1 + photos.length) % photos.length);
  const goNext = () => onNavigate((currentIndex + 1) % photos.length);

  const handleDownload = async () => {
    try {
      const res = await fetch(activePhoto.url);
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `lumareel-${activePhoto.id}.jpg`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(blobUrl);
    } catch {
      const link = document.createElement('a');
      link.href = activePhoto.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.click();
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[170] bg-black/95 backdrop-blur-md flex flex-col select-none"
      role="dialog"
      aria-modal="true"
      aria-label={activePhoto.title || 'Aperçu photo LUMAREEL'}
      onClick={onClose}
      onTouchStart={(e) => {
        touchStartXRef.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (!hasMultiple || touchStartXRef.current === null) return;
        const endX = e.changedTouches[0]?.clientX ?? touchStartXRef.current;
        const diff = touchStartXRef.current - endX;
        touchStartXRef.current = null;
        if (Math.abs(diff) > 48) {
          if (diff > 0) goNext();
          else goPrev();
        }
      }}
    >
      {/* Top Bar */}
      <div
        className="flex items-center justify-between px-4 sm:px-6 min-h-16 py-2 border-b border-white/10 shrink-0"
        style={{ paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 flex items-center gap-3">
          {hasMultiple && (
            <span className="text-[11px] font-semibold tracking-[0.14em] uppercase text-white/60 tabular-nums">
              {currentIndex + 1} / {photos.length}
            </span>
          )}
          {activePhoto.subtitle && (
            <span className="text-xs text-white/50 truncate hidden sm:inline">
              {activePhoto.subtitle}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {activePhoto.downloadable && (
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 text-white text-xs font-medium transition-colors"
              title="Télécharger la photo"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Télécharger</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full border border-white/15 bg-white/5 hover:bg-white/15 text-white flex items-center justify-center transition-colors"
            aria-label="Fermer la visionneuse"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Image Stage */}
      <div
        className="relative flex-1 min-h-0 flex items-center justify-center px-3 sm:px-14 py-4"
        onClick={(e) => e.stopPropagation()}
      >
        {hasMultiple && (
          <button
            type="button"
            onClick={goPrev}
            className="hidden sm:flex absolute left-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full border border-white/15 bg-black/60 hover:bg-white/15 text-white items-center justify-center transition-colors"
            aria-label="Photo précédente"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        <img
          src={activePhoto.url}
          alt={activePhoto.caption || activePhoto.title || 'Photographie LUMAREEL'}
          className="max-w-full max-h-full w-auto h-auto object-contain rounded-lg"
          draggable={false}
        />

        {hasMultiple && (
          <button
            type="button"
            onClick={goNext}
            className="hidden sm:flex absolute right-4 top-1/2 -translate-y-1/2 z-10 w-11 h-11 rounded-full border border-white/15 bg-black/60 hover:bg-white/15 text-white items-center justify-center transition-colors"
            aria-label="Photo suivante"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Bottom Caption + Mobile Navigation */}
      <div
        className="px-4 sm:px-6 py-4 border-t border-white/10 shrink-0 flex flex-col sm:flex-row items-center justify-between gap-3"
        style={{ paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 text-center sm:text-left">
          {activePhoto.title && (
            <p className="text-sm font-medium text-white truncate">{activePhoto.title}</p>
          )}
          {activePhoto.caption && activePhoto.caption !== activePhoto.title && (
            <p className="text-xs text-white/60 mt-0.5 line-clamp-2">{activePhoto.caption}</p>
          )}
        </div>

        {hasMultiple && (
          <div className="flex sm:hidden items-center gap-3">
            <button
              type="button"
              onClick={goPrev}
              className="px-4 py-2 rounded-full border border-white/15 bg-white/5 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Précédente
            </button>
            <button
              type="button"
              onClick={goNext}
              className="px-4 py-2 rounded-full border border-white/15 bg-white/5 text-white text-xs font-medium inline-flex items-center gap-1"
            >
              Suivante
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
