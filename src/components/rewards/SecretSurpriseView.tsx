import React, { useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  Check,
  Gift,
  KeyRound,
  Loader2,
  Sparkles,
  Ticket,
  Unlock,
} from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { ClubSurpriseItem, SurpriseRewardType, isSafeMediaUrl } from './types';

interface SecretSurpriseViewProps {
  surprises: ClubSurpriseItem[];
  balance: number;
  loading: boolean;
  isEn: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onBalanceUpdate: (nextBalance: number) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

interface RevealedSurpriseState {
  id: string;
  rewardType: SurpriseRewardType;
  rewardPoints?: number | null;
  rewardTitle: string;
  rewardSubtitle: string;
  coverUrl?: string;
  unlockedAt: string;
}

const getRewardTypeLabel = (type: SurpriseRewardType | undefined, isEn: boolean): string => {
  switch (type) {
    case 'concert_ticket':
      return isEn ? 'Concert Ticket' : 'Ticket de concert';
    case 'vip_ticket':
      return isEn ? 'VIP Ticket' : 'Ticket VIP';
    case 'backstage_access':
      return isEn ? 'Backstage Access' : 'Accès Backstage';
    case 'gift_points':
      return 'Gift Points';
    case 'experience':
      return isEn ? 'Special Experience' : 'Expérience spéciale';
    case 'physical_gift':
      return isEn ? 'Physical Reward' : 'Cadeau physique';
    case 'partner_perk':
      return isEn ? 'Partner Benefit' : 'Avantage partenaire';
    case 'exclusive_surprise':
    default:
      return isEn ? 'Exclusive Surprise' : 'Surprise exclusive';
  }
};

export const SecretSurpriseView: React.FC<SecretSurpriseViewProps> = ({
  surprises,
  balance,
  loading,
  isEn,
  onBack,
  onRefresh,
  onBalanceUpdate,
  showToast,
}) => {
  const [digits, setDigits] = useState<[string, string, string, string]>(['', '', '', '']);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RevealedSurpriseState | null>(null);
  const [revealStage, setRevealStage] = useState<'idle' | 'sweeping' | 'open'>('idle');
  const inputRefs = useRef<Array<HTMLInputElement | null>>([null, null, null, null]);

  const handleDigitChange = (index: number, raw: string) => {
    const digit = raw.replace(/\D/g, '').slice(-1);
    setErrorMessage(null);
    setDigits((prev) => {
      const next: [string, string, string, string] = [...prev] as [string, string, string, string];
      next[index] = digit;
      return next;
    });
    if (digit && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;
    e.preventDefault();
    setErrorMessage(null);
    setDigits([pasted[0] || '', pasted[1] || '', pasted[2] || '', pasted[3] || '']);
    inputRefs.current[Math.min(3, pasted.length)]?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = digits.join('');
    if (!/^\d{4}$/.test(code)) {
      setErrorMessage(isEn ? 'Enter all 4 digits.' : 'Saisissez les 4 chiffres.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        alreadyUnlocked?: boolean;
        balance?: number;
        surprise: {
          id: string;
          title: string;
          natureLabel: string;
          coverUrl: string;
          rewardType?: SurpriseRewardType;
          rewardPoints?: number | null;
          rewardTitle: string;
          rewardSubtitle: string;
          unlocked: boolean;
          unlockedAt: string;
        };
      }>('/api/member/loyalty/surprises/unlock', {
        method: 'POST',
        body: JSON.stringify({ code }),
      });

      if (typeof res.balance === 'number') {
        onBalanceUpdate(res.balance);
      }

      if (res?.surprise) {
        setDigits(['', '', '', '']);
        setRevealStage('sweeping');
        setRevealed({
          id: res.surprise.id,
          rewardType: res.surprise.rewardType || 'exclusive_surprise',
          rewardPoints: res.surprise.rewardPoints ?? null,
          rewardTitle: res.surprise.rewardTitle || res.surprise.title,
          rewardSubtitle: res.surprise.rewardSubtitle || '',
          coverUrl: res.surprise.coverUrl,
          unlockedAt: res.surprise.unlockedAt,
        });

        window.setTimeout(() => {
          setRevealStage('open');
        }, 380);

        await onRefresh();
        showToast(
          res.alreadyUnlocked
            ? isEn
              ? 'Reward already unlocked.'
              : 'Récompense déjà dévoilée.'
            : isEn
              ? 'Surprise unlocked.'
              : 'Surprise dévoilée.',
          'success'
        );
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          (isEn ? 'Invalid code. Check the clues and try again.' : 'Code invalide.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const unlockedList = surprises.filter((s) => s.unlocked && (s.rewardTitle || s.title));
  const codeComplete = digits.every((d) => /^\d$/.test(d));

  return (
    <div className="space-y-8">
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>Gift & Parrainage</span>
          </button>
          <span className="text-xs font-agrandir-semibold tabular-nums text-black/65 dark:text-white/65">
            {balance.toLocaleString('fr-FR')} GP
          </span>
        </div>
        <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
          Surprises
        </h1>
      </header>

      {/* Séquence de saisie ou de révélation éditoriale */}
      <AnimatePresence mode="wait">
        {revealed ? (
          <motion.section
            key={`reveal-${revealed.id}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-[24px] border border-black/15 dark:border-white/20 bg-[#0B0B0B] text-white p-6 sm:p-9"
          >
            {/* Balayage lumineux maîtrisé (zéro confettis) */}
            <motion.div
              aria-hidden="true"
              initial={{ x: '-110%', opacity: 0.7 }}
              animate={{ x: '130%', opacity: 0 }}
              transition={{ duration: 0.95, ease: [0.22, 1, 0.36, 1] }}
              className="pointer-events-none absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/16 to-transparent skew-x-[-18deg]"
            />

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: revealStage === 'open' ? 1 : 0.35, y: 0 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="relative space-y-6"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-[10px] uppercase tracking-[0.22em] text-white/60 font-agrandir-semibold">
                  {revealed.rewardType === 'concert_ticket' ||
                  revealed.rewardType === 'vip_ticket' ||
                  revealed.rewardType === 'backstage_access' ? (
                    <Ticket className="w-3.5 h-3.5" strokeWidth={1.6} />
                  ) : revealed.rewardType === 'gift_points' ? (
                    <Sparkles className="w-3.5 h-3.5" strokeWidth={1.6} />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" strokeWidth={1.6} />
                  )}
                  <span>{getRewardTypeLabel(revealed.rewardType, isEn)}</span>
                </span>

                <span className="inline-flex items-center gap-1 text-[11px] text-white/60">
                  <Check className="w-3.5 h-3.5" strokeWidth={2} />
                  <span>{isEn ? 'Unlocked' : 'Débloqué'}</span>
                </span>
              </div>

              {isSafeMediaUrl(revealed.coverUrl) && (
                <div className="overflow-hidden rounded-[16px] border border-white/12 aspect-[16/9] bg-black">
                  <img
                    src={revealed.coverUrl}
                    alt={revealed.rewardTitle}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="space-y-2.5">
                <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight leading-tight">
                  {revealed.rewardTitle}
                </h2>
                {revealed.rewardType === 'gift_points' && revealed.rewardPoints ? (
                  <p className="text-sm font-mono tabular-nums text-white/85">
                    +{revealed.rewardPoints.toLocaleString('fr-FR')} Gift Points
                  </p>
                ) : null}
                {revealed.rewardSubtitle && (
                  <p className="text-xs sm:text-sm text-white/65 leading-relaxed max-w-lg">
                    {revealed.rewardSubtitle}
                  </p>
                )}
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setRevealed(null);
                    setRevealStage('idle');
                  }}
                  className="min-h-[44px] px-5 rounded-full bg-white text-black text-xs font-agrandir-extrabold hover:bg-neutral-200 transition-colors cursor-pointer"
                >
                  {isEn ? 'Enter another code' : 'Saisir un autre code'}
                </button>
              </div>
            </motion.div>
          </motion.section>
        ) : (
          <motion.form
            key="code-entry"
            onSubmit={handleSubmit}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.24 }}
            className="rounded-[24px] border border-black/12 dark:border-white/12 bg-white dark:bg-[#0D0D0D] p-6 sm:p-8 space-y-6"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <KeyRound className="w-4 h-4 text-black/60 dark:text-white/60" strokeWidth={1.6} />
                <span className="text-xs font-agrandir-semibold text-[#111111] dark:text-white">
                  {isEn ? 'Secret code' : 'Code secret'}
                </span>
              </div>
              <span className="text-[11px] font-mono text-black/45 dark:text-white/45">
                4 {isEn ? 'digits' : 'chiffres'}
              </span>
            </div>

            <div className="flex items-center justify-center gap-3 sm:gap-4 py-2">
              {digits.map((digit, index) => (
                <input
                  key={index}
                  ref={(el) => {
                    inputRefs.current[index] = el;
                  }}
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="one-time-code"
                  maxLength={1}
                  value={digit}
                  disabled={submitting}
                  onChange={(e) => handleDigitChange(index, e.target.value)}
                  onKeyDown={(e) => handleKeyDown(index, e)}
                  onPaste={handlePaste}
                  aria-label={`${isEn ? 'Digit' : 'Chiffre'} ${index + 1}`}
                  className={`w-14 h-16 sm:w-16 sm:h-[72px] rounded-[16px] border text-center font-mono text-2xl sm:text-3xl font-agrandir-extrabold bg-[#FBFBFD] dark:bg-[#050505] text-[#111111] dark:text-white transition-colors focus:outline-none ${
                    digit
                      ? 'border-[#111111] dark:border-white'
                      : 'border-black/15 dark:border-white/15 focus:border-[#111111] dark:focus:border-white'
                  }`}
                />
              ))}
            </div>

            {errorMessage && (
              <p className="text-center text-xs text-rose-600 dark:text-rose-400">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !codeComplete}
              className="w-full min-h-[48px] rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-30 transition-opacity cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isEn ? 'Verifying…' : 'Vérification…'}</span>
                </>
              ) : (
                <span>{isEn ? 'Reveal' : 'Dévoiler'}</span>
              )}
            </button>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Surprises déjà dévoilées */}
      {!loading && unlockedList.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
            {isEn ? 'Unlocked rewards' : 'Récompenses dévoilées'}
          </h2>
          <div className="space-y-2.5">
            {unlockedList.map((item) => (
              <div
                key={item.id}
                className="rounded-[18px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0D0D0D] px-4 sm:px-5 py-4 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-9 h-9 rounded-full border border-black/12 dark:border-white/15 flex items-center justify-center shrink-0">
                    <Gift className="w-4 h-4" strokeWidth={1.6} />
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white truncate">
                      {item.rewardTitle || item.title}
                    </p>
                    <p className="text-[11px] text-black/50 dark:text-white/50 truncate">
                      {getRewardTypeLabel(item.rewardType, isEn)}
                    </p>
                  </div>
                </div>
                {item.requiresSecretCode && (
                  <button
                    type="button"
                    onClick={() => {
                      setRevealStage('open');
                      setRevealed({
                        id: item.id,
                        rewardType: item.rewardType || 'exclusive_surprise',
                        rewardPoints: item.rewardPoints ?? null,
                        rewardTitle: item.rewardTitle || item.title,
                        rewardSubtitle: item.rewardSubtitle || item.description,
                        coverUrl: item.coverUrl,
                        unlockedAt: item.unlockedAt || new Date().toISOString(),
                      });
                    }}
                    className="text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white shrink-0 cursor-pointer"
                  >
                    {isEn ? 'View' : 'Voir'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
