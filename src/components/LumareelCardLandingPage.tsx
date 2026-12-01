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
  useScroll,
  useSpring,
  useTransform,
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
const PERK_TOTAL = 7;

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

// Angles dédiés aux 7 privilèges (contrôle discret 1 scroll = 1 privilège)
const PERK_POSES: Array<{
  rotY: number;
  rotX: number;
  rotZ: number;
  rigScale: number;
  beam1: number;
  beam2: number;
}> = [
  { rotY: -12, rotX: 8, rotZ: -2.4, rigScale: 0.95, beam1: 24, beam2: 76 },
  { rotY: 12, rotX: -5, rotZ: 2.2, rigScale: 0.96, beam1: 76, beam2: 24 },
  { rotY: -4, rotX: 7, rotZ: -1.5, rigScale: 1.0, beam1: 50, beam2: 50 },
  { rotY: 10, rotX: -5, rotZ: 2.0, rigScale: 0.96, beam1: 28, beam2: 72 },
  { rotY: -12, rotX: 8, rotZ: -2.2, rigScale: 0.97, beam1: 72, beam2: 28 },
  { rotY: 10, rotX: -4, rotZ: 1.8, rigScale: 0.99, beam1: 44, beam2: 56 },
  { rotY: 0, rotX: 3, rotZ: 0, rigScale: 0.96, beam1: 54, beam2: 46 },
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

  // États flip manuel par scène
  const [introFlipped, setIntroFlipped] = useState(false);
  const [perkFlipped, setPerkFlipped] = useState(false);
  const [walletFlipped, setWalletFlipped] = useState(false);

  // =========================================================================
  // RÉFS DES 3 ACTES :
  // 1) introTrackRef  : Hero -> Recto -> Verso (scrub continu au doigt/scroll)
  // 2) perksRef       : 7 privilèges (UNIQUEMENT ici : 1 scroll/action = 1 étape)
  // 3) walletTrackRef : Insertion étui cuir (scrub continu au doigt/scroll)
  // =========================================================================
  const introTrackRef = useRef<HTMLDivElement>(null);
  const perksRef = useRef<HTMLElement>(null);
  const walletTrackRef = useRef<HTMLDivElement>(null);
  const offerRef = useRef<HTMLElement>(null);

  // ACTE 1 : Scroll continu Hero + Studio 360° Recto/Verso
  const { scrollYProgress: introRaw } = useScroll({
    target: introTrackRef,
    offset: ['start start', 'end end'],
  });
  const introProgress = useSpring(introRaw, { stiffness: 105, damping: 26, mass: 0.32 });

  const heroOpacity = useTransform(introProgress, [0, 0.14, 0.26], [1, 1, 0]);
  const heroY = useTransform(introProgress, [0, 0.26], [0, -34]);
  const studioWhiteOpacity = useTransform(introProgress, [0.16, 0.30, 0.90, 1], [0, 1, 1, 0]);
  const rectoTextOpacity = useTransform(introProgress, [0.24, 0.34, 0.48, 0.56], [0, 1, 1, 0]);
  const rectoTextY = useTransform(introProgress, [0.24, 0.34, 0.56], [24, 0, -20]);
  const versoTextOpacity = useTransform(introProgress, [0.64, 0.74, 0.90, 0.99], [0, 1, 1, 0]);
  const versoTextY = useTransform(introProgress, [0.64, 0.74, 0.99], [24, 0, -20]);

  const introCardRotY = useTransform(introProgress, [0, 0.28, 0.48, 0.76, 1], [-10, 0, 0, 180, 180]);
  const introCardRotX = useTransform(introProgress, [0, 0.28, 0.55, 0.76, 1], [10, 3, 7, 3, 2]);
  const introCardRotZ = useTransform(introProgress, [0, 0.28, 0.76, 1], [-2.5, 0, 0, 0]);
  const introCardScale = useTransform(introProgress, [0, 0.28, 0.62, 0.84, 1], [0.95, 1.05, 1.09, 1.04, 0.97]);
  const introCardY = useTransform(introProgress, [0, 0.28, 1], ['-8vh', '-5vh', '-5vh']);
  const introSheenX = useTransform(introProgress, [0.22, 0.85], [-40, 145]);
  const studioRingRotate = useTransform(introProgress, [0.24, 0.88], [-16, 26]);
  const studioRingScale = useTransform(introProgress, [0.24, 0.88], [0.92, 1.06]);

  const [introIsLight, setIntroIsLight] = useState(false);
  useEffect(() => {
    const unsub = introProgress.on('change', (v) => {
      setIntroIsLight(v > 0.22 && v < 0.94);
    });
    return () => unsub();
  }, [introProgress]);

  // ACTE 2 : 7 Privilèges — STRICTEMENT 1 SCROLL / 1 ACTION = 1 PRIVILÈGE
  const [perkIndex, setPerkIndex] = useState<number>(0);
  const perkIndexRef = useRef<number>(0);
  const lockUntilRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const isSnappingRef = useRef<boolean>(false);

  const perkRotYTarget = useMotionValue(PERK_POSES[0].rotY);
  const perkRotXTarget = useMotionValue(PERK_POSES[0].rotX);
  const perkRotZTarget = useMotionValue(PERK_POSES[0].rotZ);
  const perkRotY = useSpring(perkRotYTarget, { stiffness: 120, damping: 22, mass: 0.68 });
  const perkRotX = useSpring(perkRotXTarget, { stiffness: 120, damping: 24, mass: 0.65 });
  const perkRotZ = useSpring(perkRotZTarget, { stiffness: 120, damping: 24, mass: 0.65 });
  const perkSheen = useMotionValue(-40);
  const beam1Target = useMotionValue(PERK_POSES[0].beam1);
  const beam2Target = useMotionValue(PERK_POSES[0].beam2);
  const beam1X = useSpring(beam1Target, { stiffness: 95, damping: 22 });
  const beam2X = useSpring(beam2Target, { stiffness: 95, damping: 22 });

  useEffect(() => {
    perkIndexRef.current = perkIndex;
    const pose = PERK_POSES[perkIndex] || PERK_POSES[0];
    perkRotYTarget.set(pose.rotY);
    perkRotXTarget.set(pose.rotX);
    perkRotZTarget.set(pose.rotZ);
    beam1Target.set(pose.beam1);
    beam2Target.set(pose.beam2);

    perkSheen.set(-40);
    const controls = animate(perkSheen, 145, { duration: 0.78, ease: EASE_CINEMA });
    return () => controls.stop();
  }, [perkIndex, perkRotYTarget, perkRotXTarget, perkRotZTarget, beam1Target, beam2Target, perkSheen]);

  const goToPerk = useCallback((nextIdx: number) => {
    const clamped = Math.max(0, Math.min(PERK_TOTAL - 1, nextIdx));
    perkIndexRef.current = clamped;
    setPerkIndex(clamped);
    lockUntilRef.current = Date.now() + 520;
  }, []);

  // ACTE 3 : Insertion dans l’étui cuir (scroll continu naturel au doigt)
  const { scrollYProgress: walletRaw } = useScroll({
    target: walletTrackRef,
    offset: ['start start', 'end end'],
  });
  const walletProgress = useSpring(walletRaw, { stiffness: 100, damping: 26, mass: 0.34 });

  const walletBodyY = useTransform(walletProgress, [0, 0.34, 1], ['58vh', '0vh', '0vh']);
  const walletBodyOpacity = useTransform(walletProgress, [0, 0.24, 1], [0, 1, 1]);
  const walletBodyScale = useTransform(walletProgress, [0.70, 0.84, 0.96], [1, 1.022, 1]);
  const walletCardY = useTransform(walletProgress, [0, 0.22, 0.38, 0.80, 1], ['-12%', '-14%', '-14%', '69.5%', '69.5%']);
  const walletCardRotX = useTransform(walletProgress, [0, 0.45, 0.80], [8, 2, 0]);
  const walletCardScale = useTransform(walletProgress, [0, 0.35, 0.80], [0.96, 0.86, 0.83]);
  const walletSheen = useTransform(walletProgress, [0.15, 0.80], [-40, 145]);
  const walletTitleOpacity = useTransform(walletProgress, [0.08, 0.25, 1], [0, 1, 1]);
  const walletTitleY = useTransform(walletProgress, [0.08, 0.25], [22, 0]);
  const walletSubOpacity = useTransform(walletProgress, [0.58, 0.78, 1], [0, 1, 1]);
  const walletSubY = useTransform(walletProgress, [0.58, 0.78], [18, 0]);

  // =========================================================================
  // MOTEUR DISCRET UNIQUEMENT SUR LA SECTION DES 7 PRIVILÈGES
  // Tous les autres contrôles (Hero, Recto/Verso, Étui cuir) restent en scroll continu libre.
  // =========================================================================
  useEffect(() => {
    if (prefersReducedMotion || typeof window === 'undefined') return;

    let lastWheelEventAt = 0;
    let lastWheelAbsDelta = 0;
    let gestureConsumed = false;
    let prevZone: 'above' | 'inside' | 'below' = 'above';

    const getHeaderOffset = () => {
      if (isStandalone || window.innerWidth >= 768) return 0;
      return 58;
    };

    const getPerksAlignment = () => {
      const el = perksRef.current;
      if (!el) return { aligned: false, zone: 'above' as const, top: 0 };
      const rect = el.getBoundingClientRect();
      const topAnchor = getHeaderOffset();
      const delta = rect.top - topAnchor;
      const aligned = Math.abs(delta) <= 44;
      const zone: 'above' | 'inside' | 'below' =
        delta > 44 ? 'above' : delta < -44 ? 'below' : 'inside';
      return { aligned, zone, top: rect.top };
    };

    const snapPerksIntoPlace = () => {
      const el = perksRef.current;
      if (!el) return;
      const topAnchor = getHeaderOffset();
      const targetY = window.scrollY + el.getBoundingClientRect().top - topAnchor;
      isSnappingRef.current = true;
      window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
      window.setTimeout(() => {
        isSnappingRef.current = false;
      }, 360);
    };

    const handleScroll = () => {
      const { zone } = getPerksAlignment();
      if (prevZone === 'above' && zone === 'inside') {
        if (perkIndexRef.current !== 0) {
          perkIndexRef.current = 0;
          setPerkIndex(0);
        }
        lockUntilRef.current = Date.now() + 260;
        gestureConsumed = true;
      } else if (prevZone === 'below' && zone === 'inside') {
        if (perkIndexRef.current !== PERK_TOTAL - 1) {
          perkIndexRef.current = PERK_TOTAL - 1;
          setPerkIndex(PERK_TOTAL - 1);
        }
        lockUntilRef.current = Date.now() + 260;
        gestureConsumed = true;
      }
      prevZone = zone;
    };

    const handleWheel = (e: WheelEvent) => {
      const el = perksRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const topAnchor = getHeaderOffset();
      const delta = rect.top - topAnchor;

      // Capture douce si l'utilisateur arrive exactement sur la section des 7 privilèges
      const approachingFromAbove = e.deltaY > 0 && delta > 0 && delta <= 110 && perkIndexRef.current < PERK_TOTAL - 1;
      const approachingFromBelow = e.deltaY < 0 && delta < 0 && delta >= -110 && perkIndexRef.current > 0;
      const insideLockZone = Math.abs(delta) <= 48;

      if (!insideLockZone && !approachingFromAbove && !approachingFromBelow) return;

      const absDelta = Math.abs(e.deltaY);
      const now = Date.now();
      const gap = now - lastWheelEventAt;

      if (gap > 160) {
        gestureConsumed = false;
      } else if (
        gestureConsumed &&
        absDelta > lastWheelAbsDelta * 2.2 &&
        absDelta > 26 &&
        now >= lockUntilRef.current
      ) {
        gestureConsumed = false;
      }
      lastWheelEventAt = now;
      lastWheelAbsDelta = absDelta;

      // Si on est déjà à l'étape 7 et qu'on descend -> laisser le scroll libre vers l'étui cuir
      if (e.deltaY > 0 && perkIndexRef.current >= PERK_TOTAL - 1) {
        if (now < lockUntilRef.current || gestureConsumed) {
          e.preventDefault();
          return;
        }
        return;
      }
      // Si on est à l'étape 1 et qu'on remonte -> laisser le scroll libre vers Recto/Verso
      if (e.deltaY < 0 && perkIndexRef.current <= 0) {
        if (now < lockUntilRef.current || gestureConsumed) {
          e.preventDefault();
          return;
        }
        return;
      }

      e.preventDefault();
      if (!insideLockZone && !isSnappingRef.current) {
        snapPerksIntoPlace();
        if (approachingFromAbove) {
          perkIndexRef.current = 0;
          setPerkIndex(0);
        } else if (approachingFromBelow) {
          perkIndexRef.current = PERK_TOTAL - 1;
          setPerkIndex(PERK_TOTAL - 1);
        }
        gestureConsumed = true;
        lockUntilRef.current = now + 420;
        return;
      }

      if (gestureConsumed || now < lockUntilRef.current || absDelta < 10) return;

      gestureConsumed = true;
      if (Math.abs(delta) > 8 && !isSnappingRef.current) {
        snapPerksIntoPlace();
      }
      if (e.deltaY > 0) {
        goToPerk(perkIndexRef.current + 1);
      } else {
        goToPerk(perkIndexRef.current - 1);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const { aligned } = getPerksAlignment();
      if (!aligned) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        if (perkIndexRef.current < PERK_TOTAL - 1) {
          e.preventDefault();
          if (Date.now() >= lockUntilRef.current) goToPerk(perkIndexRef.current + 1);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        if (perkIndexRef.current > 0) {
          e.preventDefault();
          if (Date.now() >= lockUntilRef.current) goToPerk(perkIndexRef.current - 1);
        }
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!touchStartRef.current || e.touches.length !== 1) return;
      const el = perksRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const topAnchor = getHeaderOffset();
      const delta = rect.top - topAnchor;
      const insideLockZone = Math.abs(delta) <= 56;
      if (!insideLockZone) return;

      const dy = touchStartRef.current.y - e.touches[0].clientY;
      const dx = touchStartRef.current.x - e.touches[0].clientX;
      if (Math.abs(dy) <= Math.abs(dx)) return;

      // Sortie naturelle en bas après privilège 7 ou en haut avant privilège 1
      if (dy > 0 && perkIndexRef.current >= PERK_TOTAL - 1) return;
      if (dy < 0 && perkIndexRef.current <= 0) return;

      e.preventDefault();
      if (Date.now() < lockUntilRef.current) return;

      if (dy > 28) {
        touchStartRef.current = null;
        if (Math.abs(delta) > 8 && !isSnappingRef.current) snapPerksIntoPlace();
        goToPerk(perkIndexRef.current + 1);
      } else if (dy < -28) {
        touchStartRef.current = null;
        if (Math.abs(delta) > 8 && !isSnappingRef.current) snapPerksIntoPlace();
        goToPerk(perkIndexRef.current - 1);
      }
    };

    const handleTouchEnd = () => {
      touchStartRef.current = null;
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    const perksEl = perksRef.current;
    perksEl?.addEventListener('touchstart', handleTouchStart, { passive: true });
    perksEl?.addEventListener('touchmove', handleTouchMove, { passive: false });
    perksEl?.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      perksEl?.removeEventListener('touchstart', handleTouchStart);
      perksEl?.removeEventListener('touchmove', handleTouchMove);
      perksEl?.removeEventListener('touchend', handleTouchEnd);
    };
  }, [prefersReducedMotion, isStandalone, goToPerk]);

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

  // Espacements adaptatifs multi-écrans
  const stickyTopClass = isStandalone
    ? 'top-0'
    : 'top-[calc(3.75rem+env(safe-area-inset-top,0px))] md:top-0';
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

  const scrollIntoStudio = () => {
    if (typeof window === 'undefined' || !introTrackRef.current) return;
    const rect = introTrackRef.current.getBoundingClientRect();
    const target = window.scrollY + rect.top + window.innerHeight * 0.62;
    window.scrollTo({ top: target, behavior: 'smooth' });
  };

  const activePerk = perkBeats[perkIndex] || perkBeats[0];
  const activePerkPose = PERK_POSES[perkIndex] || PERK_POSES[0];

  return (
    <div className="w-full overflow-x-clip bg-black text-white font-agrandir-regular">
      {prefersReducedMotion ? (
        <section className="w-full bg-black text-white px-5 sm:px-8 pt-14 pb-24">
          <div className="max-w-[960px] mx-auto flex flex-col items-center text-center">
            <span className="text-[11px] font-agrandir-semibold uppercase tracking-[0.28em] text-white/55">
              {c.brandSignature}
            </span>
            <div className="mt-10 w-full max-w-[420px]">
              <VolumetricBlackCard
                manualFlipped={introFlipped}
                onToggleFlip={() => setIntroFlipped((prev) => !prev)}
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
        <>
          {/* ================================================================= */}
          {/* ACTE 1 : HERO + STUDIO 360° RECTO / VERSO — SCRUB CONTINU AU DOIGT */}
          {/* ================================================================= */}
          <div ref={introTrackRef} className="relative w-full h-[250vh] bg-black">
            <div className={`sticky ${stickyTopClass} ${stageFrameClass} w-full overflow-hidden select-none`}>
              {/* Lumière radiale Hero */}
              <motion.div
                aria-hidden="true"
                style={{ opacity: heroOpacity }}
                className="pointer-events-none absolute inset-0"
              >
                <div
                  className="absolute inset-0"
                  style={{
                    background:
                      'radial-gradient(62% 48% at 50% 38%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0.03) 44%, rgba(0,0,0,0) 76%)',
                  }}
                />
              </motion.div>

              {/* Fond Studio Blanc — Recto & Verso */}
              <motion.div
                aria-hidden="true"
                style={{ opacity: studioWhiteOpacity }}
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
                    style={{ scale: studioRingScale, rotate: studioRingRotate }}
                    className="w-[min(86vw,560px,62dvh)] aspect-square rounded-full border border-black/[0.06] flex items-center justify-center"
                  >
                    <div className="w-[74%] aspect-square rounded-full border border-dashed border-black/[0.06]" />
                  </motion.div>
                </div>
              </motion.div>

              {/* Texte Hero */}
              <motion.div
                style={{ opacity: heroOpacity, y: heroY }}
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
                        onClick={scrollIntoStudio}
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

              {/* Texte Studio Recto */}
              <motion.div
                style={{ opacity: rectoTextOpacity, y: rectoTextY }}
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

              {/* Texte Studio Verso */}
              <motion.div
                style={{ opacity: versoTextOpacity, y: versoTextY }}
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

              {/* Carte 3D pilotée en continu par le doigt */}
              <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                <motion.div
                  style={{ y: introCardY, scale: introCardScale }}
                  className="relative w-[min(74vw,420px,50dvh)] sm:w-[min(70vw,440px,62dvh)] pointer-events-auto"
                >
                  <VolumetricBlackCard
                    rotateYBase={introCardRotY}
                    rotateXBase={introCardRotX}
                    rotateZBase={introCardRotZ}
                    sheenX={introSheenX}
                    manualFlipped={introFlipped}
                    onToggleFlip={() => setIntroFlipped((prev) => !prev)}
                    shadowTone={introIsLight ? 'light' : 'dark'}
                    enableFloat={!introIsLight}
                    openingSweep
                    frontImageUrl={cardFrontUrl}
                    backImageUrl={cardBackUrl}
                    ariaLabel={c.flipHint}
                    frontAlt={frontAlt}
                    backAlt={backAlt}
                  />
                </motion.div>
              </div>
            </div>
          </div>

          {/* ================================================================= */}
          {/* ACTE 2 : LES 7 PRIVILÈGES — UNIQUEMENT ICI : 1 SCROLL = 1 ACTION  */}
          {/* ================================================================= */}
          <section
            ref={perksRef}
            className={`relative w-full ${stageFrameClass} overflow-hidden bg-black text-white select-none`}
          >
            {/* Barre de progression dédiée aux 7 privilèges */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-0 inset-x-0 z-40 h-[2px] bg-white/10"
            >
              <motion.div
                animate={{ scaleX: (perkIndex + 1) / PERK_TOTAL }}
                transition={{ duration: 0.42, ease: EASE_CINEMA }}
                style={{ transformOrigin: '0% 50%' }}
                className="absolute inset-0 bg-white/85"
              />
            </div>

            {/* Scène concert — faisceaux & poussières lumineuses */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0">
              <HalftoneField tone="light" className="opacity-65" />
              <StageBeam x={beam1X} width={22} />
              <StageBeam x={beam2X} intensity={0.48} width={16} />
              <LightDust />
            </div>

            {/* Contenu textuel discret bas → haut */}
            <AnimatePresence mode="wait">
              <motion.div
                key={`perk-step-${perkIndex}`}
                initial={{ opacity: 0, y: 26 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -22 }}
                transition={{ duration: 0.4, ease: EASE_CINEMA }}
                className={`absolute inset-0 z-30 flex flex-col items-center px-5 sm:px-8 ${stageTopPad} ${stageBottomPad} pointer-events-none`}
              >
                <span className="text-[10px] sm:text-[11px] font-agrandir-semibold uppercase tracking-[0.3em] text-white/45">
                  {c.perksKicker}
                </span>

                <div className="mt-2.5 sm:mt-4 w-full max-w-[1100px] flex-1 min-h-0 flex flex-col items-center text-center">
                  <div className="flex flex-col items-center">
                    <span className="font-mono text-[10px] sm:text-[11px] tracking-[0.26em] text-white/40 tabular-nums mb-1.5 sm:mb-2">
                      {String(perkIndex + 1).padStart(2, '0')} / {String(PERK_TOTAL).padStart(2, '0')}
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
                    const isActive = idx === perkIndex;
                    return (
                      <button
                        key={p.title}
                        type="button"
                        onClick={() => goToPerk(idx)}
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
            </AnimatePresence>

            {/* Carte centrale synchronisée avec les 7 privilèges */}
            <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
              <motion.div
                animate={{ scale: activePerkPose.rigScale }}
                transition={{ duration: 0.55, ease: EASE_CINEMA }}
                className="relative w-[min(74vw,420px,50dvh)] sm:w-[min(70vw,440px,62dvh)] pointer-events-auto"
              >
                <VolumetricBlackCard
                  rotateYBase={perkRotY}
                  rotateXBase={perkRotX}
                  rotateZBase={perkRotZ}
                  sheenX={perkSheen}
                  manualFlipped={perkFlipped}
                  onToggleFlip={() => setPerkFlipped((prev) => !prev)}
                  shadowTone="dark"
                  frontImageUrl={cardFrontUrl}
                  backImageUrl={cardBackUrl}
                  ariaLabel={c.flipHint}
                  frontAlt={frontAlt}
                  backAlt={backAlt}
                />
              </motion.div>
            </div>
          </section>

          {/* ================================================================= */}
          {/* ACTE 3 : INSERTION DANS L’ÉTUI CUIR — SCRUB CONTINU AU DOIGT      */}
          {/* ================================================================= */}
          <div ref={walletTrackRef} className="relative w-full h-[185vh] bg-[#efebe4] text-[#111111]">
            <div className={`sticky ${stickyTopClass} ${stageFrameClass} w-full overflow-hidden select-none`}>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(62% 55% at 28% 18%, rgba(255,255,255,0.88) 0%, rgba(255,255,255,0) 70%), radial-gradient(70% 50% at 50% 100%, rgba(0,0,0,0.07) 0%, transparent 70%)',
                }}
              />
              <HalftoneField tone="dark" className="opacity-50" />

              {/* Titre haut */}
              <motion.div
                style={{ opacity: walletTitleOpacity, y: walletTitleY }}
                className={`absolute inset-x-0 ${walletTitleTop} z-30 px-5 text-center pointer-events-none`}
              >
                <h2 className="font-agrandir-extrabold text-[clamp(1.75rem,6vw,3.75rem)] leading-[1.02] tracking-[-0.035em] text-balance text-[#111111]">
                  {c.walletTitleAfter}
                </h2>
              </motion.div>

              {/* Sous-titre bas */}
              <motion.div
                style={{ opacity: walletSubOpacity, y: walletSubY }}
                className={`absolute inset-x-0 ${walletSubBottom} z-30 px-5 flex flex-col items-center text-center pointer-events-none`}
              >
                <p className="text-[13px] sm:text-lg text-black/58 text-balance max-w-lg">
                  {c.walletSub}
                </p>
              </motion.div>

              {/* Carte + Étui cuir synchronisés au doigt */}
              <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
                <div className="relative w-[min(74vw,420px,50dvh)] sm:w-[min(70vw,440px,62dvh)] -translate-y-[8vh]">
                  <motion.div
                    aria-hidden="true"
                    className="absolute z-0"
                    style={{
                      y: walletBodyY,
                      opacity: walletBodyOpacity,
                      scale: walletBodyScale,
                      top: '60%',
                      left: '-8.14%',
                      width: '116.28%',
                      aspectRatio: '100 / 74',
                    }}
                  >
                    <WalletBack />
                  </motion.div>

                  <motion.div
                    style={{ y: walletCardY, scale: walletCardScale }}
                    className="relative z-10 pointer-events-auto"
                  >
                    <VolumetricBlackCard
                      rotateXBase={walletCardRotX}
                      sheenX={walletSheen}
                      manualFlipped={walletFlipped}
                      onToggleFlip={() => setWalletFlipped((prev) => !prev)}
                      shadowTone="light"
                      frontImageUrl={cardFrontUrl}
                      backImageUrl={cardBackUrl}
                      ariaLabel={c.flipHint}
                      frontAlt={frontAlt}
                      backAlt={backAlt}
                    />
                  </motion.div>

                  <motion.div
                    aria-hidden="true"
                    className="absolute z-20 pointer-events-none"
                    style={{
                      y: walletBodyY,
                      opacity: walletBodyOpacity,
                      scale: walletBodyScale,
                      top: '60%',
                      left: '-8.14%',
                      width: '116.28%',
                      aspectRatio: '100 / 74',
                    }}
                  >
                    <WalletPocket />
                  </motion.div>
                </div>
              </div>
            </div>
          </div>
        </>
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
