import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Film,
  Image as ImageIcon,
  Upload,
  RefreshCw,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Plus,
} from 'lucide-react';
import { formatFileSize, validateClubFile } from './types';

interface SingleMediaDropzoneProps {
  mode: 'video' | 'image';
  label: string;
  helperText?: string;
  buttonLabel?: string;
  file: File | null;
  existingPreviewUrl?: string | null;
  existingFileName?: string | null;
  uploadProgress?: number | null;
  errorMessage?: string | null;
  onSelectFile: (file: File | null) => void;
  onRemoveExisting?: () => void;
}

export const SingleMediaDropzone: React.FC<SingleMediaDropzoneProps> = ({
  mode,
  label,
  helperText,
  buttonLabel,
  file,
  existingPreviewUrl,
  existingFileName,
  uploadProgress = null,
  errorMessage = null,
  onSelectFile,
  onRemoveExisting,
}) => {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!file) {
      setLocalPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setLocalPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const accept =
    mode === 'video'
      ? 'video/mp4,video/webm,.mp4,.webm'
      : 'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif';

  const handleFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const picked = files[0];
    const validationErr = validateClubFile(picked, mode);
    if (validationErr) {
      setLocalError(validationErr);
      return;
    }
    setLocalError(null);
    onSelectFile(picked);
  };

  const activePreview = localPreviewUrl || existingPreviewUrl || null;
  const activeName = file?.name || existingFileName || null;
  const displayError = errorMessage || localError;
  const isUploading = typeof uploadProgress === 'number' && uploadProgress > 0 && uploadProgress < 100;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={inputId} className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
          {label}
        </label>
        {helperText && <span className="text-xs text-[#737373]">{helperText}</span>}
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {!activePreview && !activeName ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            handleFiles(e.dataTransfer.files);
          }}
          className={`rounded-lg border border-dashed p-6 transition-colors ${
            isDragging
              ? 'border-[#D4AF37] bg-[#D4AF37]/5'
              : 'border-white/15 bg-[#0a0a0a] hover:border-white/30'
          }`}
        >
          <div className="flex flex-col items-center justify-center text-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#D4AF37]">
              {mode === 'video' ? <Film className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}
            </div>
            <div className="space-y-1">
              <p className="text-sm font-medium text-white">
                {mode === 'video'
                  ? 'Déposez votre fichier vidéo ici'
                  : 'Déposez votre image ici'}
              </p>
              <p className="text-xs text-[#737373]">
                {mode === 'video'
                  ? 'Formats MP4 ou WebM · 50 Mo maximum'
                  : 'Formats JPG, PNG ou WebP · 50 Mo maximum'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-md border border-white/20 bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5" />
              {buttonLabel || (mode === 'video' ? 'Importer une vidéo' : 'Choisir une image')}
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-white/10 bg-[#0a0a0a] overflow-hidden">
          {activePreview && (
            <div className="bg-black border-b border-white/10">
              {mode === 'video' ? (
                <video
                  src={activePreview}
                  controls
                  preload="metadata"
                  className="max-h-56 w-full object-contain bg-black"
                />
              ) : (
                <img
                  src={activePreview}
                  alt={activeName || label}
                  className="h-44 w-full object-cover"
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-white">
                {activeName || (mode === 'video' ? 'Vidéo importée' : 'Image sélectionnée')}
              </p>
              <p className="text-xs text-[#737373] tabular-nums">
                {file ? `${formatFileSize(file.size)} · Prêt à enregistrer` : 'Fichier enregistré sur LUMAREEL'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Remplacer
              </button>
              <button
                type="button"
                onClick={() => {
                  setLocalError(null);
                  if (file) {
                    onSelectFile(null);
                  } else {
                    onRemoveExisting?.();
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-medium text-red-300 transition hover:bg-red-500/20 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Supprimer
              </button>
            </div>
          </div>

          {typeof uploadProgress === 'number' && uploadProgress > 0 && (
            <div className="border-t border-white/10 px-3.5 py-2.5 bg-[#0d0d0d]">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="text-[#a3a3a3]">
                  {isUploading ? 'Importation en cours…' : 'Importation terminée'}
                </span>
                <span className="font-medium text-white tabular-nums">{uploadProgress}%</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full bg-[#D4AF37] transition-all duration-200"
                  style={{ width: `${Math.min(100, Math.max(0, uploadProgress))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {displayError && (
        <div className="flex items-start gap-2 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" />
          <span>{displayError}</span>
        </div>
      )}
    </div>
  );
};

export interface QueuedPhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  status: 'ready' | 'uploading' | 'done' | 'error';
  progress: number;
  error?: string;
}

interface MultiPhotoDropzoneProps {
  items: QueuedPhotoItem[];
  onAddFiles: (files: File[]) => void;
  onRemoveItem: (id: string) => void;
  disabled?: boolean;
  title?: string;
  buttonLabel?: string;
}

export const MultiPhotoDropzone: React.FC<MultiPhotoDropzoneProps> = ({
  items,
  onAddFiles,
  onRemoveItem,
  disabled = false,
  title = 'Ajouter des photographies officielles',
  buttonLabel = 'Sélectionner des photos',
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  const handleIncoming = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const valid: File[] = [];
    const errors: string[] = [];

    Array.from(fileList).forEach((file) => {
      const err = validateClubFile(file, 'image');
      if (err) {
        errors.push(err);
      } else {
        valid.push(file);
      }
    });

    setValidationErrors(errors);
    if (valid.length > 0) {
      onAddFiles(valid);
    }
  };

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
        className="hidden"
        disabled={disabled}
        onChange={(e) => {
          handleIncoming(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (!disabled) handleIncoming(e.dataTransfer.files);
        }}
        className={`rounded-lg border border-dashed p-5 transition-colors ${
          isDragging
            ? 'border-[#D4AF37] bg-[#D4AF37]/5'
            : 'border-white/15 bg-[#0a0a0a] hover:border-white/30'
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#D4AF37]">
              <ImageIcon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="text-xs text-[#737373] mt-0.5">
                Glissez-déposez plusieurs photos ou cliquez pour parcourir votre appareil (JPG, PNG, WebP · 50 Mo max par fichier).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            {buttonLabel}
          </button>
        </div>
      </div>

      {validationErrors.length > 0 && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 space-y-1">
          {validationErrors.map((err, idx) => (
            <p key={idx} className="text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-400" />
              <span>{err}</span>
            </p>
          ))}
        </div>
      )}

      {items.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {items.map((item) => (
            <div
              key={item.id}
              className="group relative overflow-hidden rounded-lg border border-white/10 bg-[#111111]"
            >
              <div className="aspect-[4/3] w-full bg-black overflow-hidden">
                <img
                  src={item.previewUrl}
                  alt={item.file.name}
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="p-2.5 space-y-1.5">
                <p className="truncate text-xs font-medium text-white" title={item.file.name}>
                  {item.file.name}
                </p>
                <div className="flex items-center justify-between gap-2 text-[11px] text-[#737373] tabular-nums">
                  <span>{formatFileSize(item.file.size)}</span>
                  {item.status === 'done' && (
                    <span className="inline-flex items-center gap-1 text-emerald-400">
                      <CheckCircle2 className="h-3 w-3" />
                      Importée
                    </span>
                  )}
                  {item.status === 'uploading' && (
                    <span className="text-[#D4AF37]">{item.progress}%</span>
                  )}
                  {item.status === 'error' && (
                    <span className="text-red-400">Erreur</span>
                  )}
                </div>

                {item.status === 'uploading' && (
                  <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full bg-[#D4AF37] transition-all duration-150"
                      style={{ width: `${item.progress}%` }}
                    />
                  </div>
                )}

                {item.error && (
                  <p className="text-[11px] text-red-300 leading-tight">{item.error}</p>
                )}

                {item.status !== 'uploading' && !disabled && (
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    className="w-full inline-flex items-center justify-center gap-1 rounded border border-white/10 bg-[#181818] py-1 text-[11px] font-medium text-[#d4d4d4] transition hover:border-red-500/40 hover:text-red-300"
                  >
                    <Trash2 className="h-3 w-3" />
                    Retirer
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
