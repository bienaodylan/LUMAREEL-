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

// Ancres exactes sur la piste unifiée [0..1] pour les 7 privilèges :
// - 0.00 -> 0.34 : Hero + Studio 360° Recto / Verso (scroll continu naturel au doigt)
// - 0.36 -> 0.78 : 7 privilèges (UNIQUEMENT ici : 1 scroll / 1 swipe = 1 privilège)
// - 0.78 -> 1.00 : Insertion dans l’étui cuir (scroll continu naturel au doigt)
const PERK_ANCHORS = [0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75] as const;
const PERKS_ZONE_START = 0.355;
const PERKS_ZONE_END = 0.775;

const CARD_COPY = {
  fr: {
    brandSignature: 'LUMAREEL BLACK CARD',
    heroTitle: '',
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
        detail: 'Livrée à domicile à l’adresse indiquée et activée sur votre compte dès confirmation.',
      },
      {
        label: 'Règlement',
        value: 'Mobile Money ou carte',
        detail: 'Wave, Orange Money, MTN MoMo, Moov Money, Djamo ou Visa / Mastercard.',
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
    heroTitle: '',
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
        detail: 'Delivered to your home at the address provided and activated in your account upon confirmation.',
      },
      {
        label: 'Payment',
        value: 'Mobile Money or card',
        detail: 'Wave, Orange Money, MTN MoMo, Moov Money, Djamo, or Visa / Mastercard.',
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
              {/* Physical metallic edge layers */}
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
/* LUMIÈRE DE SCÈNE & ÉTUI CUIR                                          */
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

const nearestPerkIndex = (p: number): number => {
  let bestIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < PERK_ANCHORS.length; i += 1) {
    const d = Math.abs(p - PERK_ANCHORS[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
};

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

  const [manualFlipped, setManualFlipped] = useState(false);

  // =========================================================================
  // PISTE UNIQUE UNIFIÉE (UNE SEULE CARTE 3D CONTINUE DU DÉBUT À LA FIN)
  // - 0.00 -> 0.34 : Hero -> Recto -> Verso (scrub continu libre)
  // - 0.36 -> 0.78 : 7 Privilèges (1 scroll / 1 swipe = 1 privilège, connecté)
  // - 0.78 -> 1.00 : Étui cuir (scrub continu libre)
  // =========================================================================
  const stageTrackRef = useRef<HTMLDivElement>(null);
  const offerRef = useRef<HTMLElement>(null);

  const { scrollYProgress: rawProgress } = useScroll({
    target: stageTrackRef,
    offset: ['start start', 'end end'],
  });
  const p = useSpring(rawProgress, { stiffness: 105, damping: 26, mass: 0.32 });

  const [activePerkIndex, setActivePerkIndex] = useState(0);
  const [inPerksBand, setInPerksBand] = useState(false);
  const [isLightSurface, setIsLightSurface] = useState(false);

  useEffect(() => {
    const unsub = p.on('change', (v) => {
      const inBand = v >= PERKS_ZONE_START && v <= PERKS_ZONE_END;
      setInPerksBand((prev) => (prev === inBand ? prev : inBand));
      if (inBand) {
        const idx = nearestPerkIndex(v);
        setActivePerkIndex((prev) => (prev === idx ? prev : idx));
      }
      const lightNow = (v > 0.085 && v < 0.345) || v > 0.805;
      setIsLightSurface((prev) => (prev === lightNow ? prev : lightNow));
    });
    return () => unsub();
  }, [p]);

  // --- FONDS DE SCÈNE CONNECTÉS SANS COUPURE ---
  const heroBgOpacity = useTransform(p, [0, 0.075, 0.12], [1, 1, 0]);
  const studioWhiteOpacity = useTransform(p, [0.07, 0.13, 0.32, 0.365], [0, 1, 1, 0]);
  const perksStageOpacity = useTransform(p, [0.33, 0.375, 0.76, 0.81], [0, 1, 1, 0]);
  const walletLinenOpacity = useTransform(p, [0.77, 0.83, 1], [0, 1, 1]);

  // --- TEXTES HERO + STUDIO RECTO / VERSO (SCRUB CONTINU) ---
  const heroTextOpacity = useTransform(p, [0, 0.055, 0.10], [1, 1, 0]);
  const heroTextY = useTransform(p, [0, 0.10], [0, -30]);
  const rectoTextOpacity = useTransform(p, [0.11, 0.145, 0.195, 0.225], [0, 1, 1, 0]);
  const rectoTextY = useTransform(p, [0.11, 0.145, 0.225], [22, 0, -18]);
  const versoTextOpacity = useTransform(p, [0.245, 0.275, 0.325, 0.355], [0, 1, 1, 0]);
  const versoTextY = useTransform(p, [0.245, 0.275, 0.355], [22, 0, -18]);

  const studioRingRotate = useTransform(p, [0.10, 0.34], [-16, 26]);
  const studioRingScale = useTransform(p, [0.10, 0.34], [0.92, 1.06]);

  // --- PROJECTEURS DES 7 PRIVILÈGES (CONTINUS & SYNCHRONISÉS) ---
  const beam1X = useTransform(
    p,
    [0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75],
    [24, 76, 50, 28, 72, 44, 54]
  );
  const beam2X = useTransform(
    p,
    [0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75],
    [76, 24, 50, 72, 28, 56, 46]
  );

  // --- UNE SEULE CARTE 3D PILOTÉE SUR TOUTE LA PISTE ---
  // Hero (-10°) -> Recto (0°) -> Verso (180°) -> Spin complet 360° (= Recto) -> 7 poses privilèges -> Étui cuir (360°)
  const cardRotY = useTransform(
    p,
    [0, 0.13, 0.20, 0.28, 0.34, 0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75, 0.84, 1],
    [-10, 0, 0, 180, 180, 348, 372, 356, 370, 348, 370, 360, 360, 360]
  );
  const cardRotX = useTransform(
    p,
    [0, 0.13, 0.24, 0.30, 0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75, 0.84, 0.94, 1],
    [10, 3, 7, 3, 8, -5, 7, -5, 8, -4, 3, 6, 0, 0]
  );
  const cardRotZ = useTransform(
    p,
    [0, 0.13, 0.34, 0.39, 0.45, 0.51, 0.57, 0.63, 0.69, 0.75, 0.84, 1],
    [-2.5, 0, 0, -2.4, 2.2, -1.5, 2.0, -2.2, 1.8, 0, 0, 0]
  );
  const cardScale = useTransform(
    p,
    [0, 0.14, 0.25, 0.34, 0.39, 0.51, 0.75, 0.83, 0.94, 1],
    [0.95, 1.05, 1.08, 1.01, 0.95, 1.0, 0.96, 0.90, 0.83, 0.83]
  );
  const cardY = useTransform(
    p,
    [0, 0.14, 0.36, 0.76, 0.84, 0.95, 1],
    ['-7vh', '-4vh', '0vh', '0vh', '-12vh', '9.5vh', '9.5vh']
  );
  const cardSheenX = useTransform(
    p,
    [0.08, 0.30, 0.39, 0.57, 0.75, 0.95],
    [-40, 145, -35, 145, -30, 145]
  );

  // --- ÉTUI CUIR CONNECTÉ SOUS LA MÊME CARTE (0.78 -> 1.00) ---
  const walletBodyY = useTransform(p, [0.78, 0.87, 1], ['58vh', '0vh', '0vh']);
  const walletBodyOpacity = useTransform(p, [0.78, 0.84, 1], [0, 1, 1]);
  const walletBodyScale = useTransform(p, [0.92, 0.96, 1], [1, 1.022, 1]);
  const walletTitleOpacity = useTransform(p, [0.80, 0.86, 1], [0, 1, 1]);
  const walletTitleY = useTransform(p, [0.80, 0.86], [20, 0]);
  const walletSubOpacity = useTransform(p, [0.90, 0.95, 1], [0, 1, 1]);
  const walletSubY = useTransform(p, [0.90, 0.95], [16, 0]);

  // Helper : calcule le scrollY exact correspondant à un progress [0..1] sur la piste
  const getScrollYForProgress = useCallback((targetProgress: number): number | null => {
    const el = stageTrackRef.current;
    if (!el || typeof window === 'undefined') return null;
    const rect = el.getBoundingClientRect();
    const trackTop = window.scrollY + rect.top;
    const maxScroll = Math.max(1, el.offsetHeight - window.innerHeight);
    return Math.max(0, trackTop + targetProgress * maxScroll);
  }, []);

  const getCurrentRawProgress = useCallback((): number => {
    const el = stageTrackRef.current;
    if (!el || typeof window === 'undefined') return 0;
    const rect = el.getBoundingClientRect();
    const maxScroll = Math.max(1, el.offsetHeight - window.innerHeight);
    return Math.max(0, Math.min(1, -rect.top / maxScroll));
  }, []);

  const lockUntilRef = useRef<number>(0);

  const scrollToTrackProgress = useCallback(
    (targetProgress: number, lockMs = 480) => {
      const targetY = getScrollYForProgress(targetProgress);
      if (targetY === null) return;
      lockUntilRef.current = Date.now() + lockMs;
      window.scrollTo({ top: targetY, behavior: 'smooth' });
    },
    [getScrollYForProgress]
  );

  const goToPerkStep = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(PERK_TOTAL - 1, idx));
      setActivePerkIndex(clamped);
      scrollToTrackProgress(PERK_ANCHORS[clamped], 480);
    },
    [scrollToTrackProgress]
  );

  // =========================================================================
  // STEPPER DISCRET : UNIQUEMENT DANS LA ZONE DES 7 PRIVILÈGES
  // 1 scroll / 1 swipe = 1 privilège (de 1 à 7).
  // Avant le 1er et après le 7e : libération naturelle fluide vers Verso / Étui cuir !
  // =========================================================================
  useEffect(() => {
    if (prefersReducedMotion || typeof window === 'undefined') return;

    let lastWheelAt = 0;
    let lastWheelAbs = 0;
    let gestureConsumed = false;
    let touchStart: { x: number; y: number } | null = null;

    const handleWheel = (e: WheelEvent) => {
      const cur = getCurrentRawProgress();
      const absDelta = Math.abs(e.deltaY);
      const now = Date.now();
      const gap = now - lastWheelAt;

      if (gap > 150) {
        gestureConsumed = false;
      } else if (
        gestureConsumed &&
        absDelta > lastWheelAbs * 2.1 &&
        absDelta > 24 &&
        now >= lockUntilRef.current
      ) {
        gestureConsumed = false;
      }
      lastWheelAt = now;
      lastWheelAbs = absDelta;

      // Approche douce depuis Verso vers Privilège #1
      if (e.deltaY > 0 && cur >= 0.335 && cur < PERKS_ZONE_START) {
        e.preventDefault();
        if (gestureConsumed || now < lockUntilRef.current || absDelta < 8) return;
        gestureConsumed = true;
        goToPerkStep(0);
        return;
      }

      // Approche douce depuis l'Étui cuir vers Privilège #7 en remontant
      if (e.deltaY < 0 && cur > PERKS_ZONE_END && cur <= 0.805) {
        e.preventDefault();
        if (gestureConsumed || now < lockUntilRef.current || absDelta < 8) return;
        gestureConsumed = true;
        goToPerkStep(PERK_TOTAL - 1);
        return;
      }

      // Hors de la bande des 7 privilèges : scroll continu libre 100% naturel
      if (cur < PERKS_ZONE_START || cur > PERKS_ZONE_END) return;

      const curIdx = nearestPerkIndex(cur);

      // Sortie naturelle vers l'étui cuir après le privilège 7
      if (e.deltaY > 0 && curIdx >= PERK_TOTAL - 1) {
        if (now < lockUntilRef.current || gestureConsumed) {
          e.preventDefault();
          return;
        }
        return;
      }

      // Sortie naturelle vers Recto/Verso avant le privilège 1
      if (e.deltaY < 0 && curIdx <= 0) {
        if (now < lockUntilRef.current || gestureConsumed) {
          e.preventDefault();
          return;
        }
        return;
      }

      e.preventDefault();
      if (gestureConsumed || now < lockUntilRef.current || absDelta < 8) return;

      gestureConsumed = true;
      if (e.deltaY > 0) {
        goToPerkStep(curIdx + 1);
      } else {
        goToPerkStep(curIdx - 1);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      const cur = getCurrentRawProgress();
      if (cur < PERKS_ZONE_START || cur > PERKS_ZONE_END) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const curIdx = nearestPerkIndex(cur);
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
        if (curIdx < PERK_TOTAL - 1) {
          e.preventDefault();
          if (Date.now() >= lockUntilRef.current) goToPerkStep(curIdx + 1);
        }
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
        if (curIdx > 0) {
          e.preventDefault();
          if (Date.now() >= lockUntilRef.current) goToPerkStep(curIdx - 1);
        }
      }
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!touchStart || e.touches.length !== 1) return;
      const cur = getCurrentRawProgress();
      if (cur < PERKS_ZONE_START || cur > PERKS_ZONE_END) return;

      const dy = touchStart.y - e.touches[0].clientY;
      const dx = touchStart.x - e.touches[0].clientX;
      if (Math.abs(dy) <= Math.abs(dx)) return;

      const curIdx = nearestPerkIndex(cur);
      if (dy > 0 && curIdx >= PERK_TOTAL - 1) return;
      if (dy < 0 && curIdx <= 0) return;

      e.preventDefault();
      if (Date.now() < lockUntilRef.current) return;

      if (dy > 26) {
        touchStart = null;
        goToPerkStep(curIdx + 1);
      } else if (dy < -26) {
        touchStart = null;
        goToPerkStep(curIdx - 1);
      }
    };

    const handleTouchEnd = () => {
      touchStart = null;
    };

    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleKeyDown);
    const trackEl = stageTrackRef.current;
    trackEl?.addEventListener('touchstart', handleTouchStart, { passive: true });
    trackEl?.addEventListener('touchmove', handleTouchMove, { passive: false });
    trackEl?.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleKeyDown);
      trackEl?.removeEventListener('touchstart', handleTouchStart);
      trackEl?.removeEventListener('touchmove', handleTouchMove);
      trackEl?.removeEventListener('touchend', handleTouchEnd);
    };
  }, [prefersReducedMotion, getCurrentRawProgress, goToPerkStep]);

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
    const intervalId = window.setInterval(loadBlackCardCms, 15000);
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
      window.clearInterval(intervalId);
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

  const [, setEdition] = useState<MembershipEdition | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [selectedPlan, setSelectedPlan] = useState<MembershipPlan | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const nowIso = new Date().toISOString();
    const defaultEdition: MembershipEdition = {
      id: 'edition_founders_2026',
      name: 'LUMAREEL Black Card 2026',
      editionCode: 'FOUNDERS_2026',
      description: 'Carte membre LUMAREEL Black Card.',
      quota: 100,
      allocatedCount: 0,
      startsAt: nowIso,
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const defaultPlan: MembershipPlan = {
      id: 'plan_founders_annual',
      editionId: defaultEdition.id,
      name: 'LUMAREEL Black Card',
      description: 'Accès complet à l’univers LUMAREEL Black Card.',
      price: 50000,
      currency: 'FCFA',
      durationMonths: 36,
      physicalCardIncluded: true,
      renewalEnabled: true,
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    setEdition(defaultEdition);
    setPlans([defaultPlan]);
    setSelectedPlan(defaultPlan);

    const loadMembershipCatalog = async () => {
      try {
        const response = await fetch('/api/membership/editions', { cache: 'no-store' });
        const data = response.ok ? await response.json() : null;
        if (!active || !data?.success) return;
        if (data.activeEdition) {
          const source = data.activeEdition;
          setEdition({
            id: source.id,
            name: source.name,
            editionCode: source.editionCode || 'BLACK_CARD',
            description: source.description || '',
            quota: Number(source.quota || 100),
            allocatedCount: Number(source.allocatedCount || 0),
            startsAt: nowIso,
            status: 'active',
            createdAt: nowIso,
            updatedAt: nowIso,
          });
        }
        const fetchedPlans: MembershipPlan[] = (data.plans || []).map((source: any) => ({
          id: source.id,
          editionId: source.editionId,
          name: source.name,
          description: source.description || '',
          price: Number(source.price || 50000),
          currency: source.currency === 'XOF' ? 'FCFA' : source.currency || 'FCFA',
          durationMonths: Number(source.durationMonths || 36),
          physicalCardIncluded: source.physicalCardIncluded !== false,
          renewalEnabled: source.renewalEnabled !== false,
          status: 'active',
          createdAt: source.createdAt || nowIso,
          updatedAt: source.updatedAt || nowIso,
        }));
        if (fetchedPlans.length > 0) {
          setPlans(fetchedPlans);
          setSelectedPlan((previous) =>
            fetchedPlans.find((plan) => plan.id === previous?.id) || fetchedPlans[0]
          );
        }
      } catch {
        // Keep the safe display defaults if the catalogue endpoint is temporarily unavailable.
      } finally {
        if (active) setLoading(false);
      }
    };
    loadMembershipCatalog();
    return () => {
      active = false;
    };
  }, []);

  const activePlan = selectedPlan || plans[0] || null;
  const planPrice = activePlan?.price ?? cmsConfig?.priceAmount ?? 50000;
  const planCurrency = activePlan?.currency || cmsConfig?.currency || 'FCFA';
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
    scrollToTrackProgress(0.16, 420);
  };

  const activePerk = perkBeats[activePerkIndex] || perkBeats[0];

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
                manualFlipped={manualFlipped}
                onToggleFlip={() => setManualFlipped((prev) => !prev)}
                shadowTone="dark"
                frontImageUrl={cardFrontUrl}
                backImageUrl={cardBackUrl}
                ariaLabel={c.flipHint}
                frontAlt={frontAlt}
                backAlt={backAlt}
              />
            </div>
            <p className="mt-4 text-base sm:text-lg text-white/60 max-w-xl">{heroSubText}</p>
            <div className="mt-16 w-full divide-y divide-white/10 border-y border-white/10 text-left">
              {perkBeats.map((item) => (
                <div key={item.title} className="py-7 grid sm:grid-cols-2 gap-3">
                  <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-[-0.025em]">
                    {item.headline}
                  </h2>
                  <div>
                    <h3 className="font-agrandir-semibold text-base">{item.title}</h3>
                    <p className="mt-1.5 text-sm text-white/60">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-12 text-base text-white/60">{c.walletSub}</p>
          </div>
        </section>
      ) : (
        /* ================================================================= */
        /* SCÈNE CONTINUE UNIQUE — TOUT EST LIÉ ET CONNECTÉ                  */
        /* Hero -> Recto/Verso -> 7 Privilèges (1 scroll = 1) -> Étui cuir   */
        /* ================================================================= */
        <div ref={stageTrackRef} className="relative w-full h-[980vh] bg-black">
          <div className={`sticky ${stickyTopClass} ${stageFrameClass} w-full overflow-hidden select-none`}>
            {/* 1. Lumière radiale Hero */}
            <motion.div
              aria-hidden="true"
              style={{ opacity: heroBgOpacity }}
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

            {/* 2. Fond Studio Blanc — Recto & Verso */}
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

            {/* 3. Scène concert noire — 7 Privilèges */}
            <motion.div
              aria-hidden="true"
              style={{ opacity: perksStageOpacity }}
              className="pointer-events-none absolute inset-0 bg-black"
            >
              <HalftoneField tone="light" className="opacity-65" />
              <StageBeam x={beam1X} width={22} />
              <StageBeam x={beam2X} intensity={0.48} width={16} />
              <LightDust />
            </motion.div>

            {/* 4. Fond Galerie Lin — Étui cuir */}
            <motion.div
              aria-hidden="true"
              style={{ opacity: walletLinenOpacity }}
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

            {/* Barre de progression fine active uniquement sur les 7 privilèges */}
            <motion.div
              aria-hidden="true"
              style={{ opacity: perksStageOpacity }}
              className="pointer-events-none absolute top-0 inset-x-0 z-40 h-[2px] bg-white/10"
            >
              <motion.div
                animate={{ scaleX: (activePerkIndex + 1) / PERK_TOTAL }}
                transition={{ duration: 0.36, ease: EASE_CINEMA }}
                style={{ transformOrigin: '0% 50%' }}
                className="absolute inset-0 bg-white/85"
              />
            </motion.div>

            {/* === TEXTE HERO === */}
            <motion.div
              style={{ opacity: heroTextOpacity, y: heroTextY }}
              className={`absolute inset-0 z-30 flex flex-col items-center justify-between px-5 sm:px-8 ${stageTopPad} ${stageBottomPad} text-center pointer-events-none`}
            >
              <span className="text-[10.5px] sm:text-xs font-agrandir-semibold uppercase tracking-[0.28em] text-white/55">
                {c.brandSignature}
              </span>

              <div className="flex flex-col items-center">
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

            {/* === TEXTE STUDIO RECTO === */}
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

            {/* === TEXTE STUDIO VERSO === */}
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

            {/* === TEXTE DES 7 PRIVILÈGES (1 SCROLL = 1 PRIVILÈGE) === */}
            <motion.div
              style={{ opacity: perksStageOpacity }}
              className="absolute inset-0 z-30 pointer-events-none"
            >
              <AnimatePresence mode="wait">
                {inPerksBand && (
                  <motion.div
                    key={`perk-step-${activePerkIndex}`}
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -20 }}
                    transition={{ duration: 0.36, ease: EASE_CINEMA }}
                    className={`absolute inset-0 flex flex-col items-center px-5 sm:px-8 ${stageTopPad} ${stageBottomPad} pointer-events-none`}
                  >
                    <span className="text-[10px] sm:text-[11px] font-agrandir-semibold uppercase tracking-[0.3em] text-white/45">
                      {c.perksKicker}
                    </span>

                    <div className="mt-2.5 sm:mt-4 w-full max-w-[1100px] flex-1 min-h-0 flex flex-col items-center text-center">
                      <div className="flex flex-col items-center">
                        <span className="font-mono text-[10px] sm:text-[11px] tracking-[0.26em] text-white/40 tabular-nums mb-1.5 sm:mb-2">
                          {String(activePerkIndex + 1).padStart(2, '0')} /{' '}
                          {String(PERK_TOTAL).padStart(2, '0')}
                        </span>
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

                    {/* Points de progression cliquables */}
                    <div className="mt-3 sm:mt-5 flex items-center gap-1.5 pointer-events-auto">
                      {perkBeats.map((item, idx) => {
                        const isActive = idx === activePerkIndex;
                        return (
                          <button
                            key={item.title}
                            type="button"
                            onClick={() => goToPerkStep(idx)}
                            aria-label={`${idx + 1} / ${PERK_TOTAL} — ${item.title}`}
                            className="py-2 px-0.5 cursor-pointer"
                          >
                            <motion.span
                              animate={{
                                width: isActive ? 26 : 6,
                                opacity: isActive ? 1 : 0.28,
                              }}
                              transition={{ duration: 0.28, ease: EASE_CINEMA }}
                              className="block h-[5px] sm:h-[6px] rounded-full bg-white"
                            />
                          </button>
                        );
                      })}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* === TEXTES ÉTUI CUIR === */}
            <motion.div
              style={{ opacity: walletTitleOpacity, y: walletTitleY }}
              className={`absolute inset-x-0 ${walletTitleTop} z-30 px-5 text-center pointer-events-none`}
            >
              <h2 className="font-agrandir-extrabold text-[clamp(1.75rem,6vw,3.75rem)] leading-[1.02] tracking-[-0.035em] text-balance text-[#111111]">
                {c.walletTitleAfter}
              </h2>
            </motion.div>

            <motion.div
              style={{ opacity: walletSubOpacity, y: walletSubY }}
              className={`absolute inset-x-0 ${walletSubBottom} z-30 px-5 flex flex-col items-center text-center pointer-events-none`}
            >
              <p className="text-[13px] sm:text-lg text-black/58 text-balance max-w-lg">
                {c.walletSub}
              </p>
            </motion.div>

            {/* === CARTE 3D UNIQUE + ÉTUI CUIR CONTINU === */}
            <div className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none">
              <div className="relative w-[min(74vw,420px,50dvh)] sm:w-[min(70vw,440px,62dvh)]">
                {/* Dos de l'étui cuir (derrière la carte) */}
                <motion.div
                  aria-hidden="true"
                  className="absolute z-0"
                  style={{
                    y: walletBodyY,
                    opacity: walletBodyOpacity,
                    scale: walletBodyScale,
                    top: '44%',
                    left: '-8.14%',
                    width: '116.28%',
                    aspectRatio: '100 / 74',
                  }}
                >
                  <WalletBack />
                </motion.div>

                {/* L'unique carte 3D continue de Hero jusqu'à l'étui */}
                <motion.div
                  style={{ y: cardY, scale: cardScale }}
                  className="relative z-10 pointer-events-auto"
                >
                  <VolumetricBlackCard
                    rotateYBase={cardRotY}
                    rotateXBase={cardRotX}
                    rotateZBase={cardRotZ}
                    sheenX={cardSheenX}
                    manualFlipped={manualFlipped}
                    onToggleFlip={() => setManualFlipped((prev) => !prev)}
                    shadowTone={isLightSurface ? 'light' : 'dark'}
                    enableFloat={!isLightSurface && !inPerksBand}
                    openingSweep
                    frontImageUrl={cardFrontUrl}
                    backImageUrl={cardBackUrl}
                    ariaLabel={c.flipHint}
                    frontAlt={frontAlt}
                    backAlt={backAlt}
                  />
                </motion.div>

                {/* Poche avant de l'étui cuir (devant la carte qui glisse dedans) */}
                <motion.div
                  aria-hidden="true"
                  className="absolute z-20 pointer-events-none"
                  style={{
                    y: walletBodyY,
                    opacity: walletBodyOpacity,
                    scale: walletBodyScale,
                    top: '44%',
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
