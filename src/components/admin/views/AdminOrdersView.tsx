import React, { useMemo, useState } from 'react';
import { Order } from '../../../types';
import { Search, ShoppingBag } from 'lucide-react';

interface AdminOrdersViewProps {
  orders: Order[];
}

export const AdminOrdersView: React.FC<AdminOrdersViewProps> = ({ orders }) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'pending' | 'refunded'>(
    'all'
  );

  const counts = useMemo(
    () => ({
      all: orders.length,
      completed: orders.filter((o) => o.paymentStatus === 'completed').length,
      pending: orders.filter((o) => o.paymentStatus === 'pending').length,
    }),
    [orders]
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((ord) => {
      if (statusFilter !== 'all' && ord.paymentStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        ord.reference.toLowerCase().includes(q) ||
        ord.customerName.toLowerCase().includes(q) ||
        ord.customerEmail.toLowerCase().includes(q) ||
        ord.eventTitle.toLowerCase().includes(q)
      );
    });
  }, [orders, statusFilter, search]);

  const totalVolume = useMemo(
    () =>
      orders
        .filter((o) => o.paymentStatus === 'completed')
        .reduce((acc, o) => acc + o.totalAmount, 0),
    [orders]
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Pilotage · Registre des transactions
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Commandes &amp; Ventes
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Suivez en direct les commandes de billets émises depuis le site public.
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] px-4 py-2.5 text-left sm:text-right shrink-0">
          <p className="text-[11px] text-[#737373]">Volume confirmé</p>
          <p className="text-lg font-semibold text-white tabular-nums">
            {totalVolume.toLocaleString('fr-FR')}{' '}
            <span className="text-xs font-normal text-[#a3a3a3]">FCFA</span>
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Toutes', count: counts.all },
              { id: 'completed', label: 'Confirmées', count: counts.completed },
              { id: 'pending', label: 'En attente', count: counts.pending },
            ] as const
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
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

        <div className="relative w-full md:w-72">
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
                {filteredOrders.map((ord) => (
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
                      {ord.totalAmount.toLocaleString('fr-FR')} {ord.currency}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span
                        className={`font-medium ${
                          ord.paymentStatus === 'completed'
                            ? 'text-emerald-400'
                            : ord.paymentStatus === 'pending'
                              ? 'text-[#D4AF37]'
                              : 'text-red-400'
                        }`}
                      >
                        {ord.paymentStatus === 'completed'
                          ? 'Payé'
                          : ord.paymentStatus === 'pending'
                            ? 'En attente'
                            : 'Remboursé'}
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
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
