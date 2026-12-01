import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { MembershipEdition, MembershipPlan, MembershipCard } from '../types';
import type { CardOrderContextData } from './LumareelCardOrderPage';
import { ArrowDown, ArrowRight } from 'lucide-react';
import {
  AnimatePresence,
  motion,
  MotionValue,
  animate,
  useMotionValue,
  useMotionTemplate,
  useSpring,
  useReducedMotion,
} from 'framer-motion';

export const CARD_FRONT_IMG = '/assets/aistudio/IMG_6112_896cf3ce.png';
export const CARD_BACK_IMG = '/assets/aistudio/IMG_6111_952dcd49.png';

/** Garantit que toute mention « Black Card » affiche toujours « LUMAREEL Black Card ». */
const ensureLumareelBlackCard = (text: string): string =>
  text.replace(/(?<!LUMAR[EÉ]EL\s)(black\s+card)/gi, 'LUMAREEL Black Card');

interface LumareelCardLandingPageProps {
  onGoToWallet?: () => void;
  onCardIssued?: (card: MembershipCard) => void;
  onStartOrder?: (context: CardOrderContextData) => void;
  hasActiveCard?: boolean;
  activeCardNumber?: string;
}

const EASE_CINEMA: [number, number, number, number] = [0.22, 1, 0.36, 1];

// 11 étapes discrètes (1 scroll = 1 action) :
// 0: Hero | 1: Recto | 2: Verso | 3..9: 7 privilèges (7 scrolls) | 10: Insertion dans l’étui
const STEP_HERO = 0;
const STEP_RECTO = 1;
const STEP_VERSO = 2;
const STEP_PERK_START = 3;
const PERK_TOTAL = 7;
const STEP_PERK_END = STEP_PERK_START + PERK_TOTAL - 1; // 9
const STEP_WALLET = STEP_PERK_END + 1; // 10
const LAST_STEP = STEP_WALLET;

const CARD_COPY = {
  fr: {
    brandSignature: 'LUMAREEL BLACK CARD',
    heroTitle: 'Les concerts. Mais autrement.',
    heroSub:
      'Plus qu’une présence. Une expérience privilégiée dans l’univers LUMAREEL.',
    heroCta: 'Découvrir la LUMAREEL Black Card',
    ctaOrder: 'Obtenir ma LUMAREEL Black Card',
    ctaViewMyCard: 'Voir ma LUMAREEL Black Card',
    priceSuffix: '/ an',

    beat1Title: 'Une vraie carte. Entre vos mains.',
    beat1Sub: 'Pensée pour vous accompagner d’une soirée à l’autre.',
    beat2Title: 'We don’t just do concerts. We create memories.',
    beat2Sub: 'Chaque face porte la signature réelle de la LUMAREEL Black Card.',
    sideFront: 'Recto',
    sideBack: 'Verso',
    flipHint: 'Retourner la carte',

    perkParkingTitle: 'Place de parking réservée',
    perkParkingDesc:
      'Votre emplacement vous attend déjà à l’arrivée. Plus rien à chercher avant d’entrer.',
    perkQueueTitle: 'Accès prioritaire dans la file d’attente',
    perkQueueDesc:
      'Vous franchissez les portes sans attendre, par le passage dédié aux membres.',
    perkVipTitle: 'Placement VIP aux premiers rangs',
    perkVipDesc:
      'Au plus près de la scène, là où l’énergie du concert prend toute son intensité.',
    perkDrinkTitle: 'Rafraîchissement offert',
    perkDrinkDesc:
      'Une boisson vous est offerte pour accompagner le moment en toute simplicité.',
    perkPresaleTitle: 'Accès aux préventes',
    perkPresaleDesc:
      'Vous réservez vos places avant l’ouverture au grand public, dès l’annonce des dates.',
    perkMeetTitle: 'Accès aux Meet & Greet',
    perkMeetDesc:
      'Ce qui se passe hors scène peut aussi vous appartenir : la rencontre réelle avec les artistes.',
    perkPartnerTitle: 'Réduction sur les articles de nos partenaires',
    perkPartnerDesc:
      'L’univers LUMAREEL se prolonge au-delà du concert, avec des tarifs préférentiels sur les articles de nos marques et boutiques partenaires.',

    perksKicker: 'Sept privilèges. Une seule carte.',
    hlParking: 'Votre place vous attend.',
    hlQueue: 'Pas de file. Jamais.',
    hlVip: 'Au premier rang.',
    hlDrink: 'Le temps de savourer.',
    hlPresale: 'Avant tout le monde.',
    hlMeet: 'Au plus près des artistes.',
    hlPartner: 'Au-delà du concert.',

    walletTitleAfter: 'Toujours avec vous.',
    walletSub: 'Glissez-la dans votre portefeuille. À l’entrée, présentez-la. C’est tout.',
    walletNextCta: 'Voir l’offre',

    offerTitle: 'LUMAREEL Black Card',
    offerSub: 'Une adhésion simple pour toute une année de concerts.',
    offerTerms: [
      {
        label: 'Validité',
        value: '12 mois',
        detail: 'Un tarif unique pour toute l’année, sans frais caché.',
      },
      {
        label: 'Votre carte',
        value: 'Physique + application',
        detail: 'Remise en main propre par notre équipe et active immédiatement sur votre compte.',
      },
      {
        label: 'Règlement',
        value: 'Mobile Money ou carte',
        detail: 'Wave, Orange Money, MTN MoMo, Moov Money ou Visa / Mastercard.',
      },
      {
        label: 'Nature',
        value: 'Carte de membre',
        detail: 'Dédiée exclusivement à l’univers LUMAREEL — ce n’est pas une carte bancaire.',
      },
    ],
    footnote: 'Activation immédiate dans votre espace dès validation.',
  },
  en: {
    brandSignature: 'LUMAREEL BLACK CARD',
    heroTitle: 'Concerts. Done differently.',
    heroSub: 'More than attendance. A privileged way into the LUMAREEL universe.',
    heroCta: 'Discover the LUMAREEL Black Card',
    ctaOrder: 'Get my LUMAREEL Black Card',
    ctaViewMyCard: 'View my LUMAREEL Black Card',
    priceSuffix: '/ year',

    beat1Title: 'A real card. In your hands.',
    beat1Sub: 'Designed to stay with you from one live night to the next.',
    beat2Title: 'We don’t just do concerts. We create memories.',
    beat2Sub: 'Every side carries the authentic signature of the LUMAREEL Black Card.',
    sideFront: 'Front',
    sideBack: 'Back',
    flipHint: 'Turn the card',

    perkParkingTitle: 'Reserved parking spot',
    perkParkingDesc:
      'Your space is already waiting when you arrive. Nothing to search for.',
    perkQueueTitle: 'Priority queue access',
    perkQueueDesc:
      'Walk straight in through the dedicated member lane without waiting in line.',
    perkVipTitle: 'Front-row VIP seating',
    perkVipDesc:
      'Right up close to the stage, where every moment carries its full intensity.',
    perkDrinkTitle: 'Complimentary refreshment',
    perkDrinkDesc:
      'A drink awaits you so you can unwind and take in the atmosphere effortlessly.',
    perkPresaleTitle: 'Presale access',
    perkPresaleDesc:
      'Reserve your tickets before general public release as soon as new dates drop.',
    perkMeetTitle: 'Meet & Greet access',
    perkMeetDesc:
      'What happens off stage can belong to you too — meeting the artists in person.',
    perkPartnerTitle: 'Discounts on partner items',
    perkPartnerDesc:
      'The LUMAREEL universe extends beyond concert night with preferential rates across our partner brands and shops.',

    perksKicker: 'Seven privileges. One card.',
    hlParking: 'Your spot is waiting.',
    hlQueue: 'No line. Ever.',
    hlVip: 'Front row.',
    hlDrink: 'Time to savor it.',
    hlPresale: 'Before everyone else.',
    hlMeet: 'Closer to the artists.',
    hlPartner: 'Beyond the concert.',

    walletTitleAfter: 'Always with you.',
    walletSub: 'Slip it into your wallet. At the door, show it. That’s it.',
    walletNextCta: 'View membership',

    offerTitle: 'LUMAREEL Black Card',
    offerSub: 'One straightforward membership for a full year of concerts.',
    offerTerms: [
      {
        label: 'Validity',
        value: '12 months',
        detail: 'One annual rate covering the full year, with no hidden fees.',
      },
      {
        label: 'Your card',
        value: 'Physical + app',
        detail: 'Hand-delivered by our team and active immediately in your account.',
      },
      {
        label: 'Payment',
        value: 'Mobile Money or card',
        detail: 'Wave, Orange Money, MTN MoMo, Moov Money, or Visa / Mastercard.',
      },
      {
        label: 'Type',
        value: 'Member card',
        detail: 'Exclusive to the LUMAREEL universe — not a bank card.',
      },
    ],
    footnote: 'Instant activation in your space upon confirmation.',
  },
} as const;

