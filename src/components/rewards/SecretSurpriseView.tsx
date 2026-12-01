import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Eye, KeyRound, Loader2 } from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { ClubSurpriseItem, SurpriseRevealStyle, SurpriseRewardType } from './types';
import { SurpriseRevealStage } from './SurpriseRevealStage';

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

interface RevealedSurprisePayload {
  id: string;
  title: string;
  natureLabel?: string;
  coverUrl?: string;
  teaserCoverUrl?: string;
  revealStyle?: SurpriseRevealStyle;
  rewardType?: SurpriseRewardType;
  rewardPoints?: number | null;
  rewardTitle: string;
  rewardSubtitle?: string;
  unlockedAt?: string | null;
  alreadyUnlocked?: boolean;
}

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
  const [inlineError, setInlineError] = useState<string | null>(null);
  const [activeReveal, setActiveReveal] = useState<RevealedSurprisePayload | null>(null);

  const inputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  const codeValue = digits.join('');

  const unlockedSurprises = useMemo(
    () => surprises.filter((s) => s.unlocked && (s.rewardTitle || s.title)),
    [surprises]
  );

  const handleDigitChange = (index: number, raw: string) => {
    setInlineError(null);
    const cleaned = raw.replace(/\D/g, '');
    if (cleaned.length > 1) {
      const next: [string, string, string, string] = ['', '', '', ''];
      for (let i = 0; i < 4; i += 1) {
        next[i] = cleaned[i] || '';
      }
      setDigits(next);
      const focusIdx = Math.min(3, cleaned.length);
      inputRefs[focusIdx]?.current?.focus();
      return;
    }
    const next = [...digits] as [string, string, string, string];
    next[index] = cleaned;
    setDigits(next);
    if (cleaned && index < 3) {
      inputRefs[index + 1]?.current?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[index] && index > 0) {
      inputRefs[index - 1]?.current?.focus();
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (codeValue.length !== 4 || submitting) return;

    setSubmitting(true);
    setInlineError(null);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        alreadyUnlocked?: boolean;
        balance?: number;
        surprise: RevealedSurprisePayload;
      }>('/api/member/loyalty/surprises/unlock', {
        method: 'POST',
        body: JSON.stringify({ code: codeValue }),
      });

      if (typeof res.balance === 'number') {
        onBalanceUpdate(res.balance);
      }

      setActiveReveal({
        ...res.surprise,
        alreadyUnlocked: Boolean(res.alreadyUnlocked),
      });
      setDigits(['', '', '', '']);
      await onRefresh();
    } catch (err: any) {
      const msg =
        err?.message ||
        (isEn
          ? 'Invalid or expired code.'
          : 'Code invalide ou expiré.');
      setInlineError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevealComplete = () => {
    if (!activeReveal) return;
    if (
      activeReveal.rewardType === 'gift_points' &&
      activeReveal.rewardPoints &&
      activeReveal.rewardPoints > 0 &&
      !activeReveal.alreadyUnlocked
    ) {
      showToast(
        isEn
          ? `Surprise unlocked — +${activeReveal.rewardPoints} Gift Points.`
          : `Surprise débloquée — +${activeReveal.rewardPoints} Gift Points.`,
        'success'
      );
    } else {
      showToast(isEn ? 'Surprise unlocked.' : 'Surprise débloquée.', 'success');
    }
  };

  return (
    <div className="space-y-8">
      {/* EN-TÊTE MINIMALISTE */}
      <header className="pb-5 border-b border-black/10 dark:border-white/10 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
            <span>{isEn ? 'Gift & Referrals' : 'Gift & Parrainage'}</span>
          </button>
          <span className="text-xs font-agrandir-semibold tabular-nums text-black/60 dark:text-white/60">
            {balance.toLocaleString('fr-FR')} GP
          </span>
        </div>
        <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight">
          Surprises
        </h1>
      </header>

      {/* SCÈNE DE RÉVÉLATION VISUELLE (MINI-JEU) OU SAISIE DE CODE */}
      <AnimatePresence mode="wait">
        {activeReveal ? (
          <motion.div
            key={`reveal-${activeReveal.id}`}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-5"
          >
            <SurpriseRevealStage
              rewardType={activeReveal.rewardType}
              revealStyle={activeReveal.revealStyle}
              rewardTitle={activeReveal.rewardTitle || activeReveal.title}
              rewardSubtitle={activeReveal.rewardSubtitle}
              rewardPoints={activeReveal.rewardPoints}
              coverUrl={activeReveal.coverUrl}
              teaserCoverUrl={activeReveal.teaserCoverUrl}
              natureLabel={activeReveal.natureLabel}
              isEn={isEn}
              onRevealComplete={handleRevealComplete}
              onClose={() => setActiveReveal(null)}
            />

            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => setActiveReveal(null)}
                className="min-h-[42px] px-5 rounded-full border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold transition-colors cursor-pointer"
              >
                {isEn ? 'Enter another code' : 'Saisir un autre code'}
              </button>
            </div>
          </motion.div>
        ) : (
          <motion.section
            key="code-entry"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-[22px] border border-black/10 dark:border-white/12 bg-white dark:bg-[#0B0B0B] px-6 sm:px-10 py-10 sm:py-12"
          >
            <form
              onSubmit={handleUnlock}
              className="max-w-sm mx-auto flex flex-col items-center text-center space-y-7"
            >
              <div className="w-11 h-11 rounded-full border border-black/12 dark:border-white/15 flex items-center justify-center">
                <KeyRound className="w-4 h-4 text-[#111111] dark:text-white" strokeWidth={1.6} />
              </div>

              <div className="space-y-1.5">
                <h2 className="font-agrandir-extrabold text-xl tracking-tight">
                  {isEn ? 'Secret code' : 'Code secret'}
                </h2>
                <p className="text-xs sm:text-sm text-black/55 dark:text-white/55">
                  {isEn
                    ? 'Enter the 4-digit code to unveil your surprise.'
                    : 'Saisissez le code à 4 chiffres pour dévoiler votre surprise.'}
                </p>
              </div>

              {/* 4 cases de code */}
              <div className="space-y-2.5 w-full">
                <div className="flex items-center justify-center gap-3">
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={inputRefs[index]}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={4}
                      value={digit}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      aria-label={`${isEn ? 'Digit' : 'Chiffre'} ${index + 1}`}
                      className={`w-14 h-16 sm:w-16 sm:h-[70px] rounded-[14px] border text-center font-mono text-2xl sm:text-3xl font-bold bg-[#FBFBFD] dark:bg-[#050505] text-[#111111] dark:text-white focus:outline-none transition-colors ${
                        inlineError
                          ? 'border-black dark:border-white ring-1 ring-black/25 dark:ring-white/25'
                          : 'border-black/15 dark:border-white/18 focus:border-[#111111] dark:focus:border-white'
                      }`}
                    />
                  ))}
                </div>

                {inlineError && (
                  <p role="alert" className="text-xs font-medium text-[#111111] dark:text-white/85 pt-1">
                    {inlineError}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={codeValue.length !== 4 || submitting}
                className="w-full min-h-[48px] rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.16em] inline-flex items-center justify-center gap-2 disabled:opacity-30 hover:opacity-90 transition-opacity cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{isEn ? 'Checking…' : 'Vérification…'}</span>
                  </>
                ) : (
                  <span>{isEn ? 'Unlock' : 'Débloquer'}</span>
                )}
              </button>
            </form>
          </motion.section>
        )}
      </AnimatePresence>

      {/* SURPRISES DÉJÀ DÉBLOQUÉES — ACCÈS DISCRET POUR REVOIR LA RÉVÉLATION */}
      {!activeReveal && !loading && unlockedSurprises.length > 0 && (
        <section className="space-y-3 pt-2">
          <h2 className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45 font-agrandir-semibold">
            {isEn ? 'Unlocked' : 'Débloquées'}
          </h2>
          <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
            {unlockedSurprises.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  setActiveReveal({
                    id: item.id,
                    title: item.title,
                    natureLabel: item.natureLabel,
                    coverUrl: item.coverUrl,
                    teaserCoverUrl: item.teaserCoverUrl,
                    revealStyle: item.revealStyle,
                    rewardType: item.rewardType,
                    rewardPoints: item.rewardPoints,
                    rewardTitle: item.rewardTitle || item.title,
                    rewardSubtitle: item.rewardSubtitle || item.description,
                    unlockedAt: item.unlockedAt,
                    alreadyUnlocked: true,
                  })
                }
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-80 transition-opacity cursor-pointer"
              >
                <div className="min-w-0">
                  <p className="text-sm font-agrandir-extrabold truncate">
                    {item.rewardTitle || item.title}
                  </p>
                  {item.natureLabel && (
                    <p className="text-[11px] text-black/50 dark:text-white/50 mt-0.5 truncate">
                      {item.natureLabel}
                    </p>
                  )}
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-agrandir-semibold text-black/65 dark:text-white/65 shrink-0">
                  <Eye className="w-3.5 h-3.5" strokeWidth={1.7} />
                  <span>{isEn ? 'View' : 'Voir'}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
