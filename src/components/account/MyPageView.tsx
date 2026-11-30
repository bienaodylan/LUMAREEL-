import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Camera, Check, ChevronRight, Loader2 } from 'lucide-react';
import { AccountSubPageHeader } from './AccountSubPageHeader';
import { UserAvatar } from './UserAvatar';
import { AvatarCropperModal } from './AvatarCropperModal';
import { MemberProfilePayload } from './types';

interface MyPageViewProps {
  profile: MemberProfilePayload;
  isEn: boolean;
  onBack: () => void;
  onGoToSettings: () => void;
  onSaveProfile: (updates: {
    displayName: string;
    firstName: string;
    lastName: string;
    bio: string;
    phone: string;
    birthDate: string | null;
    city: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onSaveAvatar: (imageDataUrl: string) => Promise<{ ok: boolean; error?: string }>;
  onRemoveAvatar: () => Promise<{ ok: boolean; error?: string }>;
}

export const MyPageView: React.FC<MyPageViewProps> = ({
  profile,
  isEn,
  onBack,
  onGoToSettings,
  onSaveProfile,
  onSaveAvatar,
  onRemoveAvatar,
}) => {
  const initialDisplayName = profile.displayName || profile.name || '';
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [firstName, setFirstName] = useState(profile.firstName || '');
  const [lastName, setLastName] = useState(profile.lastName || '');
  const [bio, setBio] = useState(profile.bio || '');
  const [phone, setPhone] = useState(profile.phone || '');
  const [birthDate, setBirthDate] = useState(profile.birthDate || '');
  const [city, setCity] = useState(profile.city || '');

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);

  useEffect(() => {
    setDisplayName(profile.displayName || profile.name || '');
    setFirstName(profile.firstName || '');
    setLastName(profile.lastName || '');
    setBio(profile.bio || '');
    setPhone(profile.phone || '');
    setBirthDate(profile.birthDate || '');
    setCity(profile.city || '');
  }, [
    profile.displayName,
    profile.name,
    profile.firstName,
    profile.lastName,
    profile.bio,
    profile.phone,
    profile.birthDate,
    profile.city,
  ]);

  const isDirty = useMemo(() => {
    return (
      displayName.trim() !== (profile.displayName || profile.name || '').trim() ||
      firstName.trim() !== (profile.firstName || '').trim() ||
      lastName.trim() !== (profile.lastName || '').trim() ||
      bio.trim() !== (profile.bio || '').trim() ||
      phone.trim() !== (profile.phone || '').trim() ||
      (birthDate || '') !== (profile.birthDate || '') ||
      city.trim() !== (profile.city || '').trim()
    );
  }, [displayName, firstName, lastName, bio, phone, birthDate, city, profile]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setSavedBanner(false);

    const cleanName = displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 60) {
      setFormError(
        isEn
          ? 'Display name must be between 2 and 60 characters.'
          : 'Votre nom affiché doit contenir entre 2 et 60 caractères.'
      );
      return;
    }
    if (/[<>]/.test(cleanName)) {
      setFormError(
        isEn
          ? 'Display name contains invalid characters.'
          : 'Le nom affiché contient des caractères non autorisés.'
      );
      return;
    }
    if (bio.trim().length > 200) {
      setFormError(
        isEn
          ? 'Bio cannot exceed 200 characters.'
          : 'Votre biographie ne peut pas dépasser 200 caractères.'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await onSaveProfile({
        displayName: cleanName,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        bio: bio.trim(),
        phone: phone.trim(),
        birthDate: birthDate.trim() ? birthDate.trim() : null,
        city: city.trim(),
      });
      if (!res.ok) {
        setFormError(
          res.error ||
            (isEn ? 'Unable to save your changes.' : 'Impossible d’enregistrer vos modifications.')
        );
        return;
      }
      setSavedBanner(true);
      window.setTimeout(() => setSavedBanner(false), 3500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <AccountSubPageHeader
        title={isEn ? 'My Page' : 'Ma page'}
        subtitle={
          isEn
            ? 'Manage your LUMAREEL identity, profile photo and personal information.'
            : 'Consultez et personnalisez votre identité sur LUMAREEL ainsi que vos informations personnelles.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* Photo de profil */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-5 pb-7 border-b border-black/10 dark:border-white/10">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={() => setAvatarModalOpen(true)}
            aria-label={isEn ? 'Change profile photo' : 'Modifier la photo de profil'}
            className="relative group rounded-full cursor-pointer focus:outline-none focus:ring-2 focus:ring-black dark:focus:ring-white"
          >
            <UserAvatar
              src={profile.avatarUrl}
              name={displayName || profile.name}
              email={profile.email}
              size="lg"
            />
            <span className="absolute inset-0 rounded-full bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center text-white">
              <Camera className="w-5 h-5" strokeWidth={1.6} />
            </span>
          </button>

          <div className="min-w-0 space-y-0.5">
            <p className="text-base font-agrandir-extrabold truncate">
              {displayName.trim() || profile.name || profile.email}
            </p>
            <p className="text-xs text-black/55 dark:text-white/55 truncate">{profile.email}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setAvatarModalOpen(true)}
          className="self-start sm:self-auto px-4 py-2.5 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap"
        >
          {isEn ? 'Edit photo' : 'Modifier la photo'}
        </button>
      </section>

      {/* Formulaire Profil & Informations personnelles */}
      <form onSubmit={handleSubmit} className="space-y-8">
        {formError && (
          <div className="flex items-start gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        {savedBanner && (
          <div className="flex items-center gap-2.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-700 dark:text-emerald-300">
            <Check className="w-4 h-4 shrink-0" />
            <span>
              {isEn
                ? 'Your profile changes have been saved.'
                : 'Vos modifications ont bien été enregistrées.'}
            </span>
          </div>
        )}

        {/* Identité sur LUMAREEL */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
              {isEn ? 'Profile identity' : 'Identité du profil'}
            </h2>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mp-display-name" className="block text-xs font-agrandir-semibold">
              {isEn ? 'Display name' : 'Nom affiché'} *
            </label>
            <input
              id="mp-display-name"
              type="text"
              required
              minLength={2}
              maxLength={60}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={isEn ? 'Your name on LUMAREEL' : 'Votre nom sur LUMAREEL'}
              className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
            />
            <p className="text-[11px] text-black/50 dark:text-white/50">
              {isEn
                ? 'Used across your LUMAREEL experience. Changing it never affects your login email or past orders and tickets.'
                : 'Utilisé dans votre espace LUMAREEL. Sa modification ne modifie ni votre adresse e-mail, ni vos commandes et billets historiques.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="mp-bio" className="block text-xs font-agrandir-semibold">
                {isEn ? 'Short bio (optional)' : 'Biographie courte (facultative)'}
              </label>
              <span className="text-[11px] tabular-nums text-black/40 dark:text-white/40">
                {bio.length}/200
              </span>
            </div>
            <textarea
              id="mp-bio"
              rows={3}
              maxLength={200}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder={
                isEn
                  ? 'A few words about you (optional)…'
                  : 'Présentez-vous en quelques mots si vous le souhaitez…'
              }
              className="w-full rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 py-2.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors resize-none"
            />
          </div>
        </section>

        {/* Informations personnelles (privées) */}
        <section className="space-y-4 pt-6 border-t border-black/10 dark:border-white/10">
          <div className="space-y-1">
            <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
              {isEn ? 'Personal information (private)' : 'Informations personnelles (privées)'}
            </h2>
            <p className="text-xs text-black/50 dark:text-white/50">
              {isEn
                ? 'These details remain private and are used only for your account and bookings.'
                : 'Ces informations restent privées et ne sont pas affichées publiquement.'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="mp-first-name" className="block text-xs font-agrandir-semibold">
                {isEn ? 'First name' : 'Prénom'}
              </label>
              <input
                id="mp-first-name"
                type="text"
                maxLength={60}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                placeholder={isEn ? 'First name' : 'Votre prénom'}
                className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mp-last-name" className="block text-xs font-agrandir-semibold">
                {isEn ? 'Last name' : 'Nom de famille'}
              </label>
              <input
                id="mp-last-name"
                type="text"
                maxLength={60}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                placeholder={isEn ? 'Last name' : 'Votre nom'}
                className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
              />
            </div>
          </div>

          {/* Email du compte */}
          <div className="flex items-center justify-between gap-4 py-3.5 px-3.5 rounded-md border border-black/10 dark:border-white/10 bg-black/[0.02] dark:bg-white/[0.02]">
            <div className="min-w-0">
              <p className="text-[11px] text-black/45 dark:text-white/45">
                {isEn ? 'Account email' : 'Adresse e-mail du compte'}
              </p>
              <p className="text-sm font-agrandir-semibold truncate mt-0.5">{profile.email}</p>
            </div>
            <button
              type="button"
              onClick={onGoToSettings}
              className="inline-flex items-center gap-1 text-xs font-agrandir-semibold text-black/65 dark:text-white/65 hover:text-black dark:hover:text-white shrink-0 cursor-pointer"
            >
              <span>{isEn ? 'Manage' : 'Gérer'}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="mp-phone" className="block text-xs font-agrandir-semibold">
                {isEn ? 'Phone number' : 'Numéro de téléphone'}
              </label>
              <input
                id="mp-phone"
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+225 07 00 00 00 00"
                className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="mp-birth-date" className="block text-xs font-agrandir-semibold">
                {isEn ? 'Date of birth (optional)' : 'Date de naissance (facultative)'}
              </label>
              <input
                id="mp-birth-date"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="mp-city" className="block text-xs font-agrandir-semibold">
              {isEn ? 'City (optional)' : 'Ville (facultative)'}
            </label>
            <input
              id="mp-city"
              type="text"
              maxLength={80}
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder={isEn ? 'e.g. Abidjan, Paris…' : 'Ex. Abidjan, Paris…'}
              className="w-full min-h-[44px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3.5 text-sm outline-none focus:border-black dark:focus:border-white transition-colors"
            />
          </div>
        </section>

        {/* Actions */}
        <div className="flex items-center justify-end gap-3 pt-4 border-t border-black/10 dark:border-white/10">
          <button
            type="submit"
            disabled={saving || !isDirty}
            className="min-h-[44px] px-6 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-35 transition-opacity cursor-pointer"
          >
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{isEn ? 'Saving…' : 'Enregistrement…'}</span>
              </>
            ) : (
              <>
                <Check className="w-3.5 h-3.5" />
                <span>{isEn ? 'Save changes' : 'Enregistrer les modifications'}</span>
              </>
            )}
          </button>
        </div>
      </form>

      <AvatarCropperModal
        isOpen={avatarModalOpen}
        onClose={() => setAvatarModalOpen(false)}
        currentAvatarUrl={profile.avatarUrl}
        displayName={displayName || profile.name}
        email={profile.email}
        isEn={isEn}
        onSaveCroppedAvatar={onSaveAvatar}
        onRemoveAvatar={onRemoveAvatar}
      />
    </div>
  );
};
