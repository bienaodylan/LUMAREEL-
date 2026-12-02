import React, { useEffect, useState } from 'react';
import { useApp } from '../context/AppContext';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Gift,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  Mail,
  Eye,
  EyeOff,
  Shield,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import { User } from '../types';
import { supabase } from '../lib/supabaseClient';
import {
  apiFetchJson,
  captureReferralCodeFromUrl,
  clearStoredPendingReferralCode,
  emitStoreSync,
  getStoredPendingReferralCode,
  setAdminApiKey,
  setLocalAuthToken,
} from '../lib/apiClient';
import { lockBodyScroll } from '../utils/scrollLock';
import {
  evaluatePasswordStrength,
  evaluateUsernameStrength,
} from '../utils/credentialValidation';
import {
  auditEmailSecurity,
  auditPasswordSecurity,
  runRegistrationSecurityAudit,
} from '../utils/authSecurityAudit';
import { isSuperAdminEmail } from '../utils/adminAccess';

function buildEffectiveUser(params: {
  id?: string;
  email: string;
  name: string;
  role?: User['role'];
  createdAt?: string;
  emailVerified?: boolean;
  username?: string;
}): User {
  const cleanEmail = params.email.trim().toLowerCase();
  const isSuperAdmin = isSuperAdminEmail(cleanEmail);
  return {
    id: params.id || '',
    email: cleanEmail,
    name: params.username || params.name.trim() || cleanEmail.split('@')[0] || 'Membre LUMAREEL',
    username: params.username || params.name.trim() || cleanEmail.split('@')[0] || 'membre',
    role: isSuperAdmin ? 'super_admin' : params.role || 'customer',
    emailVerified: Boolean(params.emailVerified),
    createdAt: params.createdAt || new Date().toISOString(),
  };
}

/**
 * Page pleine écran d'inscription & connexion LUMAREEL.
 * Inscription directe : Nom d'utilisateur + Adresse e-mail + Mot de passe.
 * Détection automatique du compte administrateur et écran de confirmation suivi d'une redirection vers l'accueil.
 */
