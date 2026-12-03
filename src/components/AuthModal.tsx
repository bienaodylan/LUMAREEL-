import React, { useEffect, useRef, useState } from 'react';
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
  // États strictement isolés entre Connexion et Inscription pour empêcher toute contamination par la saisie automatique du navigateur
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [registerUsername, setRegisterUsername] = useState('');
  const [registerEmail, setRegisterEmail] = useState('');
  const [registerPassword, setRegisterPassword] = useState('');
  const [registerStep, setRegisterStep] = useState<'form' | 'verify'>('form');
  const [registerChallengeToken, setRegisterChallengeToken] = useState('');
  const [registerVerificationCode, setRegisterVerificationCode] = useState('');
  const [registerVerifyNotice, setRegisterVerifyNotice] = useState<string | null>(null);
  const [registerResendCooldown, setRegisterResendCooldown] = useState(0);
  const [isResendingCode, setIsResendingCode] = useState(false);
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
  const [errorField, setErrorField] = useState<
    'identifier' | 'username' | 'email' | 'password' | 'code' | 'general' | null
  >(null);
  const [isLoading, setIsLoading] = useState(false);

  const loginIdentifierRef = useRef<HTMLInputElement>(null);
  const loginPasswordRef = useRef<HTMLInputElement>(null);

  const clearFormError = () => {
    setFormError(null);
    setErrorField(null);
  };

  const setFieldError = (
    message: string,
    field: 'identifier' | 'username' | 'email' | 'password' | 'code' | 'general' = 'general'
  ) => {
    setFormError(message);
    setErrorField(field);
  };

  const switchMode = (nextMode: 'login' | 'register' | 'forgot') => {
    clearFormError();
    setShowPassword(false);
    setRegisterStep('form');
    setRegisterVerificationCode('');
    setRegisterVerifyNotice(null);
    setMode(nextMode);
  };

  useEffect(() => {
    if (!isAuthModalOpen) return;
    clearFormError();
    setRegisterStep('form');
    setRegisterVerificationCode('');
    setRegisterVerifyNotice(null);
    const captured = captureReferralCodeFromUrl() || getStoredPendingReferralCode();
    if (captured) {
      setReferralCodeInput(captured);
      setMode('register');
    }
    return lockBodyScroll();
  }, [isAuthModalOpen]);

  useEffect(() => {
    if (registerResendCooldown <= 0) return;
    const timer = window.setTimeout(() => {
      setRegisterResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [registerResendCooldown]);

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
  const usernameStrength = evaluateUsernameStrength(registerUsername);
  const passwordStrength = evaluatePasswordStrength(mode === 'forgot' ? resetNewPassword : registerPassword);
  const isEn = language === 'en';
  const registrationAudit = runRegistrationSecurityAudit({
    username: registerUsername,
    email: registerEmail,
    password: registerPassword,
    language: isEn ? 'en' : 'fr',
  });
  const resetPasswordAudit = auditPasswordSecurity(resetNewPassword, {
    email: resetEmail,
    language: isEn ? 'en' : 'fr',
  });
  const extraPasswordAuditWarnings =
    mode === 'register' && registerPassword.length > 0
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
  const extraResetPasswordWarnings =
    mode === 'forgot' && resetNewPassword.length > 0
      ? resetPasswordAudit.checks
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
    const candidate = registerUsername.trim().toLowerCase();
    if (!candidate) {
      setUsernameAvailability('idle');
      return;
    }
    if (!isValidUsername(candidate)) {
      setUsernameAvailability('invalid');
      return;
    }
    let cancelled = false;
    setUsernameAvailability('checking');
    const timeout = window.setTimeout(async () => {
      try {
        const res = await apiFetchJson<{ success: boolean; available: boolean }>('/api/auth/username-available', {
          method: 'POST',
          body: JSON.stringify({ username: candidate }),
        });
        if (!cancelled) {
          setUsernameAvailability(res.available ? 'available' : 'taken');
        }
      } catch {
        if (!cancelled) setUsernameAvailability('idle');
      }
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [registerUsername, mode, isAuthModalOpen]);

  // Vérification temps réel de l'adresse e-mail (audit de sécurité strict + anti-jetables/placeholder puis MX DNS & unicité serveur)
  useEffect(() => {
    if (!isAuthModalOpen || mode !== 'register') {
      setEmailStatus('idle');
      setEmailFeedback('');
      setEmailSuggestion(null);
      return;
    }
    const candidate = registerEmail.trim().toLowerCase();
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
  }, [registerEmail, mode, isAuthModalOpen, isEn]);

  if (!isAuthModalOpen) return null;

  const logoSrc = platformSettings?.logoUrl || '/assets/logo-lumareel.png';

  const completeUserLogin = (authenticatedUser: User, redirectHome = false) => {
    setCurrentUser(authenticatedUser);
    setRegistrationSuccess(null);
    clearFormError();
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
    clearFormError();

    if (mode === 'register') {
      const identifier = registerUsername.trim().toLowerCase();
      const cleanEmail = registerEmail.trim().toLowerCase();
      const cleanReferral = referralCodeInput.trim().toUpperCase();

      // Porte d'audit de sécurité complète (format e-mail, anti-jetables/placeholder, robustesse mot de passe, identifiant)
      const securityAudit = runRegistrationSecurityAudit({
        username: identifier,
        email: cleanEmail,
        password: registerPassword,
        language: isEn ? 'en' : 'fr',
      });

      if (!securityAudit.allowed) {
        const primaryError =
          securityAudit.blockingErrors[0] ||
          (isEn
            ? 'Please check the highlighted fields.'
            : 'Veuillez vérifier les champs indiqués.');

        if (!securityAudit.username.passed) {
          setFieldError(securityAudit.username.blockingIssues[0] || primaryError, 'username');
        } else if (!securityAudit.email.passed) {
          const emailMsg = securityAudit.email.blockingIssues[0] || primaryError;
          setEmailStatus(securityAudit.email.validation.reason === 'typo' ? 'typo' : 'invalid');
          setEmailFeedback(emailMsg);
          setEmailSuggestion(securityAudit.email.suggestion || null);
          setFieldError(emailMsg, 'email');
        } else if (!securityAudit.password.passed) {
          setFieldError(securityAudit.password.blockingIssues[0] || primaryError, 'password');
        } else {
          setFieldError(primaryError, 'general');
        }
        return;
      }

      if (usernameAvailability === 'taken') {
        setFieldError(
          isEn ? 'This username is already taken.' : 'Ce nom d’utilisateur est déjà utilisé.',
          'username'
        );
        return;
      }
      if (emailStatus === 'taken') {
        setFieldError(
          emailFeedback ||
            (isEn
              ? 'This email address is already used.'
              : 'Cette adresse e-mail est déjà utilisée.'),
          'email'
        );
        return;
      }
      if (emailStatus === 'invalid' || emailStatus === 'typo') {
        setFieldError(
          emailFeedback ||
            (isEn
              ? 'Please enter a valid email address.'
              : 'Veuillez saisir une adresse e-mail valide.'),
          'email'
        );
        return;
      }

      setIsLoading(true);
      try {
        const result = await apiFetchJson<{
          success: boolean;
          requiresEmailVerification?: boolean;
          challengeToken?: string;
          email?: string;
          expiresMinutes?: number;
          cooldownSeconds?: number;
          message?: string;
        }>('/api/auth/register-start', {
          method: 'POST',
          body: JSON.stringify({
            username: identifier,
            email: cleanEmail,
            password: registerPassword,
            referralCode: cleanReferral.length >= 5 ? cleanReferral : undefined,
          }),
        });

        if (!result.challengeToken) {
          setFieldError(
            isEn
              ? 'Unable to start email verification. Please try again.'
              : 'Impossible de lancer la confirmation par e-mail. Veuillez réessayer.',
            'general'
          );
          return;
        }

        const verifiedEmailDisplay = result.email || cleanEmail;
        setRegisterEmail(verifiedEmailDisplay);
        setRegisterChallengeToken(result.challengeToken);
        setRegisterVerificationCode('');
        setRegisterVerifyNotice(
          result.message ||
            (isEn
              ? `A 6-digit confirmation code was sent to ${verifiedEmailDisplay}.`
              : `Un code de confirmation à 6 chiffres a été envoyé à ${verifiedEmailDisplay}.`)
        );
        setRegisterResendCooldown(result.cooldownSeconds || 30);
        setRegisterStep('verify');
      } catch (err: any) {
        const msg = err?.message || t('auth.loginFailed');
        const lower = String(msg).toLowerCase();
        if (lower.includes('nom d’utilisateur') || lower.includes("nom d'utilisateur") || lower.includes('username')) {
          setFieldError(msg, 'username');
        } else if (lower.includes('e-mail') || lower.includes('email') || lower.includes('mail')) {
          setFieldError(msg, 'email');
        } else if (lower.includes('mot de passe') || lower.includes('password')) {
          setFieldError(msg, 'password');
        } else {
          setFieldError(msg, 'general');
        }
      } finally {
        setIsLoading(false);
      }
      return;
    }

    // Mode Connexion : relire aussi les valeurs DOM réelles pour rester synchronisé avec la saisie automatique du navigateur
    const domIdentifier = (loginIdentifierRef.current?.value ?? loginIdentifier).trim().toLowerCase();
    const domPassword = loginPasswordRef.current?.value ?? loginPassword;
    if (domIdentifier !== loginIdentifier) setLoginIdentifier(domIdentifier);
    if (domPassword !== loginPassword) setLoginPassword(domPassword);

    if (!domIdentifier) {
      setFieldError(
        isEn ? 'Enter your email or username.' : 'Saisissez votre e-mail ou nom d’utilisateur.',
        'identifier'
      );
      return;
    }
    if (!domPassword) {
      setFieldError(
        isEn ? 'Enter your password.' : 'Saisissez votre mot de passe.',
        'password'
      );
      return;
    }

    setIsLoading(true);
    try {
      const result = await apiFetchJson<{
        success: boolean;
        user: User & { username?: string };
        localToken?: string;
        adminApiKey?: string;
        session?: { access_token: string; refresh_token: string };
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: domIdentifier, password: domPassword }),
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
      setLoginPassword('');
      completeUserLogin(authenticatedUser, true);
    } catch (err: any) {
      const msg = err?.message || t('auth.loginFailed');
      const lower = String(msg).toLowerCase();
      if (
        (lower.includes('introuvable') || lower.includes('not found') || lower.includes('aucun compte')) &&
        !lower.includes('mot de passe')
      ) {
        setFieldError(msg, 'identifier');
      } else {
        setFieldError(msg, 'password');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyRegistrationCode = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFormError();

    const cleanCode = registerVerificationCode.trim();
    if (!/^[0-9]{6}$/.test(cleanCode)) {
      setFieldError(
        isEn
          ? 'Please enter the 6-digit confirmation code sent by email.'
          : 'Veuillez saisir le code de confirmation à 6 chiffres reçu par e-mail.',
        'code'
      );
      return;
    }

    if (!registerChallengeToken) {
      setFieldError(
        isEn
          ? 'Verification session expired. Request a new code.'
          : 'Session de confirmation expirée. Demandez un nouveau code.',
        'code'
      );
      return;
    }

    setIsLoading(true);
    try {
      const result = await apiFetchJson<{
        success: boolean;
        user: User & { username?: string };
        localToken?: string;
        adminApiKey?: string;
        session?: { access_token: string; refresh_token: string };
      }>('/api/auth/register-verify', {
        method: 'POST',
        body: JSON.stringify({
          challengeToken: registerChallengeToken,
          code: cleanCode,
          password: registerPassword,
        }),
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
        email: result.user.email || registerEmail.trim().toLowerCase(),
        name: result.user.name || result.user.username || registerUsername.trim().toLowerCase(),
        username: result.user.username || registerUsername.trim().toLowerCase(),
        role: result.user.role,
        createdAt: result.user.createdAt,
        emailVerified: true,
      });

      clearStoredPendingReferralCode();
      setRegisterPassword('');
      setRegisterVerificationCode('');
      setRegisterChallengeToken('');
      setRegisterVerifyNotice(null);
      setRegisterStep('form');
      setCurrentUser(authenticatedUser);
      setRegistrationSuccess(authenticatedUser);
      emitStoreSync('user_registered');
      showToast(
        authenticatedUser.role === 'super_admin'
          ? isEn
            ? 'Email confirmed — Administrator access active.'
            : 'E-mail confirmé — Accès Administrateur activé.'
          : isEn
            ? `Email confirmed! Welcome ${authenticatedUser.name}.`
            : `E-mail confirmé ! Bienvenue ${authenticatedUser.name}.`,
        'success'
      );
    } catch (err: any) {
      const msg =
        err?.message ||
        (isEn ? 'Invalid or expired confirmation code.' : 'Code de confirmation invalide ou expiré.');
      setFieldError(msg, 'code');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendRegistrationCode = async () => {
    if (registerResendCooldown > 0 || isResendingCode || isLoading) return;
    clearFormError();
    setIsResendingCode(true);
    try {
      const identifier = registerUsername.trim().toLowerCase();
      const cleanEmail = registerEmail.trim().toLowerCase();
      const cleanReferral = referralCodeInput.trim().toUpperCase();
      const result = await apiFetchJson<{
        success: boolean;
        challengeToken?: string;
        email?: string;
        cooldownSeconds?: number;
        message?: string;
      }>('/api/auth/register-start', {
        method: 'POST',
        body: JSON.stringify({
          username: identifier,
          email: cleanEmail,
          password: registerPassword,
          referralCode: cleanReferral.length >= 5 ? cleanReferral : undefined,
        }),
      });
      if (result.challengeToken) {
        setRegisterChallengeToken(result.challengeToken);
      }
      setRegisterVerificationCode('');
      setRegisterVerifyNotice(
        isEn
          ? `A new 6-digit code was sent to ${result.email || cleanEmail}.`
          : `Un nouveau code à 6 chiffres vient d’être envoyé à ${result.email || cleanEmail}.`
      );
      setRegisterResendCooldown(result.cooldownSeconds || 30);
    } catch (err: any) {
      setFieldError(
        err?.message ||
          (isEn ? 'Unable to resend the code right now.' : 'Impossible de renvoyer le code pour le moment.'),
        'code'
      );
    } finally {
      setIsResendingCode(false);
    }
  };

  const handleRequestResetCode = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFormError();
    setResetNotice(null);
    const targetEmail = resetEmail.trim().toLowerCase();
    if (!targetEmail || !targetEmail.includes('@')) {
      setFieldError(
        isEn ? 'Please enter a valid email address.' : 'Veuillez saisir une adresse e-mail valide.',
        'email'
      );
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
      setFieldError(
        err?.message || (isEn ? 'Unable to send reset code.' : 'Impossible d’envoyer le code.'),
        'email'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFormError();
    const targetEmail = resetEmail.trim().toLowerCase();
    const cleanCode = resetCode.trim();
    if (!cleanCode || cleanCode.length < 6) {
      setFieldError(
        isEn ? 'Please enter the 6-digit code received by email.' : 'Veuillez saisir le code à 6 chiffres reçu par e-mail.',
        'code'
      );
      return;
    }
    const pwAudit = auditPasswordSecurity(resetNewPassword, {
      email: targetEmail,
      language: isEn ? 'en' : 'fr',
    });
    if (!pwAudit.passed) {
      setFieldError(
        pwAudit.blockingIssues[0] ||
          (isEn
            ? 'Password must contain at least 8 characters, with uppercase, lowercase, a number and a special character.'
            : 'Le mot de passe doit contenir au moins 8 caractères, une majuscule, une minuscule, un chiffre et un caractère spécial.'),
        'password'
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
      setLoginIdentifier(targetEmail);
      setLoginPassword('');
      setResetCode('');
      setResetNewPassword('');
      setResetNotice(null);
      setResetStep('request');
      switchMode('login');
    } catch (err: any) {
      const msg = err?.message || (isEn ? 'Reset failed.' : 'Échec de la réinitialisation.');
      const lower = String(msg).toLowerCase();
      if (lower.includes('code')) {
        setFieldError(msg, 'code');
      } else if (lower.includes('mot de passe') || lower.includes('password')) {
        setFieldError(msg, 'password');
      } else {
        setFieldError(msg, 'general');
      }
    } finally {
      setIsLoading(false);
    }
  };

  const renderPasswordMeter = (value: string, auditWarnings: string[]) => {
    const strength = evaluatePasswordStrength(value);
    const hasBlockingAudit = auditWarnings.length > 0;
    const effectiveLevel =
      strength.level === 'empty'
        ? 'empty'
        : hasBlockingAudit
          ? 'weak'
          : strength.level;
    const effectiveScore =
      effectiveLevel === 'empty' ? 0 : hasBlockingAudit ? 1 : strength.score;

    const barColor =
      effectiveLevel === 'weak'
        ? 'bg-rose-500'
        : effectiveLevel === 'fair'
          ? 'bg-amber-500'
          : effectiveLevel === 'good'
            ? 'bg-sky-500'
            : 'bg-emerald-500';

    const labelColor =
      effectiveLevel === 'empty'
        ? 'text-black/45 dark:text-white/45'
        : effectiveLevel === 'weak'
          ? 'text-rose-600 dark:text-rose-400'
          : effectiveLevel === 'fair'
            ? 'text-amber-600 dark:text-amber-400'
            : effectiveLevel === 'good'
              ? 'text-sky-600 dark:text-sky-400'
              : 'text-emerald-600 dark:text-emerald-400';

    const labelText =
      effectiveLevel === 'empty'
        ? isEn
          ? 'Security'
          : 'Sécurité'
        : hasBlockingAudit
          ? isEn
            ? 'Not allowed'
            : 'Non conforme'
          : effectiveLevel === 'weak'
            ? isEn
              ? 'Weak'
              : 'Faible'
            : effectiveLevel === 'fair'
              ? isEn
                ? 'Fair'
                : 'Moyen'
              : effectiveLevel === 'good'
                ? isEn
                  ? 'Strong'
                  : 'Fort'
                : isEn
                  ? 'Very strong'
                  : 'Très fort';

    return (
      <div className="space-y-2 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex-1 grid grid-cols-4 gap-1.5">
            {[1, 2, 3, 4].map((step) => {
              const active = effectiveScore >= step;
              return (
                <div
                  key={step}
                  className={`h-2 rounded-full transition-colors duration-200 ${
                    active ? barColor : 'bg-black/10 dark:bg-white/15'
                  }`}
                />
              );
            })}
          </div>
          <span className={`text-[10px] font-agrandir-extrabold uppercase tracking-wider shrink-0 ${labelColor}`}>
            {labelText}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
          {[
            { ok: strength.checks.minLength, label: isEn ? '8+ characters' : '8+ caractères' },
            { ok: strength.checks.hasUpper, label: isEn ? '1 uppercase (A–Z)' : '1 majuscule (A–Z)' },
            { ok: strength.checks.hasLower, label: isEn ? '1 lowercase (a–z)' : '1 minuscule (a–z)' },
            { ok: strength.checks.hasNumber, label: isEn ? '1 number (0–9)' : '1 chiffre (0–9)' },
            { ok: strength.checks.hasSpecial, label: isEn ? '1 special (!@#$…)' : '1 caractère spécial (!@#$…)' },
          ].map((rule) => (
            <span
              key={rule.label}
              className={`inline-flex items-center gap-1.5 transition-colors ${
                rule.ok
                  ? 'text-emerald-600 dark:text-emerald-400 font-agrandir-semibold'
                  : value.length > 0
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-black/45 dark:text-white/45'
              }`}
            >
              {rule.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-500" />
              ) : value.length > 0 ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-500" />
              ) : (
                <Check className="w-3 h-3 shrink-0 opacity-35" />
              )}
              <span>{rule.label}</span>
            </span>
          ))}
        </div>

        {auditWarnings.length > 0 && (
          <div className="space-y-0.5 pt-0.5">
            {auditWarnings.map((issue) => (
              <p key={issue} className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                {issue}
              </p>
            ))}
          </div>
        )}
      </div>
    );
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
                      ? registerStep === 'verify'
                        ? isEn
                          ? 'Confirm your email'
                          : 'Confirmez votre e-mail'
                        : t('auth.registerTitle')
                      : isEn
                        ? 'Reset password'
                        : 'Mot de passe oublié'}
                </h1>
                <p className="text-xs sm:text-sm text-black/55 dark:text-[#9A9A9A] mt-2 leading-relaxed">
                  {mode === 'login'
                    ? t('auth.loginSub')
                    : mode === 'register'
                      ? registerStep === 'verify'
                        ? isEn
                          ? `Enter the 6-digit code sent to ${registerEmail.trim().toLowerCase()} to complete your registration.`
                          : `Saisissez le code à 6 chiffres envoyé à ${registerEmail.trim().toLowerCase()} pour terminer votre inscription.`
                        : t('auth.registerSub')
                      : isEn
                        ? 'Receive a 6-digit verification code by email to define a new password.'
                        : 'Recevez un code de vérification à 6 chiffres par e-mail pour définir un nouveau mot de passe.'}
                </p>
              </div>

              {mode !== 'forgot' && !(mode === 'register' && registerStep === 'verify') && (
                <div className="grid grid-cols-2 p-1 rounded-full bg-black/[0.05] dark:bg-[#121212] border border-black/[0.08] dark:border-white/[0.12]">
                  <button
                    type="button"
                    onClick={() => switchMode('login')}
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
                    onClick={() => switchMode('register')}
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
                key="forgot-form"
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
                      name="lumareel_reset_email"
                      required
                      value={resetEmail}
                      onChange={(e) => {
                        clearFormError();
                        setResetEmail(e.target.value.trimStart());
                      }}
                      placeholder="nom@domaine.com"
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        formError && errorField === 'email'
                          ? 'border-rose-500 focus:border-rose-500'
                          : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                  </div>
                  {formError && errorField === 'email' && (
                    <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                      {formError}
                    </p>
                  )}
                  {resetNotice && (
                    <p className="text-[11px] leading-snug text-emerald-600 dark:text-emerald-400">
                      {resetNotice}
                    </p>
                  )}
                </div>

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
                          name="lumareel_reset_code"
                          inputMode="numeric"
                          maxLength={6}
                          required
                          autoComplete="one-time-code"
                          value={resetCode}
                          onChange={(e) => {
                            clearFormError();
                            setResetCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                          }}
                          placeholder="000000"
                          className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-sm font-mono tracking-[0.3em] transition-colors ${
                            formError && errorField === 'code'
                              ? 'border-rose-500 focus:border-rose-500'
                              : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                          }`}
                        />
                      </div>
                      {formError && errorField === 'code' && (
                        <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                          {formError}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                        {isEn ? 'New password' : 'Nouveau mot de passe'}
                      </label>
                      <div className="relative">
                        <Lock className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                        <input
                          type={showPassword ? 'text' : 'password'}
                          name="lumareel_reset_new_password"
                          required
                          minLength={8}
                          autoComplete="new-password"
                          value={resetNewPassword}
                          onChange={(e) => {
                            clearFormError();
                            setResetNewPassword(e.target.value);
                          }}
                          placeholder="••••••••••••"
                          className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-12 text-[#111111] dark:text-white focus:outline-none text-sm transition-colors ${
                            formError && errorField === 'password'
                              ? 'border-rose-500 focus:border-rose-500'
                              : resetNewPassword.length > 0
                                ? resetPasswordAudit.passed
                                  ? 'border-emerald-500 focus:border-emerald-500'
                                  : extraResetPasswordWarnings.length > 0 || passwordStrength.level === 'weak'
                                    ? 'border-rose-500 focus:border-rose-500'
                                    : 'border-amber-500 focus:border-amber-500'
                                : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((value) => !value)}
                          className="absolute right-4 top-1/2 -translate-y-1/2 text-black/45 dark:text-white/45 cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {renderPasswordMeter(resetNewPassword, extraResetPasswordWarnings)}
                      {formError && errorField === 'password' && (
                        <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                          {formError}
                        </p>
                      )}
                    </div>
                  </>
                )}

                {formError && errorField === 'general' && (
                  <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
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
                    setResetNotice(null);
                    setResetStep('request');
                    switchMode('login');
                  }}
                  className="w-full text-center text-xs text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white font-agrandir-semibold py-2 cursor-pointer"
                >
                  {isEn ? '← Back to sign in' : '← Retour à la connexion'}
                </button>
              </form>
            ) : mode === 'login' ? (
              <form key="login-form" onSubmit={handleSubmit} noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Email or username' : 'E-mail ou nom d’utilisateur'}
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      ref={loginIdentifierRef}
                      type="text"
                      name="username"
                      required
                      value={loginIdentifier}
                      autoComplete="username"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={(e) => {
                        clearFormError();
                        setLoginIdentifier(e.target.value.trimStart().toLowerCase());
                      }}
                      placeholder={isEn ? 'Email or username' : 'E-mail ou nom d’utilisateur'}
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        formError && errorField === 'identifier'
                          ? 'border-rose-500 focus:border-rose-500'
                          : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                  </div>
                  {formError && errorField === 'identifier' && (
                    <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                      {formError}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                      {t('auth.password')}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetNotice(null);
                        setResetStep('request');
                        if (loginIdentifier.includes('@')) {
                          setResetEmail(loginIdentifier.trim().toLowerCase());
                        }
                        switchMode('forgot');
                      }}
                      className="text-[11px] text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white underline font-agrandir-semibold cursor-pointer transition-colors"
                    >
                      {isEn ? 'Forgot password?' : 'Mot de passe oublié ?'}
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      ref={loginPasswordRef}
                      type={showPassword ? 'text' : 'password'}
                      name="password"
                      required
                      minLength={1}
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => {
                        clearFormError();
                        setLoginPassword(e.target.value);
                      }}
                      placeholder="••••••••••••"
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-12 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        formError && (errorField === 'password' || errorField === 'general')
                          ? 'border-rose-500 focus:border-rose-500'
                          : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-black/45 dark:text-white/45 hover:text-black dark:hover:text-white cursor-pointer transition-colors"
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
                  {formError && (errorField === 'password' || errorField === 'general') && (
                    <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                      {formError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[52px] bg-[#111111] hover:bg-black/85 text-white dark:bg-white dark:hover:bg-neutral-200 dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 mt-2 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed lum-press"
                >
                  {isLoading ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{t('auth.verifying')}</span>
                    </span>
                  ) : (
                    <>
                      <span>{t('auth.loginBtn')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            ) : registerStep === 'verify' ? (
              <form
                key="register-verify-form"
                onSubmit={handleVerifyRegistrationCode}
                autoComplete="off"
                noValidate
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? '6-digit confirmation code' : 'Code de confirmation (6 chiffres)'}
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="lumareel_register_code"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      autoFocus
                      autoComplete="one-time-code"
                      value={registerVerificationCode}
                      onChange={(e) => {
                        clearFormError();
                        setRegisterVerificationCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                      }}
                      placeholder="000000"
                      className={`w-full min-h-[52px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none text-base font-mono tracking-[0.35em] transition-colors ${
                        formError && (errorField === 'code' || errorField === 'general')
                          ? 'border-rose-500 focus:border-rose-500'
                          : registerVerificationCode.length === 6
                            ? 'border-emerald-500 focus:border-emerald-500'
                            : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                  </div>
                  {formError && (errorField === 'code' || errorField === 'general') ? (
                    <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                      {formError}
                    </p>
                  ) : (
                    registerVerifyNotice && (
                      <p className="text-[11px] leading-snug text-emerald-600 dark:text-emerald-400">
                        {registerVerifyNotice}
                      </p>
                    )
                  )}
                  <p className="text-[11px] leading-snug text-black/45 dark:text-white/45">
                    {isEn
                      ? 'Valid for 15 minutes. Check your spam folder if you do not see the email.'
                      : 'Valable 15 minutes. Pensez à vérifier vos courriers indésirables (spams) si besoin.'}
                  </p>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || registerVerificationCode.length < 6}
                  className="w-full min-h-[52px] bg-[#111111] hover:bg-black/85 text-white dark:bg-white dark:hover:bg-neutral-200 dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 mt-2 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed lum-press"
                >
                  {isLoading ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{isEn ? 'Confirming…' : 'Confirmation…'}</span>
                    </span>
                  ) : (
                    <>
                      <span>{isEn ? 'Confirm & create account' : 'Confirmer et créer mon compte'}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>

                <div className="flex items-center justify-between gap-3 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      clearFormError();
                      setRegisterStep('form');
                    }}
                    className="text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white font-agrandir-semibold cursor-pointer transition-colors"
                  >
                    {isEn ? '← Edit my details' : '← Modifier mes informations'}
                  </button>
                  <button
                    type="button"
                    disabled={registerResendCooldown > 0 || isResendingCode || isLoading}
                    onClick={handleResendRegistrationCode}
                    className="text-[#111111] dark:text-white hover:opacity-75 underline font-agrandir-bold cursor-pointer disabled:opacity-45 disabled:no-underline disabled:cursor-not-allowed transition-opacity"
                  >
                    {isResendingCode
                      ? isEn
                        ? 'Sending…'
                        : 'Envoi…'
                      : registerResendCooldown > 0
                        ? isEn
                          ? `Resend (${registerResendCooldown}s)`
                          : `Renvoyer (${registerResendCooldown}s)`
                        : isEn
                          ? 'Resend code'
                          : 'Renvoyer le code'}
                  </button>
                </div>
              </form>
            ) : (
              <form key="register-form" onSubmit={handleSubmit} autoComplete="off" noValidate className="space-y-4">
                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Username' : 'Nom d’utilisateur'}
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="lumareel_new_username"
                      required
                      value={registerUsername}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={(e) => {
                        clearFormError();
                        setRegisterUsername(
                          e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20)
                        );
                      }}
                      placeholder="ex. dylan_roy"
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-10 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        formError && errorField === 'username'
                          ? 'border-rose-500 focus:border-rose-500'
                          : registerUsername.length > 0
                            ? usernameAvailability === 'taken' ||
                              !usernameStrength.valid ||
                              !registrationAudit.username.passed
                              ? 'border-rose-500 focus:border-rose-500'
                              : usernameAvailability === 'checking'
                                ? 'border-sky-500/70 focus:border-sky-500'
                                : usernameAvailability === 'available'
                                  ? 'border-emerald-500 focus:border-emerald-500'
                                  : usernameStrength.level === 'fair'
                                    ? 'border-amber-500 focus:border-amber-500'
                                    : 'border-emerald-500 focus:border-emerald-500'
                            : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                    {registerUsername.length > 0 && (
                      <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                        {usernameAvailability === 'checking' ? (
                          <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                        ) : usernameAvailability === 'taken' ||
                          !usernameStrength.valid ||
                          !registrationAudit.username.passed ? (
                          <AlertCircle className="w-4 h-4 text-rose-500" />
                        ) : usernameAvailability === 'available' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Barre de statut du nom d'utilisateur (toujours visible avec couleurs rouge / ambre / bleu / vert) */}
                  <div className="space-y-1.5 pt-0.5">
                    {(() => {
                      const hasInput = registerUsername.length > 0;
                      const isUsernameError =
                        hasInput &&
                        (usernameAvailability === 'taken' ||
                          usernameStrength.level === 'invalid' ||
                          !registrationAudit.username.passed);
                      const isChecking = hasInput && usernameAvailability === 'checking';
                      const isFair = hasInput && !isUsernameError && !isChecking && usernameStrength.level === 'fair';
                      const activeSteps = !hasInput
                        ? 0
                        : isUsernameError
                          ? 1
                          : isChecking
                            ? 2
                            : usernameStrength.score;
                      const barColor = isUsernameError
                        ? 'bg-rose-500'
                        : isChecking
                          ? 'bg-sky-500'
                          : isFair
                            ? 'bg-amber-500'
                            : 'bg-emerald-500';
                      const statusTextColor = !hasInput
                        ? 'text-black/45 dark:text-white/45'
                        : isUsernameError
                          ? 'text-rose-600 dark:text-rose-400'
                          : isChecking
                            ? 'text-sky-600 dark:text-sky-400'
                            : isFair
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400';
                      const statusLabel = !hasInput
                        ? isEn
                          ? 'Required'
                          : 'Requis'
                        : usernameAvailability === 'taken'
                          ? isEn
                            ? 'Already taken'
                            : 'Déjà pris'
                          : !registrationAudit.username.passed || usernameStrength.level === 'invalid'
                            ? isEn
                              ? 'Invalid'
                              : 'Invalide'
                            : isChecking
                              ? isEn
                                ? 'Checking…'
                                : 'Vérification…'
                              : isFair
                                ? isEn
                                  ? 'Valid'
                                  : 'Correct'
                                : usernameAvailability === 'available'
                                  ? isEn
                                    ? 'Available · Strong'
                                    : 'Disponible · Solide'
                                  : isEn
                                    ? 'Strong'
                                    : 'Solide';

                      return (
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex-1 grid grid-cols-3 gap-1.5">
                            {[1, 2, 3].map((step) => (
                              <div
                                key={step}
                                className={`h-1.5 rounded-full transition-colors duration-200 ${
                                  activeSteps >= step ? barColor : 'bg-black/10 dark:bg-white/15'
                                }`}
                              />
                            ))}
                          </div>
                          <span className={`text-[10px] font-agrandir-extrabold uppercase tracking-wider shrink-0 ${statusTextColor}`}>
                            {statusLabel}
                          </span>
                        </div>
                      );
                    })()}

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameStrength.checks.length
                            ? 'text-emerald-600 dark:text-emerald-400 font-agrandir-semibold'
                            : registerUsername.length > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-black/45 dark:text-white/45'
                        }`}
                      >
                        {usernameStrength.checks.length ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />
                        ) : registerUsername.length > 0 ? (
                          <AlertCircle className="w-3 h-3 shrink-0 text-rose-500" />
                        ) : (
                          <Check className="w-3 h-3 shrink-0 opacity-35" />
                        )}
                        {isEn ? '3–20 chars' : '3–20 car.'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameStrength.checks.format &&
                          usernameStrength.checks.notReserved &&
                          registrationAudit.username.passed
                            ? 'text-emerald-600 dark:text-emerald-400 font-agrandir-semibold'
                            : registerUsername.length > 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-black/45 dark:text-white/45'
                        }`}
                      >
                        {usernameStrength.checks.format &&
                        usernameStrength.checks.notReserved &&
                        registrationAudit.username.passed ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />
                        ) : registerUsername.length > 0 ? (
                          <AlertCircle className="w-3 h-3 shrink-0 text-rose-500" />
                        ) : (
                          <Check className="w-3 h-3 shrink-0 opacity-35" />
                        )}
                        {isEn ? 'a–z, 0–9, _' : 'a–z, 0–9, _'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          usernameAvailability === 'available'
                            ? 'text-emerald-600 dark:text-emerald-400 font-agrandir-semibold'
                            : usernameAvailability === 'taken'
                              ? 'text-rose-600 dark:text-rose-400 font-agrandir-semibold'
                              : usernameAvailability === 'checking'
                                ? 'text-sky-600 dark:text-sky-400'
                                : 'text-black/45 dark:text-white/45'
                        }`}
                      >
                        {usernameAvailability === 'available' ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0 text-emerald-500" />
                        ) : usernameAvailability === 'taken' ? (
                          <AlertCircle className="w-3 h-3 shrink-0 text-rose-500" />
                        ) : usernameAvailability === 'checking' ? (
                          <Loader2 className="w-3 h-3 shrink-0 animate-spin text-sky-500" />
                        ) : (
                          <Check className="w-3 h-3 shrink-0 opacity-35" />
                        )}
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
                    {formError && errorField === 'username' && (
                      <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                        {formError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Real email address' : 'Adresse e-mail réelle'}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      name="lumareel_new_email"
                      required
                      value={registerEmail}
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      onChange={(e) => {
                        clearFormError();
                        setRegisterEmail(e.target.value.replace(/\s+/g, ''));
                      }}
                      placeholder={isEn ? 'yourname@gmail.com' : 'votrenom@gmail.com'}
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-10 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        (formError && errorField === 'email') || emailStatus === 'taken' || emailStatus === 'invalid'
                          ? 'border-rose-500 focus:border-rose-500'
                          : emailStatus === 'typo'
                            ? 'border-amber-500 focus:border-amber-500'
                            : emailStatus === 'checking'
                              ? 'border-sky-500/70 focus:border-sky-500'
                              : emailStatus === 'available'
                                ? 'border-emerald-500 focus:border-emerald-500'
                                : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                    {emailStatus !== 'idle' && (
                      <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
                        {emailStatus === 'checking' ? (
                          <Loader2 className="w-4 h-4 animate-spin text-sky-500" />
                        ) : emailStatus === 'available' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                        ) : emailStatus === 'typo' ? (
                          <AlertCircle className="w-4 h-4 text-amber-500" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-rose-500" />
                        )}
                      </div>
                    )}
                  </div>

                  {emailStatus !== 'idle' ? (
                    <div className="space-y-1">
                      <p
                        role={emailStatus === 'taken' || emailStatus === 'invalid' ? 'alert' : undefined}
                        className={`text-[11px] leading-snug font-agrandir-semibold ${
                          emailStatus === 'available'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : emailStatus === 'typo'
                              ? 'text-amber-600 dark:text-amber-400'
                              : emailStatus === 'taken' || emailStatus === 'invalid'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-sky-600 dark:text-sky-400'
                        }`}
                      >
                        {emailStatus === 'checking'
                          ? isEn
                            ? 'Verifying real email address…'
                            : 'Vérification de l’adresse e-mail réelle…'
                          : emailFeedback}
                        {emailStatus === 'taken' && (
                          <>
                            {' '}
                            <button
                              type="button"
                              onClick={() => {
                                const target = registerEmail.trim().toLowerCase();
                                setLoginIdentifier(target);
                                setLoginPassword('');
                                switchMode('login');
                              }}
                              className="underline font-agrandir-bold text-[#111111] dark:text-white hover:opacity-75 cursor-pointer"
                            >
                              {isEn ? 'Sign in' : 'Se connecter'}
                            </button>
                          </>
                        )}
                      </p>
                      {emailSuggestion && (
                        <button
                          type="button"
                          onClick={() => {
                            setRegisterEmail(emailSuggestion);
                            clearFormError();
                          }}
                          className="text-[11px] font-agrandir-bold underline text-amber-700 dark:text-amber-300 hover:opacity-75 cursor-pointer"
                        >
                          {isEn ? `Use ${emailSuggestion}` : `Corriger vers ${emailSuggestion}`}
                        </button>
                      )}
                    </div>
                  ) : (
                    formError &&
                    errorField === 'email' && (
                      <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                        {formError}
                      </p>
                    )
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {t('auth.password')}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="lumareel_new_password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={registerPassword}
                      onChange={(e) => {
                        clearFormError();
                        setRegisterPassword(e.target.value);
                      }}
                      placeholder="••••••••••••"
                      className={`w-full min-h-[48px] bg-white dark:bg-[#121212] border rounded-2xl pl-11 pr-12 text-[#111111] dark:text-white focus:outline-none text-sm placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors ${
                        formError && errorField === 'password'
                          ? 'border-rose-500 focus:border-rose-500'
                          : registerPassword.length > 0
                            ? registrationAudit.password.passed
                              ? 'border-emerald-500 focus:border-emerald-500'
                              : extraPasswordAuditWarnings.length > 0 || passwordStrength.level === 'weak'
                                ? 'border-rose-500 focus:border-rose-500'
                                : 'border-amber-500 focus:border-amber-500'
                            : 'border-black/15 dark:border-white/[0.14] focus:border-black dark:focus:border-white'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-black/45 dark:text-white/45 hover:text-black dark:hover:text-white cursor-pointer"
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
                  {renderPasswordMeter(registerPassword, extraPasswordAuditWarnings)}
                  {formError && errorField === 'password' && (
                    <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                      {formError}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] text-black/55 dark:text-[#9A9A9A] uppercase tracking-[0.16em] font-agrandir-semibold">
                    {isEn ? 'Referral code (optional)' : 'Code parrainage (facultatif)'}
                  </label>
                  <div className="relative">
                    <Gift className="w-4 h-4 text-black/40 dark:text-[#666] absolute left-4 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      name="lumareel_referral_code"
                      value={referralCodeInput}
                      onChange={(e) => setReferralCodeInput(e.target.value.toUpperCase())}
                      placeholder="LMR-XXXXXXXX"
                      className="w-full min-h-[48px] bg-white dark:bg-[#121212] border border-black/15 dark:border-white/[0.14] rounded-2xl pl-11 pr-4 text-[#111111] dark:text-white focus:outline-none focus:border-black dark:focus:border-white text-sm font-mono uppercase placeholder:text-black/35 dark:placeholder:text-[#555] transition-colors"
                    />
                  </div>
                </div>

                {formError && errorField === 'general' && (
                  <p role="alert" className="text-[11px] leading-snug text-rose-600 dark:text-rose-400">
                    {formError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full min-h-[52px] bg-[#111111] hover:bg-black/85 text-white dark:bg-white dark:hover:bg-neutral-200 dark:text-black font-agrandir-extrabold uppercase tracking-wider text-xs sm:text-sm rounded-full transition-all flex items-center justify-center gap-2 mt-2 cursor-pointer shadow-lg disabled:opacity-50 disabled:cursor-not-allowed lum-press"
                >
                  {isLoading ? (
                    <span className="inline-flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{isEn ? 'Sending code…' : 'Envoi du code…'}</span>
                    </span>
                  ) : (
                    <>
                      <span>{t('auth.registerBtn')}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>
            )}

            {mode !== 'forgot' && !(mode === 'register' && registerStep === 'verify') && (
              <div className="pt-4 border-t border-black/10 dark:border-white/[0.10] flex items-center justify-between text-xs text-black/55 dark:text-[#9A9A9A]">
                <span>{mode === 'login' ? t('auth.noAccount') : t('auth.alreadyAccount')}</span>
                <button
                  type="button"
                  onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}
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
