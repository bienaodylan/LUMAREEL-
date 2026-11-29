import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminActivityLog, AdminActivityLogType } from '../../../types';
import { apiFetchJson } from '../../../lib/apiClient';
import {
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  ScrollText,
  Search,
  ShieldAlert,
  Ticket,
  Trash2,
  UserPlus,
} from 'lucide-react';

interface AdminActivityLogsViewProps {
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type FilterCategory = 'all' | 'registrations' | 'purchases' | 'deletions';

const EVENT_BADGE_MAP: Record<
  AdminActivityLogType,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  user_registered: {
    label: 'Inscription',
    badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    icon: UserPlus,
  },
  ticket_purchased: {
    label: 'Achat billet',
    badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    icon: Ticket,
  },
  user_deleted: {
    label: 'Suppression compte',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: Trash2,
  },
  users_purged: {
    label: 'Purge comptes',
    badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    icon: Trash2,
  },
  users_purged_invalid: {
    label: 'Purge e-mails invalides',
    badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    icon: Trash2,
  },
  password_reset: {
    label: 'Mot de passe réinitialisé',
    badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    icon: KeyRound,
  },
  admin_auth_blocked: {
    label: 'Accès admin bloqué',
    badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
    icon: ShieldAlert,
  },
};

