import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, Check, ChevronRight, Loader2 } from 'lucide-react';
import { apiFetchJson } from '../../lib/apiClient';
import { LoyaltyChallengeItem, LoyaltyRule } from './types';

interface QuizFlowViewProps {
  challenges: LoyaltyChallengeItem[];
  rules: LoyaltyRule[];
  balance: number;
  loading: boolean;
  isEn: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onBalanceUpdate: (nextBalance: number) => void;
  showToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

export const QuizFlowView: React.FC<QuizFlowViewProps> = ({
  challenges,
  rules,
  balance,
  loading,
  isEn,
  onBack,
  onRefresh,
  onBalanceUpdate,
  showToast,
}) => {
  const [activeQuizId, setActiveQuizId] = useState<string | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [answersByChallenge, setAnswersByChallenge] = useState<
    Record<string, Record<string, string>>
  >({});
  const [submitting, setSubmitting] = useState(false);

  const activeQuiz = useMemo(
    () => challenges.find((c) => c.id === activeQuizId) || null,
    [challenges, activeQuizId]
  );

  const quizzes = useMemo(
    () => challenges.filter((c) => c.challengeType === 'quiz' && c.quizQuestions?.length),
    [challenges]
  );

  const otherChallenges = useMemo(
    () => challenges.filter((c) => c.challengeType !== 'quiz' || !c.quizQuestions?.length),
    [challenges]
  );

  const formatDate = (value?: string | null) => {
    if (!value) return '';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
      day: '2-digit',
      month: 'short',
    });
  };

  const openQuiz = (challenge: LoyaltyChallengeItem) => {
    const questions = challenge.quizQuestions || [];
    const existing = answersByChallenge[challenge.id] || {};
    const firstUnanswered = questions.findIndex((q) => !existing[q.id]);
    setStepIndex(firstUnanswered >= 0 ? firstUnanswered : 0);
    setActiveQuizId(challenge.id);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSelectOption = (challengeId: string, questionId: string, optionId: string) => {
    setAnswersByChallenge((prev) => ({
      ...prev,
      [challengeId]: {
        ...(prev[challengeId] || {}),
        [questionId]: optionId,
      },
    }));
  };

  const handleSubmitQuiz = async (challenge: LoyaltyChallengeItem) => {
    const answers = answersByChallenge[challenge.id] || {};
    const questions = challenge.quizQuestions || [];
    if (questions.some((q) => !answers[q.id])) {
      showToast(
        isEn ? 'Please answer every question.' : 'Répondez à chaque question pour valider.',
        'error'
      );
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiFetchJson<{
        success: boolean;
        score: number;
        points_awarded: number;
        status: string;
        already_attempted?: boolean;
        balance?: number;
      }>('/api/member/loyalty/quiz', {
        method: 'POST',
        body: JSON.stringify({ challengeId: challenge.id, answers }),
      });

      if (typeof result.balance === 'number') {
        onBalanceUpdate(result.balance);
      }
      await onRefresh();
      setActiveQuizId(null);
      setStepIndex(0);

      if (result.points_awarded > 0) {
        showToast(
          isEn
            ? `Quiz passed — +${result.points_awarded} Gift Points.`
            : `Quiz réussi — +${result.points_awarded} Gift Points.`,
          'success'
        );
      } else {
        showToast(
          isEn
            ? `Score: ${result.score}%. Minimum not reached.`
            : `Score : ${result.score} %. Seuil non atteint.`,
          'info'
        );
      }
    } catch (err: any) {
      showToast(
        err?.message || (isEn ? 'Unable to submit quiz.' : 'Validation impossible.'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  // VUE LECTEUR QUIZ — UNE QUESTION À LA FOIS
  if (activeQuiz && activeQuiz.quizQuestions && activeQuiz.quizQuestions.length > 0) {
    const questions = activeQuiz.quizQuestions;
    const totalSteps = questions.length;
    const safeIndex = Math.min(stepIndex, totalSteps - 1);
    const currentQuestion = questions[safeIndex];
    const currentAnswers = answersByChallenge[activeQuiz.id] || {};
    const selectedOptionId = currentAnswers[currentQuestion.id] || '';
    const isLastStep = safeIndex === totalSteps - 1;
    const progressPercent = Math.round(((safeIndex + 1) / totalSteps) * 100);

    return (
      <div className="max-w-xl mx-auto space-y-8">
        {/* Barre supérieure minimaliste */}
        <header className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                if (!submitting) setActiveQuizId(null);
              }}
              className="inline-flex items-center gap-2 text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
              <span>{isEn ? 'Quizzes' : 'Quiz'}</span>
            </button>
            <span className="text-xs font-mono tabular-nums text-black/55 dark:text-white/55">
              {safeIndex + 1} / {totalSteps}
            </span>
          </div>

          {/* Barre de progression hairline */}
          <div className="h-[2px] w-full bg-black/10 dark:bg-white/12 overflow-hidden rounded-full">
            <motion.div
              className="h-full bg-[#111111] dark:bg-white"
              initial={false}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>

          <div className="flex items-center justify-between gap-4 pt-1">
            <p className="text-xs text-black/50 dark:text-white/50 truncate">{activeQuiz.title}</p>
            <span className="text-xs font-agrandir-semibold tabular-nums shrink-0">
              +{activeQuiz.points} GP
            </span>
          </div>
        </header>

        {/* Carte Question isolée */}
        <AnimatePresence mode="wait">
          <motion.div
            key={currentQuestion.id}
            initial={{ opacity: 0, x: 14 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -14 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="space-y-6"
          >
            <h2 className="font-agrandir-extrabold text-xl sm:text-2xl leading-snug tracking-tight text-[#111111] dark:text-white">
              {currentQuestion.question}
            </h2>

            <div className="space-y-2.5">
              {currentQuestion.options.map((option, idx) => {
                const isSelected = selectedOptionId === option.id;
                const letter = String.fromCharCode(65 + idx);
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleSelectOption(activeQuiz.id, currentQuestion.id, option.id)}
                    className={`w-full text-left rounded-[16px] border px-4 py-4 flex items-center justify-between gap-3 transition-all duration-150 active:scale-[0.99] cursor-pointer ${
                      isSelected
                        ? 'border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-black'
                        : 'border-black/12 dark:border-white/12 bg-white dark:bg-[#0D0D0D] text-[#111111] dark:text-white hover:border-black/35 dark:hover:border-white/35'
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-mono flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'border-white/30 bg-white/15 text-white dark:border-black/25 dark:bg-black/10 dark:text-black'
                            : 'border-black/12 dark:border-white/15 text-black/50 dark:text-white/50'
                        }`}
                      >
                        {letter}
                      </span>
                      <span className="text-sm font-agrandir-semibold leading-snug">
                        {option.text}
                      </span>
                    </div>
                    {isSelected && <Check className="w-4 h-4 shrink-0" strokeWidth={2.2} />}
                  </button>
                );
              })}
            </div>
          </motion.div>
        </AnimatePresence>

        {/* Actions de navigation question */}
        <div className="pt-4 flex items-center justify-between gap-3">
          <button
            type="button"
            disabled={safeIndex === 0 || submitting}
            onClick={() => setStepIndex((prev) => Math.max(0, prev - 1))}
            className="min-h-[48px] px-4 rounded-full border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold text-[#111111] dark:text-white disabled:opacity-30 transition-opacity cursor-pointer"
          >
            {isEn ? 'Previous' : 'Précédent'}
          </button>

          {!isLastStep ? (
            <button
              type="button"
              disabled={!selectedOptionId || submitting}
              onClick={() => setStepIndex((prev) => Math.min(totalSteps - 1, prev + 1))}
              className="flex-1 sm:flex-initial sm:min-w-[180px] min-h-[48px] px-6 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-30 transition-opacity cursor-pointer"
            >
              <span>{isEn ? 'Next' : 'Suivant'}</span>
              <ArrowRight className="w-3.5 h-3.5" strokeWidth={2} />
            </button>
          ) : (
            <button
              type="button"
              disabled={!selectedOptionId || submitting}
              onClick={() => void handleSubmitQuiz(activeQuiz)}
              className="flex-1 sm:flex-initial sm:min-w-[180px] min-h-[48px] px-6 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-30 transition-opacity cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{isEn ? 'Checking…' : 'Validation…'}</span>
                </>
              ) : (
                <span>{isEn ? 'Submit' : 'Valider'}</span>
              )}
            </button>
          )}
        </div>
      </div>
    );
  }

  // VUE LISTE COMPACTE DES QUIZ & DÉFIS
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
          {isEn ? 'Quizzes & Challenges' : 'Quiz & Défis'}
        </h1>
      </header>

      {loading && challenges.length === 0 ? (
        <div className="py-12 flex items-center justify-center gap-2 text-xs text-black/50 dark:text-white/50">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>{isEn ? 'Loading…' : 'Chargement…'}</span>
        </div>
      ) : (
        <div className="space-y-9">
          {/* Liste compacte des Quiz */}
          {quizzes.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                Quiz
              </h2>

              <div className="space-y-2.5">
                {quizzes.map((quiz) => {
                  const isEnded = quiz.status === 'ended';
                  const isValidated = quiz.userValidationStatus === 'validated';
                  const isAttempted = Boolean(quiz.userValidationStatus);
                  const answeredCount = Object.keys(answersByChallenge[quiz.id] || {}).length;
                  const totalQ = quiz.quizQuestions?.length || 0;
                  const isInProgress = !isAttempted && !isEnded && answeredCount > 0;

                  const statusLabel = isValidated
                    ? isEn
                      ? 'Rewarded'
                      : 'Récompensé'
                    : isAttempted
                      ? isEn
                        ? 'Completed'
                        : 'Terminé'
                      : isEnded
                        ? isEn
                          ? 'Expired'
                          : 'Expiré'
                        : isInProgress
                          ? `${answeredCount}/${totalQ}`
                          : `${totalQ} ${isEn ? 'questions' : 'questions'}`;

                  const canPlay = !isAttempted && !isEnded;

                  return (
                    <div
                      key={quiz.id}
                      onClick={() => canPlay && openQuiz(quiz)}
                      role={canPlay ? 'button' : undefined}
                      tabIndex={canPlay ? 0 : undefined}
                      onKeyDown={(e) => {
                        if (canPlay && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault();
                          openQuiz(quiz);
                        }
                      }}
                      className={`rounded-[18px] border px-4 sm:px-5 py-4 flex items-center justify-between gap-4 transition-colors ${
                        canPlay
                          ? 'border-black/12 dark:border-white/12 bg-white dark:bg-[#0D0D0D] hover:border-black/40 dark:hover:border-white/40 cursor-pointer'
                          : 'border-black/8 dark:border-white/8 bg-black/[0.02] dark:bg-white/[0.02] opacity-75'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm sm:text-base font-agrandir-semibold text-[#111111] dark:text-white truncate">
                            {quiz.title}
                          </h3>
                        </div>
                        <div className="flex items-center gap-2.5 text-[11px] text-black/50 dark:text-white/50">
                          <span>{statusLabel}</span>
                          <span>·</span>
                          <span className="tabular-nums font-agrandir-semibold text-[#111111] dark:text-white">
                            +{quiz.points} GP
                          </span>
                          {typeof quiz.userScore === 'number' && (
                            <>
                              <span>·</span>
                              <span className="tabular-nums">{quiz.userScore} %</span>
                            </>
                          )}
                          {quiz.endsAt && (
                            <>
                              <span>·</span>
                              <span>{formatDate(quiz.endsAt)}</span>
                            </>
                          )}
                        </div>
                      </div>

                      {canPlay ? (
                        <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black px-3.5 py-2 text-[11px] font-agrandir-extrabold">
                          <span>
                            {isInProgress
                              ? isEn
                                ? 'Resume'
                                : 'Reprendre'
                              : isEn
                                ? 'Start'
                                : 'Commencer'}
                          </span>
                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={2} />
                        </span>
                      ) : (
                        <span className="shrink-0 w-7 h-7 rounded-full border border-black/12 dark:border-white/15 flex items-center justify-center text-black/55 dark:text-white/55">
                          {isValidated ? (
                            <Check className="w-3.5 h-3.5" strokeWidth={2.2} />
                          ) : (
                            <span className="text-[10px]">—</span>
                          )}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Autres défis (présence concert, missions admin) */}
          {otherChallenges.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                {isEn ? 'Challenges' : 'Défis'}
              </h2>

              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                {otherChallenges.map((ch) => {
                  const isValidated = ch.userValidationStatus === 'validated';
                  return (
                    <div key={ch.id} className="py-4 flex items-start justify-between gap-4">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                          {ch.title}
                        </p>
                        {ch.conditions && (
                          <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                            {ch.conditions}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right space-y-1">
                        <p className="text-sm font-agrandir-extrabold tabular-nums">
                          +{ch.points} GP
                        </p>
                        {isValidated && (
                          <p className="text-[10px] uppercase tracking-wider text-black/50 dark:text-white/50">
                            {isEn ? 'Validated' : 'Validé'}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Règles d'attribution */}
          {rules.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-[11px] uppercase tracking-[0.18em] text-black/45 dark:text-white/45">
                {isEn ? 'Points schedule' : 'Barème'}
              </h2>
              <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
                {rules.map((rule) => (
                  <div key={rule.key} className="py-3.5 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-black/75 dark:text-white/75">
                      {rule.label}
                    </span>
                    <span className="text-xs sm:text-sm font-agrandir-semibold tabular-nums shrink-0">
                      +{rule.points.toLocaleString('fr-FR')} GP
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {quizzes.length === 0 && otherChallenges.length === 0 && (
            <div className="py-12 text-center border-t border-b border-black/10 dark:border-white/10">
              <p className="text-sm text-black/55 dark:text-white/55">
                {isEn ? 'No active quizzes or challenges.' : 'Aucun quiz ou défi actif.'}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
