import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Car,
  Check,
  Gift,
  RotateCcw,
  Ticket,
  X,
} from 'lucide-react';
import {
  SurpriseRevealStyle,
  SurpriseRewardType,
  isSafeMediaUrl,
} from './types';

export interface SurpriseRevealStageProps {
  rewardType?: SurpriseRewardType;
  revealStyle?: SurpriseRevealStyle;
  rewardTitle: string;
  rewardSubtitle?: string;
  rewardPoints?: number | null;
  coverUrl?: string;
  teaserCoverUrl?: string;
  natureLabel?: string;
  isEn?: boolean;
  /** Déjà révélé sans rejouer la transition */
  initialRevealed?: boolean;
  /** Mode aperçu dans l'admin */
  previewMode?: boolean;
  onRevealComplete?: () => void;
  onClose?: () => void;
}

const EASE_STUDIO: [number, number, number, number] = [0.22, 1, 0.36, 1];

const REWARD_CATEGORY_LABELS: Record<SurpriseRewardType, { fr: string; en: string }> = {
  car: { fr: 'Grand Lot', en: 'Grand Prize' },
  concert_ticket: { fr: 'Billet Concert', en: 'Concert Ticket' },
  vip_ticket: { fr: 'Billet VIP', en: 'VIP Ticket' },
  backstage_access: { fr: 'Accès Backstage', en: 'Backstage Access' },
  gift_points: { fr: 'Gift Points', en: 'Gift Points' },
  experience: { fr: 'Expérience Privée', en: 'Private Experience' },
  physical_gift: { fr: 'Cadeau Exclusif', en: 'Exclusive Gift' },
  exclusive_surprise: { fr: 'Surprise LUMAREEL', en: 'LUMAREEL Surprise' },
  partner_perk: { fr: 'Privilège Partenaire', en: 'Partner Privilege' },
  custom: { fr: 'Récompense', en: 'Reward' },
};

const DEFAULT_FALLBACK_VISUALS: Partial<Record<SurpriseRewardType, string>> = {
  car: '/assets/surprise-car-reveal.jpg',
};

