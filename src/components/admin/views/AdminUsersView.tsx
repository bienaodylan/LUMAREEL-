import React, { useEffect, useMemo, useState } from 'react';
import { User } from '../../../types';
import { apiFetchJson, emitStoreSync } from '../../../lib/apiClient';
import {
  Shield,
  Trash2,
  Users,
  RefreshCw,
  Mail,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Search,
  X,
} from 'lucide-react';

interface AdminUserRow extends User {
  emailValid?: boolean;
  emailInvalidReason?: string;
}

interface AdminUsersViewProps {
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({ showToast }) => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgingInvalid, setPurgingInvalid] = useState(false);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const data = await apiFetchJson<{ success: boolean; users: AdminUserRow[] }>('/api/admin/users');
      if (data.success && Array.isArray(data.users)) {
        setUsers(data.users);
      }
    } catch (err: any) {
      showToast(err?.message || 'Impossible de charger les comptes.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsers();
  }, []);

  const handleDeleteUser = async (user: AdminUserRow) => {
    setBusyId(user.id);
    try {
      await apiFetchJson(`/api/admin/users/${encodeURIComponent(user.id)}`, { method: 'DELETE' });
      setUsers((prev) => prev.filter((u) => u.id !== user.id));
      emitStoreSync('user_deleted');
      showToast(`Compte ${user.email} supprimé.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de la suppression.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handlePurgeInvalidEmails = async () => {
    setPurgingInvalid(true);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        deletedCount: number;
        message: string;
      }>('/api/admin/users/purge-invalid', { method: 'POST' });
      await loadUsers();
      emitStoreSync('users_purged_invalid');
      showToast(
        res.message ||
          (res.deletedCount > 0
            ? `${res.deletedCount} utilisateur(s) avec e-mail invalide supprimé(s).`
            : 'Aucun utilisateur avec e-mail invalide détecté.'),
        res.deletedCount > 0 ? 'success' : 'info'
      );
    } catch (err: any) {
      showToast(err?.message || 'Impossible de purger les e-mails invalides.', 'error');
    } finally {
      setPurgingInvalid(false);
    }
  };

  const handlePurgeOthers = async () => {
    setPurging(true);
    try {
      const res = await apiFetchJson<{ success: boolean; deletedCount: number; message: string }>(
        '/api/admin/users',
        { method: 'DELETE' }
      );
      setConfirmPurge(false);
      await loadUsers();
      emitStoreSync('users_purged');
      showToast(res.message || 'Tous les autres utilisateurs ont été supprimés.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Impossible de purger les utilisateurs.', 'error');
    } finally {
      setPurging(false);
    }
  };

  const nonAdminCount = users.filter((u) => u.role !== 'super_admin').length;
  const invalidEmailCount = users.filter((u) => u.role !== 'super_admin' && u.emailValid === false).length;

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const email = String(u.email || '').toLowerCase();
      const username = String(u.username || '').toLowerCase();
      const name = String(u.name || '').toLowerCase();
      return email.includes(q) || username.includes(q) || name.includes(q);
    });
  }, [users, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[#0b0b0b] border border-white/10 rounded-2xl p-5">
        <div>
          <p className="text-[10px] font-agrandir-bold uppercase tracking-[0.2em] text-neutral-400">
            COMPTES RÉELS INSCRITS
          </p>
          <h2 className="text-xl font-agrandir-extrabold text-white mt-1">
            Utilisateurs ({users.length})
          </h2>
          <p className="text-xs text-neutral-400 mt-1">
            Chaque adresse e-mail réelle est vérifiée (format strict + anti-jetables + DNS MX) et strictement unique.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-agrandir-semibold text-white cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>

          <button
            type="button"
            onClick={() => void handlePurgeInvalidEmails()}
            disabled={purgingInvalid}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-agrandir-bold text-amber-300 cursor-pointer disabled:opacity-50"
          >
            {purgingInvalid ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            <span>
              {purgingInvalid
                ? 'Vérification MX & purge…'
                : invalidEmailCount > 0
                  ? `Supprimer les e-mails invalides (${invalidEmailCount})`
                  : 'Nettoyer les e-mails invalides'}
            </span>
          </button>

          {nonAdminCount > 0 && !confirmPurge && (
            <button
              type="button"
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-xs font-agrandir-bold text-rose-300 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Supprimer les autres utilisateurs ({nonAdminCount})
            </button>
          )}
        </div>
      </div>

      {/* Barre de recherche par e-mail ou nom d'utilisateur */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-neutral-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Rechercher par e-mail ou nom d’utilisateur…"
            aria-label="Rechercher un utilisateur par e-mail ou nom d’utilisateur"
            className="w-full bg-[#0b0b0b] border border-white/15 rounded-xl pl-10 pr-9 py-2.5 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-white/40 transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Effacer la recherche"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg text-neutral-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {searchQuery.trim() && (
          <p className="text-xs text-neutral-400">
            <strong className="text-white">{filteredUsers.length}</strong> résultat(s) sur {users.length}
          </p>
        )}
      </div>

      {confirmPurge && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="text-xs text-rose-200 leading-relaxed">
              Confirmer la suppression définitive de <strong>{nonAdminCount}</strong> autre(s) compte(s) utilisateur(s) ? Ton compte administrateur principal est protégé.
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmPurge(false)}
              className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-agrandir-semibold text-white cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={handlePurgeOthers}
              disabled={purging}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-agrandir-extrabold text-white cursor-pointer disabled:opacity-50"
            >
              {purging ? 'Suppression…' : 'Confirmer la suppression'}
            </button>
          </div>
        </div>
      )}

      <div className="bg-[#0b0b0b] border border-white/10 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-neutral-400">Chargement des comptes…</div>
        ) : users.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-8 h-8 text-neutral-600 mx-auto" />
            <p className="text-sm font-agrandir-bold text-white">Aucun compte enregistré</p>
            <p className="text-xs text-neutral-400">
              La base utilisateurs est vierge. Les nouveaux comptes réels apparaîtront ici dès leur inscription.
            </p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Search className="w-7 h-7 text-neutral-600 mx-auto" />
            <p className="text-sm font-agrandir-bold text-white">
              Aucun utilisateur trouvé pour « {searchQuery.trim()} »
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-agrandir-semibold text-white cursor-pointer"
            >
              Effacer la recherche
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredUsers.map((u) => {
              const isSuperAdmin = u.role === 'super_admin';
              const isInvalid = u.emailValid === false;
              return (
                <div
                  key={u.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/[0.02]"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-agrandir-extrabold text-white truncate">
                        @{u.username || u.name}
                      </span>
                      {isSuperAdmin ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white text-black text-[10px] font-agrandir-extrabold uppercase tracking-wider">
                          <Shield className="w-3 h-3" />
                          Administrateur
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-neutral-300 text-[10px] font-agrandir-semibold uppercase tracking-wider">
                          Membre
                        </span>
                      )}
                      {isInvalid ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-amber-300 text-[10px] font-agrandir-bold uppercase tracking-wider">
                          <ShieldAlert className="w-3 h-3" />
                          E-mail invalide
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 text-[10px] font-agrandir-semibold">
                          <CheckCircle2 className="w-3 h-3" />
                          Vérifié
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-neutral-400">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{u.email}</span>
                    </div>
                    {isInvalid && u.emailInvalidReason && (
                      <p className="text-[11px] text-amber-300/85 leading-snug">
                        {u.emailInvalidReason}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] text-neutral-500">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString('fr-FR') : ''}
                    </span>
                    {!isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteUser(u)}
                        disabled={busyId === u.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-agrandir-semibold text-rose-300 cursor-pointer disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{busyId === u.id ? 'Suppression…' : 'Supprimer'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
