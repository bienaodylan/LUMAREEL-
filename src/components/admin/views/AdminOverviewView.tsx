import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ConcertEvent, Order, AdminStats } from '../../../types';
import { PageView } from '../../../context/AppContext';
import { AdminSection } from '../AdminSidebar';
import { apiFetchJson } from '../../../lib/apiClient';
import {
  ArrowRight,
  Calendar,
  Camera,
  CheckCircle2,
  Crown,
  ExternalLink,
  Film,
  Gift,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Ticket,
  Users,
} from 'lucide-react';

interface ProductionReadinessCheck {
  id: string;
  label: string;
  ready: boolean;
  detail: string;
}

interface ProductionReadinessReport {
  readyCount: number;
  totalCount: number;
  allReady: boolean;
  usersCount: number;
  checks: ProductionReadinessCheck[];
}

type PeriodFilter = 'all' | '7d' | '30d' | 'week' | 'month' | 'year';

const PERIOD_OPTIONS: Array<{ id: PeriodFilter; label: string }> = [
  { id: 'all', label: 'Tout' },
  { id: '7d', label: '7 derniers jours' },
  { id: '30d', label: '30 derniers jours' },
  { id: 'week', label: 'Cette semaine' },
  { id: 'month', label: 'Ce mois' },
  { id: 'year', label: 'Cette année' },
];

function isOrderInPeriod(order: Order, period: PeriodFilter): boolean {
  if (period === 'all') return true;
  const rawDate = order.paidAt || order.createdAt;
  if (!rawDate) return false;
  const dt = new Date(rawDate);
  if (Number.isNaN(dt.getTime())) return false;

  const now = new Date();
  const diffMs = now.getTime() - dt.getTime();
  if (period === '7d') return diffMs >= 0 && diffMs <= 7 * 24 * 60 * 60 * 1000;
  if (period === '30d') return diffMs >= 0 && diffMs <= 30 * 24 * 60 * 60 * 1000;
  if (period === 'week') {
    const startOfWeek = new Date(now);
    const day = startOfWeek.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    startOfWeek.setDate(startOfWeek.getDate() - diffToMonday);
    startOfWeek.setHours(0, 0, 0, 0);
    return dt >= startOfWeek;
  }
  if (period === 'month') {
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }
  if (period === 'year') {
    return dt.getFullYear() === now.getFullYear();
  }
  return true;
}

interface AdminOverviewViewProps {
  events: ConcertEvent[];
  orders: Order[];
  stats: AdminStats | null;
  unreadClubCount?: number;
  onSelectEvent: (eventId: string) => void;
  onNavigateSection: (section: AdminSection) => void;
  onNavigatePublicPage: (page: PageView) => void;
  onPreviewEventPublic: (slug: string) => void;
  onCreateEvent: () => void;
}

