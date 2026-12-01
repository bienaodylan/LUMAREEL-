import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  ChevronRight,
  Heart,
  HelpCircle,
  Info,
  Loader2,
  LogOut,
  MapPin,
  Settings,
  Shield,
  User as UserIcon,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp, PageView } from '../context/AppContext';
import { loadStoredMemberCard } from '../utils/memberCardStorage';
import { apiFetchJson, setLocalAuthToken } from '../lib/apiClient';
import { supabase } from '../lib/supabaseClient';
import {
  AccountSubPage,
  DEFAULT_NOTIFICATION_PREFERENCES,
  DEFAULT_PRIVACY_PREFERENCES,
  MemberHubData,
  MemberProfilePayload,
  NotificationPreferences,
  PrivacyPreferences,
} from './account/types';
import { UserAvatar } from './account/UserAvatar';
import { MyPageView } from './account/MyPageView';
import { AccountFavoritesView } from './account/AccountFavoritesView';
import { AccountCommunityView } from './account/AccountCommunityView';
import { AccountWalletView } from './account/AccountWalletView';
import { AccountNotificationsView } from './account/AccountNotificationsView';
import { AccountSettingsView } from './account/AccountSettingsView';
import { AccountSalesPointsView } from './account/AccountSalesPointsView';
import { AccountSupportView } from './account/AccountSupportView';
import { AccountAboutView } from './account/AccountAboutView';

interface AccountMenuItem {
  id: AccountSubPage;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  badge?: number;
}

