import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Check,
  ChevronRight,
  Globe,
  KeyRound,
  Loader2,
  LogOut,
  Mail,
  Moon,
  Shield,
  Sun,
  Trash2,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '../../lib/supabaseClient';
import { apiFetchJson } from '../../lib/apiClient';
import { SupportedLanguage } from '../../i18n/translations';
import { AppTheme } from '../../context/AppContext';
import { AccountSubPageHeader } from './AccountSubPageHeader';
import {
  DEFAULT_PRIVACY_PREFERENCES,
  MemberProfilePayload,
  PrivacyPreferences,
} from './types';

interface AccountSettingsViewProps {
  isEn: boolean;
  profile: MemberProfilePayload;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  theme: AppTheme;
  setTheme: (theme: AppTheme) => void;
  onBack: () => void;
  onGoToMyPage: () => void;
  onGoToNotifications: () => void;
  onSavePrivacy: (next: PrivacyPreferences) => Promise<{ ok: boolean; error?: string }>;
  onRequestLogout: () => void;
  onDeletionSubmitted: (requestedAt: string) => void;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  isEn,
  profile,
  language,
  setLanguage,
  theme,
  setTheme,
  onBack,
  onGoToMyPage,
  onGoToNotifications,
  onSavePrivacy,
  onRequestLogout,
  onDeletionSubmitted,
}) => {
  // Privacy state
  const [privacy, setPrivacy] = useState<PrivacyPreferences>({
    ...DEFAULT_PRIVACY_PREFERENCES,
    ...(profile.privacyPreferences || {}),
  });
  const [savingPrivacyKey, setSavingPrivacyKey] = useState<string | null>(null);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);

  // Email change state
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailMsg, setEmailMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Password change state
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Account deletion request state
  const [showDeleteBox, setShowDeleteBox] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteMsg, setDeleteMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setPrivacy({
      ...DEFAULT_PRIVACY_PREFERENCES,
      ...(profile.privacyPreferences || {}),
    });
  }, [profile.privacyPreferences]);

  const handlePrivacyToggle = async (key: keyof PrivacyPreferences) => {
    const previous = privacy;
    const next: PrivacyPreferences = { ...privacy, [key]: !privacy[key] };
    setPrivacy(next);
    setSavingPrivacyKey(key);
    setPrivacyNotice(null);
    try {
      const res = await onSavePrivacy(next);
      if (!res.ok) {
        setPrivacy(previous);
        return;
      }
      setPrivacyNotice(isEn ? 'Privacy preference saved.' : 'Préférence de confidentialité enregistrée.');
      window.setTimeout(() => setPrivacyNotice(null), 2200);
    } finally {
      setSavingPrivacyKey(null);
    }
  };

  const handleEmailChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailMsg(null);
    const trimmed = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailMsg({
        type: 'error',
        text: isEn ? 'Please enter a valid email address.' : 'Veuillez saisir une adresse e-mail valide.',
      });
      return;
    }
    if (trimmed === profile.email.toLowerCase()) {
      setEmailMsg({
        type: 'error',
        text: isEn
          ? 'This is already your current email address.'
          : 'Cette adresse est déjà celle associée à votre compte.',
      });
      return;
    }
    if (!isSupabaseConfigured || !supabase) {
      setEmailMsg({
        type: 'error',
        text: isEn
          ? 'Email modification requires an active cloud authentication session.'
          : 'La modification de l’adresse e-mail nécessite une session d’authentification active.',
      });
      return;
    }

    setEmailBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ email: trimmed });
      if (error) {
        setEmailMsg({ type: 'error', text: error.message });
        return;
      }
      setNewEmail('');
      setEmailMsg({
        type: 'success',
        text: isEn
          ? 'A confirmation link has been sent to your new email address. Your address will update once verified.'
          : 'Un lien de confirmation a été envoyé à votre nouvelle adresse e-mail. Le changement sera effectif après validation.',
      });
    } catch (err: any) {
      setEmailMsg({
        type: 'error',
        text: err?.message || (isEn ? 'Could not update email.' : 'Impossible de modifier votre adresse e-mail.'),
      });
    } finally {
      setEmailBusy(false);
    }
  };

  const handlePasswordChangeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);

    if (newPassword !== confirmPassword) {
      setPasswordMsg({
        type: 'error',
        text: isEn ? 'Passwords do not match.' : 'Les deux mots de passe ne correspondent pas.',
      });
      return;
    }
    if (
      newPassword.length < 8 ||
      !/[a-z]/.test(newPassword) ||
      !/[A-Z]/.test(newPassword) ||
      !/[0-9]/.test(newPassword) ||
      !/[^A-Za-z0-9\s]/.test(newPassword)
    ) {
      setPasswordMsg({
        type: 'error',
        text: isEn
          ? 'Use at least 8 characters with uppercase, lowercase, a number and a special character.'
          : 'Utilisez au moins 8 caractères avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
      });
      return;
    }

    setPasswordBusy(true);
    try {
      const res = await apiFetchJson<{ success?: boolean; message?: string; error?: string }>(
        '/api/member/security/password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword }),
        }
      );
      if (!res?.success) {
        setPasswordMsg({
          type: 'error',
          text: res?.error || (isEn ? 'Failed to update password.' : 'Impossible de modifier le mot de passe.'),
        });
        return;
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg({
        type: 'success',
        text: res.message || (isEn ? 'Password updated.' : 'Votre mot de passe a été mis à jour.'),
      });
    } catch (err: any) {
      setPasswordMsg({
        type: 'error',
        text: err?.message || (isEn ? 'Failed to update password.' : 'Impossible de modifier le mot de passe.'),
      });
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleDeletionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteMsg(null);
    const confirmWord = isEn ? 'DELETE' : 'SUPPRIMER';
    if (deleteConfirmText.trim().toUpperCase() !== confirmWord && deleteConfirmText.trim().toUpperCase() !== 'SUPPRIMER') {
      setDeleteMsg({
        type: 'error',
        text: isEn
          ? 'Please type DELETE to confirm your request.'
          : 'Veuillez saisir SUPPRIMER pour confirmer votre demande.',
      });
      return;
    }

    setDeleteBusy(true);
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        deletionRequestedAt?: string;
        message?: string;
        error?: string;
      }>('/api/member/deletion-request', {
        method: 'POST',
        body: JSON.stringify({
          confirmation: deleteConfirmText.trim().toUpperCase(),
          reason: deleteReason.trim(),
        }),
      });
      if (!res?.success) {
        setDeleteMsg({
          type: 'error',
          text: res?.error || (isEn ? 'Request failed.' : 'Impossible d’enregistrer votre demande.'),
        });
        return;
      }
      if (res.deletionRequestedAt) {
        onDeletionSubmitted(res.deletionRequestedAt);
      }
      setDeleteConfirmText('');
      setDeleteReason('');
      setShowDeleteBox(false);
      setDeleteMsg({
        type: 'success',
        text:
          res.message ||
          (isEn
            ? 'Your account deletion request has been recorded.'
            : 'Votre demande de suppression de compte a bien été enregistrée.'),
      });
    } catch (err: any) {
      setDeleteMsg({
        type: 'error',
        text: err?.message || (isEn ? 'Request failed.' : 'Impossible d’enregistrer votre demande.'),
      });
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <div className="space-y-9">
      <AccountSubPageHeader
        title={isEn ? 'Settings' : 'Paramètres'}
        subtitle={
          isEn
            ? 'Manage your account, privacy, security and application preferences.'
            : 'Gérez votre compte, la confidentialité, la sécurité et les préférences de l’application.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* 1. COMPTE */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Account' : 'Compte'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          <button
            type="button"
            onClick={onGoToMyPage}
            className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
          >
            <div>
              <p className="text-sm font-agrandir-semibold">
                {isEn ? 'Profile & personal details' : 'Informations du profil et téléphone'}
              </p>
              <p className="text-xs text-black/50 dark:text-white/50">
                {profile.displayName || profile.name}
                {profile.phone ? ` · ${profile.phone}` : ''}
              </p>
            </div>
            <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
          </button>

          {/* Modifier l'email */}
          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-agrandir-semibold flex items-center gap-2">
                  <Mail className="w-4 h-4 opacity-60" strokeWidth={1.6} />
                  <span>{isEn ? 'Email address' : 'Adresse e-mail'}</span>
                </p>
                <p className="text-xs text-black/50 dark:text-white/50 truncate mt-0.5">
                  {profile.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowEmailForm((prev) => !prev);
                  setEmailMsg(null);
                }}
                className="text-xs font-agrandir-semibold underline text-black/70 dark:text-white/70 hover:text-black dark:hover:text-white cursor-pointer shrink-0"
              >
                {showEmailForm ? (isEn ? 'Close' : 'Fermer') : isEn ? 'Change' : 'Modifier'}
              </button>
            </div>

            {showEmailForm && (
              <form onSubmit={handleEmailChangeSubmit} className="pt-2 space-y-3">
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder={isEn ? 'New email address' : 'Nouvelle adresse e-mail'}
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                />
                {emailMsg && (
                  <p
                    className={`text-xs ${
                      emailMsg.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {emailMsg.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={emailBusy}
                  className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  {emailBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEn ? 'Send verification link' : 'Envoyer le lien de vérification'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </section>

      {/* 2. CONFIDENTIALITÉ */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
            {isEn ? 'Privacy' : 'Confidentialité'}
          </h2>
          {privacyNotice && (
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
              <Check className="w-3 h-3" />
              {privacyNotice}
            </span>
          )}
        </div>

        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {(
            [
              {
                key: 'showDisplayNameInClub',
                title: isEn ? 'Display name in Club spaces' : 'Affichage du nom dans l’espace Club',
                description: isEn
                  ? 'Show your chosen display name on your community submissions.'
                  : 'Utiliser votre nom affiché lors de vos propositions communautaires.',
              },
              {
                key: 'personalizedRecommendations',
                title: isEn ? 'Personalized recommendations' : 'Suggestions personnalisées',
                description: isEn
                  ? 'Adapt highlighted concerts based on your saved favorites.'
                  : 'Adapter les concerts mis en avant selon vos favoris enregistrés.',
              },
              {
                key: 'allowOrganizerEventUpdates',
                title: isEn ? 'Event updates from organizers' : 'Informations organisateurs',
                description: isEn
                  ? 'Receive practical venue notices for events you attend.'
                  : 'Recevoir les informations pratiques des organisateurs pour vos événements.',
              },
            ] as const
          ).map((item) => {
            const enabled = privacy[item.key];
            return (
              <div key={item.key} className="py-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-sm font-agrandir-semibold">{item.title}</p>
                  <p className="text-xs text-black/50 dark:text-white/50">{item.description}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  disabled={savingPrivacyKey !== null}
                  onClick={() => void handlePrivacyToggle(item.key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                    enabled ? 'bg-[#111111] dark:bg-white' : 'bg-black/15 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                      enabled
                        ? 'translate-x-6 bg-white dark:bg-black'
                        : 'translate-x-1 bg-white dark:bg-[#0B0B0B]'
                    }`}
                  />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* 3. SÉCURITÉ */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Security' : 'Sécurité'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {/* Changement mot de passe */}
          <div className="py-4 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-agrandir-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 opacity-60" strokeWidth={1.6} />
                  <span>{isEn ? 'Password' : 'Mot de passe'}</span>
                </p>
                <p className="text-xs text-black/50 dark:text-white/50 mt-0.5">
                  {isEn
                    ? 'Update your account password securely.'
                    : 'Modifiez le mot de passe de votre compte LUMAREEL.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPasswordForm((prev) => !prev);
                  setPasswordMsg(null);
                }}
                className="text-xs font-agrandir-semibold underline text-black/70 dark:text-white/70 hover:text-black dark:hover:text-white cursor-pointer shrink-0"
              >
                {showPasswordForm ? (isEn ? 'Close' : 'Fermer') : isEn ? 'Change' : 'Modifier'}
              </button>
            </div>

            {showPasswordForm && (
              <form onSubmit={handlePasswordChangeSubmit} className="pt-2 space-y-3">
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder={isEn ? 'Current password' : 'Mot de passe actuel'}
                  autoComplete="current-password"
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                />
                <input
                  type="password"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={isEn ? 'New password (min. 8 chars)' : 'Nouveau mot de passe (min. 8 car.)'}
                  autoComplete="new-password"
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                />
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={isEn ? 'Confirm new password' : 'Confirmez le nouveau mot de passe'}
                  autoComplete="new-password"
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                />
                {passwordMsg && (
                  <p
                    className={`text-xs ${
                      passwordMsg.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {passwordMsg.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={passwordBusy}
                  className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                >
                  {passwordBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{isEn ? 'Update password' : 'Mettre à jour le mot de passe'}</span>
                </button>
              </form>
            )}
          </div>

          {/* Session active */}
          <div className="py-4 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-agrandir-semibold flex items-center gap-2">
                <Shield className="w-4 h-4 opacity-60" strokeWidth={1.6} />
                <span>{isEn ? 'Active session' : 'Session actuelle'}</span>
              </p>
              <p className="text-xs text-black/50 dark:text-white/50 truncate mt-0.5">
                {isEn
                  ? `Signed in on this device as ${profile.email}`
                  : `Connecté sur cet appareil avec ${profile.email}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onRequestLogout}
              className="inline-flex items-center gap-1.5 text-xs font-agrandir-semibold text-red-600 dark:text-red-400 hover:opacity-75 cursor-pointer shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{isEn ? 'Sign out' : 'Déconnexion'}</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4. PRÉFÉRENCES DE L'APPLICATION */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'App preferences' : 'Préférences de l’application'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {/* Langue */}
          <div className="py-4 flex items-center justify-between gap-4">
            <span className="text-sm font-agrandir-semibold flex items-center gap-2">
              <Globe className="w-4 h-4 opacity-60" strokeWidth={1.6} />
              <span>{isEn ? 'Language' : 'Langue'}</span>
            </span>
            <div className="inline-flex p-0.5 rounded-md border border-black/10 dark:border-white/12">
              <button
                type="button"
                onClick={() => setLanguage('fr')}
                className={`px-3 py-1 rounded text-xs cursor-pointer ${
                  language === 'fr'
                    ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                    : 'text-black/60 dark:text-white/60'
                }`}
              >
                Français
              </button>
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-3 py-1 rounded text-xs cursor-pointer ${
                  language === 'en'
                    ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                    : 'text-black/60 dark:text-white/60'
                }`}
              >
                English
              </button>
            </div>
          </div>

          {/* Apparence */}
          <div className="py-4 flex items-center justify-between gap-4">
            <span className="text-sm font-agrandir-semibold flex items-center gap-2">
              {theme === 'dark' ? (
                <Moon className="w-4 h-4 opacity-60" strokeWidth={1.6} />
              ) : (
                <Sun className="w-4 h-4 opacity-60" strokeWidth={1.6} />
              )}
              <span>{isEn ? 'Appearance' : 'Apparence'}</span>
            </span>
            <div className="inline-flex p-0.5 rounded-md border border-black/10 dark:border-white/12">
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`px-3 py-1 rounded text-xs cursor-pointer ${
                  theme === 'light'
                    ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                    : 'text-black/60 dark:text-white/60'
                }`}
              >
                {isEn ? 'Light' : 'Clair'}
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`px-3 py-1 rounded text-xs cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold'
                    : 'text-black/60 dark:text-white/60'
                }`}
              >
                {isEn ? 'Dark' : 'Sombre'}
              </button>
            </div>
          </div>

          {/* Raccourci notifications */}
          <button
            type="button"
            onClick={onGoToNotifications}
            className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
          >
            <span className="text-sm font-agrandir-semibold flex items-center gap-2">
              <Bell className="w-4 h-4 opacity-60" strokeWidth={1.6} />
              <span>{isEn ? 'Notification preferences' : 'Préférences de notification'}</span>
            </span>
            <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
          </button>
        </div>
      </section>

      {/* 5. GESTION DU COMPTE */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Account management' : 'Gestion du compte'}
        </h2>
        <div className="border-t border-b border-black/10 dark:border-white/10 py-4 space-y-3">
          {profile.deletionRequestedAt ? (
            <div className="flex items-start gap-2.5 text-xs text-amber-700 dark:text-amber-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {isEn
                  ? 'A deletion request is already recorded for your account. Transaction records remain archived as required by law.'
                  : 'Une demande de suppression est déjà enregistrée pour votre compte. Les justificatifs liés aux commandes sont conservés conformément aux obligations légales.'}
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-sm font-agrandir-semibold text-red-600 dark:text-red-400 flex items-center gap-2">
                    <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                    <span>
                      {isEn ? 'Request account deletion' : 'Demander la suppression du compte'}
                    </span>
                  </p>
                  <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                    {isEn
                      ? 'This action is irreversible. Past orders and billing records are retained as required by applicable regulations.'
                      : 'Cette démarche est irréversible. Les données nécessaires à la traçabilité des commandes, billets et obligations légales sont conservées conformément à la réglementation.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteBox((prev) => !prev);
                    setDeleteMsg(null);
                  }}
                  className="text-xs font-agrandir-semibold text-red-600 dark:text-red-400 underline shrink-0 cursor-pointer"
                >
                  {showDeleteBox ? (isEn ? 'Cancel' : 'Annuler') : isEn ? 'Request' : 'Demander'}
                </button>
              </div>

              {showDeleteBox && (
                <form
                  onSubmit={handleDeletionSubmit}
                  className="pt-3 border-t border-black/10 dark:border-white/10 space-y-3"
                >
                  <textarea
                    rows={2}
                    value={deleteReason}
                    onChange={(e) => setDeleteReason(e.target.value)}
                    placeholder={
                      isEn ? 'Reason (optional)…' : 'Précisez un motif si vous le souhaitez (facultatif)…'
                    }
                    className="w-full rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 py-2 text-xs outline-none resize-none"
                  />
                  <div className="space-y-1.5">
                    <label className="block text-xs text-black/65 dark:text-white/65">
                      {isEn
                        ? 'Type DELETE below to confirm:'
                        : 'Saisissez SUPPRIMER ci-dessous pour confirmer :'}
                    </label>
                    <input
                      type="text"
                      required
                      value={deleteConfirmText}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                      placeholder={isEn ? 'DELETE' : 'SUPPRIMER'}
                      className="w-full min-h-[40px] rounded-md border border-red-500/30 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none"
                    />
                  </div>
                  {deleteMsg && (
                    <p
                      className={`text-xs ${
                        deleteMsg.type === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {deleteMsg.text}
                    </p>
                  )}
                  <button
                    type="submit"
                    disabled={deleteBusy}
                    className="min-h-[40px] px-4 rounded-md bg-red-600 text-white text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
                  >
                    {deleteBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {isEn ? 'Confirm deletion request' : 'Confirmer la demande de suppression'}
                    </span>
                  </button>
                </form>
              )}
            </>
          )}

          {deleteMsg && !showDeleteBox && (
            <p className="text-xs text-emerald-600 dark:text-emerald-400">{deleteMsg.text}</p>
          )}
        </div>
      </section>
    </div>
  );
};