export const AdminActivityLogsView: React.FC<AdminActivityLogsViewProps> = ({ showToast }) => {
  const [logs, setLogs] = useState<AdminActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<FilterCategory>('all');
  const [search, setSearch] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetchJson<{
        success: boolean;
        readOnly?: boolean;
        logs: AdminActivityLog[];
      }>('/api/admin/activity-logs?limit=250');
      if (data.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch (err: any) {
      showToast(err?.message || 'Impossible de charger le journal d’activité.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  // Live refresh when store or admin triggers an audited event
  useEffect(() => {
    const onSync = () => void loadLogs();
    window.addEventListener('lumareel-store-sync', onSync);
    let bc: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        bc = new BroadcastChannel('lumareel_live_sync');
        bc.onmessage = () => void loadLogs();
      }
    } catch {}
    return () => {
      window.removeEventListener('lumareel-store-sync', onSync);
      if (bc) bc.close();
    };
  }, [loadLogs]);

  const counts = useMemo(() => {
    let registrations = 0;
    let purchases = 0;
    let deletions = 0;
    for (const log of logs) {
      if (log.type === 'user_registered') registrations += 1;
      else if (log.type === 'ticket_purchased') purchases += 1;
      else deletions += 1;
    }
    return { total: logs.length, registrations, purchases, deletions };
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (category === 'registrations' && log.type !== 'user_registered') return false;
      if (category === 'purchases' && log.type !== 'ticket_purchased') return false;
      if (
        category === 'deletions' &&
        log.type !== 'user_deleted' &&
        log.type !== 'users_purged' &&
        log.type !== 'users_purged_invalid'
      ) {
        return false;
      }
      if (!q) return true;
      return (
        log.target.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        (log.actor || '').toLowerCase().includes(q)
      );
    });
  }, [logs, category, search]);

  const formatTimestamp = (iso: string) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const escapeCsvCell = (raw: unknown): string => {
    const str = String(raw ?? '').replace(/\r?\n/g, ' ');
    const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) {
      showToast('Aucune donnée à exporter en CSV.', 'info');
      return;
    }

    const headers = [
      'ID',
      'Date et Heure',
      'Type',
      'Événement',
      'Utilisateur / Cible',
      'Détails',
      'Acteur',
    ];

    const rows = filteredLogs.map((log) => {
      const label = EVENT_BADGE_MAP[log.type]?.label || log.type;
      return [
        escapeCsvCell(log.id),
        escapeCsvCell(formatTimestamp(log.timestamp)),
        escapeCsvCell(log.type),
        escapeCsvCell(label),
        escapeCsvCell(log.target),
        escapeCsvCell(log.summary),
        escapeCsvCell(log.actor || 'Système'),
      ].join(',');
    });

    const csvContent = `\uFEFF${[headers.map(escapeCsvCell).join(','), ...rows].join('\r\n')}`;
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `lumareel-journal-activite-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(`${filteredLogs.length} événement(s) exporté(s) en CSV.`, 'success');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0b0b0b] border border-white/10 rounded-2xl p-5">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-[10px] font-agrandir-bold uppercase tracking-[0.2em] text-neutral-400">
              AUDIT &amp; TRANSPARENCE
            </p>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-[10px] font-agrandir-semibold text-neutral-300">
              <Lock className="w-2.5 h-2.5" />
              Lecture seule
            </span>
          </div>
          <h2 className="text-xl font-agrandir-extrabold text-white mt-1">
            Journal d’activité ({logs.length})
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            Historique immuable des événements critiques : inscriptions, achats de billets et suppressions manuelles de comptes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredLogs.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs font-agrandir-extrabold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exporter en CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-agrandir-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { id: 'all' as const, label: `Tous (${counts.total})` },
            { id: 'registrations' as const, label: `Inscriptions (${counts.registrations})` },
            { id: 'purchases' as const, label: `Achats billets (${counts.purchases})` },
            { id: 'deletions' as const, label: `Suppressions (${counts.deletions})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-agrandir-semibold transition-colors cursor-pointer ${
                category === tab.id
                  ? 'bg-white text-black font-agrandir-extrabold'
                  : 'bg-[#0b0b0b] text-neutral-400 hover:text-white border border-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher e-mail, acteur, détail…"
            className="w-full bg-[#0b0b0b] border border-white/10 rounded-xl pl-9 pr-3.5 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/30"
          />
        </div>
      </div>

      {/* Read-only Log Table */}
      <div className="bg-[#0b0b0b] border border-white/10 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-neutral-400">
            Chargement du journal d’activité…
          </div>
        ) : filteredLogs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <ScrollText className="w-8 h-8 text-neutral-600 mx-auto" />
            <p className="text-sm font-agrandir-bold text-white">Aucun événement enregistré</p>
            <p className="text-xs text-neutral-400">
              Les nouvelles inscriptions, achats de billets et suppressions de comptes apparaîtront automatiquement ici.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02] text-[10px] font-agrandir-bold uppercase tracking-[0.16em] text-neutral-400">
                  <th className="py-3.5 px-4 sm:px-5 whitespace-nowrap">Date &amp; Heure</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Événement</th>
                  <th className="py-3.5 px-4 whitespace-nowrap">Utilisateur / Cible</th>
                  <th className="py-3.5 px-4">Détails</th>
                  <th className="py-3.5 px-4 sm:px-5 whitespace-nowrap">Acteur</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07] text-xs">
                {filteredLogs.map((log) => {
                  const cfg = EVENT_BADGE_MAP[log.type] || EVENT_BADGE_MAP.user_registered;
                  const Icon = cfg.icon;
                  return (
                    <tr key={log.id} className="hover:bg-white/[0.02] transition-colors">
                      <td className="py-3.5 px-4 sm:px-5 font-mono text-[11px] text-neutral-400 whitespace-nowrap">
                        {formatTimestamp(log.timestamp)}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-agrandir-bold uppercase tracking-wider ${cfg.badgeClass}`}
                        >
                          <Icon className="w-3 h-3 shrink-0" />
                          <span>{cfg.label}</span>
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-agrandir-semibold text-white whitespace-nowrap max-w-[220px] truncate">
                        {log.target}
                      </td>
                      <td className="py-3.5 px-4 text-neutral-300 leading-snug min-w-[240px]">
                        {log.summary}
                      </td>
                      <td className="py-3.5 px-4 sm:px-5 text-neutral-400 whitespace-nowrap max-w-[180px] truncate">
                        {log.actor || 'Système'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
