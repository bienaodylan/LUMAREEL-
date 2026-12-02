import React, { useMemo, useState } from 'react';
import { Order } from '../../../types';
import { getAuthHeaders } from '../../../lib/apiClient';
import { ArrowLeft, Calendar, Loader2, Search, ShoppingBag, Trash2 } from 'lucide-react';

interface AdminOrdersViewProps {
  orders: Order[];
  onOrdersChanged?: () => Promise<void> | void;
  showToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const FAILED_OR_PENDING_STATUSES = new Set(['pending', 'failed', 'cancelled', 'expired']);
const PREVIEW_LIMIT = 8;

type OrderPeriodFilter = 'all' | '7d' | '30d' | 'month' | 'year';

function isOrderInPeriod(order: Order, period: OrderPeriodFilter): boolean {
  if (period === 'all') return true;
  const raw = order.paidAt || order.createdAt;
  if (!raw) return false;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  const diff = now.getTime() - d.getTime();
  if (period === '7d') return diff >= 0 && diff <= 7 * 86400000;
  if (period === '30d') return diff >= 0 && diff <= 30 * 86400000;
  if (period === 'month') return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  if (period === 'year') return d.getFullYear() === now.getFullYear();
  return true;
}

export const AdminOrdersView: React.FC<AdminOrdersViewProps> = ({
  orders,
  onOrdersChanged,
  showToast,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'failed_pending'>('all');
  const [periodFilter, setPeriodFilter] = useState<OrderPeriodFilter>('all');
  const [isFullLedgerOpen, setIsFullLedgerOpen] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const [isCleaning, setIsCleaning] = useState(false);

  const periodOrders = useMemo(
    () => orders.filter((o) => isOrderInPeriod(o, periodFilter)),
    [orders, periodFilter]
  );

  const counts = useMemo(
    () => ({
      all: periodOrders.length,
      completed: periodOrders.filter((o) => o.paymentStatus === 'completed').length,
      failedPending: orders.filter((o) =>
        FAILED_OR_PENDING_STATUSES.has(String(o.paymentStatus || '').toLowerCase())
      ).length,
      failedPendingPeriod: periodOrders.filter((o) =>
        FAILED_OR_PENDING_STATUSES.has(String(o.paymentStatus || '').toLowerCase())
      ).length,
    }),
    [orders, periodOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return periodOrders.filter((ord) => {
      if (statusFilter === 'completed' && ord.paymentStatus !== 'completed') return false;
      if (
        statusFilter === 'failed_pending' &&
        !FAILED_OR_PENDING_STATUSES.has(String(ord.paymentStatus || '').toLowerCase())
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ord.reference.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        ord.customerEmail.toLowerCase().includes(q) ||
        ord.eventTitle.toLowerCase().includes(q)
      );
    });
  }, [periodOrders, statusFilter, search]);

  const visibleOrders = isFullLedgerOpen ? filteredOrders : filteredOrders.slice(0, PREVIEW_LIMIT);

  const totalVolume = useMemo(
    () =>
      periodOrders
        .filter((o) => o.paymentStatus === 'completed')
        .reduce((acc, o) => acc + Number(o.totalAmount || 0), 0),
    [periodOrders]
  );

  const handleCleanupFailedTransactions = async () => {
    setIsCleaning(true);
    try {
      const headers = await getAuthHeaders({ 'Content-Type': 'application/json' });
      const res = await fetch('/api/admin/orders', {
        method: 'DELETE',
        credentials: 'include',
        headers,
        body: JSON.stringify({ mode: 'failed_pending' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || 'Impossible de supprimer les transactions échouées.');
      }
      setConfirmCleanup(false);
      await onOrdersChanged?.();
      showToast?.(
        data.message || `${data.deletedOrders || 0} transaction(s) échouée(s) supprimée(s).`,
        'success'
      );
    } catch (err: any) {
      showToast?.(err?.message || 'Erreur lors de la suppression.', 'error');
    } finally {
      setIsCleaning(false);
    }
  };

  const renderStatusLabel = (status: string) => {
    const s = String(status || '').toLowerCase();
    if (s === 'completed') return { label: 'Payé', cls: 'text-emerald-400' };
    if (s === 'pending') return { label: 'En attente', cls: 'text-[#D4AF37]' };
    if (s === 'failed') return { label: 'Échoué', cls: 'text-red-400' };
    if (s === 'cancelled' || s === 'expired') return { label: 'Annulé', cls: 'text-red-400' };
    return { label: 'Remboursé', cls: 'text-[#a3a3a3]' };
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          {isFullLedgerOpen && (
            <button
              type="button"
              onClick={() => setIsFullLedgerOpen(false)}
              className="mb-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#a3a3a3] hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Retour à l’aperçu condensé
            </button>
          )}
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Pilotage · {isFullLedgerOpen ? 'Registre complet des commandes' : 'Registre des transactions'}
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            {isFullLedgerOpen ? 'Toutes les commandes effectuées' : 'Commandes & Ventes'}
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Les paiements sont confirmés automatiquement après validation par l’agrégateur.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={counts.failedPending === 0 || isCleaning}
            onClick={() => setConfirmCleanup((prev) => !prev)}
            className="inline-flex items-center gap-2 rounded-md border border-red-500/35 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-200 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            <span>Supprimer les paiements échoués ({counts.failedPending})</span>
          </button>

          <div className="rounded-lg border border-white/10 bg-[#0b0b0b] px-4 py-2 text-left sm:text-right shrink-0">
            <p className="text-[11px] text-[#737373]">Volume confirmé</p>
            <p className="text-lg font-semibold text-white tabular-nums">
              {totalVolume.toLocaleString('fr-FR')}{' '}
              <span className="text-xs font-normal text-[#a3a3a3]">FCFA</span>
            </p>
          </div>
        </div>
      </div>

      {/* Inline 2-step confirmation for deleting failed/pending transactions */}
      {confirmCleanup && counts.failedPending > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/25 px-4 py-3.5">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-white">
              Confirmer la suppression des {counts.failedPending} transaction(s) échouée(s) ou en attente ?
            </p>
            <p className="text-[11px] text-[#a3a3a3]">
              Seules les transactions non abouties et leurs billets associés seront supprimés. Les ventes payées ne sont jamais modifiées.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={isCleaning}
              onClick={() => setConfirmCleanup(false)}
              className="rounded-md border border-white/15 bg-[#121212] px-3 py-1.5 text-xs font-medium text-[#d4d4d4] hover:text-white cursor-pointer whitespace-nowrap"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={isCleaning}
              onClick={handleCleanupFailedTransactions}
              className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 disabled:opacity-60 cursor-pointer whitespace-nowrap"
            >
              {isCleaning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Confirmer la suppression</span>
            </button>
          </div>
        </div>
      )}

      {/* Period + Status Filters */}
      <div className="flex flex-col gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Toutes', count: counts.all },
                { id: 'completed', label: 'Confirmées', count: counts.completed },
                { id: 'failed_pending', label: 'Échouées / En attente', count: counts.failedPendingPeriod },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-black'
                      : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span className={`tabular-nums ${active ? 'text-black/70' : 'text-[#737373]'}`}>
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5 text-[#737373]" />
            {(
              [
                { id: 'all', label: 'Tout' },
                { id: '7d', label: '7j' },
                { id: '30d', label: '30j' },
                { id: 'month', label: 'Ce mois' },
                { id: 'year', label: 'Année' },
              ] as const
            ).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriodFilter(p.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                  periodFilter === p.id
                    ? 'bg-[#D4AF37] text-black font-semibold'
                    : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:text-white'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full md:w-80">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Référence, client, concert…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Table */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-white">Aucune commande trouvée</p>
          <p className="text-xs text-[#737373]">
            Les réservations effectuées sur la billetterie publique apparaîtront ici automatiquement.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 bg-[#101010] text-[11px] font-medium text-[#737373]">
                    <th className="px-4 py-3">Référence</th>
                    <th className="px-4 py-3">Client</th>
                    <th className="px-4 py-3">Concert</th>
                    <th className="px-4 py-3 text-right">Billets</th>
                    <th className="px-4 py-3 text-right">Montant</th>
                    <th className="px-4 py-3">Statut</th>
                    <th className="px-4 py-3 text-right">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {visibleOrders.map((ord) => {
                    const statusMeta = renderStatusLabel(ord.paymentStatus);
                    return (
                      <tr key={ord.id} className="transition hover:bg-white/[0.02]">
                        <td className="px-4 py-3.5 font-mono text-white tabular-nums whitespace-nowrap">
                          {ord.reference}
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-white">{ord.customerName}</p>
                          <p className="text-[11px] text-[#737373]">{ord.customerEmail}</p>
                        </td>
                        <td className="px-4 py-3.5">
                          <p className="font-medium text-white">{ord.eventTitle}</p>
                          <p className="text-[11px] text-[#737373]">{ord.categoryName}</p>
                        </td>
                        <td className="px-4 py-3.5 text-right text-white tabular-nums">
                          {ord.quantity}
                        </td>
                        <td className="px-4 py-3.5 text-right font-semibold text-white tabular-nums whitespace-nowrap">
                          {Number(ord.totalAmount || 0).toLocaleString('fr-FR')} {ord.currency}
                        </td>
                        <td className="px-4 py-3.5 whitespace-nowrap">
                          <span className={`font-medium ${statusMeta.cls}`}>
                            {statusMeta.label}
                          </span>
                          {ord.paymentProvider && (
                            <span className="ml-1.5 text-[#737373] uppercase text-[10px]">
                              · {ord.paymentProvider}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right text-[#a3a3a3] tabular-nums whitespace-nowrap">
                          {new Date(ord.createdAt).toLocaleDateString('fr-FR', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {!isFullLedgerOpen && filteredOrders.length > PREVIEW_LIMIT && (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-white/10 bg-[#0b0b0b] px-4 py-3">
              <p className="text-xs text-[#a3a3a3] tabular-nums">
                Affichage de {visibleOrders.length} sur {filteredOrders.length} commande(s).
              </p>
              <button
                type="button"
                onClick={() => setIsFullLedgerOpen(true)}
                className="rounded-md bg-white px-4 py-1.5 text-xs font-semibold text-black hover:bg-[#e5e5e5] cursor-pointer whitespace-nowrap"
              >
                Voir plus ({filteredOrders.length})
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
