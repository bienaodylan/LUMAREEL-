import React, { useState } from 'react';
import { Order } from '../../../types';
import { Search, Trash2, Loader2 } from 'lucide-react';
import { getAuthHeaders } from '../../../lib/apiClient';

interface AdminOrdersViewProps {
  orders: Order[];
  onOrdersChanged?: () => Promise<void> | void;
  showToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminOrdersView: React.FC<AdminOrdersViewProps> = ({
  orders,
  onOrdersChanged,
  showToast,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'pending' | 'refunded'>('all');
  const [isPurging, setIsPurging] = useState(false);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);
  const [confirmMode, setConfirmMode] = useState<'test' | 'all' | null>(null);

  const handleDeleteRequest = async (payload: { orderId?: string; mode?: 'test' | 'all' }) => {
    try {
      if (payload.orderId) setDeletingOrderId(payload.orderId);
      else setIsPurging(true);

      const headers = await getAuthHeaders(
        { 'Content-Type': 'application/json' },
        { requireAdminKey: true }
      );
      const res = await fetch('/api/admin/orders', {
        method: 'DELETE',
        credentials: 'include',
        headers,
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        showToast?.(data?.error || 'Impossible de supprimer les billets.', 'error');
        return;
      }
      showToast?.(data?.message || 'Billets supprimés avec succès.', 'success');
      setConfirmMode(null);
      await onOrdersChanged?.();
    } catch {
      showToast?.('Erreur réseau lors de la suppression.', 'error');
    } finally {
      setIsPurging(false);
      setDeletingOrderId(null);
    }
  };

  const filteredOrders = orders.filter((ord) => {
    const q = search.toLowerCase();
    const matchesSearch =
      q === '' ||
      ord.reference.toLowerCase().includes(q) ||
      ord.customerName.toLowerCase().includes(q) ||
      ord.customerEmail.toLowerCase().includes(q) ||
      ord.eventTitle.toLowerCase().includes(q);

    const matchesStatus =
      statusFilter === 'all' || ord.paymentStatus === statusFilter;

    return matchesSearch && matchesStatus;
  });

  const totalVolume = orders
    .filter((o) => o.paymentStatus === 'completed')
    .reduce((acc, o) => acc + o.totalAmount, 0);

  return (
    <div className="space-y-6 select-none">
      
      {/* 1. Header & Quick Stat */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[10px] font-agrandir-semibold tracking-[0.25em] text-white uppercase mb-1">
            REGISTRE DES TRANSACTIONS
          </div>
          <h1 className="font-agrandir-extrabold text-2xl sm:text-3xl text-white tracking-tight uppercase">
            COMMANDES &amp; VENTES ({orders.length})
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={isPurging}
            onClick={() => setConfirmMode('test')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 hover:bg-rose-500/20 text-xs font-agrandir-semibold transition-colors cursor-pointer disabled:opacity-50"
          >
            {isPurging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
            <span>Supprimer billets de test</span>
          </button>

          <div className="bg-[#0c0c0c] border border-white/10 rounded-2xl px-5 py-3 text-right">
            <div className="text-[10px] text-[#888] uppercase font-agrandir-semibold">Volume Total Encaissé</div>
            <div className="font-agrandir-extrabold text-xl text-white">
              {totalVolume.toLocaleString()} <span className="text-xs text-white">FCFA</span>
            </div>
          </div>
        </div>
      </div>

      {confirmMode && (
        <div className="bg-rose-950/30 border border-rose-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-rose-200 font-agrandir-regular">
            {confirmMode === 'test'
              ? 'Supprimer toutes les commandes et billets de test (en attente, montant 0 FCFA ou comptes fictifs) dans la base de données ?'
              : 'Supprimer définitivement toutes les commandes et tous les billets ?'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmMode(null)}
              className="px-3.5 py-2 rounded-lg bg-white/10 text-white text-xs font-agrandir-semibold hover:bg-white/15 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={isPurging}
              onClick={() => handleDeleteRequest({ mode: confirmMode })}
              className="px-4 py-2 rounded-lg bg-rose-500 text-white text-xs font-agrandir-bold hover:bg-rose-400 cursor-pointer disabled:opacity-50"
            >
              {isPurging ? 'Suppression...' : 'Confirmer la suppression'}
            </button>
          </div>
        </div>
      )}

      {/* 2. Filtres & Recherche */}
      <div className="bg-[#0c0c0c] border border-white/10 rounded-2xl p-4 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 scrollbar-none">
          <button
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-agrandir-semibold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'all'
                ? 'bg-white text-black font-agrandir-extrabold'
                : 'text-[#888] hover:text-white hover:bg-white/5'
            }`}
          >
            Toutes ({orders.length})
          </button>
          <button
            onClick={() => setStatusFilter('completed')}
            className={`px-3 py-1.5 rounded-lg text-xs font-agrandir-semibold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'completed'
                ? 'bg-white text-black font-agrandir-extrabold'
                : 'text-[#888] hover:text-white hover:bg-white/5'
            }`}
          >
            Confirmées ({orders.filter(o => o.paymentStatus === 'completed').length})
          </button>
          <button
            onClick={() => setStatusFilter('pending')}
            className={`px-3 py-1.5 rounded-lg text-xs font-agrandir-semibold transition-all cursor-pointer whitespace-nowrap ${
              statusFilter === 'pending'
                ? 'bg-white text-black font-agrandir-extrabold'
                : 'text-[#888] hover:text-white hover:bg-white/5'
            }`}
          >
            En attente ({orders.filter(o => o.paymentStatus === 'pending').length})
          </button>
        </div>

        <div className="relative min-w-[280px]">
          <Search className="w-4 h-4 text-[#777] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher réf, client, concert..."
            className="w-full bg-[#161616] border border-white/10 rounded-xl pl-10 pr-4 py-2 text-xs text-white placeholder-[#555] focus:outline-none focus:border-white font-agrandir-regular"
          />
        </div>
      </div>

      {/* 3. Table des Commandes */}
      <div className="bg-[#0c0c0c] border border-white/10 rounded-3xl overflow-hidden shadow-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-agrandir-regular">
            <thead>
              <tr className="border-b border-white/10 bg-[#121212] text-[10px] text-[#777] uppercase tracking-wider">
                <th className="py-4 px-6">Référence</th>
                <th className="py-4 px-4">Client / Contact</th>
                <th className="py-4 px-4">Concert / Catégorie</th>
                <th className="py-4 px-4">Places</th>
                <th className="py-4 px-4 text-right">Montant</th>
                <th className="py-4 px-4">Paiement</th>
                <th className="py-4 px-4 text-right">Date</th>
                <th className="py-4 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-16 text-center text-[#666]">
                    Aucune commande trouvée.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-4 px-6 font-mono font-bold text-white">
                      {ord.reference}
                    </td>

                    <td className="py-4 px-4">
                      <div className="text-white font-agrandir-bold">{ord.customerName}</div>
                      <div className="text-[11px] text-[#888]">{ord.customerEmail}</div>
                      {ord.customerPhone && (
                        <div className="text-[10px] text-[#666] font-mono">{ord.customerPhone}</div>
                      )}
                    </td>

                    <td className="py-4 px-4">
                      <div className="text-white font-agrandir-bold truncate max-w-xs">{ord.eventTitle}</div>
                      <div className="text-[11px] text-white">{ord.categoryName}</div>
                    </td>

                    <td className="py-4 px-4 font-mono text-white font-bold">
                      {ord.quantity} billet(s)
                    </td>

                    <td className="py-4 px-4 text-right font-agrandir-extrabold text-white text-sm">
                      {ord.totalAmount.toLocaleString()} <span className="text-[10px] text-white">FCFA</span>
                    </td>

                    <td className="py-4 px-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-agrandir-bold uppercase ${
                        ord.paymentStatus === 'completed'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                      }`}>
                        {ord.paymentStatus === 'completed' ? 'Payé' : 'En attente'}
                      </span>
                    </td>

                    <td className="py-4 px-4 text-right text-[#777] text-[11px] font-mono">
                      {new Date(ord.createdAt).toLocaleDateString('fr-FR')} {new Date(ord.createdAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                    </td>

                    <td className="py-4 px-4 text-right">
                      <button
                        type="button"
                        disabled={deletingOrderId === ord.id}
                        onClick={() => handleDeleteRequest({ orderId: ord.id })}
                        title="Supprimer cette commande et ses billets"
                        className="inline-flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 text-[#888] hover:text-rose-400 hover:border-rose-500/40 hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-40"
                      >
                        {deletingOrderId === ord.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  );
};