export const SurpriseRevealStage: React.FC<SurpriseRevealStageProps> = ({
  rewardType = 'exclusive_surprise',
  revealStyle = 'spotlight_veil',
  rewardTitle,
  rewardSubtitle,
  rewardPoints,
  coverUrl,
  teaserCoverUrl,
  natureLabel,
  isEn = false,
  initialRevealed = false,
  previewMode = false,
  onRevealComplete,
  onClose,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const [phase, setPhase] = useState<'silhouette' | 'revealing' | 'revealed'>(
    initialRevealed || prefersReducedMotion ? 'revealed' : 'silhouette'
  );
  const [replaySeed, setReplaySeed] = useState(0);
  const hasNotifiedRef = useRef(false);
  const onRevealCompleteRef = useRef(onRevealComplete);
  onRevealCompleteRef.current = onRevealComplete;

  // Dévoilement AUTOMATIQUE immédiat dès l'ouverture (aucune fenêtre intermédiaire)
  useEffect(() => {
    hasNotifiedRef.current = false;

    if (initialRevealed || prefersReducedMotion) {
      setPhase('revealed');
      if (!initialRevealed && !hasNotifiedRef.current) {
        hasNotifiedRef.current = true;
        onRevealCompleteRef.current?.();
      }
      return;
    }

    setPhase('silhouette');
    const t1 = window.setTimeout(() => {
      setPhase('revealing');
    }, 160);
    const t2 = window.setTimeout(() => {
      setPhase('revealed');
      if (!hasNotifiedRef.current) {
        hasNotifiedRef.current = true;
        onRevealCompleteRef.current?.();
      }
    }, 1300);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [initialRevealed, prefersReducedMotion, rewardTitle, coverUrl, revealStyle, rewardType, replaySeed]);

  const effectiveRevealUrl = isSafeMediaUrl(coverUrl)
    ? coverUrl!
    : DEFAULT_FALLBACK_VISUALS[rewardType] || '';

  const effectiveTeaserUrl = isSafeMediaUrl(teaserCoverUrl) ? teaserCoverUrl! : '';

  const categoryLabel =
    (REWARD_CATEGORY_LABELS[rewardType] || REWARD_CATEGORY_LABELS.exclusive_surprise)[
      isEn ? 'en' : 'fr'
    ];

  const handleReplay = () => {
    setReplaySeed((n) => n + 1);
  };

  const renderFallbackGraphic = () => {
    if (rewardType === 'gift_points') {
      return (
        <div className="w-full h-full flex flex-col items-center justify-center bg-[#060606] text-white px-6 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(58% 58% at 50% 42%, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.03) 48%, rgba(0,0,0,0) 78%)',
            }}
          />
          <span className="relative text-[10px] uppercase tracking-[0.34em] text-white/45 font-agrandir-semibold">
            LUMAREEL GIFT POINTS
          </span>
          <span className="relative mt-3 font-agrandir-extrabold text-6xl sm:text-7xl tracking-tight tabular-nums leading-none">
            +{Number(rewardPoints || 0).toLocaleString('fr-FR')}
          </span>
          <span className="relative mt-2 text-xs uppercase tracking-[0.28em] text-white/55 font-agrandir-semibold">
            GP
          </span>
        </div>
      );
    }

    if (
      rewardType === 'concert_ticket' ||
      rewardType === 'vip_ticket' ||
      rewardType === 'backstage_access'
    ) {
      return (
        <div className="w-full h-full flex items-center justify-center bg-[#060606] px-6 relative overflow-hidden">
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(60% 54% at 50% 35%, rgba(255,255,255,0.15) 0%, transparent 72%)',
            }}
          />
          <div className="relative w-full max-w-[300px] rounded-[18px] border border-white/20 bg-gradient-to-br from-[#171717] via-[#0c0c0c] to-[#050505] p-5 text-white shadow-[0_28px_70px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-[9px] uppercase tracking-[0.28em] text-white/55 font-agrandir-semibold">
                LUMAREEL PASS
              </span>
              <Ticket className="w-4 h-4 text-white/75" strokeWidth={1.6} />
            </div>
            <div className="py-5 space-y-1.5">
              <p className="text-[10px] uppercase tracking-[0.22em] text-white/45">
                {categoryLabel}
              </p>
              <p className="font-agrandir-extrabold text-lg leading-snug tracking-tight">
                {rewardTitle || 'Invitation LUMAREEL'}
              </p>
            </div>
            <div className="pt-3 border-t border-dashed border-white/15 flex items-center justify-between text-[10px] text-white/45 font-mono">
              <span>ACCESS · CONFIRMED</span>
              <span>VIP</span>
            </div>
          </div>
        </div>
      );
    }

    const IconComponent = rewardType === 'car' ? Car : Gift;
    return (
      <div className="w-full h-full flex flex-col items-center justify-center bg-[#060606] text-white px-6 relative overflow-hidden">
        <div
          aria-hidden="true"
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(56% 52% at 50% 42%, rgba(255,255,255,0.14) 0%, transparent 72%)',
          }}
        />
        <div className="relative w-20 h-20 rounded-full border border-white/18 bg-white/[0.04] flex items-center justify-center">
          <IconComponent className="w-8 h-8 text-white/90" strokeWidth={1.4} />
        </div>
        <p className="relative mt-4 text-[10px] uppercase tracking-[0.3em] text-white/45">
          {categoryLabel}
        </p>
      </div>
    );
  };

  return (
    <div className="w-full rounded-[22px] border border-black/12 dark:border-white/14 bg-[#070707] text-white overflow-hidden shadow-[0_24px_70px_rgba(0,0,0,0.32)]">
      {/* BARRE SUPÉRIEURE SOBRE */}
      <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3 bg-[#0a0a0a]">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-white/80 shrink-0" />
          <span className="text-[10px] uppercase tracking-[0.24em] text-white/60 font-agrandir-semibold truncate">
            {previewMode
              ? isEn
                ? 'Live Reveal Preview'
                : 'Prévisualisation en direct'
              : natureLabel || categoryLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {phase === 'revealed' && !prefersReducedMotion && (
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 hover:border-white/40 px-3 py-1 text-[10px] uppercase tracking-[0.16em] text-white/75 hover:text-white transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" strokeWidth={1.8} />
              <span>{isEn ? 'Replay' : 'Revoir'}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close' : 'Fermer'}
              className="w-7 h-7 rounded-full border border-white/15 hover:border-white/40 flex items-center justify-center text-white/70 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* SCÈNE VISUELLE DE RÉVÉLATION AUTOMATIQUE */}
      <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] bg-[#040404] overflow-hidden select-none">
        {/* Visuel final : émerge de la silhouette sombre vers la pleine clarté */}
        <motion.div
          className="absolute inset-0"
          initial={false}
          animate={{
            scale:
              phase === 'revealed'
                ? 1
                : revealStyle === 'studio_zoom'
                  ? 1.14
                  : 1.07,
            filter:
              phase === 'revealed'
                ? 'blur(0px) brightness(1)'
                : phase === 'revealing'
                  ? 'blur(5px) brightness(0.72)'
                  : 'blur(20px) brightness(0.14)',
            rotateY:
              revealStyle === 'card_reveal' && phase === 'silhouette' ? 16 : 0,
          }}
          transition={{ duration: 1.1, ease: EASE_STUDIO }}
        >
          {effectiveRevealUrl ? (
            <img
              src={effectiveRevealUrl}
              alt={rewardTitle || 'Surprise LUMAREEL'}
              className="w-full h-full object-cover"
            />
          ) : (
            renderFallbackGraphic()
          )}
        </motion.div>

        {/* Projecteur zénithal studio */}
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          animate={{
            opacity: phase === 'revealing' ? 0.95 : phase === 'revealed' ? 0.28 : 0.6,
          }}
          transition={{ duration: 0.9, ease: EASE_STUDIO }}
          style={{
            background:
              'conic-gradient(from 180deg at 50% -18%, transparent 154deg, rgba(255,255,255,0.22) 172deg, rgba(255,255,255,0.42) 180deg, rgba(255,255,255,0.22) 188deg, transparent 206deg)',
          }}
        />

        {/* Balayage lumineux automatique pendant la révélation */}
        <AnimatePresence>
          {phase === 'revealing' && (
            <motion.div
              key={`light-sweep-${replaySeed}`}
              aria-hidden="true"
              initial={{ x: '-115%', opacity: 0 }}
              animate={{ x: '135%', opacity: [0, 0.92, 0] }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.08, ease: EASE_STUDIO }}
              className="pointer-events-none absolute inset-y-0 w-[56%] -skew-x-12"
              style={{
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.46) 50%, transparent 100%)',
              }}
            />
          )}
        </AnimatePresence>

        {/* Voile studio sombre qui se lève automatiquement sans aucune fenêtre ni bouton */}
        <AnimatePresence>
          {phase !== 'revealed' && (
            <motion.div
              key={`studio-veil-${replaySeed}`}
              aria-hidden="true"
              initial={{ y: '0%', opacity: 0.94 }}
              animate={
                phase === 'revealing'
                  ? revealStyle === 'curtain_lift'
                    ? { y: '-105%', opacity: 0.2 }
                    : { opacity: 0, scale: 1.06 }
                  : { y: '0%', opacity: 0.94 }
              }
              exit={{ opacity: 0 }}
              transition={{ duration: 1.08, ease: EASE_STUDIO }}
              className="pointer-events-none absolute inset-0 z-10 bg-[#050505]"
            >
              {effectiveTeaserUrl && (
                <img
                  src={effectiveTeaserUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover opacity-28 mix-blend-luminosity"
                />
              )}
              <div
                className="absolute inset-0 opacity-45"
                style={{
                  background:
                    'repeating-linear-gradient(105deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 2px, transparent 2px, transparent 28px)',
                }}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {/* Vignette douce en bas une fois révélé */}
        {phase === 'revealed' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#070707] via-[#070707]/50 to-transparent"
          />
        )}
      </div>

      {/* CARTEL ÉDITORIAL DU LOT RÉVÉLÉ */}
      <AnimatePresence mode="wait">
        {phase === 'revealed' && (
          <motion.div
            key="revealed-caption"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.42, ease: EASE_STUDIO }}
            className="px-5 sm:px-7 py-5 sm:py-6 space-y-2.5 bg-[#070707]"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.24em] text-white/55 font-agrandir-semibold">
                <Check className="w-3.5 h-3.5 text-white" strokeWidth={2.2} />
                <span>{categoryLabel}</span>
              </span>
              {rewardType === 'gift_points' && rewardPoints && rewardPoints > 0 && (
                <span className="text-xs font-agrandir-extrabold tabular-nums text-white px-2.5 py-0.5 rounded-full border border-white/20 bg-white/10">
                  +{rewardPoints.toLocaleString('fr-FR')} GP
                </span>
              )}
            </div>

            <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight leading-tight text-white">
              {rewardTitle}
            </h2>

            {rewardSubtitle && (
              <p className="text-sm text-white/62 leading-relaxed max-w-xl">
                {rewardSubtitle}
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