export const AuthModal: React.FC = () => {
  const {
    isAuthModalOpen,
    setIsAuthModalOpen,
    setCurrentUser,
    setCurrentPage,
    openAdminSection,
    showToast,
    checkoutEvent,
    setCheckoutEvent,
    platformSettings,
    language,
    t,
  } = useApp();

  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [resetStep, setResetStep] = useState<'request' | 'verify'>('request');
  const [resetEmail, setResetEmail] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [registrationSuccess, setRegistrationSuccess] = useState<User | null>(null);
  const [usernameAvailability, setUsernameAvailability] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid'>('idle');
  const [emailStatus, setEmailStatus] = useState<'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'typo'>('idle');
  const [emailFeedback, setEmailFeedback] = useState<string>('');
  const [emailSuggestion, setEmailSuggestion] = useState<string | null>(null);
  const [referralCodeInput, setReferralCodeInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!isAuthModalOpen) return;
    setFormError(null);
    const captured = captureReferralCodeFromUrl() || getStoredPendingReferralCode();
    if (captured) {
      setReferralCodeInput(captured);
      setMode('register');
    }
    return lockBodyScroll();
  }, [isAuthModalOpen]);

  // Redirection automatique vers le tableau de bord 1.8s après la confirmation de création de compte
  useEffect(() => {
    if (!registrationSuccess || !isAuthModalOpen) return;
    const isAdmin = registrationSuccess.role === 'super_admin';
    const timer = window.setTimeout(() => {
      setRegistrationSuccess(null);
      setIsAuthModalOpen(false);
      if (checkoutEvent) {
        setCurrentPage('home');
        setCheckoutEvent(checkoutEvent);
      } else if (isAdmin) {
        openAdminSection('overview');
      } else {
        setCurrentPage('client_space');
      }
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [registrationSuccess, isAuthModalOpen, setIsAuthModalOpen, setCurrentPage, openAdminSection, checkoutEvent, setCheckoutEvent]);

  const isValidUsername = (value: string) => evaluateUsernameStrength(value).valid;
  const usernameStrength = evaluateUsernameStrength(name);
  const passwordStrength = evaluatePasswordStrength(mode === 'forgot' ? resetNewPassword : password);
  const isEn = language === 'en';
  const registrationAudit = runRegistrationSecurityAudit({
    username: name,
    email,
    password,
    language: isEn ? 'en' : 'fr',
  });
  const extraPasswordAuditWarnings =
    mode === 'register' && password.length > 0
      ? registrationAudit.password.checks
          .filter(
            (c) =>
              !c.passed &&
              (c.id === 'not_common' ||
                c.id === 'no_sequence_or_repeat' ||
                c.id === 'no_personal_info' ||
                c.id === 'max_length_and_chars')
          )
          .map((c) => c.detail || c.label)
      : [];

  useEffect(() => {
    if (!isAuthModalOpen || mode !== 'register') {
      setUsernameAvailability('idle');
      return;
    }
    const candidate = name.trim().toLowerCase();
    if (!candidate) {
      setUsernameAvailability('idle');
      return;
    }
    if (!isValidUsername(candidate)) {
      setUsernameAvailability('invalid');
      return;
    }
    setUsernameAvailability('checking');
    const timeout = window.setTimeout(async () => {
      try {
        const res = await apiFetchJson<{ success: boolean; available: boolean }>('/api/auth/username-available', {
          method: 'POST',
          body: JSON.stringify({ username: candidate }),
        });
        setUsernameAvailability(res.available ? 'available' : 'taken');
      } catch {
        setUsernameAvailability('idle');
      }
    }, 350);
    return () => window.clearTimeout(timeout);
  }, [name, mode, isAuthModalOpen]);

  // Vérification temps réel de l'adresse e-mail (audit de sécurité strict + anti-jetables/placeholder puis MX DNS & unicité serveur)
  useEffect(() => {
    if (!isAuthModalOpen || mode !== 'register') {
      setEmailStatus('idle');
      setEmailFeedback('');
      setEmailSuggestion(null);
      return;
    }
    const candidate = email.trim().toLowerCase();
    if (!candidate) {
      setEmailStatus('idle');
      setEmailFeedback('');
      setEmailSuggestion(null);
      return;
    }

    // 1. Audit de sécurité immédiat : regex stricte, blocage jetables/fictifs/placeholder et fautes de domaine
    const emailAudit = auditEmailSecurity(candidate, isEn ? 'en' : 'fr');
    if (!emailAudit.passed) {
      setEmailStatus(emailAudit.validation.reason === 'typo' ? 'typo' : 'invalid');
      setEmailFeedback(
        emailAudit.blockingIssues[0] ||
          emailAudit.validation.error ||
          (isEn ? 'Please enter a real personal or professional email address.' : 'Veuillez saisir une adresse e-mail réelle ou professionnelle.')
      );
      setEmailSuggestion(emailAudit.suggestion || null);
      return;
    }

    // 2. Vérification serveur : enregistrements DNS MX réels et unicité absolue
    let cancelled = false;
    setEmailStatus('checking');
    setEmailFeedback('');
    setEmailSuggestion(null);

    const timeout = window.setTimeout(async () => {
      try {
        const res = await apiFetchJson<{
          success: boolean;
          valid: boolean;
          available: boolean;
          reason?: string;
          error?: string;
          suggestion?: string;
        }>('/api/auth/email-available', {
          method: 'POST',
          body: JSON.stringify({ email: candidate }),
        });
        if (cancelled) return;
        if (!res.valid) {
          setEmailStatus(res.reason === 'typo' ? 'typo' : 'invalid');
          setEmailFeedback(res.error || (isEn ? 'Invalid or unreachable email address.' : 'Adresse e-mail invalide ou inexistante.'));
          setEmailSuggestion(res.suggestion || null);
        } else if (!res.available) {
          setEmailStatus('taken');
          setEmailFeedback(
            res.error ||
              (isEn
                ? 'This email address is already used. Each email can only be used once.'
                : 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.')
          );
          setEmailSuggestion(null);
        } else {
          setEmailStatus('available');
          setEmailFeedback(isEn ? 'Real email verified and available' : 'Adresse e-mail réelle vérifiée et disponible');
          setEmailSuggestion(null);
        }
      } catch {
        if (!cancelled) {
          setEmailStatus('idle');
          setEmailFeedback('');
          setEmailSuggestion(null);
        }
      }
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [email, mode, isAuthModalOpen, isEn]);

  if (!isAuthModalOpen) return null;

  const logoSrc = platformSettings?.logoUrl || '/assets/logo-lumareel.png';

  const completeUserLogin = (authenticatedUser: User, redirectHome = false) => {
    setCurrentUser(authenticatedUser);
    setRegistrationSuccess(null);
    setFormError(null);
    setIsAuthModalOpen(false);
    if (redirectHome) setCurrentPage('home');
    const welcomeMsg =
      authenticatedUser.role === 'super_admin'
        ? isEn
          ? `Welcome ${authenticatedUser.name} — Administrator access active.`
          : `Bienvenue ${authenticatedUser.name} — Accès Administrateur activé.`
        : t('auth.welcome').replace('{name}', authenticatedUser.name);
    showToast(welcomeMsg, 'success');
    if (checkoutEvent) setCheckoutEvent(checkoutEvent);
  };

  if (registrationSuccess) {
    const isAdmin = registrationSuccess.role === 'super_admin';
    const goToDashboard = () => {
      setRegistrationSuccess(null);
      setIsAuthModalOpen(false);
      if (isAdmin) {
        openAdminSection('overview');
      } else {
        setCurrentPage('client_space');
      }
    };
    const goToHome = () => {
      setRegistrationSuccess(null);
      setIsAuthModalOpen(false);
      setCurrentPage('home');
      if (checkoutEvent) setCheckoutEvent(checkoutEvent);
    };

    return (
      <div className="fixed inset-0 z-[110] h-[100dvh] w-full overflow-hidden bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-white flex items-center justify-center px-6 font-agrandir-regular">
        <div className="w-full max-w-md text-center flex flex-col items-center gap-6">
          {/* Bannière de notification de succès */}
          <div
            role="status"
            aria-live="polite"
            className="w-full rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3.5 text-left flex items-start gap-3 shadow-sm"
          >
            <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="text-xs font-agrandir-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                {isEn ? 'Registration successful' : 'Inscription réussie'}
              </p>
              <p className="text-xs leading-relaxed text-emerald-800/85 dark:text-emerald-200/85">
                {isAdmin
                  ? isEn
                    ? 'Administrator account verified. Automatically redirecting to the Administration Dashboard…'
                    : 'Compte administrateur vérifié. Redirection automatique vers le tableau de bord Administration…'
                  : isEn
                    ? 'Your LUMAREEL account is now active. Automatically redirecting to your dashboard…'
                    : 'Votre compte LUMAREEL est activé. Redirection automatique vers votre tableau de bord…'}
              </p>
            </div>
          </div>

          <div className="w-16 h-16 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
            <ShieldCheck className="w-8 h-8" strokeWidth={1.6} />
          </div>

          <div className="space-y-3">
            <p className="text-[10px] uppercase tracking-[0.24em] text-black/45 dark:text-white/45">
              LUMAREEL · CLUB
            </p>
            <h1 className="text-3xl sm:text-4xl font-agrandir-extrabold uppercase tracking-tight">
              {isEn ? 'Account created' : 'Compte créé'}
            </h1>
            <div className="inline-flex flex-col items-center gap-1 pt-1">
              <p className="text-xs font-agrandir-bold text-[#111111] dark:text-white">
                @{registrationSuccess.username || registrationSuccess.name}
              </p>
              <p className="text-xs text-black/50 dark:text-white/50">{registrationSuccess.email}</p>
              {isAdmin && (
                <span className="mt-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold uppercase tracking-wider">
                  <Shield className="w-3 h-3" />
                  {isEn ? 'Administrator detected' : 'Administrateur détecté'}
                </span>
              )}
            </div>
            <div className="inline-flex items-center justify-center gap-2 text-[11px] text-black/55 dark:text-white/55 pt-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
              <span>
                {isAdmin
                  ? isEn
                    ? 'Opening Administration Dashboard…'
                    : 'Ouverture du tableau de bord Administration…'
                  : isEn
                    ? 'Opening your member dashboard…'
                    : 'Ouverture de votre tableau de bord…'}
              </span>
            </div>
          </div>

          <div className="w-full flex flex-col gap-2.5">
            <button
              type="button"
              onClick={goToDashboard}
              className="w-full min-h-[52px] rounded-full bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {isAdmin ? <Shield className="w-4 h-4" /> : <LayoutDashboard className="w-4 h-4" />}
              <span>
                {isAdmin
                  ? isEn
                    ? 'Open Administration Dashboard'
                    : 'Accéder au tableau de bord Admin'
                  : isEn
                    ? 'Go to Dashboard'
                    : 'Accéder au tableau de bord'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={goToHome}
              className="w-full min-h-[48px] rounded-full bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/15 border border-black/10 dark:border-white/15 text-[#111111] dark:text-white font-agrandir-bold uppercase tracking-wider text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>{isEn ? 'Go to Storefront Home' : 'Accéder à l’accueil'}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const identifier = name.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    const cleanReferral = referralCodeInput.trim().toUpperCase();

    if (mode === 'register') {
      // Porte d'audit de sécurité complète (format e-mail, anti-jetables/placeholder, robustesse mot de passe, identifiant)
      const securityAudit = runRegistrationSecurityAudit({
        username: identifier,
        email: cleanEmail,
        password,
        language: isEn ? 'en' : 'fr',
      });

      if (!securityAudit.allowed) {
        const primaryError =
          securityAudit.blockingErrors[0] ||
          (isEn
            ? 'Registration blocked by security audit: please check your email and password.'
            : 'Inscription bloquée par l’audit de sécurité : veuillez corriger votre e-mail ou votre mot de passe.');

        if (!securityAudit.email.passed) {
          setEmailStatus(securityAudit.email.validation.reason === 'typo' ? 'typo' : 'invalid');
          setEmailFeedback(securityAudit.email.blockingIssues[0] || primaryError);
          setEmailSuggestion(securityAudit.email.suggestion || null);
        }

        setFormError(primaryError);
        showToast(primaryError, 'error');
        return;
      }
    } else if (!identifier || !password) {
      const msg = isEn
        ? 'Enter your email or username and password.'
        : 'Saisis ton e-mail ou nom d’utilisateur et ton mot de passe.';
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    setIsLoading(true);
    try {
      if (mode === 'register') {
        if (usernameAvailability === 'taken') {
          throw new Error(isEn ? 'This username is already taken.' : 'Ce nom d’utilisateur est déjà utilisé.');
        }
        if (emailStatus === 'taken') {
          throw new Error(
            emailFeedback ||
              (isEn
                ? 'This email address is already used.'
                : 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.')
          );
        }
        if (emailStatus === 'invalid' || emailStatus === 'typo') {
          throw new Error(
            emailFeedback ||
              (isEn
                ? 'Please enter a real, valid email address.'
                : 'Veuillez saisir une véritable adresse e-mail valide.')
          );
        }
        const result = await apiFetchJson<{
          success: boolean;
          user: User & { username?: string };
          localToken?: string;
          adminApiKey?: string;
          session?: { access_token: string; refresh_token: string };
        }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            username: identifier,
            email: cleanEmail,
            password,
            referralCode: cleanReferral.length >= 5 ? cleanReferral : undefined,
          }),
        });

        if (result.localToken) {
          setLocalAuthToken(result.localToken);
        }
        if (result.adminApiKey) {
          setAdminApiKey(result.adminApiKey);
        }
        if (result.session?.access_token && result.session?.refresh_token) {
          // Non-blocking sync so Supabase client never stalls the confirmation screen
          void supabase.auth
            .setSession({
              access_token: result.session.access_token,
              refresh_token: result.session.refresh_token,
            })
            .catch(() => {});
        }

        const authenticatedUser = buildEffectiveUser({
          id: result.user.id,
          email: result.user.email || cleanEmail,
          name: result.user.name || result.user.username || identifier,
          username: result.user.username || identifier,
          role: result.user.role,
          createdAt: result.user.createdAt,
          emailVerified: true,
        });

        clearStoredPendingReferralCode();
        setPassword('');
        setCurrentUser(authenticatedUser);
        setRegistrationSuccess(authenticatedUser);
        emitStoreSync('user_registered');
        showToast(
          authenticatedUser.role === 'super_admin'
            ? isEn
              ? `Account created — Administrator access active.`
              : `Compte créé — Accès Administrateur activé.`
            : isEn
              ? `Account created! Welcome ${authenticatedUser.name}.`
              : `Compte créé ! Bienvenue ${authenticatedUser.name}.`,
          'success'
        );
        return;
      }

      const result = await apiFetchJson<{
        success: boolean;
        user: User & { username?: string };
        localToken?: string;
        adminApiKey?: string;
        session?: { access_token: string; refresh_token: string };
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password }),
      });

      if (result.localToken) {
        setLocalAuthToken(result.localToken);
      }
      if (result.adminApiKey) {
        setAdminApiKey(result.adminApiKey);
      }
      if (result.session?.access_token && result.session?.refresh_token) {
        void supabase.auth
          .setSession({
            access_token: result.session.access_token,
            refresh_token: result.session.refresh_token,
          })
          .catch(() => {});
      }

      const authenticatedUser = buildEffectiveUser({
        id: result.user.id,
        email: result.user.email,
        name: result.user.name,
        username: result.user.username,
        role: result.user.role,
        createdAt: result.user.createdAt,
        emailVerified: true,
      });

      clearStoredPendingReferralCode();
      setPassword('');
      completeUserLogin(authenticatedUser, true);
    } catch (err: any) {
      const msg = err?.message || t('auth.loginFailed');
      setFormError(msg);
      showToast(msg, 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleRequestResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setResetNotice(null);
    const targetEmail = resetEmail.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      setFormError(isEn ? 'Please enter a valid email address.' : 'Veuillez saisir une adresse e-mail valide.');
      return;
    }
    setIsLoading(true);
    try {
      const res = await apiFetchJson<{ success: boolean; message?: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail }),
      });
      setResetNotice(
        res.message ||
          (isEn
            ? 'If an account matches this email, a 6-digit reset code has been sent.'
            : 'Si un compte correspond à cette adresse, un code à 6 chiffres a été envoyé.')
      );
      setResetStep('verify');
    } catch (err: any) {
      setFormError(err?.message || (isEn ? 'Unable to send reset code.' : 'Impossible d’envoyer le code.'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const targetEmail = resetEmail.trim().toLowerCase();
    const cleanCode = resetCode.trim();
    if (!cleanCode || cleanCode.length < 6) {
      setFormError(isEn ? 'Please enter the 6-digit code received by email.' : 'Veuillez saisir le code à 6 chiffres reçu par e-mail.');
      return;
    }
    const pwAudit = auditPasswordSecurity(resetNewPassword, {
      email: targetEmail,
      language: isEn ? 'en' : 'fr',
    });
    if (!pwAudit.passed) {
      setFormError(
        pwAudit.blockingIssues[0] ||
          (isEn
            ? 'Password must contain at least 8 characters, with uppercase, lowercase, a number and a special character.'
            : 'Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial.')
      );
      return;
    }
    setIsLoading(true);
    try {
      const res = await apiFetchJson<{ success: boolean; message?: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: targetEmail,
          code: cleanCode,
          newPassword: resetNewPassword,
        }),
      });
      showToast(
        res.message ||
          (isEn ? 'Password updated. You can sign in now.' : 'Mot de passe mis à jour. Vous pouvez vous connecter.'),
        'success'
      );
      setName(targetEmail);
      setPassword('');
      setResetCode('');
      setResetNewPassword('');
      setResetNotice(null);
      setResetStep('request');
      setMode('login');
    } catch (err: any) {
      setFormError(err?.message || (isEn ? 'Reset failed.' : 'Échec de la réinitialisation.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] h-[100dvh] w-full bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-white flex flex-col overflow-hidden font-agrandir-regular transition-colors duration-200">
      <header
        className="shrink-0 z-20 bg-[#FBFBFD]/95 dark:bg-black/95 backdrop-blur-xl border-b border-black/[0.08] dark:border-white/[0.08]"
        style={{ paddingTop: 'max(0.85rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="w-full max-w-lg mx-auto px-5 pb-3.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setIsAuthModalOpen(false)}
            className="inline-flex items-center gap-2 min-h-[38px] px-3.5 -ml-1 rounded-full bg-black/[0.05] hover:bg-black/[0.1] dark:bg-[#121212] dark:hover:bg-[#1B1B1B] border border-black/10 dark:border-white/[0.12] text-xs font-agrandir-semibold text-[#111111] dark:text-white transition-colors cursor-pointer lum-press"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" strokeWidth={1.7} />
            <span>{isEn ? 'Back' : 'Retour'}</span>
          </button>

          <img
            src={logoSrc}
            alt="LUMAREEL"
            className="h-5 sm:h-6 w-auto object-contain invert dark:invert-0"
          />

          <div className="w-[74px]" aria-hidden="true" />
        </div>
      </header>

      <main
        className="flex-1 min-h-0 w-full overflow-y-auto overscroll-contain touch-pan-y"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <div
          className="w-full max-w-md min-h-full mx-auto px-5 sm:px-6 py-8 sm:py-12 flex flex-col"
          style={{ paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom, 0px))' }}
        >
          <div className="my-auto space-y-6">
            <div className="space-y-4">
              <div>
                <p className="text-[10px] font-agrandir-extrabold uppercase tracking-[0.24em] text-black/45 dark:text-white/50 mb-1.5">
                  {t('auth.kicker')}
                </p>
                <h1 className="font-agrandir-extrabold text-3xl sm:text-4xl text-[#111111] dark:text-white uppercase tracking-tight leading-none">
                  {mode === 'login'
                    ? t('auth.loginTitle')
                    : mode === 'register'
                      ? t('auth.registerTitle')
                      : isEn
                        ? 'Reset password'
                        : 'Mot de passe oublié'}
                </h1>
                <p className="text-xs sm:text-sm text-black/55 dark:text-[#9A9A9A] mt-2 leading-relaxed">
                  {mode === 'login'
                    ? t('auth.loginSub')
                    : mode === 'register'
                      ? t('auth.registerSub')
                      : isEn
                        ? 'Receive a 6-digit verification code by email to define a new password.'
                        : 'Recevez un code de vérification à 6 chiffres par e-mail pour définir un nouveau mot de passe.'}
                </p>
              </div>

              {mode !== 'forgot' && (
                <div className="grid grid-cols-2 p-1 rounded-full bg-black/[0.05] dark:bg-[#121212] border border-black/[0.08] dark:border-white/[0.12]">
                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setMode('login');
                    }}
                    className={`min-h-[40px] rounded-full text-xs transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                        : 'text-black/55 hover:text-black dark:text-[#9A9A9A] dark:hover:text-white font-agrandir-semibold'
                    }`}
                  >
                    {isEn ? 'Sign in' : 'Connexion'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFormError(null);
                      setMode('register');
                    }}
                    className={`min-h-[40px] rounded-full text-xs transition-colors cursor-pointer ${
                      mode === 'register'
                        ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                        : 'text-black/55 hover:text-black dark:text-[#9A9A9A] dark:hover:text-white font-agrandir-semibold'
                    }`}
                  >
                    {isEn ? 'Sign up' : 'Inscription'}
                  </button>
                </div>
              )}
            </div>

            {mode === 'forgot' ? (
              <form
                onSubmit={resetStep === 'request' ? handleRequestResetCode : handleConfirmResetPassword}
                noValidate
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Account email address' : 'Adresse e-mail du compte'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={resetEmail}
                      onChange={(e) => {
                        setFormError(null);
                        setResetEmail(e.target.value.trimStart());
                      }}
                      placeholder="nom@domaine.com"
                      className="w-full min-h-[48px] bg-white dark:bg-[#121212] border border-black/15 dark:border-white/[0.14] rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none focus:border-black dark:focus:border-white text-sm placeholder:text-black/35 dark:placeholder:text-[#555]"
                    />
                  </div>
                </div>

                {resetNotice && (
                  <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-snug">{resetNotice}</span>
                  </div>
                )}

                {resetStep === 'verify' && (
                  <>
                    <div className="space-y-1.5">
                      <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                        {isEn ? '6-digit verification code' : 'Code de vérification (6 chiffres)'}
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          value={resetCode}
                          onChange={(e) => {
                            setFormError(null);
                            setResetCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                          }}
                          placeholder="000000"
                          className="w-full min-h-[48px] bg-white dark:bg-[#121212] border border-black/15 dark:border-white/[0.14] rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none focus:border-black dark:focus:border-white text-sm font-mono tracking-[0.3em]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                        {isEn ? 'New password' : 'Nouveau mot de passe'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={resetNewPassword}
                          onChange={(e) => {
                            setFormError(null);
                            setResetNewPassword(e.target.value);
                          }}
                          placeholder="••••••••••••"
                          className="w-full min-h-[48px] bg-white dark:bg-[#121212] border border-black/15 dark:border-white/[0.14] rounded-2xl pl-11 pr-12 text-[#111111] dark:text-white focus:outline-none focus:border-black dark:focus:border-white text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((value) => !value)}
                          className="absolute right-4 top-1/2 -translate-y-1/2 text-black/45 dark:text-white/45 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      <div className="grid grid-cols-4 gap-1 pt-1">
                        {[1, 2, 3, 4].map((step) => {
                          const active = passwordStrength.score >= step;
                          const color =
                            passwordStrength.level === 'weak'
                              ? 'bg-rose-500'
                              : passwordStrength.level === 'fair'
                                ? 'bg-amber-400'
                                : passwordStrength.level === 'good'
                                  ? 'bg-sky-500'
                                  : 'bg-emerald-500';
                          return (
                            <div
                              key={step}
                              className={`h-1.5 rounded-full transition-colors duration-200 ${
                                active ? color : 'bg-black/10 dark:bg-white/10'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {formError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="leading-snug">{formError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[52px] bg-[#111111] hover:bg-black/85 text-white dark:bg-white dark:hover:bg-neutral-200 dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-50"
                >
                  {isLoading ? (
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{isEn ? 'Processing…' : 'Traitement…'}</span>
                    </span>
                  ) : (
                    <>
                      <span>
                        {resetStep === 'request'
                          ? isEn
                            ? 'Send reset code'
                            : 'Envoyer le code'
                          : isEn
                            ? 'Update password'
                            : 'Mettre à jour le mot de passe'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setResetNotice(null);
                    setResetStep('request');
                    setMode('login');
                  }}
                  className="w-full text-center text-xs text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white font-agrandir-semibold py-2 cursor-pointer"
                >
                  {isEn ? '← Back to sign in' : '← Retour à la connexion'}
                </button>
              </form>
            ) : (
            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                  {mode === 'login'
                    ? isEn
                      ? 'Email or username'
                      : 'E-mail ou nom d’utilisateur'
                    : isEn
                      ? 'Username'
                      : 'Nom d’utilisateur'}
                </label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={name}
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    onChange={(e) => {
                      setFormError(null);
                      setName(
                        mode === 'register'
                          ? e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20)
                          : e.target.value.trimStart().toLowerCase()
                      );
                    }}
                    placeholder={
                      mode === 'login'
                        ? isEn
                          ? 'Email or username'
                          : 'E-mail ou nom d’utilisateur'
                        : 'ex. dylan_roy'
                    }
                    className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                      mode === 'register' && name.length > 0
                        ? usernameAvailability === 'taken' || !usernameStrength.valid
                          ? 'border-rose-500/70 focus:border-rose-500'
                          : usernameAvailability === 'available'
                            ? 'border-emerald-500/60 focus:border-emerald-500'
                            : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                        : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                    }`}
                  />
                </div>
                {mode === 'register' && name.length > 0 && (
                  <div className="space-y-1.5 pt-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 grid grid-cols-3 gap-1">
                        {[1, 2, 3].map((step) => {
                          const active =
                            usernameAvailability === 'taken'
                              ? step === 1
                              : usernameStrength.score >= step;
                          const color =
                            usernameAvailability === 'taken' || usernameStrength.level === 'invalid'
                              ? 'bg-rose-500'
                              : usernameStrength.level === 'fair'
                                ? 'bg-amber-400'
                                : 'bg-emerald-500';
                          return (
                            <div
                              key={step}
                              className={`h-1 rounded-full transition-colors duration-200 ${
                                active ? color : 'bg-black/10 dark:bg-white/10'
                              }`}
                            />
                          );
                        })}
                      </div>
                      <span
                        className={`text-[10px] font-agrandir-bold uppercase tracking-wider shrink-0 ${
                          usernameAvailability === 'taken' || usernameStrength.level === 'invalid'
                            ? 'text-rose-500'
                            : usernameStrength.level === 'fair'
                              ? 'text-amber-500'
                              : 'text-emerald-500'
                        }`}
                      >
                        {usernameAvailability === 'taken'
                          ? isEn
                            ? 'Taken'
                            : 'Déjà pris'
                          : usernameStrength.level === 'invalid'
                            ? isEn
                              ? 'Invalid'
                              : 'Invalide'
                            : usernameStrength.level === 'fair'
                              ? isEn
                                ? 'Valid'
                                : 'Correct'
                              : isEn
                                ? 'Strong'
                                : 'Solide'}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameStrength.checks.length
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-black/45 dark:text-white/40'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        {isEn ? '3–20 chars' : '3–20 car.'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameStrength.checks.format && usernameStrength.checks.notReserved
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-black/45 dark:text-white/40'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        {isEn ? 'a–z, 0–9, _' : 'a–z, 0–9, _'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameAvailability === 'available'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : usernameAvailability === 'taken'
                              ? 'text-rose-500'
                              : 'text-black/45 dark:text-white/40'
                        }`}
                      >
                        <Check className="w-3 h-3 shrink-0" />
                        {usernameAvailability === 'checking'
                          ? isEn
                            ? 'Checking…'
                            : 'Vérification…'
                          : usernameAvailability === 'available'
                            ? isEn
                              ? 'Available'
                              : 'Disponible'
                            : usernameAvailability === 'taken'
                              ? isEn
                                ? 'Already taken'
                                : 'Déjà utilisé'
                              : isEn
                                ? 'Unique'
                                : 'Unique'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Real email address' : 'Adresse e-mail réelle'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={(e) => {
                        setFormError(null);
                        setEmail(e.target.value.replace(/\s+/g, ''));
                      }}
                      placeholder={isEn ? 'yourname@gmail.com' : 'votrenom@gmail.com'}
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        emailStatus === 'taken' || emailStatus === 'invalid' || emailStatus === 'typo'
                          ? 'border-rose-500/70 focus:border-rose-500'
                          : emailStatus === 'available'
                            ? 'border-emerald-500/60 focus:border-emerald-500'
                            : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                  </div>
                  {emailStatus !== 'idle' && (
                    <div className="space-y-1">
                      <p
                        className={`text-[10px] leading-snug ${
                          emailStatus === 'available'
                            ? 'text-emerald-500'
                            : emailStatus === 'taken' || emailStatus === 'invalid' || emailStatus === 'typo'
                              ? 'text-rose-500'
                              : 'text-black/40 dark:text-white/40'
                        }`}
                      >
                        {emailStatus === 'checking'
                          ? isEn
                            ? 'Verifying real email address…'
                            : 'Vérification de l’adresse e-mail réelle…'
                          : emailFeedback}
                      </p>
                      {emailSuggestion && (
                        <button
                          type="button"
                          onClick={() => {
                            setEmail(emailSuggestion);
                            setFormError(null);
                          }}
                          className="text-[11px] font-agrandir-bold underline text-[#111111] dark:text-white hover:opacity-75 cursor-pointer"
                        >
                          {isEn ? `Use ${emailSuggestion}` : `Corriger vers ${emailSuggestion}`}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {t('auth.password')}
                  </label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setFormError(null);
                        setResetNotice(null);
                        setResetStep('request');
                        if (name.includes('@')) setResetEmail(name.trim().toLowerCase());
                        setMode('forgot');
                      }}
                      className="text-[11px] text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white underline font-agrandir-semibold cursor-pointer transition-colors"
                    >
                      {isEn ? 'Forgot password?' : 'Mot de passe oublié ?'}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Lock className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={mode === 'register' ? 8 : 1}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => {
                      setFormError(null);
                      setPassword(e.target.value);
                    }}
                    placeholder="••••••••••••"
                    className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-12 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                      mode === 'register' && password.length > 0
                        ? registrationAudit.password.passed
                          ? 'border-emerald-500/60 focus:border-emerald-500'
                          : extraPasswordAuditWarnings.length > 0
                            ? 'border-rose-500/70 focus:border-rose-500'
                            : 'border-amber-500/60 focus:border-amber-500'
                        : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    className="absolute right-4 top-1/2 -translate-y-1/2 text-black/45 dark:text-white/45 cursor-pointer"
                    aria-label={
                      showPassword
                        ? isEn
                          ? 'Hide password'
                          : 'Masquer le mot de passe'
                        : isEn
                          ? 'Show password'
                          : 'Afficher le mot de passe'
                    }
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {mode === 'register' && (
                  <div className="space-y-2 pt-1">
                    {/* Barre visuelle de force du mot de passe */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex-1 grid grid-cols-4 gap-1">
                        {[1, 2, 3, 4].map((step) => {
                          const active = passwordStrength.score >= step;
                          const color =
                            passwordStrength.level === 'weak'
                              ? 'bg-rose-500'
                              : passwordStrength.level === 'fair'
                                ? 'bg-amber-400'
                                : passwordStrength.level === 'good'
                                  ? 'bg-sky-500'
                                  : 'bg-emerald-500';
                          return (
                            <div
                              key={step}
                              className={`h-1.5 rounded-full transition-colors duration-200 ${
                                active ? color : 'bg-black/10 dark:bg-white/10'
                              }`}
                            />
                          );
                        })}
                      </div>
                      <span
                        className={`text-[10px] font-agrandir-bold uppercase tracking-wider shrink-0 ${
                          passwordStrength.level === 'empty'
                            ? 'text-black/40 dark:text-white/40'
                            : passwordStrength.level === 'weak'
                              ? 'text-rose-500'
                              : passwordStrength.level === 'fair'
                                ? 'text-amber-500'
                                : passwordStrength.level === 'good'
                                  ? 'text-sky-500'
                                  : 'text-emerald-500'
                        }`}
                      >
                        {passwordStrength.level === 'empty'
                          ? isEn
                            ? 'Security'
                            : 'Sécurité'
                          : passwordStrength.level === 'weak'
                            ? isEn
                              ? 'Weak'
                              : 'Faible'
                            : passwordStrength.level === 'fair'
                              ? isEn
                                ? 'Fair'
                                : 'Moyen'
                              : passwordStrength.level === 'good'
                                ? isEn
                                  ? 'Strong'
                                  : 'Fort'
                                : isEn
                                  ? 'Very strong'
                                  : 'Très fort'}
                      </span>
                    </div>

                    {/* Liste des critères en temps réel */}
                    <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
                      {[
                        {
                          ok: passwordStrength.checks.minLength,
                          label: isEn ? '8+ characters' : '8+ caractères',
                        },
                        {
                          ok: passwordStrength.checks.hasUpper,
                          label: isEn ? '1 uppercase (A–Z)' : '1 majuscule (A–Z)',
                        },
                        {
                          ok: passwordStrength.checks.hasLower,
                          label: isEn ? '1 lowercase (a–z)' : '1 minuscule (a–z)',
                        },
                        {
                          ok: passwordStrength.checks.hasNumber,
                          label: isEn ? '1 number (0–9)' : '1 chiffre (0–9)',
                        },
                        {
                          ok: passwordStrength.checks.hasSpecial,
                          label: isEn ? '1 special (!@#$…)' : '1 caractère spécial (!@#$…)',
                        },
                      ].map((rule) => (
                        <span
                          key={rule.label}
                          className={`inline-flex items-center gap-1.5 transition-colors ${
                            rule.ok
                              ? 'text-emerald-600 dark:text-emerald-400 font-agrandir-semibold'
                              : 'text-black/45 dark:text-white/40'
                          }`}
                        >
                          <Check className={`w-3 h-3 shrink-0 ${rule.ok ? 'opacity-100' : 'opacity-35'}`} />
                          <span>{rule.label}</span>
                        </span>
                      ))}
                    </div>

                    {extraPasswordAuditWarnings.length > 0 && (
                      <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 space-y-1">
                        {extraPasswordAuditWarnings.map((issue) => (
                          <p key={issue} className="text-[10px] leading-snug text-rose-600 dark:text-rose-400 flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{issue}</span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {mode === 'register' && (
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Referral code (optional)' : 'Code parrainage (facultatif)'}
                  </label>
                  <div className="relative">
                    <Gift className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={referralCodeInput}
                      onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                      placeholder="LMR-XXXXXXXX"
                      className="w-full min-h-[48px] bg-white dark:bg-[#121212] border border-black/15 dark:border-white/[0.14] rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none focus:border-black dark:focus:border-white text-sm font-mono uppercase placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors"
                    />
                  </div>
                </div>
              )}

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-600 dark:text-rose-400"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-snug">{formError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={
                  isLoading ||
                  (mode === 'register' &&
                    (emailStatus === 'invalid' ||
                      emailStatus === 'typo' ||
                      emailStatus === 'taken' ||
                      usernameAvailability === 'taken'))
                }
                className="w-full min-h-[52px] bg-[#111111] hover:bg-black/85 text-white dark:bg-white dark:hover:bg-neutral-200 dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 mt-2 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed lum-press"
              >
                {isLoading ? (
                  <span className="inline-flex items-center justify-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>
                      {mode === 'register'
                        ? isEn
                          ? 'Creating account…'
                          : 'Création du compte…'
                        : t('auth.verifying')}
                    </span>
                  </span>
                ) : (
                  <>
                    <span>{mode === 'login' ? t('auth.loginBtn') : t('auth.registerBtn')}</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
            )}

            {mode !== 'forgot' && (
              <div className="pt-4 border-t border-black/10 dark:border-white/[0.10] flex items-center justify-between text-xs text-black/55 dark:text-[#9A9A9A]">
                <span>{mode === 'login' ? t('auth.noAccount') : t('auth.alreadyAccount')}</span>
                <button
                  type="button"
                  onClick={() => {
                    setFormError(null);
                    setMode(mode === 'login' ? 'register' : 'login');
                  }}
                  className="text-[#111111] dark:text-white hover:opacity-75 underline uppercase tracking-wider font-agrandir-extrabold text-[11px] cursor-pointer transition-opacity"
                >
                  {mode === 'login' ? t('auth.switchRegister') : t('auth.switchLogin')}
                </button>
              </div>
            )}

            <div className="text-center text-[11px] text-black/45 dark:text-[#666] flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{t('auth.secureBadge')}</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