export const AdminOverviewView: React.FC<AdminOverviewViewProps> = ({
  events,
  orders,
  stats,
  unreadClubCount = 0,
  onSelectEvent,
  onNavigateSection,
  onNavigatePublicPage,
  onPreviewEventPublic,
  onCreateEvent,
}) => {
  const [readiness, setReadiness] = useState<ProductionReadinessReport | null>(null);
  const [loadingReadiness, setLoadingReadiness] = useState(false);
  const [period, setPeriod] = useState<PeriodFilter>('all');

  const loadReadiness = useCallback(async () => {
    setLoadingReadiness(true);
    try {
      const data = await apiFetchJson<ProductionReadinessReport & { success: boolean }>(
        '/api/admin/production-readiness'
      );
      if (data?.success && Array.isArray(data.checks)) {
        setReadiness({
          readyCount: data.readyCount,
          totalCount: data.totalCount,
          allReady: data.allReady,
          usersCount: data.usersCount,
          checks: data.checks,
        });
      }
    } catch {
      // Non-blocking check
    } finally {
      setLoadingReadiness(false);
    }
  }, []);

  useEffect(() => {
    void loadReadiness();
  }, [loadReadiness]);

  const allCompletedOrders = useMemo(
    () => orders.filter((o) => o.paymentStatus === 'completed'),
    [orders]
  );

  const periodCompletedOrders = useMemo(
    () => allCompletedOrders.filter((o) => isOrderInPeriod(o, period)),
    [allCompletedOrders, period]
  );

  // Calcul direct sur les commandes confirmées réelles de la base de données
  const periodRevenue = useMemo(
    () => periodCompletedOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0),
    [periodCompletedOrders]
  );

  const periodTicketsIssued = useMemo(
    () =>
      periodCompletedOrders.reduce(
        (sum, o) => sum + Math.max(Number(o.quantity || 0), Array.isArray(o.tickets) ? o.tickets.length : 0),
        0
      ),
    [periodCompletedOrders]
  );

  const allTimeTicketsIssued = useMemo(() => {
    const fromOrders = allCompletedOrders.reduce(
      (sum, o) => sum + Math.max(Number(o.quantity || 0), Array.isArray(o.tickets) ? o.tickets.length : 0),
      0
    );
    const fromCategories = events.reduce(
      (acc, evt) => acc + (evt.categories || []).reduce((catAcc, cat) => catAcc + Number(cat.sold || 0), 0),
      0
    );
    return Math.max(fromOrders, fromCategories);
  }, [allCompletedOrders, events]);

  const totalQuota = useMemo(
    () =>
      events.reduce(
        (acc, evt) => acc + (evt.categories || []).reduce((catAcc, cat) => catAcc + Number(cat.quota || 0), 0),
        0
      ),
    [events]
  );

  const displayedRevenue =
    period === 'all'
      ? Math.max(periodRevenue, Number(stats?.confirmedRevenueXof || 0))
      : periodRevenue;

  const displayedTickets =
    period === 'all'
      ? Math.max(periodTicketsIssued, allTimeTicketsIssued, Number(stats?.ticketsSold || 0))
      : periodTicketsIssued;

  const globalFillRate =
    totalQuota > 0
      ? Math.min(100, Math.round(((period === 'all' ? displayedTickets : periodTicketsIssued) / totalQuota) * 100))
      : 0;

  const publishedEvents = events.filter((e) => e.status === 'published');

  // Agrégation réelle par concert à partir des commandes confirmées
  const eventMetricsMap = useMemo(() => {
    const map = new Map<string, { sold: number; revenue: number; ordersCount: number }>();
    for (const evt of events) {
      const evtOrders = periodCompletedOrders.filter(
        (o) => o.eventId === evt.id || (o.eventTitle && o.eventTitle === evt.title)
      );
      const orderSold = evtOrders.reduce(
        (sum, o) => sum + Math.max(Number(o.quantity || 0), Array.isArray(o.tickets) ? o.tickets.length : 0),
        0
      );
      const orderRevenue = evtOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
      const catSold = (evt.categories || []).reduce((s, c) => s + Number(c.sold || 0), 0);
      const catRevenue = (evt.categories || []).reduce(
        (s, c) => s + Number(c.sold || 0) * Number(c.price || 0),
        0
      );
      map.set(evt.id, {
        sold: period === 'all' ? Math.max(orderSold, catSold) : orderSold,
        revenue: period === 'all' ? Math.max(orderRevenue, catRevenue) : orderRevenue,
        ordersCount: evtOrders.length,
      });
    }
    return map;
  }, [events, periodCompletedOrders, period]);

  const publicConnections: Array<{
    title: string;
    description: string;
    adminSection: AdminSection;
    publicPage: PageView;
    publicLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    meta?: string;
  }> = [
    {
      title: 'Accueil & Concerts',
      description: 'Programmation officielle, billetterie et bannière d’accueil.',
      adminSection: 'events',
      publicPage: 'home',
      publicLabel: 'Voir Accueil',
      icon: Ticket,
      meta: `${publishedEvents.length} publié(s)`,
    },
    {
      title: 'Backstage & Souvenirs',
      description: 'Vidéos Backstage, albums photo officiels, collections et messages membres.',
      adminSection: 'media',
      publicPage: 'backstage',
      publicLabel: 'Voir Backstage',
      icon: Film,
      meta: unreadClubCount > 0 ? `${unreadClubCount} non lu(s)` : 'Synchronisé',
    },
    {
      title: 'LUMARÉEL Black Card',
      description: 'Page LUMARÉEL Black Card publique, tarifs, visuels et cartes actives.',
      adminSection: 'cms',
      publicPage: 'member_card',
      publicLabel: 'Voir LUMARÉEL Black Card',
      icon: Sliders,
      meta: 'CMS en direct',
    },
    {
      title: 'Les Privilèges',
      description: 'Défis, parrainage, surprises, ventes flash et Gift Points.',
      adminSection: 'loyalty',
      publicPage: 'rewards',
      publicLabel: 'Voir Les Privilèges',
      icon: Gift,
      meta: 'Actif',
    },
  ];

  const recentConfirmedPreview = periodCompletedOrders.slice(0, 8);

  return (
    <div className="space-y-8">
      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Pilotage · Vue d’ensemble LUMAREEL CO.
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">Tableau de bord</h1>
          <p className="text-sm text-[#a3a3a3]">
            Indicateurs calculés en direct à partir de vos commandes confirmées et de vos concerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onNavigatePublicPage('home')}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Ouvrir le site public
          </button>
          <button
            type="button"
            onClick={onCreateEvent}
            className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Nouveau concert
          </button>
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs text-[#a3a3a3]">
          <Calendar className="h-3.5 w-3.5 text-[#D4AF37] shrink-0" />
          <span>Période d’analyse :</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PERIOD_OPTIONS.map((opt) => {
            const active = period === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-black font-semibold'
                    : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Column Real KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-2">
          <p className="text-xs text-[#a3a3a3]">Chiffre d’affaires billetterie</p>
          <p className="text-2xl font-semibold text-white tabular-nums">
            {displayedRevenue.toLocaleString('fr-FR')}{' '}
            <span className="text-xs font-normal text-[#737373]">FCFA</span>
          </p>
          <p className="text-xs text-[#737373] tabular-nums">
            {periodCompletedOrders.length} commande{periodCompletedOrders.length > 1 ? 's' : ''} confirmée
            {periodCompletedOrders.length > 1 ? 's' : ''}
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-2">
          <p className="text-xs text-[#a3a3a3]">Billets émis</p>
          <p className="text-2xl font-semibold text-white tabular-nums">
            {displayedTickets.toLocaleString('fr-FR')}
          </p>
          <p className="text-xs text-[#737373] tabular-nums">
            Taux de remplissage global : {globalFillRate}% ({totalQuota.toLocaleString('fr-FR')} places)
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-2">
          <p className="text-xs text-[#a3a3a3]">Concerts en ligne</p>
          <p className="text-2xl font-semibold text-white tabular-nums">
            {publishedEvents.length}{' '}
            <span className="text-xs font-normal text-[#737373]">/ {events.length}</span>
          </p>
          <button
            type="button"
            onClick={() => onNavigateSection('events')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
          >
            Gérer les concerts
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-2">
          <p className="text-xs text-[#a3a3a3]">Utilisateurs inscrits</p>
          <p className="text-2xl font-semibold text-white tabular-nums">
            {readiness ? readiness.usersCount.toLocaleString('fr-FR') : '—'}
          </p>
          <button
            type="button"
            onClick={() => onNavigateSection('users')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#D4AF37] hover:underline cursor-pointer"
          >
            Voir les comptes
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Active Concerts Table with Real Reconciled Revenue */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Concerts &amp; recettes billetterie</h2>
            <p className="text-xs text-[#737373] mt-0.5">
              Ouvrez la fiche d’un concert pour voir le détail de ses commandes validées et sa recette.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('events')}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121212] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Tout afficher
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {events.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-3">
            <p className="text-sm font-medium text-white">Aucun concert configuré</p>
            <p className="text-xs text-[#737373]">
              Créez votre premier événement pour ouvrir les ventes sur le site public.
            </p>
            <button
              type="button"
              onClick={onCreateEvent}
              className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black hover:bg-[#e3c04f] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Créer un concert
            </button>
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
            <div className="divide-y divide-white/10">
              {events.slice(0, 8).map((evt) => {
                const metrics = eventMetricsMap.get(evt.id) || { sold: 0, revenue: 0, ordersCount: 0 };
                const quota = (evt.categories || []).reduce((s, c) => s + Number(c.quota || 0), 0);
                const fillPct = quota > 0 ? Math.min(100, Math.round((metrics.sold / quota) * 100)) : 0;

                return (
                  <div
                    key={evt.id}
                    className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 transition hover:bg-white/[0.02]"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <img
                        src={evt.officialPoster || evt.bannerImage || '/assets/logo-lumareel.png'}
                        alt={evt.title}
                        className="h-12 w-12 shrink-0 rounded-md border border-white/10 object-cover bg-black"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <h3 className="truncate text-sm font-semibold text-white">
                            {evt.artist} — {evt.title}
                          </h3>
                          <span
                            className={`text-xs font-medium ${
                              evt.status === 'published'
                                ? 'text-emerald-400'
                                : evt.status === 'draft'
                                  ? 'text-[#D4AF37]'
                                  : 'text-[#737373]'
                            }`}
                          >
                            {evt.status === 'published'
                              ? 'Publié'
                              : evt.status === 'draft'
                                ? 'Brouillon'
                                : 'Clôturé'}
                          </span>
                        </div>
                        <p className="text-xs text-[#a3a3a3] truncate tabular-nums">
                          {evt.date} · {evt.venue} · {metrics.ordersCount} commande(s) ·{' '}
                          {metrics.sold.toLocaleString('fr-FR')} / {quota.toLocaleString('fr-FR')} billets ({fillPct}%) ·{' '}
                          <span className="text-white font-semibold">
                            {metrics.revenue.toLocaleString('fr-FR')} FCFA
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => onPreviewEventPublic(evt.slug)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Voir sur le site
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectEvent(evt.id)}
                        className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Ouvrir la fiche
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Recent Confirmed Orders Preview (capped at 8 + Voir plus) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-white">Dernières ventes confirmées</h2>
            <p className="text-xs text-[#737373] mt-0.5 tabular-nums">
              Affichage limité aux {Math.min(8, periodCompletedOrders.length)} dernières sur{' '}
              {periodCompletedOrders.length} commande(s) confirmée(s).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateSection('orders')}
            className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Voir plus ({orders.length})
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentConfirmedPreview.length === 0 ? (
          <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-8 text-center text-xs text-[#737373]">
            Aucune vente confirmée sur cette période.
          </div>
        ) : (
          <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-[#101010] text-[11px] font-medium text-[#737373]">
                    <th className="px-4 py-2.5">Référence</th>
                    <th className="px-4 py-2.5">Client</th>
                    <th className="px-4 py-2.5">Concert</th>
                    <th className="px-4 py-2.5 text-right">Billets</th>
                    <th className="px-4 py-2.5 text-right">Montant</th>
                    <th className="px-4 py-2.5 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {recentConfirmedPreview.map((ord) => (
                    <tr key={ord.id} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-3 font-mono text-white tabular-nums whitespace-nowrap">
                        {ord.reference}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-white truncate max-w-[180px]">{ord.customerName}</p>
                        <p className="text-[11px] text-[#737373] truncate max-w-[180px]">{ord.customerEmail}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-white truncate max-w-[200px]">{ord.eventTitle}</p>
                        <p className="text-[11px] text-[#737373]">{ord.categoryName}</p>
                      </td>
                      <td className="px-4 py-3 text-right text-white tabular-nums">{ord.quantity}</td>
                      <td className="px-4 py-3 text-right font-semibold text-white tabular-nums whitespace-nowrap">
                        {Number(ord.totalAmount || 0).toLocaleString('fr-FR')} {ord.currency || 'FCFA'}
                      </td>
                      <td className="px-4 py-3 text-right text-[#a3a3a3] tabular-nums whitespace-nowrap">
                        {new Date(ord.paidAt || ord.createdAt).toLocaleDateString('fr-FR', {
                          day: '2-digit',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Direct Public Site Connections */}
      <div className="space-y-3">
        <div>
          <h2 className="text-base font-semibold text-white">Connexions au site public</h2>
          <p className="text-xs text-[#737373] mt-0.5">
            Chaque espace ci-dessous est directement synchronisé avec la page publique correspondante.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {publicConnections.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex flex-col justify-between gap-4 rounded-lg border border-white/10 bg-[#0b0b0b] p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#141414] text-[#D4AF37]">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                      <p className="mt-1 text-xs text-[#a3a3a3] leading-relaxed">
                        {item.description}
                      </p>
                    </div>
                  </div>
                  {item.meta && (
                    <span className="text-xs text-[#737373] whitespace-nowrap shrink-0 tabular-nums">
                      {item.meta}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3.5">
                  <button
                    type="button"
                    onClick={() => onNavigateSection(item.adminSection)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-white px-3 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Administrer
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => onNavigatePublicPage(item.publicPage)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {item.publicLabel}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Quick Shortcuts & Production Health */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-white">Raccourcis rapides</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {(
              [
                { label: 'LUMARÉEL ACCESS', section: 'access' as AdminSection, icon: ShieldCheck },
                { label: 'Commandes & Ventes', section: 'orders' as AdminSection, icon: ShoppingBag },
                { label: 'LUMARÉEL Black Card', section: 'membership' as AdminSection, icon: Crown },
                { label: 'Comptes utilisateurs', section: 'users' as AdminSection, icon: Users },
                { label: 'Souvenirs & Backstage', section: 'media' as AdminSection, icon: Camera },
              ] as const
            ).map((sc) => {
              const Icon = sc.icon;
              return (
                <button
                  key={sc.section}
                  type="button"
                  onClick={() => onNavigateSection(sc.section)}
                  className="flex items-center justify-between gap-2 rounded-md border border-white/10 bg-[#121212] px-3.5 py-2.5 text-left text-xs font-medium text-white transition hover:border-white/25 hover:bg-[#181818] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0 truncate">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[#D4AF37]" />
                    <span className="truncate">{sc.label}</span>
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#737373]" />
                </button>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0b0b0b] p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white">Conformité production</h2>
              <p className="text-xs text-[#737373] mt-0.5 tabular-nums">
                {readiness
                  ? `${readiness.readyCount} / ${readiness.totalCount} services prêts`
                  : 'Vérification des services en cours…'}
              </p>
            </div>
            <button
              type="button"
              disabled={loadingReadiness}
              onClick={() => void loadReadiness()}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white hover:border-white/30 disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingReadiness ? 'animate-spin' : ''}`} />
              Vérifier
            </button>
          </div>

          {readiness && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {readiness.checks.map((chk) => (
                <div
                  key={chk.id}
                  className="flex items-start justify-between gap-2 rounded-md border border-white/10 bg-[#111111] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white truncate">{chk.label}</p>
                    <p className="text-[11px] text-[#737373] mt-0.5 leading-snug">{chk.detail}</p>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] font-medium ${
                      chk.ready ? 'text-emerald-400' : 'text-[#D4AF37]'
                    }`}
                  >
                    {chk.ready ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    ) : (
                      'À vérifier'
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
