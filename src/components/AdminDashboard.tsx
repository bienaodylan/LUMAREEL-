import React, { useState, useEffect, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { ConcertEvent, Order, TransactionalEmail, AdminStats } from '../types';
import { AdminSidebar, AdminSection } from './admin/AdminSidebar';
import { AdminHeader } from './admin/AdminHeader';
import { AdminSystemStatusBar } from './admin/AdminSystemStatusBar';
import { AdminOverviewView } from './admin/views/AdminOverviewView';
import { AdminEventsListView } from './admin/views/AdminEventsListView';
import { AdminEventWorkspace } from './admin/views/AdminEventWorkspace';
import { AdminOrdersView } from './admin/views/AdminOrdersView';
import { AdminEmailsView } from './admin/views/AdminEmailsView';
import { AdminMembershipView } from './admin/views/AdminMembershipView';
import { ClubAdminDashboard } from './ClubAdminDashboard';
import { AdminCmsView } from './admin/views/AdminCmsView';
import { AdminLoyaltyView } from './admin/views/AdminLoyaltyView';
import { AdminUsersView } from './admin/views/AdminUsersView';
import { AdminAccessView } from './admin/views/AdminAccessView';
import { TicketBatchPrintModal } from './TicketBatchPrintModal';
import { getAuthHeaders } from '../lib/apiClient';
import { supabase } from '../lib/supabaseClient';
import { isMessageUnread, ReceptionMessage } from './admin/views/club/types';
import { isSuperAdminUser } from '../utils/adminAccess';
import { ArrowLeft, Lock, Shield, X } from 'lucide-react';

const VALID_SECTIONS: AdminSection[] = [
  'overview',
  'events',
  'orders',
  'access',
  'users',
  'cms',
  'media',
  'loyalty',
  'membership',
  'emails',
];

function normalizeAdminSection(raw?: string | null): AdminSection {
  if (!raw) return 'overview';
  if ((VALID_SECTIONS as string[]).includes(raw)) {
    return raw as AdminSection;
  }
  switch (raw) {
    case 'souvenirs':
    case 'archives':
    case 'media_library':
      return 'media';
    case 'inbox':
      return 'emails';
    case 'workshop':
    case 'activity_logs':
    default:
      return 'overview';
  }
}

const AdminDashboardContent: React.FC = () => {
  const {
    currentUser,
    setIsAuthModalOpen,
    adminInitialSection,
    events,
    refreshEvents,
    saveEvent,
    deleteEvent,
    showToast,
    setCurrentPage,
    setSelectedEventSlug,
  } = useApp();

  const isSuperAdmin = isSuperAdminUser(currentUser);

  const [currentSection, setCurrentSection] = useState<AdminSection>(() =>
    normalizeAdminSection(adminInitialSection)
  );
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  useEffect(() => {
    if (adminInitialSection) {
      setCurrentSection(normalizeAdminSection(adminInitialSection));
      setSelectedEventId(null);
    }
  }, [adminInitialSection]);

  const [isBatchPrintModalOpen, setIsBatchPrintModalOpen] = useState(false);
  const [batchPrintEventId, setBatchPrintEventId] = useState<string | undefined>(undefined);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [emails, setEmails] = useState<TransactionalEmail[]>([]);
  const [unreadClubCount, setUnreadClubCount] = useState<number>(0);

  // New Event Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [newEventArtist, setNewEventArtist] = useState('');
  const [newEventTitle, setNewEventTitle] = useState('');
  const [newEventDate, setNewEventDate] = useState('2026-12-25');
  const [newEventTime, setNewEventTime] = useState('18:00');
  const [newEventVenue, setNewEventVenue] = useState('Palais de la Culture Bernard Binlin-Dadié');
  const [newEventCity, setNewEventCity] = useState('Abidjan');

  const fetchAdminData = useCallback(async () => {
    try {
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const [resStats, resOrders, resEmails] = await Promise.all([
        fetch('/api/admin/overview', { credentials: 'include', headers }),
        fetch('/api/admin/orders', { credentials: 'include', headers }),
        fetch('/api/admin/emails', { credentials: 'include', headers }),
      ]);

      const [dataStats, dataOrders, dataEmails] = await Promise.all([
        resStats.json().catch(() => ({})),
        resOrders.json().catch(() => ({})),
        resEmails.json().catch(() => ({})),
      ]);

      if (dataStats?.success) setStats(dataStats.stats);
      if (dataOrders?.success) setOrders(dataOrders.orders);
      if (dataEmails?.success) setEmails(dataEmails.emails);
    } catch (err) {
      console.warn('Admin data fetch warning', err);
    }
  }, []);

  const refreshUnreadClubCount = useCallback(async () => {
    if (!supabase) return;
    try {
      const { data } = await supabase.from('club_suggestions').select('*');
      if (Array.isArray(data)) {
        const count = (data as ReceptionMessage[]).filter(isMessageUnread).length;
        setUnreadClubCount(count);
      }
    } catch {
      // Non-blocking badge sync
    }
  }, []);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void fetchAdminData();
  }, [events, isSuperAdmin, fetchAdminData]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    void refreshUnreadClubCount();
    if (!supabase) return;
    const channel = supabase
      .channel('admin-sidebar-club-unread')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'club_suggestions' },
        () => {
          void refreshUnreadClubCount();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [isSuperAdmin, refreshUnreadClubCount]);

  useEffect(() => {
    if (!isSuperAdmin) return;
    const onSync = () => {
      void fetchAdminData();
      void refreshEvents(true);
    };
    window.addEventListener('lumareel-store-sync', onSync);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => onSync();
      }
    } catch {
      // Ignore BroadcastChannel unavailability
    }
    return () => {
      window.removeEventListener('lumareel-store-sync', onSync);
      if (bc) bc.close();
    };
  }, [isSuperAdmin, refreshEvents, fetchAdminData]);

  if (!isSuperAdmin) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#050505] px-6 py-16 text-white">
        <div className="w-full max-w-md space-y-6 rounded-xl border border-white/10 bg-[#0b0b0b] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#D4AF37]">
            {currentUser ? <Lock className="h-5 w-5" /> : <Shield className="h-5 w-5" />}
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
              LUMAREEL · Administration
            </p>
            <h1 className="text-xl font-semibold tracking-tight text-white">
              {currentUser ? 'Accès administrateur requis' : 'Connexion administrateur'}
            </h1>
            <p className="text-xs leading-relaxed text-[#a3a3a3]">
              {currentUser
                ? 'Ce compte ne dispose pas des droits administrateur pour accéder à la console de gestion LUMAREEL.'
                : 'Connectez-vous avec votre compte administrateur pour accéder à la console de gestion LUMAREEL.'}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            {!currentUser && (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="w-full rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] cursor-pointer"
              >
                Se connecter
              </button>
            )}
            <button
              type="button"
              onClick={() => setCurrentPage('home')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-white/15 bg-[#141414] px-4 py-2.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Retour au site public</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeEvent = events.find((e) => e.id === selectedEventId);

  const handleSaveEvent = async (updatedEvent: ConcertEvent) => {
    await saveEvent(updatedEvent);
  };

  const handleDeleteEvent = async (eventId: string) => {
    try {
      await deleteEvent(eventId);
      setSelectedEventId(null);
      setCurrentSection('events');
      showToast('Concert supprimé avec succès.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Erreur lors de la suppression.', 'error');
    }
  };

  const handleOpenBatchPrint = (eventId?: string) => {
    setBatchPrintEventId(eventId || selectedEventId || undefined);
    setIsBatchPrintModalOpen(true);
  };

  const handleCreateNewEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEventArtist.trim() || !newEventTitle.trim()) {
      showToast('Le nom de l’artiste et le titre sont obligatoires.', 'error');
      return;
    }

    try {
      const defaultCategories = [
        {
          id: `cat_gp_${Date.now()}`,
          name: 'PASS GP',
          price: 10000,
          currency: 'FCFA' as const,
          quota: 3000,
          sold: 0,
          description: 'Accès fosse générale',
          perks: ['Entrée standard'],
        },
        {
          id: `cat_vip_${Date.now()}`,
          name: 'PASS VIP',
          price: 25000,
          currency: 'FCFA' as const,
          quota: 800,
          sold: 0,
          description: 'Tribune VIP avec place assise et cocktail',
          perks: ['Coupe-file', 'Tribune assise'],
        },
      ];

      const newEvt: ConcertEvent = {
        id: `evt_${Date.now()}`,
        slug: newEventTitle
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, ''),
        artist: newEventArtist.trim(),
        title: newEventTitle.trim(),
        subtitle: `En concert exceptionnel · ${newEventVenue}`,
        date: newEventDate,
        time: newEventTime,
        doorsOpen: '16:30',
        venue: newEventVenue,
        city: newEventCity,
        country: 'Côte d’Ivoire',
        address: newEventVenue,
        description: 'Concert live exceptionnel et performance scénique.',
        artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36__3__e428cb5c.jpeg',
        officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
        bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
        status: 'published',
        isFeatured: true,
        organizerType: 'lumareel',
        organizerName: 'LUMAREEL CO.',
        genre: '',
        platformFeePercent: 0,
        infoline: '+225 01 53 508 210',
        categories: defaultCategories,
      };

      await saveEvent(newEvt);
      showToast(`Concert « ${newEvt.artist} » créé avec succès.`, 'success');
      setIsCreateModalOpen(false);
      setSelectedEventId(newEvt.id);
      setCurrentSection('events');
    } catch (err: any) {
      showToast(err.message || 'Erreur lors de la création du concert.', 'error');
    }
  };

  const handlePreviewPublic = (slug: string) => {
    setSelectedEventSlug(slug);
    setCurrentPage('event_detail');
  };

  return (
    <div className="relative flex min-h-screen bg-[#050505] text-white">
      <AdminSidebar
        currentSection={currentSection}
        onSelectSection={(sec) => {
          setCurrentSection(sec);
          setSelectedEventId(null);
        }}
        selectedEventId={selectedEventId}
        selectedEventTitle={
          activeEvent ? `${activeEvent.artist} — ${activeEvent.title}` : undefined
        }
        onClearSelectedEvent={() => setSelectedEventId(null)}
        eventsCount={events.length}
        ordersCount={orders.length}
        unreadClubCount={unreadClubCount}
        onExitAdmin={() => setCurrentPage('home')}
        isMobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onOpenBatchPrint={() => handleOpenBatchPrint()}
        onOpenScanner={() => setCurrentPage('gate_scanner')}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader
          currentSection={currentSection}
          selectedEventTitle={activeEvent ? activeEvent.artist : undefined}
          onOpenMobileMenu={() => setMobileSidebarOpen(true)}
          onCreateEventClick={
            !selectedEventId
              ? () => {
                  setNewEventArtist('');
                  setNewEventTitle('');
                  setIsCreateModalOpen(true);
                }
              : undefined
          }
          onNavigatePublic={() => setCurrentPage('home')}
          onOpenBatchPrint={() => handleOpenBatchPrint()}
          onOpenScanner={() => setCurrentPage('gate_scanner')}
        />

        <AdminSystemStatusBar />

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-20 sm:px-8 sm:py-8">
          {selectedEventId && activeEvent ? (
            <AdminEventWorkspace
              key={activeEvent.id}
              event={activeEvent}
              orders={orders}
              onBackToEvents={() => {
                setSelectedEventId(null);
                setCurrentSection('events');
              }}
              onSaveEvent={handleSaveEvent}
              onDeleteEvent={handleDeleteEvent}
              onPreviewPublic={handlePreviewPublic}
              showToast={showToast}
              onOpenBatchPrint={handleOpenBatchPrint}
              onRefreshOrders={fetchAdminData}
              onDeliveryComplete={() => {
                setSelectedEventId(null);
                setCurrentSection('overview');
              }}
            />
          ) : (
            <>
              {currentSection === 'overview' && (
                <AdminOverviewView
                  events={events}
                  orders={orders}
                  stats={stats}
                  unreadClubCount={unreadClubCount}
                  onSelectEvent={(eventId) => {
                    setSelectedEventId(eventId);
                    setCurrentSection('events');
                  }}
                  onNavigateSection={(sec) => setCurrentSection(sec)}
                  onNavigatePublicPage={(page) => setCurrentPage(page)}
                  onPreviewEventPublic={handlePreviewPublic}
                  onCreateEvent={() => setIsCreateModalOpen(true)}
                />
              )}

              {currentSection === 'events' && (
                <AdminEventsListView
                  events={events}
                  onSelectEvent={(eventId) => setSelectedEventId(eventId)}
                  onCreateEvent={() => setIsCreateModalOpen(true)}
                  onPreviewPublic={handlePreviewPublic}
                />
              )}

              {currentSection === 'orders' && (
                <AdminOrdersView
                  orders={orders}
                  onOrdersChanged={fetchAdminData}
                  showToast={showToast}
                />
              )}

              {currentSection === 'access' && (
                <AdminAccessView
                  events={events}
                  showToast={showToast}
                  onOpenAgentApp={() => setCurrentPage('access_app')}
                />
              )}

              {currentSection === 'users' && <AdminUsersView showToast={showToast} />}

              {currentSection === 'cms' && <AdminCmsView showToast={showToast} />}

              {currentSection === 'media' && (
                <ClubAdminDashboard onUnreadCountChange={setUnreadClubCount} />
              )}

              {currentSection === 'loyalty' && <AdminLoyaltyView showToast={showToast} />}

              {currentSection === 'membership' && <AdminMembershipView />}

              {currentSection === 'emails' && <AdminEmailsView emails={emails} />}
            </>
          )}
        </main>
      </div>

      {/* Create Event Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-6 py-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
                  Nouvel événement
                </p>
                <h2 className="mt-0.5 text-base font-semibold text-white">
                  Créer un concert officiel
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateNewEvent} className="space-y-4 overflow-y-auto px-6 py-5">
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Nom de l’artiste / Tête d’affiche *
                </label>
                <input
                  type="text"
                  required
                  value={newEventArtist}
                  onChange={(e) => setNewEventArtist(e.target.value)}
                  placeholder="Ex. Nom de l’artiste"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Titre du concert *
                </label>
                <input
                  type="text"
                  required
                  value={newEventTitle}
                  onChange={(e) => setNewEventTitle(e.target.value)}
                  placeholder="Ex. Live au Palais de la Culture"
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Date *</label>
                  <input
                    type="date"
                    required
                    value={newEventDate}
                    onChange={(e) => setNewEventDate(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Heure *</label>
                  <input
                    type="time"
                    required
                    value={newEventTime}
                    onChange={(e) => setNewEventTime(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white tabular-nums focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#d4d4d4]">Ville *</label>
                  <input
                    type="text"
                    required
                    value={newEventCity}
                    onChange={(e) => setNewEventCity(e.target.value)}
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-[#d4d4d4]">
                  Salle / Lieu *
                </label>
                <input
                  type="text"
                  required
                  value={newEventVenue}
                  onChange={(e) => setNewEventVenue(e.target.value)}
                  className="w-full rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-sm text-white focus:border-[#D4AF37]/60 focus:outline-none"
                />
              </div>

              <p className="rounded-md border border-white/10 bg-[#101010] px-3.5 py-2.5 text-xs text-[#a3a3a3] leading-relaxed">
                Une fois créé, la fiche complète du concert s’ouvrira automatiquement pour vous permettre d’importer l’affiche officielle et de configurer vos tarifs et quotas.
              </p>

              <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="rounded-md border border-white/15 bg-[#141414] px-4 py-2 text-xs font-medium text-white hover:bg-[#1c1c1c]"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f]"
                >
                  Créer et ouvrir la fiche
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <TicketBatchPrintModal
        isOpen={isBatchPrintModalOpen}
        onClose={() => setIsBatchPrintModalOpen(false)}
        initialEventId={batchPrintEventId || selectedEventId || undefined}
      />
    </div>
  );
};

const AdminDashboardRecovery: React.FC<{ error: Error }> = ({ error }) => {
  const { events, goBack } = useApp();
  const [printOpen, setPrintOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#050505] p-6 text-white sm:p-10">
      <div className="mx-auto max-w-2xl space-y-5 rounded-xl border border-amber-500/30 bg-[#0b0b0b] p-6 sm:p-8">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
          Console LUMAREEL · Mode de récupération
        </p>
        <h1 className="text-xl font-semibold text-white">Une erreur de rendu est survenue</h1>
        <p className="text-sm text-[#a3a3a3]">
          L’impression des billets reste disponible pendant la résolution du problème.
        </p>
        <div className="rounded-md border border-white/10 bg-black p-3 text-xs text-[#a3a3a3] break-words">
          {error.message || 'Erreur inconnue'}
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => setPrintOpen(true)}
            className="rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f]"
          >
            Ouvrir l’impression des billets
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-md border border-white/15 bg-[#141414] px-4 py-2 text-xs font-medium text-white hover:bg-[#1c1c1c]"
          >
            Recharger la console
          </button>
          <button
            type="button"
            onClick={goBack}
            className="rounded-md border border-white/15 bg-[#141414] px-4 py-2 text-xs font-medium text-white hover:bg-[#1c1c1c]"
          >
            Retour
          </button>
        </div>
        <p className="text-xs text-[#737373] tabular-nums">
          {events.length} événement(s) chargé(s) dans cette session.
        </p>
      </div>
      <TicketBatchPrintModal isOpen={printOpen} onClose={() => setPrintOpen(false)} />
    </div>
  );
};

class AdminDashboardErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[LUMAREEL ADMIN RENDER ERROR]', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return <AdminDashboardRecovery error={this.state.error} />;
    }
    return this.props.children;
  }
}

export const AdminDashboard: React.FC = () => (
  <AdminDashboardErrorBoundary>
    <AdminDashboardContent />
  </AdminDashboardErrorBoundary>
);