export const ProfileView: React.FC = () => {
  const {
    currentUser,
    setCurrentUser,
    setIsAuthModalOpen,
    setCurrentPage,
    setSelectedEventSlug,
    events,
    favoriteEventIds,
    toggleFavoriteEvent,
    customerOrders,
    language,
    setLanguage,
    theme,
    setTheme,
    showToast,
    navigateToNotification,
    refreshNoveltyBadges,
  } = useApp();

  const isEn = language === 'en';
  const [subPage, setSubPage] = useState<AccountSubPage>('menu');
  const [hub, setHub] = useState<MemberHubData | null>(null);
  const [loadingHub, setLoadingHub] = useState(false);
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const openSubPage = useCallback((next: AccountSubPage) => {
    setSubPage(next);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  const loadMemberHub = useCallback(async () => {
    if (!currentUser?.email) {
      setHub(null);
      return;
    }
    setLoadingHub(true);
    try {
      const data = await apiFetchJson<MemberHubData>('/api/member/profile');
      if (data?.success && data.profile) {
        setHub(data);
        const syncedDisplayName =
          data.profile.displayName || data.profile.name || currentUser.displayName || currentUser.name;
        const syncedAvatar = data.profile.avatarUrl ?? currentUser.avatarUrl ?? null;
        if (
          syncedDisplayName !== (currentUser.displayName || currentUser.name) ||
          syncedAvatar !== (currentUser.avatarUrl ?? null) ||
          data.profile.firstName !== currentUser.firstName ||
          data.profile.lastName !== currentUser.lastName ||
          data.profile.bio !== currentUser.bio ||
          data.profile.phone !== currentUser.phone ||
          data.profile.city !== currentUser.city ||
          data.profile.birthDate !== currentUser.birthDate
        ) {
          setCurrentUser({
            ...currentUser,
            name: syncedDisplayName,
            displayName: syncedDisplayName,
            avatarUrl: syncedAvatar,
            firstName: data.profile.firstName ?? currentUser.firstName,
            lastName: data.profile.lastName ?? currentUser.lastName,
            bio: data.profile.bio ?? currentUser.bio,
            phone: data.profile.phone ?? currentUser.phone,
            city: data.profile.city ?? currentUser.city,
            birthDate: data.profile.birthDate ?? currentUser.birthDate,
          });
        }
      }
    } catch {
      // Fallback gracefully to currentUser state when offline or transient failure
    } finally {
      setLoadingHub(false);
    }
  }, [currentUser?.email]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void loadMemberHub();
  }, [loadMemberHub]);

  // Reset to root menu when user logs out
  useEffect(() => {
    if (!currentUser) {
      setSubPage('menu');
      setLogoutModalOpen(false);
    }
  }, [currentUser]);

  const resolvedProfile: MemberProfilePayload | null = useMemo(() => {
    if (!currentUser) return null;
    const remote = hub?.profile;
    const displayName =
      remote?.displayName ||
      remote?.name ||
      currentUser.displayName ||
      currentUser.name ||
      currentUser.email.split('@')[0];
    return {
      userKey: remote?.userKey || currentUser.email.toLowerCase(),
      userId: remote?.userId || currentUser.id,
      email: remote?.email || currentUser.email,
      name: displayName,
      displayName,
      firstName: remote?.firstName ?? currentUser.firstName ?? '',
      lastName: remote?.lastName ?? currentUser.lastName ?? '',
      bio: remote?.bio ?? currentUser.bio ?? '',
      phone: remote?.phone ?? currentUser.phone ?? '',
      birthDate: remote?.birthDate ?? currentUser.birthDate ?? null,
      city: remote?.city ?? currentUser.city ?? '',
      avatarUrl: remote?.avatarUrl !== undefined ? remote.avatarUrl : (currentUser.avatarUrl ?? null),
      avatarPath: remote?.avatarPath ?? null,
      notificationPreferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        ...(remote?.notificationPreferences || {}),
        ordersAndTickets: true,
      },
      privacyPreferences: {
        ...DEFAULT_PRIVACY_PREFERENCES,
        ...(remote?.privacyPreferences || {}),
      },
      deletionRequestedAt: remote?.deletionRequestedAt ?? null,
      referralCode: remote?.referralCode,
      createdAt: remote?.createdAt,
      updatedAt: remote?.updatedAt,
    };
  }, [currentUser, hub?.profile]);

  const localStoredCard = useMemo(
    () => (currentUser?.email ? loadStoredMemberCard(currentUser.email) : null),
    [currentUser?.email]
  );
  const memberCard = hub?.card || localStoredCard;

  const userOrders = useMemo(() => {
    if (!currentUser?.email) return [];
    const email = currentUser.email.toLowerCase();
    return customerOrders.filter((o) => (o.customerEmail || '').toLowerCase() === email);
  }, [customerOrders, currentUser?.email]);

  const favoriteEvents = useMemo(() => {
    if (!favoriteEventIds.length) return [];
    const set = new Set(favoriteEventIds);
    return events.filter((ev) => set.has(ev.id));
  }, [events, favoriteEventIds]);

  const unreadNotificationsCount = useMemo(
    () => (hub?.notifications || []).filter((n) => !n.isRead).length,
    [hub?.notifications]
  );

  const handleSaveProfile = async (updates: {
    displayName: string;
    firstName: string;
    lastName: string;
    bio: string;
    phone: string;
    birthDate: string | null;
    city: string;
  }): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: isEn ? 'Session required.' : 'Session requise.' };
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        profile?: MemberProfilePayload;
        error?: string;
      }>('/api/member/profile', {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
      if (!res?.success || !res.profile) {
        return {
          ok: false,
          error:
            res?.error ||
            (isEn ? 'Unable to update your profile.' : 'Impossible de mettre à jour votre profil.'),
        };
      }
      const nextDisplayName = res.profile.displayName || res.profile.name || updates.displayName;
      setHub((prev) =>
        prev ? { ...prev, profile: { ...prev.profile, ...res.profile } } : prev
      );
      setCurrentUser({
        ...currentUser,
        name: nextDisplayName,
        displayName: nextDisplayName,
        firstName: res.profile.firstName ?? updates.firstName,
        lastName: res.profile.lastName ?? updates.lastName,
        bio: res.profile.bio ?? updates.bio,
        phone: res.profile.phone ?? updates.phone,
        city: res.profile.city ?? updates.city,
        birthDate: res.profile.birthDate ?? updates.birthDate,
      });
      showToast(
        isEn ? 'Your profile has been updated.' : 'Votre profil a été mis à jour.',
        'success'
      );
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error:
          err?.message ||
          (isEn ? 'Unable to update your profile.' : 'Impossible de mettre à jour votre profil.'),
      };
    }
  };

  const handleSaveAvatar = async (imageDataUrl: string): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: isEn ? 'Session required.' : 'Session requise.' };
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        avatarUrl?: string;
        avatarPath?: string | null;
        profile?: MemberProfilePayload;
        error?: string;
      }>('/api/member/avatar', {
        method: 'POST',
        body: JSON.stringify({ imageDataUrl }),
      });
      if (!res?.success || !res.avatarUrl) {
        return {
          ok: false,
          error:
            res?.error ||
            (isEn
              ? 'Unable to save your profile photo.'
              : 'Impossible d’enregistrer votre photo de profil.'),
        };
      }
      setHub((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                ...(res.profile || {}),
                avatarUrl: res.avatarUrl,
                avatarPath: res.avatarPath ?? prev.profile.avatarPath,
              },
            }
          : prev
      );
      setCurrentUser({
        ...currentUser,
        avatarUrl: res.avatarUrl,
      });
      showToast(
        isEn ? 'Profile photo updated.' : 'Votre photo de profil a été mise à jour.',
        'success'
      );
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error:
          err?.message ||
          (isEn
            ? 'Unable to save your profile photo.'
            : 'Impossible d’enregistrer votre photo de profil.'),
      };
    }
  };

  const handleRemoveAvatar = async (): Promise<{ ok: boolean; error?: string }> => {
    if (!currentUser) return { ok: false, error: isEn ? 'Session required.' : 'Session requise.' };
    try {
      const res = await apiFetchJson<{ success?: boolean; error?: string }>('/api/member/avatar', {
        method: 'DELETE',
      });
      if (!res?.success) {
        return {
          ok: false,
          error:
            res?.error ||
            (isEn
              ? 'Unable to remove your profile photo.'
              : 'Impossible de supprimer votre photo de profil.'),
        };
      }
      setHub((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                avatarUrl: null,
                avatarPath: null,
              },
            }
          : prev
      );
      setCurrentUser({
        ...currentUser,
        avatarUrl: null,
      });
      showToast(
        isEn ? 'Profile photo removed.' : 'Votre photo de profil a été supprimée.',
        'info'
      );
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error:
          err?.message ||
          (isEn
            ? 'Unable to remove your profile photo.'
            : 'Impossible de supprimer votre photo de profil.'),
      };
    }
  };

  const handleSaveNotificationPrefs = async (
    next: NotificationPreferences
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        notificationPreferences?: NotificationPreferences;
        error?: string;
      }>('/api/member/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ notificationPreferences: next }),
      });
      if (!res?.success) {
        return {
          ok: false,
          error:
            res?.error ||
            (isEn ? 'Unable to save preferences.' : 'Impossible d’enregistrer vos préférences.'),
        };
      }
      const saved = res.notificationPreferences || { ...next, ordersAndTickets: true };
      setHub((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                notificationPreferences: saved,
              },
            }
          : prev
      );
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error:
          err?.message ||
          (isEn ? 'Unable to save preferences.' : 'Impossible d’enregistrer vos préférences.'),
      };
    }
  };

  const handleSavePrivacyPrefs = async (
    next: PrivacyPreferences
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        privacyPreferences?: PrivacyPreferences;
        error?: string;
      }>('/api/member/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ privacyPreferences: next }),
      });
      if (!res?.success) {
        return {
          ok: false,
          error:
            res?.error ||
            (isEn ? 'Unable to save privacy settings.' : 'Impossible d’enregistrer vos réglages.'),
        };
      }
      const saved = res.privacyPreferences || next;
      setHub((prev) =>
        prev
          ? {
              ...prev,
              profile: {
                ...prev.profile,
                privacyPreferences: saved,
              },
            }
          : prev
      );
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error:
          err?.message ||
          (isEn ? 'Unable to save privacy settings.' : 'Impossible d’enregistrer vos réglages.'),
      };
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await apiFetchJson('/api/member/notifications/read', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setHub((prev) =>
        prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
            }
          : prev
      );
      void refreshNoveltyBadges();
    } catch {
      // ignore transient errors
    }
  };

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      try {
        await supabase.auth.signOut();
      } catch {
        // ignore if supabase client is not active
      }
      try {
        await fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'include',
          headers: { 'X-Requested-With': 'XMLHttpRequest' },
        });
      } catch {
        // ignore network error on server logout
      }
      setLocalAuthToken(null);
      setCurrentUser(null);
      setHub(null);
      setLogoutModalOpen(false);
      setSubPage('menu');
      showToast(isEn ? 'You have been signed out.' : 'Vous êtes déconnecté.', 'info');
      setCurrentPage('home');
    } finally {
      setLoggingOut(false);
    }
  };

  // ÉTAT DÉCONNECTÉ
  if (!currentUser || !resolvedProfile) {
    return (
      <div className="min-h-[calc(100dvh-7.5rem)] md:min-h-[calc(100dvh-5rem)] w-full flex items-center justify-center px-5 py-10 bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white font-agrandir-regular">
        <div className="w-full max-w-md mx-auto flex flex-col items-center text-center gap-6">
          <div className="w-14 h-14 rounded-full border border-black/15 dark:border-white/15 flex items-center justify-center">
            <UserIcon className="w-6 h-6 opacity-75" strokeWidth={1.6} />
          </div>

          <div className="space-y-2.5">
            <p className="text-[10px] uppercase tracking-[0.22em] text-black/45 dark:text-white/45">
              LUMAREEL CO.
            </p>
            <h1 className="font-agrandir-extrabold text-3xl tracking-tight">
              {isEn ? 'My Account' : 'Mon compte'}
            </h1>
            <p className="text-sm text-black/55 dark:text-white/55 leading-relaxed">
              {isEn
                ? 'Sign in to manage your personal profile, favorites, LUMAREEL community access, Gift Points and settings.'
                : 'Connectez-vous pour gérer votre profil, vos favoris, votre espace communauté, vos Gift Points et vos paramètres.'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => setIsAuthModalOpen(true)}
            className="w-full min-h-[48px] rounded-md bg-[#111111] text-white dark:bg-white dark:text-black font-agrandir-extrabold text-xs uppercase tracking-[0.12em] cursor-pointer hover:opacity-90 transition-opacity"
          >
            {isEn ? 'Sign in / Create account' : 'Se connecter / Créer un compte'}
          </button>

          <div className="flex items-center justify-center gap-6 pt-2 text-xs text-black/55 dark:text-white/55">
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              className="underline hover:text-black dark:hover:text-white cursor-pointer"
            >
              {theme === 'dark'
                ? isEn
                  ? 'Theme: Dark'
                  : 'Apparence : Sombre'
                : isEn
                  ? 'Theme: Light'
                  : 'Apparence : Clair'}
            </button>
            <button
              type="button"
              onClick={() => setLanguage(language === 'fr' ? 'en' : 'fr')}
              className="underline hover:text-black dark:hover:text-white cursor-pointer"
            >
              {language === 'fr' ? 'Langue : Français' : 'Language: English'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const personalMenu: AccountMenuItem[] = [
    {
      id: 'my_page',
      label: isEn ? 'My Page' : 'Ma page',
      description: isEn
        ? 'Manage your profile photo, display name and personal details.'
        : 'Accéder à votre profil et gérer vos informations personnelles.',
      icon: UserIcon,
    },
    {
      id: 'favorites',
      label: isEn ? 'My Favorites' : 'Mes favoris',
      description: isEn
        ? 'Find your saved artists, events and Souvenirs collections.'
        : 'Retrouver les artistes, événements ou contenus enregistrés.',
      icon: Heart,
    },
    {
      id: 'community',
      label: isEn ? 'My Community' : 'Ma communauté',
      description: isEn
        ? 'Access your Club space, LUMAREEL Card, Backstage and benefits.'
        : 'Accéder à votre espace Club, votre LUMAREEL Card et vos avantages.',
      icon: Users,
    },
    {
      id: 'wallet',
      label: isEn ? 'My Wallet' : 'Mon portefeuille',
      description: isEn
        ? 'View your Gift Points balance, referral code and ticketing payments.'
        : 'Consulter votre solde de Gift Points, votre code de parrainage et vos paiements de billets.',
      icon: Wallet,
    },
  ];

  const managementMenu: AccountMenuItem[] = [
    {
      id: 'notifications',
      label: 'Notifications',
      description: isEn
        ? 'Choose which event, club and editorial alerts you wish to receive.'
        : 'Gérer vos préférences d’alertes et vos notifications récentes.',
      icon: Bell,
      badge: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined,
    },
    {
      id: 'settings',
      label: isEn ? 'Settings' : 'Paramètres',
      description: isEn
        ? 'Account, privacy, security, language and display appearance.'
        : 'Compte, confidentialité, sécurité, langue et apparence.',
      icon: Settings,
    },
  ];

  const servicesMenu: AccountMenuItem[] = [
    {
      id: 'sales_points',
      label: isEn ? 'Points of Sale' : 'Point de vente',
      description: isEn
        ? 'Official LUMAREEL CO. box offices and ticketing verification.'
        : 'Billetterie officielle et points de retrait agréés LUMAREEL CO.',
      icon: MapPin,
    },
    {
      id: 'support',
      label: isEn ? 'Support & Assistance' : 'Support & assistance',
      description: isEn
        ? 'Contact LUMAREEL CO. Support and track your requests.'
        : 'Contacter l’équipe LUMAREEL CO. et suivre vos demandes.',
      icon: HelpCircle,
    },
    {
      id: 'about',
      label: isEn ? 'About LUMAREEL' : 'À propos de LUMAREEL',
      description: isEn
        ? 'Platform details, terms of use, privacy policy and legal notices.'
        : 'Présentation, conditions d’utilisation, confidentialité et mentions légales.',
      icon: Info,
    },
  ];

  const renderMenuGroup = (title: string, items: AccountMenuItem[]) => (
    <section className="space-y-2.5">
      <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
        {title}
      </h2>
      <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => openSubPage(item.id)}
              className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <Icon
                  className="w-[18px] h-[18px] text-black/65 dark:text-white/65 shrink-0 mt-0.5"
                  strokeWidth={1.6}
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                    {item.label}
                  </p>
                  <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {item.badge !== undefined && (
                  <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black text-[10px] font-agrandir-extrabold inline-flex items-center justify-center tabular-nums">
                    {item.badge}
                  </span>
                )}
                <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35" />
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="min-h-screen w-full bg-[#FBFBFD] text-[#111111] dark:bg-[#050505] dark:text-white pt-8 sm:pt-12 pb-28 sm:pb-20 px-4 sm:px-6 lg:px-10 font-agrandir-regular transition-colors duration-200">
      <div className="max-w-2xl mx-auto">
        {subPage === 'menu' && (
          <div className="space-y-9">
            {/* EN-TÊTE MON COMPTE */}
            <header className="pb-6 border-b border-black/10 dark:border-white/10">
              <div className="flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => openSubPage('my_page')}
                  className="flex items-center gap-4 min-w-0 text-left group cursor-pointer"
                >
                  <UserAvatar
                    src={resolvedProfile.avatarUrl}
                    name={resolvedProfile.displayName || resolvedProfile.name}
                    email={resolvedProfile.email}
                    size="lg"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <h1 className="font-agrandir-extrabold text-xl sm:text-2xl tracking-tight truncate group-hover:opacity-80 transition-opacity">
                      {resolvedProfile.displayName || resolvedProfile.name}
                    </h1>
                    <p className="text-xs text-black/55 dark:text-white/55 truncate">
                      {resolvedProfile.email}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => openSubPage('my_page')}
                  className="min-h-[38px] px-3.5 rounded-md border border-black/15 dark:border-white/15 hover:border-black dark:hover:border-white text-xs font-agrandir-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  <span>{isEn ? 'My Page' : 'Ma page'}</span>
                  <ChevronRight className="w-3.5 h-3.5 opacity-60" />
                </button>
              </div>
              {loadingHub && !hub && (
                <div className="mt-3 flex items-center gap-1.5 text-[11px] text-black/45 dark:text-white/45">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span>{isEn ? 'Syncing your account…' : 'Synchronisation de votre compte…'}</span>
                </div>
              )}
            </header>

            {/* ESPACE PERSONNEL */}
            {renderMenuGroup(isEn ? 'Personal space' : 'Espace personnel', personalMenu)}

            {/* GESTION DU COMPTE */}
            {renderMenuGroup(isEn ? 'Account management' : 'Gestion du compte', managementMenu)}

            {/* SERVICES & ASSISTANCE */}
            {renderMenuGroup(isEn ? 'Services & assistance' : 'Services & assistance', servicesMenu)}

            {/* ACCÈS ADMINISTRATION (SUPER ADMIN UNIQUEMENT) */}
            {currentUser.role === 'super_admin' && (
              <section className="space-y-2.5">
                <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
                  Administration
                </h2>
                <div className="border-t border-b border-black/10 dark:border-white/10">
                  <button
                    type="button"
                    onClick={() => setCurrentPage('admin')}
                    className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <Shield
                        className="w-[18px] h-[18px] text-black/65 dark:text-white/65 shrink-0 mt-0.5"
                        strokeWidth={1.6}
                      />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-agrandir-semibold">
                          {isEn ? 'Administration portal' : 'Espace administration'}
                        </p>
                        <p className="text-xs text-black/50 dark:text-white/50">
                          {isEn
                            ? 'Events, ticketing, Club, Backstage and communications.'
                            : 'Gestion des événements, billetterie, Club, Backstage et communications.'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
                  </button>
                </div>
              </section>
            )}

            {/* DÉCONNEXION */}
            <section className="pt-2">
              <button
                type="button"
                onClick={() => setLogoutModalOpen(true)}
                className="w-full min-h-[46px] rounded-md border border-red-500/30 hover:bg-red-500/[0.06] text-red-600 dark:text-red-400 text-xs font-agrandir-extrabold uppercase tracking-[0.1em] inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" strokeWidth={1.7} />
                <span>{isEn ? 'Sign out' : 'Se déconnecter'}</span>
              </button>
            </section>
          </div>
        )}

        {subPage === 'my_page' && (
          <MyPageView
            profile={resolvedProfile}
            isEn={isEn}
            onBack={() => openSubPage('menu')}
            onGoToSettings={() => openSubPage('settings')}
            onSaveProfile={handleSaveProfile}
            onSaveAvatar={handleSaveAvatar}
            onRemoveAvatar={handleRemoveAvatar}
          />
        )}

        {subPage === 'favorites' && (
          <AccountFavoritesView
            isEn={isEn}
            favoriteEvents={favoriteEvents}
            personalCollections={hub?.personalCollections || []}
            onBack={() => openSubPage('menu')}
            onOpenEvent={(event) => {
              setSelectedEventSlug(event.slug);
              setCurrentPage('event_detail');
            }}
            onRemoveFavoriteEvent={(eventId) => toggleFavoriteEvent(eventId)}
            onOpenMemories={() => setCurrentPage('memories')}
            onExploreEvents={() => setCurrentPage('home')}
          />
        )}

        {subPage === 'community' && (
          <AccountCommunityView
            isEn={isEn}
            memberCard={memberCard}
            onBack={() => openSubPage('menu')}
            onNavigate={(page) => setCurrentPage(page)}
          />
        )}

        {subPage === 'wallet' && (
          <AccountWalletView
            isEn={isEn}
            orders={userOrders}
            fallbackBalance={hub?.loyalty?.balance ?? 0}
            fallbackReferralCode={resolvedProfile.referralCode}
            onBack={() => openSubPage('menu')}
            onOpenRewardsHub={() => setCurrentPage('rewards')}
            onOpenTickets={() => setCurrentPage('client_space')}
          />
        )}

        {subPage === 'notifications' && (
          <AccountNotificationsView
            isEn={isEn}
            preferences={resolvedProfile.notificationPreferences}
            notifications={hub?.notifications || []}
            onBack={() => openSubPage('menu')}
            onSavePreferences={handleSaveNotificationPrefs}
            onMarkAllRead={handleMarkAllNotificationsRead}
            onOpenNotification={(item) => {
              setHub((prev) =>
                prev
                  ? {
                      ...prev,
                      notifications: prev.notifications.map((n) =>
                        n.id === item.id ? { ...n, isRead: true } : n
                      ),
                    }
                  : prev
              );
              navigateToNotification(item);
            }}
          />
        )}

        {subPage === 'settings' && (
          <AccountSettingsView
            isEn={isEn}
            profile={resolvedProfile}
            language={language}
            setLanguage={setLanguage}
            theme={theme}
            setTheme={setTheme}
            onBack={() => openSubPage('menu')}
            onGoToMyPage={() => openSubPage('my_page')}
            onGoToNotifications={() => openSubPage('notifications')}
            onSavePrivacy={handleSavePrivacyPrefs}
            onRequestLogout={() => setLogoutModalOpen(true)}
            onDeletionSubmitted={(requestedAt) => {
              setHub((prev) =>
                prev
                  ? {
                      ...prev,
                      profile: { ...prev.profile, deletionRequestedAt: requestedAt },
                    }
                  : prev
              );
            }}
          />
        )}

        {subPage === 'sales_points' && (
          <AccountSalesPointsView
            isEn={isEn}
            onBack={() => openSubPage('menu')}
            onOpenTicketing={() => setCurrentPage('home')}
            onOpenSupport={() => openSubPage('support')}
          />
        )}

        {subPage === 'support' && (
          <AccountSupportView
            isEn={isEn}
            orders={userOrders}
            userEmail={resolvedProfile.email}
            onBack={() => openSubPage('menu')}
          />
        )}

        {subPage === 'about' && (
          <AccountAboutView isEn={isEn} onBack={() => openSubPage('menu')} />
        )}
      </div>

      {/* MODALE DE CONFIRMATION DE DÉCONNEXION */}
      {logoutModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-confirm-title"
        >
          <div className="w-full max-w-sm rounded-lg border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] p-6 space-y-5">
            <div className="space-y-1.5">
              <h2 id="logout-confirm-title" className="font-agrandir-extrabold text-base">
                {isEn ? 'Sign out of LUMAREEL?' : 'Se déconnecter de LUMAREEL ?'}
              </h2>
              <p className="text-xs text-black/60 dark:text-white/60 leading-relaxed">
                {isEn
                  ? 'You will need to sign in again to access your tickets, LUMAREEL Card and personal settings.'
                  : 'Vous devrez vous reconnecter pour accéder à vos billets, votre LUMAREEL Card et vos paramètres personnels.'}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => setLogoutModalOpen(false)}
                className="min-h-[40px] px-4 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold hover:border-black dark:hover:border-white transition-colors cursor-pointer disabled:opacity-45"
              >
                {isEn ? 'Cancel' : 'Annuler'}
              </button>
              <button
                type="button"
                disabled={loggingOut}
                onClick={() => void handleConfirmLogout()}
                className="min-h-[40px] px-4 rounded-md bg-red-600 text-white text-xs font-agrandir-extrabold inline-flex items-center gap-2 hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-45"
              >
                {loggingOut && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isEn ? 'Sign out' : 'Se déconnecter'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
