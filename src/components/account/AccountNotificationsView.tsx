import React, { useEffect, useState } from 'react';
import { Bell, Check, Loader2, Lock } from 'lucide-react';
import { AccountSubPageHeader } from './AccountSubPageHeader';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  MemberNotificationItem,
  NotificationPreferences,
} from './types';

interface AccountNotificationsViewProps {
  isEn: boolean;
  preferences?: NotificationPreferences;
  notifications: MemberNotificationItem[];
  onBack: () => void;
  onSavePreferences: (
    next: NotificationPreferences
  ) => Promise<{ ok: boolean; error?: string }>;
  onMarkAllRead: () => Promise<void>;
  onOpenNotification: (item: MemberNotificationItem) => void;
}

type OptionalNotifKey = Exclude<keyof NotificationPreferences, 'ordersAndTickets'>;

export const AccountNotificationsView: React.FC<AccountNotificationsViewProps> = ({
  isEn,
  preferences,
  notifications,
  onBack,
  onSavePreferences,
  onMarkAllRead,
  onOpenNotification,
}) => {
  const [prefs, setPrefs] = useState<NotificationPreferences>({
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    ...(preferences || {}),
    ordersAndTickets: true,
  });
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setPrefs({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      ...(preferences || {}),
      ordersAndTickets: true,
    });
  }, [preferences]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleToggle = async (key: OptionalNotifKey) => {
    const previous = prefs;
    const next: NotificationPreferences = {
      ...prefs,
      [key]: !prefs[key],
      ordersAndTickets: true,
    };
    setPrefs(next);
    setSavingKey(key);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const res = await onSavePreferences(next);
      if (!res.ok) {
        setPrefs(previous);
        setErrorMessage(
          res.error ||
            (isEn ? 'Could not save your preference.' : 'Impossible d’enregistrer votre préférence.')
        );
        return;
      }
      setStatusMessage(isEn ? 'Preferences updated.' : 'Préférences enregistrées.');
      window.setTimeout(() => setStatusMessage(null), 2200);
    } finally {
      setSavingKey(null);
    }
  };

  const rows: Array<{ key: OptionalNotifKey; title: string; description: string }> = [
    {
      key: 'newEvents',
      title: isEn ? 'New events' : 'Nouveaux événements',
      description: isEn
        ? 'Be informed when new LUMAREEL concerts and productions open.'
        : 'Recevez une alerte lors de l’annonce de nouveaux concerts LUMAREEL.',
    },
    {
      key: 'favoriteArtistsAndEvents',
      title: isEn ? 'Favorite artists & events' : 'Artistes et événements favoris',
      description: isEn
        ? 'Updates related to concerts and artists you have saved.'
        : 'Mises à jour liées aux concerts et artistes que vous suivez.',
    },
    {
      key: 'flashSales',
      title: isEn ? 'Flash sales & early access' : 'Ventes flash',
      description: isEn
        ? 'Priority notifications for limited-time ticket openings.'
        : 'Alertes prioritaires lors des ouvertures de billetterie limitées.',
    },
    {
      key: 'promotionsAndOffers',
      title: isEn ? 'Promotions & offers' : 'Promotions et offres',
      description: isEn
        ? 'Occasional partner privileges and seasonal offers.'
        : 'Offres ponctuelles et privilèges partenaires.',
    },
    {
      key: 'lumareelNews',
      title: isEn ? 'LUMAREEL news' : 'Actualités LUMAREEL',
      description: isEn
        ? 'Announcements, editorial releases and new Souvenirs albums.'
        : 'Annonces officielles, nouveautés Backstage et nouveaux albums Souvenirs.',
    },
    {
      key: 'clubAndBenefits',
      title: isEn ? 'Club & benefits' : 'Club et avantages',
      description: isEn
        ? 'Gift Points updates, LUMAREEL Card benefits and member invitations.'
        : 'Suivi de vos Gift Points, avantages LUMAREEL Card et invitations membres.',
    },
  ];

  return (
    <div className="space-y-8">
      <AccountSubPageHeader
        title={isEn ? 'Notifications' : 'Notifications'}
        subtitle={
          isEn
            ? 'Choose the communications you wish to receive from LUMAREEL.'
            : 'Gérez vos préférences de communication et consultez vos alertes récentes.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {errorMessage && (
        <p className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-600 dark:text-red-300">
          {errorMessage}
        </p>
      )}
      {statusMessage && (
        <p className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          <Check className="w-3.5 h-3.5" />
          <span>{statusMessage}</span>
        </p>
      )}

      {/* Informations essentielles (non désactivables) */}
      <section className="space-y-2.5">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Essential notifications' : 'Notifications essentielles'}
        </h2>
        <div className="py-4 border-t border-b border-black/10 dark:border-white/10 flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-agrandir-semibold">
              {isEn ? 'Tickets, orders & security' : 'Billets, commandes et sécurité'}
            </p>
            <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
              {isEn
                ? 'Order confirmations, PDF ticket delivery, ticket transfers and essential venue updates always remain active.'
                : 'Confirmations d’achat, réception et transfert de vos billets, modifications d’horaire et alertes de sécurité. Ces communications essentielles restent toujours actives.'}
            </p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 text-[11px] font-agrandir-semibold text-black/55 dark:text-white/55 shrink-0 pt-0.5"
            title={isEn ? 'Always active' : 'Toujours actif'}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>{isEn ? 'Required' : 'Actif'}</span>
          </span>
        </div>
      </section>

      {/* Communications optionnelles */}
      <section className="space-y-2.5">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Communications & alerts' : 'Communications et alertes'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {rows.map((row) => {
            const enabled = prefs[row.key];
            const isSaving = savingKey === row.key;
            return (
              <div key={row.key} className="py-4 flex items-center justify-between gap-4">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-agrandir-semibold">{row.title}</p>
                  <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                    {row.description}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  aria-label={row.title}
                  disabled={savingKey !== null}
                  onClick={() => void handleToggle(row.key)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-50 ${
                    enabled
                      ? 'bg-[#111111] dark:bg-white'
                      : 'bg-black/15 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                      enabled
                        ? 'translate-x-6 bg-white dark:bg-black'
                        : 'translate-x-1 bg-white dark:bg-[#0B0B0B]'
                    }`}
                  />
                  {isSaving && (
                    <Loader2 className="w-3 h-3 animate-spin absolute -left-5 text-black/50 dark:text-white/50" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Centre de notifications récentes */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
            {isEn ? 'Recent notifications' : 'Alertes récentes'}
          </h2>
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => void onMarkAllRead()}
              className="text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white underline cursor-pointer"
            >
              {isEn ? 'Mark all as read' : 'Tout marquer comme lu'}
            </button>
          )}
        </div>

        {notifications.length === 0 ? (
          <div className="py-7 border-t border-b border-black/10 dark:border-white/10 flex items-center gap-2.5 text-xs text-black/50 dark:text-white/50">
            <Bell className="w-4 h-4 shrink-0" strokeWidth={1.6} />
            <span>
              {isEn
                ? 'You have no notifications at the moment.'
                : 'Vous n’avez aucune notification pour le moment.'}
            </span>
          </div>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
            {notifications.slice(0, 25).map((item) => {
              const formattedDate = item.createdAt
                ? new Date(item.createdAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onOpenNotification(item)}
                  className="w-full py-3.5 text-left flex items-start justify-between gap-3 hover:opacity-75 transition-opacity cursor-pointer"
                >
                  <div className="space-y-0.5 min-w-0">
                    <p
                      className={`text-sm ${
                        item.isRead ? 'font-agrandir-regular opacity-75' : 'font-agrandir-extrabold'
                      }`}
                    >
                      {item.title}
                    </p>
                    <p className="text-xs text-black/55 dark:text-white/55">{item.body}</p>
                    {formattedDate && (
                      <p className="text-[10px] text-black/40 dark:text-white/40 pt-0.5">
                        {formattedDate}
                      </p>
                    )}
                  </div>
                  {!item.isRead && (
                    <span className="w-2 h-2 rounded-full bg-[#111111] dark:bg-white mt-2 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