/**
 * Masked editorial headline reveal — slides up cleanly out of an invisible baseline mask.
 */
const MaskedReveal: React.FC<{
  children: React.ReactNode;
  delay?: number;
  className?: string;
}> = ({ children, delay = 0, className = '' }) => {
  const prefersReducedMotion = useReducedMotion();

  if (prefersReducedMotion) {
    return <div className={className}>{children}</div>;
  }

  return (
    <div className={`overflow-hidden ${className}`}>
      <motion.div
        initial={{ y: '108%', opacity: 0.001 }}
        whileInView={{ y: '0%', opacity: 1 }}
        viewport={{ once: true, amount: 0.35 }}
        transition={{ duration: 0.8, delay, ease: EASE_CINEMA }}
      >
        {children}
      </motion.div>
    </div>
  );
};

interface VolumetricBlackCardProps {
  rotateYBase?: MotionValue<number> | number;
  rotateXBase?: MotionValue<number> | number;
  rotateZBase?: MotionValue<number> | number;
  sheenX?: MotionValue<number>;
  manualFlipped: boolean;
  onToggleFlip: () => void;
  shadowTone?: 'dark' | 'light' | 'auto';
  enableFloat?: boolean;
  openingSweep?: boolean;
  ariaLabel: string;
  frontAlt: string;
  backAlt: string;
  frontImageUrl?: string;
  backImageUrl?: string;
}

export const VolumetricBlackCard: React.FC<VolumetricBlackCardProps> = ({
  rotateYBase = 0,
  rotateXBase = 0,
  rotateZBase = 0,
  sheenX,
  manualFlipped,
  onToggleFlip,
  shadowTone = 'dark',
  enableFloat = false,
  openingSweep = false,
  ariaLabel,
  frontAlt,
  backAlt,
  frontImageUrl = CARD_FRONT_IMG,
  backImageUrl = CARD_BACK_IMG,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);

  const pointerTiltX = useMotionValue(0);
  const pointerTiltY = useMotionValue(0);
  const glareX = useMotionValue(50);
  const glareY = useMotionValue(30);
  const glareAlpha = useMotionValue(0);

  const smoothTiltX = useSpring(pointerTiltX, { stiffness: 170, damping: 24, mass: 0.65 });
  const smoothTiltY = useSpring(pointerTiltY, { stiffness: 170, damping: 24, mass: 0.65 });
  const smoothGlareX = useSpring(glareX, { stiffness: 180, damping: 26 });
  const smoothGlareY = useSpring(glareY, { stiffness: 180, damping: 26 });
  const smoothGlareAlpha = useSpring(glareAlpha, { stiffness: 180, damping: 28 });

  const fallbackSheenX = useMotionValue(-100);
  const activeSheenX = sheenX ?? fallbackSheenX;
  const cursorSpecular = useMotionTemplate`radial-gradient(520px circle at ${smoothGlareX}% ${smoothGlareY}%, rgba(255,255,255,0.24), rgba(255,255,255,0.06) 36%, transparent 66%)`;
  const scrollSheenGradient = useMotionTemplate`linear-gradient(112deg, transparent calc(${activeSheenX}% - 26%), rgba(255,255,255,0.24) ${activeSheenX}%, transparent calc(${activeSheenX}% + 26%))`;
  const hasScrollSheen = Boolean(sheenX);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType !== 'mouse' || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    pointerTiltY.set((px - 0.5) * 16);
    pointerTiltX.set((0.5 - py) * 12);
    glareX.set(px * 100);
    glareY.set(py * 100);
    glareAlpha.set(1);
  };

  const handlePointerLeave = () => {
    pointerTiltX.set(0);
    pointerTiltY.set(0);
    glareAlpha.set(0);
  };

  const faceShadowClass =
    shadowTone === 'light'
      ? 'ring-1 ring-black/[0.15] shadow-[0_38px_85px_rgba(0,0,0,0.26),0_10px_28px_rgba(0,0,0,0.12)]'
      : 'ring-1 ring-white/[0.18] shadow-[0_42px_95px_rgba(0,0,0,0.92),0_0_0_1px_rgba(255,255,255,0.06)]';

  return (
    <div
      ref={stageRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className="relative w-full select-none"
      style={{ perspective: '1650px' }}
    >
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -bottom-8 left-[8%] right-[8%] h-10 rounded-full blur-2xl ${
          shadowTone === 'light' ? 'bg-black/[0.24]' : 'bg-white/[0.08]'
        }`}
      />

      <motion.div
        animate={enableFloat && !prefersReducedMotion ? { y: [0, -8, 0] } : undefined}
        transition={
          enableFloat && !prefersReducedMotion
            ? { duration: 6.2, repeat: Infinity, ease: 'easeInOut' }
            : undefined
        }
        style={{
          rotateX: prefersReducedMotion ? 0 : smoothTiltX,
          rotateY: prefersReducedMotion ? 0 : smoothTiltY,
          transformStyle: 'preserve-3d',
        }}
      >
        <motion.div
          style={{
            rotateX: prefersReducedMotion ? 0 : rotateXBase,
            rotateY: prefersReducedMotion ? 0 : rotateYBase,
            rotateZ: prefersReducedMotion ? 0 : rotateZBase,
            transformStyle: 'preserve-3d',
          }}
        >
          <motion.div
            onClick={onToggleFlip}
            whileTap={prefersReducedMotion ? undefined : { scale: 0.985 }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onToggleFlip();
              }
            }}
            aria-label={ariaLabel}
            className="relative w-full cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 rounded-[10px] sm:rounded-[11px]"
            style={{ aspectRatio: '85.6 / 53.98', transformStyle: 'preserve-3d' }}
          >
            <motion.div
              animate={{ rotateY: manualFlipped ? 180 : 0 }}
              transition={{ duration: 0.72, ease: EASE_CINEMA }}
              className="relative w-full h-full"
              style={{ transformStyle: 'preserve-3d' }}
            >
              {/* True physical edge thickness layers */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[10px] sm:rounded-[11px] bg-gradient-to-r from-[#2c2c2e] via-[#8e8e93] to-[#3a3a3c]"
                style={{ transform: 'translateZ(1.5px)' }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[10px] sm:rounded-[11px] bg-[#161618]"
                style={{ transform: 'translateZ(0px)' }}
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-[10px] sm:rounded-[11px] bg-gradient-to-r from-[#3a3a3c] via-[#7c7c80] to-[#2c2c2e]"
                style={{ transform: 'translateZ(-1.5px)' }}
              />

              {/* FRONT FACE — RECTO OFFICIEL */}
              <div
                className={`absolute inset-0 rounded-[10px] sm:rounded-[11px] bg-[#050505] overflow-hidden ${faceShadowClass}`}
                style={{
                  transform: 'translateZ(3px)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
              >
                <img
                  src={frontImageUrl || CARD_FRONT_IMG}
                  alt={frontAlt}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full object-cover"
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[10px] sm:rounded-[11px]"
                  style={{
                    boxShadow:
                      'inset 0 1px 0 rgba(255,255,255,0.28), inset 0 -1px 0 rgba(255,255,255,0.08)',
                  }}
                />

                {!prefersReducedMotion && openingSweep && (
                  <motion.div
                    aria-hidden="true"
                    initial={{ x: '-140%', opacity: 0 }}
                    animate={{ x: '165%', opacity: [0, 0.42, 0] }}
                    transition={{ duration: 2.1, delay: 0.42, ease: EASE_CINEMA }}
                    className="pointer-events-none absolute inset-y-0 w-[52%] -skew-x-12"
                    style={{
                      background:
                        'linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.34) 50%, transparent 100%)',
                    }}
                  />
                )}

                {!prefersReducedMotion && hasScrollSheen && (
                  <motion.div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ background: scrollSheenGradient }}
                  />
                )}

                {!prefersReducedMotion && (
                  <motion.div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ background: cursorSpecular, opacity: smoothGlareAlpha }}
                  />
                )}
              </div>

              {/* BACK FACE — VERSO OFFICIEL */}
              <div
                className={`absolute inset-0 rounded-[10px] sm:rounded-[11px] bg-[#050505] overflow-hidden ${faceShadowClass}`}
                style={{
                  transform: 'rotateY(180deg) translateZ(3px)',
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                }}
              >
                <img
                  src={backImageUrl || CARD_BACK_IMG}
                  alt={backAlt}
                  referrerPolicy="no-referrer"
                  draggable={false}
                  className="w-full h-full object-cover"
                />

                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[10px] sm:rounded-[11px]"
                  style={{
                    boxShadow:
                      'inset 0 1px 0 rgba(255,255,255,0.26), inset 0 -1px 0 rgba(255,255,255,0.08)',
                  }}
                />

                {!prefersReducedMotion && hasScrollSheen && (
                  <motion.div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ background: scrollSheenGradient }}
                  />
                )}

                {!prefersReducedMotion && (
                  <motion.div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{ background: cursorSpecular, opacity: smoothGlareAlpha }}
                  />
                )}
              </div>
            </motion.div>
          </motion.div>
        </motion.div>
      </motion.div>
    </div>
  );
};

