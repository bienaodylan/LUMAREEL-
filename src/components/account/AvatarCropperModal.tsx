import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertCircle,
  Camera,
  Check,
  Image as ImageIcon,
  Loader2,
  Minus,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { lockBodyScroll } from '../../utils/scrollLock';
import { UserAvatar } from './UserAvatar';

interface AvatarCropperModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentAvatarUrl?: string | null;
  displayName?: string | null;
  email?: string | null;
  isEn?: boolean;
  onSaveCroppedAvatar: (imageDataUrl: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveAvatar: () => Promise<{ ok: boolean; error?: string }>;
}

type ModalStep = 'menu' | 'camera' | 'crop' | 'confirm_delete';

const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_INPUT_BYTES = 10 * 1024 * 1024; // 10 Mo avant redimensionnement/compression
const VIEWPORT_SIZE = 240;
const OUTPUT_SIZE = 512;

export const AvatarCropperModal: React.FC<AvatarCropperModalProps> = ({
  isOpen,
  onClose,
  currentAvatarUrl,
  displayName,
  email,
  isEn = false,
  onSaveCroppedAvatar,
  onRemoveAvatar,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [step, setStep] = useState<ModalStep>('menu');
  const [cameraSupported, setCameraSupported] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [readingFile, setReadingFile] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Cropper state
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  const cleanupSource = useCallback(() => {
    setSourceUrl((prev) => {
      if (prev && prev.startsWith('blob:')) {
        URL.revokeObjectURL(prev);
      }
      return null;
    });
    imageRef.current = null;
  }, []);

  // IMPORTANT : ne dépendre QUE de `isOpen` pour ne jamais réinitialiser l'étape
  // 'crop' quand le parent se re-rend au retour de la galerie photo.
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    setStep('menu');
    setError(null);
    setBusy(false);
    setReadingFile(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });

    const hasMediaDevices =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
    if (hasMediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
      navigator.mediaDevices
        .enumerateDevices()
        .then((devices) => {
          const hasVideoInput = devices.some((d) => d.kind === 'videoinput');
          setCameraSupported(hasVideoInput);
        })
        .catch(() => {
          setCameraSupported(hasMediaDevices);
        });
    } else {
      setCameraSupported(hasMediaDevices);
    }

    const unlock = lockBodyScroll();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopCamera();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unlock();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, stopCamera]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  const computeBaseScale = (w: number, h: number) => {
    if (!w || !h) return 1;
    return Math.max(VIEWPORT_SIZE / w, VIEWPORT_SIZE / h);
  };

  const clampOffset = useCallback(
    (nextX: number, nextY: number, currentZoom: number, w: number, h: number) => {
      const baseScale = computeBaseScale(w, h);
      const renderedW = w * baseScale * currentZoom;
      const renderedH = h * baseScale * currentZoom;
      const maxX = Math.max(0, (renderedW - VIEWPORT_SIZE) / 2);
      const maxY = Math.max(0, (renderedH - VIEWPORT_SIZE) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, nextX)),
        y: Math.min(maxY, Math.max(-maxY, nextY)),
      };
    },
    []
  );

  const loadImageIntoCropper = useCallback(
    (url: string) => {
      setError(null);
      setReadingFile(true);
      const img = new Image();
      img.onload = () => {
        setReadingFile(false);
        if (!img.naturalWidth || !img.naturalHeight) {
          setError(isEn ? 'Unable to read this image.' : 'Impossible de lire cette image.');
          return;
        }
        imageRef.current = img;
        setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
        setSourceUrl(url);
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setStep('crop');
      };
      img.onerror = () => {
        setReadingFile(false);
        setError(
          isEn
            ? 'This file could not be loaded as an image. Try JPG, PNG or WebP.'
            : 'Ce fichier n’a pas pu être chargé comme une image valide. Essayez un fichier JPG, PNG ou WebP.'
        );
      };
      img.src = url;
    },
    [isEn]
  );

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);

    const mime = (file.type || '').toLowerCase();
    const isProbablyImage =
      !mime || mime.startsWith('image/') || ALLOWED_MIMES.has(mime);
    if (!isProbablyImage) {
      setError(
        isEn
          ? 'Unsupported format. Please choose an image (JPG, PNG or WebP).'
          : 'Format non pris en charge. Veuillez choisir une image (JPG, PNG ou WebP).'
      );
      return;
    }
    if (file.size > MAX_INPUT_BYTES) {
      setError(
        isEn
          ? 'This image exceeds the 10 MB limit.'
          : 'Cette image dépasse la taille maximale de 10 Mo.'
      );
      return;
    }

    cleanupSource();
    setReadingFile(true);
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setReadingFile(false);
        setError(
          isEn ? 'Unable to read the selected file.' : 'Impossible de lire la photo sélectionnée.'
        );
        return;
      }
      loadImageIntoCropper(dataUrl);
    };
    reader.onerror = () => {
      setReadingFile(false);
      setError(
        isEn ? 'Unable to read the selected file.' : 'Impossible de lire la photo sélectionnée.'
      );
    };
    reader.readAsDataURL(file);
  };

  const handleOpenCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        isEn
          ? 'Camera access is not available on this device.'
          : 'La caméra n’est pas disponible sur cet appareil.'
      );
      return;
    }
    setStep('camera');
    setCameraReady(false);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setCameraReady(true);
      }
    } catch {
      stopCamera();
      setStep('menu');
      setError(
        isEn
          ? 'Unable to access the camera. Please check your browser permissions or import a photo.'
          : 'Impossible d’accéder à la caméra. Vérifiez vos autorisations ou importez une photo.'
      );
    }
  };

  const handleCaptureCameraPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const capturedDataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopCamera();
    cleanupSource();
    loadImageIntoCropper(capturedDataUrl);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(
      clampOffset(
        dragRef.current.origX + dx,
        dragRef.current.origY + dy,
        zoom,
        naturalSize.w,
        naturalSize.h
      )
    );
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleZoomChange = (nextZoom: number) => {
    const clampedZoom = Math.min(3, Math.max(1, Number(nextZoom.toFixed(2))));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom, naturalSize.w, naturalSize.h));
  };

  const handleConfirmCrop = async () => {
    const img = imageRef.current;
    if (!img || !naturalSize.w || !naturalSize.h) return;

    setBusy(true);
    setError(null);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponible.');

      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      const baseScale = computeBaseScale(naturalSize.w, naturalSize.h);
      const scale = baseScale * zoom;
      const ratio = OUTPUT_SIZE / VIEWPORT_SIZE;

      const drawW = naturalSize.w * scale * ratio;
      const drawH = naturalSize.h * scale * ratio;
      const drawX = (OUTPUT_SIZE - drawW) / 2 + offset.x * ratio;
      const drawY = (OUTPUT_SIZE - drawH) / 2 + offset.y * ratio;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
      const res = await onSaveCroppedAvatar(dataUrl);
      if (!res.ok) {
        setError(res.error || (isEn ? 'Failed to save photo.' : 'Impossible d’enregistrer la photo.'));
        return;
      }
      cleanupSource();
      onClose();
    } catch (err: any) {
      setError(err?.message || (isEn ? 'Upload failed.' : 'Erreur lors du traitement de la photo.'));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await onRemoveAvatar();
      if (!res.ok) {
        setError(res.error || (isEn ? 'Failed to remove photo.' : 'Impossible de supprimer la photo.'));
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const baseScale = computeBaseScale(naturalSize.w, naturalSize.h);
  const renderedWidth = naturalSize.w * baseScale * zoom;
  const renderedHeight = naturalSize.h * baseScale * zoom;

  const handleRequestClose = () => {
    if (busy) return;
    stopCamera();
    cleanupSource();
    onClose();
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[160] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Profile photo' : 'Photo de profil'}
      onClick={handleRequestClose}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[92dvh] flex flex-col bg-[#FBFBFD] text-[#111111] dark:bg-[#0B0B0B] dark:text-white border-t sm:border border-black/10 dark:border-white/12 rounded-t-2xl sm:rounded-xl overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-black/10 dark:border-white/10">
          <h2 className="text-sm font-agrandir-extrabold tracking-tight">
            {step === 'crop'
              ? isEn
                ? 'Crop and position'
                : 'Recadrer la photo'
              : step === 'camera'
                ? isEn
                  ? 'Take a photo'
                  : 'Prendre une photo'
                : step === 'confirm_delete'
                  ? isEn
                    ? 'Remove profile photo'
                    : 'Supprimer la photo'
                  : isEn
                    ? 'Profile photo'
                    : 'Photo de profil'}
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={handleRequestClose}
            aria-label={isEn ? 'Close' : 'Fermer'}
            className="w-9 h-9 -mr-1.5 rounded-full flex items-center justify-center text-black/55 dark:text-white/55 hover:text-black dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4"
          style={{
            paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {error && (
            <div className="flex items-start gap-2.5 border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-300 rounded-md">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 'menu' && (
            <div className="space-y-5">
              <div className="flex flex-col items-center gap-2 py-2">
                <UserAvatar
                  src={currentAvatarUrl}
                  name={displayName}
                  email={email}
                  size="xl"
                />
                <p className="text-xs text-black/50 dark:text-white/50">
                  {isEn ? 'JPG, PNG or WebP · Max 10 MB' : 'JPG, PNG ou WebP · 10 Mo maximum'}
                </p>
              </div>

              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                <button
                  type="button"
                  disabled={readingFile}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-3.5 flex items-center gap-3 text-left text-sm font-agrandir-semibold hover:opacity-75 transition-opacity disabled:opacity-50 cursor-pointer"
                >
                  {readingFile ? (
                    <Loader2 className="w-4 h-4 opacity-70 animate-spin" strokeWidth={1.6} />
                  ) : (
                    <ImageIcon className="w-4 h-4 opacity-70" strokeWidth={1.6} />
                  )}
                  <span>
                    {readingFile
                      ? isEn
                        ? 'Loading photo…'
                        : 'Chargement de la photo…'
                      : isEn
                        ? 'Import a photo'
                        : 'Importer une photo'}
                  </span>
                </button>

                {cameraSupported && (
                  <button
                    type="button"
                    onClick={() => void handleOpenCamera()}
                    className="w-full py-3.5 flex items-center gap-3 text-left text-sm font-agrandir-semibold hover:opacity-75 transition-opacity cursor-pointer"
                  >
                    <Camera className="w-4 h-4 opacity-70" strokeWidth={1.6} />
                    <span>{isEn ? 'Take a photo' : 'Prendre une photo'}</span>
                  </button>
                )}

                {currentAvatarUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setStep('confirm_delete');
                    }}
                    className="w-full py-3.5 flex items-center gap-3 text-left text-sm font-agrandir-semibold text-red-600 dark:text-red-400 hover:opacity-75 transition-opacity cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                    <span>{isEn ? 'Remove current photo' : 'Supprimer la photo'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {step === 'camera' && (
            <div className="space-y-4">
              <div className="relative mx-auto w-[240px] h-[240px] rounded-full overflow-hidden bg-black border border-black/15 dark:border-white/15">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                {!cameraReady && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/70">
                    <Loader2 className="w-5 h-5 animate-spin text-white" />
                  </div>
                )}
              </div>
              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setStep('menu');
                  }}
                  className="px-4 py-2.5 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold cursor-pointer"
                >
                  {isEn ? 'Back' : 'Retour'}
                </button>
                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={handleCaptureCameraPhoto}
                  className="flex-1 py-2.5 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold disabled:opacity-40 cursor-pointer"
                >
                  {isEn ? 'Capture' : 'Prendre la photo'}
                </button>
              </div>
            </div>
          )}

          {step === 'crop' && sourceUrl && (
            <div className="space-y-5">
              <p className="text-xs text-black/55 dark:text-white/55 text-center">
                {isEn
                  ? 'Drag to reposition your photo and adjust zoom.'
                  : 'Déplacez votre photo pour la centrer et ajustez le zoom.'}
              </p>

              {/* Circular interactive crop viewport (rond de cadrage) */}
              <div className="relative mx-auto w-[264px] h-[264px] rounded-xl bg-black/95 flex items-center justify-center overflow-hidden border border-black/15 dark:border-white/15">
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{ width: VIEWPORT_SIZE, height: VIEWPORT_SIZE }}
                  className="relative rounded-full overflow-hidden bg-black ring-2 ring-white/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] touch-none cursor-grab active:cursor-grabbing select-none"
                >
                  <img
                    src={sourceUrl}
                    alt=""
                    draggable={false}
                    style={{
                      width: `${renderedWidth}px`,
                      height: `${renderedHeight}px`,
                      transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px)`,
                    }}
                    className="absolute left-1/2 top-1/2 max-w-none pointer-events-none"
                  />
                </div>
              </div>

              {/* Zoom controls */}
              <div className="flex items-center gap-3 px-2">
                <button
                  type="button"
                  onClick={() => handleZoomChange(zoom - 0.15)}
                  aria-label={isEn ? 'Zoom out' : 'Dézoomer'}
                  className="p-1.5 rounded-md border border-black/10 dark:border-white/15 cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.02}
                  value={zoom}
                  onChange={(e) => handleZoomChange(Number(e.target.value))}
                  aria-label="Zoom"
                  className="flex-1 accent-[#111111] dark:accent-white"
                />
                <button
                  type="button"
                  onClick={() => handleZoomChange(zoom + 0.15)}
                  aria-label={isEn ? 'Zoom in' : 'Zoomer'}
                  className="p-1.5 rounded-md border border-black/10 dark:border-white/15 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                  }}
                  title={isEn ? 'Reset' : 'Réinitialiser'}
                  className="p-1.5 rounded-md border border-black/10 dark:border-white/15 text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    cleanupSource();
                    setStep('menu');
                  }}
                  className="px-4 py-2.5 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold disabled:opacity-40 cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmCrop()}
                  className="flex-1 py-2.5 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {busy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{isEn ? 'Saving…' : 'Enregistrement…'}</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Save photo' : 'Enregistrer la photo'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {step === 'confirm_delete' && (
            <div className="space-y-5">
              <p className="text-sm text-black/70 dark:text-white/70 leading-relaxed">
                {isEn
                  ? 'Are you sure you want to remove your profile photo? Your account will return to the default initials avatar.'
                  : 'Voulez-vous vraiment supprimer votre photo de profil ? Votre compte affichera de nouveau l’avatar par défaut avec vos initiales.'}
              </p>
              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setStep('menu')}
                  className="px-4 py-2.5 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Annuler'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConfirmDelete()}
                  className="px-4 py-2.5 rounded-md bg-red-600 text-white text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEn ? 'Remove photo' : 'Supprimer'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