/* ===================================================================== */
/* LUMIÈRE DE SCÈNE — effets 100 % produit (aucune photo)                 */
/* ===================================================================== */

export const HalftoneField: React.FC<{
  x?: MotionValue<number>;
  y?: MotionValue<number>;
  tone?: 'light' | 'dark';
  className?: string;
}> = ({ x, y, tone = 'light', className = '' }) => {
  const fx = useMotionValue(50);
  const fy = useMotionValue(45);
  const mx = x ?? fx;
  const my = y ?? fy;
  const mask = useMotionTemplate`radial-gradient(38% 42% at ${mx}% ${my}%, #000 0%, rgba(0,0,0,0.35) 45%, transparent 75%)`;
  const dot = tone === 'light' ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.13)';
  return (
    <motion.div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 ${className}`}
      style={{
        backgroundImage: `radial-gradient(circle, ${dot} 1.15px, transparent 1.7px)`,
        backgroundSize: '15px 15px',
        WebkitMaskImage: mask,
        maskImage: mask,
      }}
    />
  );
};

export const StageBeam: React.FC<{
  x: MotionValue<number> | number;
  intensity?: MotionValue<number> | number;
  width?: number;
}> = ({ x, intensity = 1, width = 22 }) => {
  const fallback = useMotionValue(typeof x === 'number' ? x : 50);
  const bx = typeof x === 'number' ? fallback : x;
  const cone = useMotionTemplate`conic-gradient(from 180deg at ${bx}% -12%, transparent ${180 - width}deg, rgba(255,255,255,0.2) ${180 - width * 0.35}deg, rgba(255,255,255,0.34) 180deg, rgba(255,255,255,0.2) ${180 + width * 0.35}deg, transparent ${180 + width}deg)`;
  const pool = useMotionTemplate`radial-gradient(34% 10% at ${bx}% 86%, rgba(255,255,255,0.24) 0%, transparent 70%)`;
  const halo = useMotionTemplate`radial-gradient(30% 26% at ${bx}% 50%, rgba(255,255,255,0.07) 0%, transparent 70%)`;
  return (
    <motion.div aria-hidden="true" className="pointer-events-none absolute inset-0" style={{ opacity: intensity }}>
      <motion.div className="absolute inset-0 blur-[14px]" style={{ background: cone }} />
      <motion.div className="absolute inset-0" style={{ background: pool }} />
      <motion.div className="absolute inset-0" style={{ background: halo }} />
    </motion.div>
  );
};

const DUST = Array.from({ length: 18 }, (_, i) => ({
  left: (i * 37) % 100,
  top: 8 + ((i * 53) % 80),
  size: 1 + ((i * 7) % 3) * 0.6,
  dur: 7 + ((i * 13) % 9),
  delay: (i * 0.7) % 6,
}));

const LightDust: React.FC = () => {
  const prefersReducedMotion = useReducedMotion();
  if (prefersReducedMotion) return null;
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {DUST.map((d, i) => (
        <motion.span
          key={i}
          className="absolute rounded-full bg-white"
          style={{ left: `${d.left}%`, top: `${d.top}%`, width: d.size, height: d.size }}
          animate={{ y: [0, -36, 0], opacity: [0, 0.55, 0] }}
          transition={{ duration: d.dur, delay: d.delay, repeat: Infinity, ease: 'easeInOut' }}
        />
      ))}
    </div>
  );
};

/** Porte-cartes en cuir rendu en CSS, en deux couches (dos derrière, poche devant). */
const WalletBack: React.FC = () => (
  <div className="absolute inset-0">
    <div className="absolute -bottom-6 left-[6%] right-[6%] h-10 rounded-[50%] bg-black/35 blur-2xl" />
    <div
      className="absolute inset-0 rounded-[22px] sm:rounded-[26px] overflow-hidden"
      style={{
        background: 'radial-gradient(120% 90% at 30% 10%, #2a2622 0%, #171513 55%, #0d0c0b 100%)',
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 30px 60px rgba(0,0,0,0.35)',
      }}
    >
      <div className="absolute inset-[10px] rounded-[16px] border border-dashed border-white/[0.09]" />
    </div>
  </div>
);

const WalletPocket: React.FC = () => (
  <div
    className="absolute left-0 right-0 bottom-0 h-[58%] rounded-b-[22px] sm:rounded-b-[26px] rounded-t-[4px] overflow-hidden"
    style={{
      background: 'linear-gradient(180deg, #221f1c 0%, #161412 60%, #0f0e0d 100%)',
      boxShadow: 'inset 0 1.5px 0 rgba(255,255,255,0.1), 0 -10px 24px rgba(0,0,0,0.45)',
    }}
  >
    <div
      className="absolute inset-0 opacity-[0.35] mix-blend-overlay"
      style={{
        backgroundImage:
          'radial-gradient(circle at 20% 30%, rgba(255,255,255,0.08) 0.6px, transparent 1px), radial-gradient(circle at 70% 60%, rgba(0,0,0,0.5) 0.6px, transparent 1px)',
        backgroundSize: '5px 5px, 7px 7px',
      }}
    />
    <div className="absolute inset-x-[10px] bottom-[10px] top-[12px] rounded-b-[16px] border border-dashed border-white/[0.1] border-t-0" />
    <span className="absolute bottom-[18%] left-1/2 -translate-x-1/2 font-agrandir-semibold text-[9px] sm:text-[11px] tracking-[0.42em] text-white/[0.16] whitespace-nowrap">
      LUMAREEL
    </span>
  </div>
);

// Angles sculpturaux par étape (0..10)
const STEP_POSES: Array<{
  rotY: number;
  rotX: number;
  rotZ: number;
  rigY: string;
  rigScale: number;
  beam1: number;
  beam2: number;
}> = [
  // 0: Hero (Recto)
  { rotY: -10, rotX: 10, rotZ: -2.5, rigY: '-9vh', rigScale: 0.96, beam1: 50, beam2: 50 },
  // 1: Studio Recto net
  { rotY: 0, rotX: 3, rotZ: 0, rigY: '-6vh', rigScale: 1.05, beam1: 50, beam2: 50 },
  // 2: Studio Verso net (retournement 180°)
  { rotY: 180, rotX: 3, rotZ: 0, rigY: '-6vh', rigScale: 1.05, beam1: 50, beam2: 50 },
  // 3..9: 7 privilèges (retour Recto 360° + micro-angles dédiés par privilège)
  { rotY: 348, rotX: 8, rotZ: -2.5, rigY: '1vh', rigScale: 0.95, beam1: 24, beam2: 76 },
  { rotY: 372, rotX: -5, rotZ: 2.2, rigY: '1vh', rigScale: 0.96, beam1: 76, beam2: 24 },
  { rotY: 356, rotX: 7, rotZ: -1.5, rigY: '0vh', rigScale: 1.0, beam1: 50, beam2: 50 },
  { rotY: 370, rotX: -5, rotZ: 2.0, rigY: '1vh', rigScale: 0.96, beam1: 28, beam2: 72 },
  { rotY: 348, rotX: 8, rotZ: -2.2, rigY: '1vh', rigScale: 0.97, beam1: 72, beam2: 28 },
  { rotY: 370, rotX: -4, rotZ: 1.8, rigY: '0vh', rigScale: 0.99, beam1: 44, beam2: 56 },
  { rotY: 360, rotX: 3, rotZ: 0, rigY: '1vh', rigScale: 0.96, beam1: 54, beam2: 46 },
  // 10: Insertion dans l’étui en cuir
  { rotY: 360, rotX: 0, rotZ: 0, rigY: '-10vh', rigScale: 0.82, beam1: 50, beam2: 50 },
];

export const LumareelCardLandingPage: React.FC<LumareelCardLandingPageProps> = ({
  onGoToWallet,
  onStartOrder,
  hasActiveCard = false,
}) => {
  const { showToast, language } = useApp();
  const { isStandalone } = usePWAInstall();
  const isEn = language === 'en';
  const c = CARD_COPY[isEn ? 'en' : 'fr'];
  const prefersReducedMotion = useReducedMotion();

  const [cardFlipped, setCardFlipped] = useState(false);
  const [currentStep, setCurrentStep] = useState<number>(STEP_HERO);
  const stepRef = useRef<number>(STEP_HERO);
  const lockUntilRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const stageRef = useRef<HTMLElement>(null);
  const offerRef = useRef<HTMLElement>(null);

  // Live CMS state connected to Admin Black Card CMS (/api/cms/public)
  const [cmsConfig, setCmsConfig] = useState<{
    available?: boolean;
    frontImageUrl?: string;
    backImageUrl?: string;
    priceAmount?: number;
    currency?: string;
    heroTitleFr?: string;
    heroSubFr?: string;
    heroTitleEn?: string;
    heroSubEn?: string;
    ctaOrderFr?: string;
    ctaOrderEn?: string;
    climaxTitleFr?: string;
    climaxSubFr?: string;
    climaxTitleEn?: string;
    climaxSubEn?: string;
    benefits?: Array<{ id: string; titleFr: string; descFr: string; titleEn: string; descEn: string }>;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const loadBlackCardCms = () => {
      fetch('/api/cms/public', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (active && data?.blackCard) {
            setCmsConfig(data.blackCard);
          }
        })
        .catch(() => {});
    };
    loadBlackCardCms();
    const onSync = () => loadBlackCardCms();
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadBlackCardCms();
    };
    window.addEventListener('lumareel-store-sync', onSync);
    document.addEventListener('visibilitychange', onVisible);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => loadBlackCardCms();
      }
    } catch {}
    return () => {
      active = false;
      window.removeEventListener('lumareel-store-sync', onSync);
      document.removeEventListener('visibilitychange', onVisible);
      if (bc) bc.close();
    };
  }, []);

  const cardFrontUrl = cmsConfig?.frontImageUrl || CARD_FRONT_IMG;
  const cardBackUrl = cmsConfig?.backImageUrl || CARD_BACK_IMG;
  const isCardAvailable = cmsConfig?.available !== false;
  const getBenefit = (id: string, fallbackTitle: string, fallbackDesc: string) => {
    const found = cmsConfig?.benefits?.find((b) => b.id === id);
    if (!found) return { title: fallbackTitle, desc: fallbackDesc };
    return {
      title: (isEn ? found.titleEn : found.titleFr) || fallbackTitle,
      desc: (isEn ? found.descEn : found.descFr) || fallbackDesc,
    };
  };

  const bQueue = getBenefit('priority_queue', c.perkQueueTitle, c.perkQueueDesc);
  const bParking = getBenefit('reserved_parking', c.perkParkingTitle, c.perkParkingDesc);
  const bVip = getBenefit('vip_front_row', c.perkVipTitle, c.perkVipDesc);
  const bDrink = getBenefit('free_refreshment', c.perkDrinkTitle, c.perkDrinkDesc);
  const bPresale = getBenefit('presale_access', c.perkPresaleTitle, c.perkPresaleDesc);
  const bMeet = getBenefit('meet_and_greet', c.perkMeetTitle, c.perkMeetDesc);
  const bPartner = getBenefit('partner_discount', c.perkPartnerTitle, c.perkPartnerDesc);

  const frontAlt = isEn ? 'LUMAREEL Black Card — Front' : 'LUMAREEL Black Card — Recto';
  const backAlt = isEn ? 'LUMAREEL Black Card — Back' : 'LUMAREEL Black Card — Verso';

  const perkBeats = [
    { headline: c.hlParking, ...bParking },
    { headline: c.hlQueue, ...bQueue },
    { headline: c.hlVip, ...bVip },
    { headline: c.hlDrink, ...bDrink },
    { headline: c.hlPresale, ...bPresale },
    { headline: c.hlMeet, ...bMeet },
    { headline: c.hlPartner, ...bPartner },
  ];

  const heroTitleText = ensureLumareelBlackCard(
    (isEn ? cmsConfig?.heroTitleEn : cmsConfig?.heroTitleFr) || c.heroTitle
  );
  const heroSubText = ensureLumareelBlackCard(
    (isEn ? cmsConfig?.heroSubEn : cmsConfig?.heroSubFr) || c.heroSub
  );
  const ctaOrderText = ensureLumareelBlackCard(
    (isEn ? cmsConfig?.ctaOrderEn : cmsConfig?.ctaOrderFr) || c.ctaOrder
  );

  // MotionValues pilotées par étape discrète (1 scroll = 1 transition maîtrisée)
  const rotYTarget = useMotionValue(STEP_POSES[0].rotY);
  const rotXTarget = useMotionValue(STEP_POSES[0].rotX);
  const rotZTarget = useMotionValue(STEP_POSES[0].rotZ);
  const cardRotY = useSpring(rotYTarget, { stiffness: 115, damping: 22, mass: 0.7 });
  const cardRotX = useSpring(rotXTarget, { stiffness: 120, damping: 24, mass: 0.65 });
  const cardRotZ = useSpring(rotZTarget, { stiffness: 120, damping: 24, mass: 0.65 });
  const cardSheen = useMotionValue(-40);
  const beam1Target = useMotionValue(50);
  const beam2Target = useMotionValue(50);
  const beam1X = useSpring(beam1Target, { stiffness: 90, damping: 22 });
  const beam2X = useSpring(beam2Target, { stiffness: 90, damping: 22 });

  useEffect(() => {
    stepRef.current = currentStep;
    const pose = STEP_POSES[currentStep] || STEP_POSES[0];
    rotYTarget.set(pose.rotY);
    rotXTarget.set(pose.rotX);
    rotZTarget.set(pose.rotZ);
    beam1Target.set(pose.beam1);
    beam2Target.set(pose.beam2);

    // Reset manual flip when entering studio Recto/Verso or Wallet so the intended face is always crisp
    if (currentStep === STEP_RECTO || currentStep === STEP_VERSO || currentStep === STEP_WALLET) {
      setCardFlipped(false);
    }

    // Reflet métallique fluide à chaque action
    cardSheen.set(-40);
    const controls = animate(cardSheen, 145, { duration: 0.85, ease: EASE_CINEMA });
    return () => controls.stop();
  }, [currentStep, rotYTarget, rotXTarget, rotZTarget, beam1Target, beam2Target, cardSheen]);

  const scrollToOfferSection = useCallback(() => {
    const el = offerRef.current;
    if (!el || typeof window === 'undefined') return;
    el.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
  }, [prefersReducedMotion]);

  const goToStep = useCallback((nextStep: number) => {
    const clamped = Math.max(STEP_HERO, Math.min(LAST_STEP, nextStep));
    stepRef.current = clamped;
    setCurrentStep(clamped);
    lockUntilRef.current = Date.now() + 620;
  }, []);

  // =====================================================================
  // MOTEUR DISCRET : 1 SCROLL / SWIPE = STRICTEMENT 1 ACTION
  // Détecte une nouvelle impulsion (sans double saut dû à l’inertie trackpad).
  // =====================================================================
  useEffect(() => {
    if (prefersReducedMotion || typeof window === 'undefined') return;

    let lastWheelEventAt = 0;
    let lastWheelAbsDelta = 0;
    let gestureConsumed = false;
    let wasScrolledBelowStage = window.scrollY > 14;

    const isStageLocked = () => window.scrollY <= 14;

    const handleScroll = () => {
      const below = window.scrollY > 14;
      if (wasScrolledBelowStage && !below) {
        // Re-entering stage from Offer section: brief cooldown so upward inertia doesn't skip step 10
        lockUntilRef.current = Date.now() + 450;
        gestureConsumed = true;
      }
      wasScrolledBelowStage = below;
    };

    const handleWheel = (e: WheelEvent) => {
      if (!isStageLocked()) return;

      const absDelta = Math.abs(e.deltaY);
      const now = Date.now();
      const gap = now - lastWheelEventAt;

      // Reset consumed state once the previous trackpad inertia stream has stopped
      if (gap > 160) {
        gestureConsumed = false;
      } else if (gestureConsumed && absDelta > lastWheelAbsDelta * 2.2 && absDelta > 28 && now >= lockUntilRef.current) {
        // Explicit second impulse started by user
        gestureConsumed = false;
      }

      lastWheelEventAt = now;
      lastWheelAbsDelta = absDelta;

      // À la dernière étape (étui cuir), laisser le scroll naturel descendre vers l’offre
      if (e.deltaY > 0 && stepRef.current >= LAST_STEP) {
        if (now < lockUntilRef.current || gestureConsumed) {
          e.preventDefault();
          return;
        }
        return;
      }
      // À l’étape 0, ne rien bloquer en remontant
      if (e.deltaY < 0 && stepRef.current <= STEP_HERO) {
        return;
      }

      e.preventDefault();
      if (gestureConsumed || now < lockUntilRef.current || absDelta < 10) return;

      gestureConsumed = true;
      if (e.deltaY > 0) {
        goToStep(stepRef.current + 1);
      } else {
        goToStep(stepRef.current - 1);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isStageLocked()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        if (stepRef.current < LAST_STEP) {
          e.preventDefault();
          const now = Date.now();
          if (now >= lockUntilRef.current) goToStep(stepRef.current + 1);
        } else {
          e.preventDefault();
          scrollToOfferSection();
        }
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        if (stepRef.current > STEP_HERO) {
          e.preventDefault();
          const now = Date.now();
          if (now >= lockUntilRef.current) goToStep(stepRef.current - 1);
        }
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (!isStageLocked() || e.touches.length !== 1) return;
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isStageLocked() || !touchStartRef.current || e.touches.length !== 1) return;
      const dy = touchStartRef.current.y - e.touches[0].clientY;
      const dx = touchStartRef.current.x - e.touches[0].clientX;
      if (Math.abs(dy) <= Math.abs(dx)) return;

      // Autoriser le scroll naturel vers l’offre quand on est à la dernière étape et qu’on swipe vers le haut
      if (dy > 0 && stepRef.current >= LAST_STEP) return;
      if (dy < 0 && stepRef.current <= STEP_HERO) return;

      e.preventDefault();
      const now = Date.now();
      if (now < lockUntilRef.current) return;

      if (dy > 32) {
        touchStartRef.current = null;
        goToStep(stepRef.current + 1);
      } else if (dy < -32) {
        touchStartRef.current = null;
        goToStep(stepRef.current - 1);
      }
    };

    const handleTouchEnd = () => {
      touchStartRef.current = null;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    const stageEl = stageRef.current;
    stageEl?.addEventListener('touchstart', handleTouchStart, { passive: true });
    stageEl?.addEventListener('touchmove', handleTouchMove, { passive: false });
    stageEl?.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      stageEl?.removeEventListener('touchstart', handleTouchStart);
      stageEl?.removeEventListener('touchmove', handleTouchMove);
      stageEl?.removeEventListener('touchend', handleTouchEnd);
    };
  }, [prefersReducedMotion, goToStep, scrollToOfferSection]);

  // Espacements adaptatifs multi-écrans
  const stageFrameClass = isStandalone
    ? 'h-[100dvh]'
    : 'h-[calc(100dvh-3.75rem-env(safe-area-inset-top,0px))] md:h-[100dvh]';
  const stageTopPad = isStandalone
    ? 'pt-[max(2rem,calc(env(safe-area-inset-top,0px)+1.25rem))] md:pt-[7vh]'
    : 'pt-[clamp(1.25rem,3.5dvh,2.5rem)] md:pt-[7vh]';
  const stageBottomPad = isStandalone
    ? 'pb-[calc(5.65rem+max(0.75rem,env(safe-area-inset-bottom,0px)))] md:pb-[7vh]'
    : 'pb-[max(1.5rem,4.5dvh)] sm:pb-[7vh]';
  const studioBeatBottom = isStandalone
    ? 'bottom-[calc(5.65rem+max(0.75rem,env(safe-area-inset-bottom,0px)))] md:bottom-[9vh]'
    : 'bottom-[max(1.75rem,5.5dvh)] sm:bottom-[9vh]';
  const walletTitleTop = isStandalone
    ? 'top-[max(2.25rem,calc(env(safe-area-inset-top,0px)+1.4rem))] md:top-[9vh]'
    : 'top-[clamp(1.35rem,4.2dvh,2.75rem)] md:top-[9vh]';
  const walletSubBottom = isStandalone
    ? 'bottom-[calc(5.65rem+max(0.75rem,env(safe-area-inset-bottom,0px)))] md:bottom-[7vh]'
    : 'bottom-[max(1.5rem,5dvh)] sm:bottom-[7vh]';

  // Données de formule existantes (conservées intactes)
  const [, setEdition] = useState<MembershipEdition | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<MembershipPlan | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const nowIso = new Date().toISOString();
    const defaultEdition: MembershipEdition = {
      id: 'edition_founders_2026',
      name: 'LUMAREEL Black Card 2026',
      editionCode: 'FOUNDERS_2026',
      description: 'Carte membre LUMAREEL Black Card.',
      quota: 100,
      allocatedCount: 24,
      startsAt: nowIso,
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const defaultPlan: MembershipPlan = {
      id: 'plan_founders_annual',
      editionId: 'edition_founders_2026',
      name: 'LUMAREEL Black Card — Annuel',
      description: 'Tes 7 avantages LUMAREEL pendant 12 mois.',
      price: 50000,
      currency: 'FCFA',
      durationMonths: 12,
      physicalCardIncluded: true,
      renewalEnabled: true,
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setEdition(defaultEdition);
    setPlans([defaultPlan]);
    setSelectedPlan((prev) => prev || defaultPlan);
    setLoading(false);
  }, []);

  const activePlan = selectedPlan || plans[0] || null;
  const planPrice = cmsConfig?.priceAmount ?? activePlan?.price ?? 50000;
  const planCurrency = cmsConfig?.currency || activePlan?.currency || 'FCFA';
  const formattedPrice = `${Number(planPrice).toLocaleString(
    language === 'en' ? 'en-US' : 'fr-FR'
  )} ${planCurrency}`;

  const handleOrderAction = () => {
    if (hasActiveCard) {
      onGoToWallet?.();
    } else if (!isCardAvailable) {
      showToast(
        isEn
          ? 'New LUMAREEL Black Card memberships are temporarily paused.'
          : 'Les nouvelles adhésions LUMAREEL Black Card sont temporairement suspendues.',
        'info'
      );
    } else {
      onStartOrder?.({
        frontImageUrl: cardFrontUrl,
        backImageUrl: cardBackUrl,
        priceAmount: Number(planPrice),
        currency: planCurrency,
        plan: activePlan,
        benefits: perkBeats.map((b) => ({ title: b.title, desc: b.desc })),
      });
    }
  };

  const isStudioWhite = currentStep === STEP_RECTO || currentStep === STEP_VERSO;
  const isPerksStage = currentStep >= STEP_PERK_START && currentStep <= STEP_PERK_END;
  const isWalletStage = currentStep === STEP_WALLET;
  const activePerkIndex = isPerksStage ? currentStep - STEP_PERK_START : 0;
  const activePerk = perkBeats[activePerkIndex];
  const currentPose = STEP_POSES[currentStep] || STEP_POSES[0];
  const progressFraction = currentStep / LAST_STEP;

  return (
    <div className="w-full overflow-x-clip bg-black text-white font-agrandir-regular">
      {/* =================================================================== */}
      {/* SCÈNE INTERACTIVE DISCRÈTE — 1 SCROLL = 1 ACTION (BAS VERS HAUT)    */}
      {/* =================================================================== */}
      {prefersReducedMotion ? (
        <section className="w-full bg-black text-white px-5 sm:px-8 pt-14 pb-24">
          <div className="max-w-[960px] mx-auto flex flex-col items-center text-center">
            <span className="text-[11px] font-agrandir-semibold uppercase tracking-[0.28em] text-white/55">
              {c.brandSignature}
            </span>
            <div className="mt-10 w-full max-w-[420px]">
              <VolumetricBlackCard
                manualFlipped={cardFlipped}
                onToggleFlip={() => setCardFlipped((prev) => !prev)}
                shadowTone="dark"
                frontImageUrl={cardFrontUrl}
                backImageUrl={cardBackUrl}
                ariaLabel={c.flipHint}
                frontAlt={frontAlt}
                backAlt={backAlt}
              />
            </div>
            <h1 className="mt-12 font-agrandir-extrabold text-4xl sm:text-6xl tracking-[-0.03em] text-balance">
              {heroTitleText}
            </h1>
            <p className="mt-4 text-base sm:text-lg text-white/60 max-w-xl">{heroSubText}</p>
            <div className="mt-16 w-full divide-y divide-white/10 border-y border-white/10 text-left">
              {perkBeats.map((p) => (
                <div key={p.title} className="py-7 grid sm:grid-cols-2 gap-3">
                  <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-[-0.025em]">
                    {p.headline}
                  </h2>
                  <div>
                    <h3 className="font-agrandir-semibold text-base">{p.title}</h3>
                    <p className="mt-1.5 text-sm text-white/60">{p.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-12 text-base text-white/60">{c.walletSub}</p>
          </div>
        </section>
      ) : (
        <section
          ref={stageRef}
          className={`relative w-full ${stageFrameClass} overflow-hidden bg-black text-white select-none`}
        >
          {/* Barre de progression fine en haut */}
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-0 inset-x-0 z-40 h-[2px] transition-colors duration-500 ${
              isStudioWhite || isWalletStage ? 'bg-black/10' : 'bg-white/10'
            }`}
          >
            <motion.div
              animate={{ scaleX: Math.max(0.02, progressFraction) }}
              transition={{ duration: 0.45, ease: EASE_CINEMA }}
              style={{ transformOrigin: '0% 50%' }}
              className={`absolute inset-0 transition-colors duration-500 ${
                isStudioWhite || isWalletStage ? 'bg-[#111111]/85' : 'bg-white/85'
              }`}
            />
          </div>

          {/* ---------- Arrière-plans synchronisés ---------- */}
          {/* Hero radial light */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: currentStep === STEP_HERO ? 1 : 0 }}
            transition={{ duration: 0.55, ease: EASE_CINEMA }}
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(62% 48% at 50% 38%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 44%, rgba(0,0,0,0) 76%)',
            }}
          />

          {/* Scène studio blanche — Recto & Verso */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: isStudioWhite ? 1 : 0 }}
            transition={{ duration: 0.55, ease: EASE_CINEMA }}
            className="pointer-events-none absolute inset-0 bg-white"
          >
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(54% 44% at 50% 44%, rgba(0,0,0,0.05) 0%, rgba(255,255,255,0) 72%)',
              }}
            />
            <div className="absolute inset-0 flex items-center justify-center">
              <motion.div
                animate={{
                  scale: currentStep === STEP_VERSO ? 1.04 : 0.94,
                  rotate: currentStep === STEP_VERSO ? 22 : -12,
                }}
                transition={{ duration: 0.75, ease: EASE_CINEMA }}
                className="w-[min(86vw,560px,62dvh)] aspect-square rounded-full border border-black/[0.06] flex items-center justify-center"
              >
                <div className="w-[74%] aspect-square rounded-full border border-dashed border-black/[0.06]" />
              </motion.div>
            </div>
          </motion.div>

          {/* Scène concert — 7 privilèges */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: isPerksStage ? 1 : 0 }}
            transition={{ duration: 0.55, ease: EASE_CINEMA }}
            className="pointer-events-none absolute inset-0"
          >
            <HalftoneField tone="light" className="opacity-65" />
            <StageBeam x={beam1X} width={22} />
            <StageBeam x={beam2X} intensity={0.48} width={16} />
            <LightDust />
          </motion.div>

          {/* Table lin chaleureuse — Étui cuir */}
          <motion.div
            aria-hidden="true"
            animate={{ opacity: isWalletStage ? 1 : 0 }}
            transition={{ duration: 0.55, ease: EASE_CINEMA }}
            className="pointer-events-none absolute inset-0 bg-[#efebe4]"
          >
            <div
              className="absolute inset-0"
              style={{
                background:
                  'radial-gradient(62% 55% at 28% 18%, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0) 70%), radial-gradient(70% 50% at 50% 100%, rgba(0,0,0,0.07) 0%, transparent 70%)',
              }}
            />
            <HalftoneField tone="dark" className="opacity-50" />
          </motion.div>

          {/* ---------- Contenus textuels (animation stricte bas → haut) ---------- */}
          <AnimatePresence mode="wait">
            {/* ÉTAPE 0 : HERO */}
            {currentStep === STEP_HERO && (
              <motion.div
                key="step-hero"
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -24 }}
                transition={{ duration: 0.48, ease: EASE_CINEMA }}
                className={`absolute inset-0 z-30 flex flex-col items-center justify-between px-5 sm:px-8 ${stageTopPad} ${stageBottomPad} text-center pointer-events-none`}
              >
                <span className="text-[10.5px] sm:text-xs font-agrandir-semibold uppercase tracking-[0.28em] text-white/55">
                  {c.brandSignature}
                </span>

                <div className="flex flex-col items-center">
                  <h1 className="font-agrandir-extrabold text-[clamp(1.9rem,6vw,3.85rem)] leading-[1.03] tracking-[-0.03em] text-white text-balance">
                    {heroTitleText}
                  </h1>
                  <p className="mt-2.5 sm:mt-3 text-[13px] sm:text-lg text-white/64 leading-relaxed max-w-xl text-balance">
                    {heroSubText}
                  </p>
                  <div className="mt-4 sm:mt-6 pointer-events-auto flex flex-col items-center gap-3">
                    {hasActiveCard ? (
                      <button
                        type="button"
                        onClick={() => onGoToWallet?.()}
                        className="min-h-[48px] sm:min-h-[50px] px-7 sm:px-8 rounded-full bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-[13px] sm:text-[15px] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer lum-press whitespace-nowrap"
                      >
                        <span>{c.ctaViewMyCard}</span>
                        <ArrowRight className="w-4 h-4" strokeWidth={2} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => goToStep(STEP_RECTO)}
                        className="min-h-[48px] sm:min-h-[50px] px-7 sm:px-8 rounded-full bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-[13px] sm:text-[15px] inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
                      >
                        <span>{c.heroCta}</span>
                        <ArrowDown className="w-4 h-4" strokeWidth={2} />
                      </button>
                    )}

                    <div className="hidden [@media(min-height:700px)]:flex flex-col items-center gap-1 text-[10px] uppercase tracking-[0.26em] text-white/38">
                      <motion.span
                        animate={{ y: [0, 5, 0] }}
                        transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
                        className="block w-[1px] h-5 bg-gradient-to-b from-white/55 to-transparent"
                      />
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* ÉTAPE 1 : RECTO */}
            {currentStep === STEP_RECTO && (
              <motion.div
                key="step-recto"
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -24 }}
                transition={{ duration: 0.45, ease: EASE_CINEMA }}
                className="absolute inset-0 z-30 pointer-events-none"
              >
                <div className={`absolute inset-x-0 ${walletTitleTop} flex justify-center`}>
                  <span className="text-[10.5px] font-agrandir-semibold uppercase tracking-[0.32em] text-black/45">
                    {c.sideFront} · {c.brandSignature}
                  </span>
                </div>
                <div
                  className={`absolute inset-x-0 ${studioBeatBottom} px-5 sm:px-8 flex flex-col items-center text-center`}
                >
                  <h2 className="font-agrandir-extrabold text-[1.45rem] sm:text-4xl leading-[1.08] tracking-[-0.025em] text-[#111111] text-balance max-w-2xl">
                    {c.beat1Title}
                  </h2>
                  <p className="mt-2 sm:mt-2.5 text-[13px] sm:text-base text-black/58 leading-relaxed max-w-md text-balance">
                    {c.beat1Sub}
                  </p>
                </div>
              </motion.div>
            )}

            {/* ÉTAPE 2 : VERSO */}
            {currentStep === STEP_VERSO && (
              <motion.div
                key="step-verso"
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -24 }}
                transition={{ duration: 0.45, ease: EASE_CINEMA }}
                className="absolute inset-0 z-30 pointer-events-none"
              >
                <div className={`absolute inset-x-0 ${walletTitleTop} flex justify-center`}>
                  <span className="text-[10.5px] font-agrandir-semibold uppercase tracking-[0.32em] text-black/45">
                    {c.sideBack} · {c.brandSignature}
                  </span>
                </div>
                <div
                  className={`absolute inset-x-0 ${studioBeatBottom} px-5 sm:px-8 flex flex-col items-center text-center`}
                >
                  <h2 className="font-agrandir-extrabold text-[1.45rem] sm:text-4xl leading-[1.08] tracking-[-0.025em] text-[#111111] text-balance max-w-2xl">
                    {c.beat2Title}
                  </h2>
                  <p className="mt-2 sm:mt-2.5 text-[13px] sm:text-base text-black/58 leading-relaxed max-w-md text-balance">
                    {c.beat2Sub}
                  </p>
                </div>
              </motion.div>
            )}

            {/* ÉTAPES 3..9 : LES 7 PRIVILÈGES (1 SCROLL = 1 PRIVILÈGE) */}
            {isPerksStage && activePerk && (
              <motion.div
                key={`step-perk-${activePerkIndex}`}
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -24 }}
                transition={{ duration: 0.42, ease: EASE_CINEMA }}
                className={`absolute inset-0 z-30 flex flex-col items-center px-5 sm:px-8 ${stageTopPad} ${stageBottomPad} pointer-events-none`}
              >
                <span className="text-[10px] sm:text-[11px] font-agrandir-semibold uppercase tracking-[0.3em] text-white/45">
                  {c.perksKicker}
                </span>

                <div className="mt-2.5 sm:mt-4 w-full max-w-[1100px] flex-1 min-h-0 flex flex-col items-center text-center">
                  <div className="flex flex-col items-center">
                    <span className="font-mono text-[10px] sm:text-[11px] tracking-[0.26em] text-white/40 tabular-nums mb-1.5 sm:mb-2">
                      {String(activePerkIndex + 1).padStart(2, '0')} / {String(PERK_TOTAL).padStart(2, '0')}
                    </span>
                    <h2 className="font-agrandir-extrabold text-[clamp(1.65rem,5.8vw,4.35rem)] leading-[1.02] tracking-[-0.035em] text-white text-balance">
                      {activePerk.headline}
                    </h2>
                  </div>

                  <div className="mt-auto max-w-md px-1">
                    <h3 className="font-agrandir-semibold text-[13.5px] sm:text-base text-white">
                      {activePerk.title}
                    </h3>
                    <p className="mt-1 sm:mt-1.5 text-[12px] sm:text-sm text-white/58 leading-relaxed text-balance">
                      {activePerk.desc}
                    </p>
                  </div>
                </div>

                {/* Repères des 7 privilèges (cliquables) */}
                <div className="mt-3 sm:mt-5 flex items-center gap-1.5 pointer-events-auto">
                  {perkBeats.map((p, idx) => {
                    const isActive = idx === activePerkIndex;
                    return (
                      <button
                        key={p.title}
                        type="button"
                        onClick={() => goToStep(STEP_PERK_START + idx)}
                        aria-label={`${idx + 1} / ${PERK_TOTAL} — ${p.title}`}
                        className="py-2 px-0.5 cursor-pointer"
                      >
                        <motion.span
                          animate={{
                            width: isActive ? 26 : 6,
                            opacity: isActive ? 1 : 0.28,
                          }}
                          transition={{ duration: 0.3, ease: EASE_CINEMA }}
                          className="block h-[5px] sm:h-[6px] rounded-full bg-white"
                        />
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {/* ÉTAPE 10 : INSERTION DANS L’ÉTUI EN CUIR */}
            {isWalletStage && (
              <motion.div
                key="step-wallet"
                initial={{ opacity: 0, y: 28 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -24 }}
                transition={{ duration: 0.5, ease: EASE_CINEMA }}
                className="absolute inset-0 z-30 pointer-events-none text-[#111111]"
              >
                <div className={`absolute inset-x-0 ${walletTitleTop} px-5 text-center`}>
                  <h2 className="font-agrandir-extrabold text-[clamp(1.75rem,6vw,3.75rem)] leading-[1.02] tracking-[-0.035em] text-balance">
                    {c.walletTitleAfter}
                  </h2>
                </div>
                <div
                  className={`absolute inset-x-0 ${walletSubBottom} px-5 flex flex-col items-center text-center gap-4`}
                >
                  <p className="text-[13px] sm:text-lg text-black/58 text-balance max-w-lg">
                    {c.walletSub}
                  </p>
                  <button
                    type="button"
                    onClick={scrollToOfferSection}
                    className="pointer-events-auto min-h-[44px] px-6 rounded-full bg-[#111111] hover:bg-black/85 text-white font-agrandir-extrabold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{c.walletNextCta}</span>
                    <ArrowDown className="w-3.5 h-3.5" strokeWidth={2} />
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* ---------- LA carte (unique) + l’étui en cuir ---------- */}
          <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
            <motion.div
              animate={{ y: currentPose.rigY, scale: currentPose.rigScale }}
              transition={{ duration: 0.65, ease: EASE_CINEMA }}
              className="relative w-[min(74vw,420px,50dvh)] sm:w-[min(70vw,440px,62dvh)]"
            >
              {/* Dos de l’étui — derrière la carte */}
              <motion.div
                aria-hidden="true"
                className="absolute z-0"
                initial={false}
                animate={{
                  y: isWalletStage ? '0vh' : '62vh',
                  opacity: isWalletStage ? 1 : 0,
                  scale: isWalletStage ? [1, 1.024, 1] : 0.96,
                }}
                transition={{
                  y: { duration: 0.52, ease: EASE_CINEMA },
                  opacity: { duration: 0.35 },
                  scale: { duration: 0.35, delay: 0.58, ease: EASE_CINEMA },
                }}
                style={{
                  top: '60%',
                  left: '-8.14%',
                  width: '116.28%',
                  aspectRatio: '100 / 74',
                }}
              >
                <WalletBack />
              </motion.div>

              {/* La carte (glisse dans l’étui à l’étape 10) */}
              <motion.div
                initial={{ opacity: 0, scale: 0.9, y: 20 }}
                animate={{
                  opacity: 1,
                  scale: 1,
                  y: isWalletStage ? ['0%', '-14%', '69.5%'] : '0%',
                }}
                transition={
                  isWalletStage
                    ? { duration: 0.85, times: [0, 0.25, 1], ease: EASE_CINEMA }
                    : { duration: 0.6, ease: EASE_CINEMA }
                }
                className="relative z-10 pointer-events-auto"
              >
                <VolumetricBlackCard
                  rotateYBase={cardRotY}
                  rotateXBase={cardRotX}
                  rotateZBase={cardRotZ}
                  sheenX={cardSheen}
                  manualFlipped={cardFlipped}
                  onToggleFlip={() => setCardFlipped((prev) => !prev)}
                  shadowTone={isStudioWhite || isWalletStage ? 'light' : 'dark'}
                  enableFloat={currentStep === STEP_HERO}
                  openingSweep
                  frontImageUrl={cardFrontUrl}
                  backImageUrl={cardBackUrl}
                  ariaLabel={c.flipHint}
                  frontAlt={frontAlt}
                  backAlt={backAlt}
                />
              </motion.div>

              {/* Poche de l’étui — devant la carte */}
              <motion.div
                aria-hidden="true"
                className="absolute z-20 pointer-events-none"
                initial={false}
                animate={{
                  y: isWalletStage ? '0vh' : '62vh',
                  opacity: isWalletStage ? 1 : 0,
                  scale: isWalletStage ? [1, 1.024, 1] : 0.96,
                }}
                transition={{
                  y: { duration: 0.52, ease: EASE_CINEMA },
                  opacity: { duration: 0.35 },
                  scale: { duration: 0.35, delay: 0.58, ease: EASE_CINEMA },
                }}
                style={{
                  top: '60%',
                  left: '-8.14%',
                  width: '116.28%',
                  aspectRatio: '100 / 74',
                }}
              >
                <WalletPocket />
              </motion.div>
            </motion.div>
          </div>
        </section>
      )}

      {/* =================================================================== */}
      {/* ACQUISITION — CALME, CLAIRE, SANS PRESSION (Galerie Lin)            */}
      {/* =================================================================== */}
      <section
        ref={offerRef}
        className={`w-full bg-[#efebe4] text-[#111111] pt-16 sm:pt-24 px-5 sm:px-8 ${
          isStandalone
            ? 'pb-[calc(6.75rem+max(0.75rem,env(safe-area-inset-bottom,0px)))] md:pb-32'
            : 'pb-24 lg:pb-32'
        }`}
      >
        <div className="w-full max-w-[960px] mx-auto">
          <div className="grid grid-cols-1 gap-10 items-center pb-14 border-b border-black/10">
            <div className="space-y-5 flex flex-col items-center text-center">
              <MaskedReveal>
                <h2 className="font-agrandir-extrabold text-3xl sm:text-5xl leading-[1.04] tracking-[-0.028em] text-[#111111]">
                  {c.offerTitle}
                </h2>
              </MaskedReveal>

              <motion.p
                initial={prefersReducedMotion ? undefined : { opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.7, delay: 0.08, ease: EASE_CINEMA }}
                className="text-base sm:text-lg text-black/60 leading-relaxed max-w-md mx-auto"
              >
                {c.offerSub}
              </motion.p>

              <motion.div
                initial={prefersReducedMotion ? undefined : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.75, delay: 0.14, ease: EASE_CINEMA }}
                className="pt-2 flex flex-wrap items-baseline justify-center gap-2.5"
              >
                <span className="font-agrandir-extrabold text-3xl sm:text-4xl tracking-tight tabular-nums text-[#111111]">
                  {loading ? '...' : formattedPrice}
                </span>
                <span className="text-sm sm:text-base text-black/48">{c.priceSuffix}</span>
              </motion.div>

              <motion.div
                initial={prefersReducedMotion ? undefined : { opacity: 0, y: 20, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, amount: 0.4 }}
                transition={{ duration: 0.75, delay: 0.2, ease: EASE_CINEMA }}
                className="pt-2 w-full sm:w-auto"
              >
                <button
                  type="button"
                  onClick={handleOrderAction}
                  disabled={!hasActiveCard && !isCardAvailable}
                  className="w-full sm:w-auto min-h-[54px] px-9 rounded-full bg-[#111111] hover:bg-black/85 disabled:opacity-45 text-white font-agrandir-extrabold text-sm sm:text-base inline-flex items-center justify-center gap-2.5 transition-colors cursor-pointer lum-press whitespace-nowrap"
                >
                  <span>
                    {hasActiveCard
                      ? c.ctaViewMyCard
                      : isCardAvailable
                        ? ctaOrderText
                        : isEn
                          ? 'Temporarily unavailable'
                          : 'Momentanément indisponible'}
                  </span>
                  <ArrowRight className="w-4 h-4" strokeWidth={2} />
                </button>
              </motion.div>
            </div>
          </div>

          <dl>
            {c.offerTerms.map((term, index) => (
              <motion.div
                key={term.label}
                initial={prefersReducedMotion ? undefined : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.35 }}
                transition={{ duration: 0.65, delay: index * 0.07, ease: EASE_CINEMA }}
                className="relative py-5 sm:py-6 grid grid-cols-1 sm:grid-cols-12 gap-1.5 sm:gap-6 items-baseline"
              >
                <dt className="sm:col-span-3 text-xs font-agrandir-semibold text-black/45">
                  {term.label}
                </dt>
                <dd className="sm:col-span-4 font-agrandir-extrabold text-base text-[#111111]">
                  {term.value}
                </dd>
                <dd className="sm:col-span-5 text-sm text-black/60 leading-relaxed">
                  {term.detail}
                </dd>
                <motion.span
                  aria-hidden="true"
                  initial={prefersReducedMotion ? undefined : { scaleX: 0 }}
                  whileInView={{ scaleX: 1 }}
                  viewport={{ once: true, amount: 0.4 }}
                  transition={{ duration: 0.85, delay: index * 0.08 + 0.05, ease: EASE_CINEMA }}
                  style={{ transformOrigin: '0% 50%' }}
                  className="pointer-events-none absolute bottom-0 inset-x-0 h-[1px] bg-black/10"
                />
              </motion.div>
            ))}
          </dl>

          <motion.p
            initial={prefersReducedMotion ? undefined : { opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true, amount: 0.5 }}
            transition={{ duration: 0.7, delay: 0.2 }}
            className="mt-8 text-xs sm:text-sm text-black/48"
          >
            {c.footnote}
          </motion.p>
        </div>
      </section>
    </div>
  );
};
