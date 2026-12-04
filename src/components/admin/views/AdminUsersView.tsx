import React, { useEffect, useMemo, useState } from 'react';
import { User } from '../../../types';
import { apiFetchJson, emitStoreSync } from '../../../lib/apiClient';
import { useApp } from '../../../context/AppContext';
import { isSuperAdminEmail, isSuperAdminUser } from '../../../utils/adminAccess';
import {
  Shield,
  ShieldOff,
  Trash2,
  Users,
  RefreshCw,
  Mail,
  AlertTriangle,
  ShieldAlert,
  CheckCircle2,
  Database,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';

interface AdminUserRow extends User {
  emailValid?: boolean;
  emailInvalidReason?: string;
  hasPlaceholderData?: boolean;
  placeholderReason?: string;
}

interface SanitizationCandidate {
  id: string;
  email: string;
  username?: string;
  name?: string;
  emailVerified: boolean;
  sources: Array<'local' | 'supabase_db' | 'supabase_auth' | 'profile'>;
  reasonCodes: Array<'invalid_email' | 'placeholder_data' | 'unverified_account'>;
  reasons: string[];
  createdAt?: string;
}

interface SanitizationPreview {
  scannedCount: number;
  verifiedCount: number;
  flaggedCount: number;
  supabaseConnected: boolean;
  flagged: SanitizationCandidate[];
}

interface AdminUsersViewProps {
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
}

export const AdminUsersView: React.FC<AdminUsersViewProps> = ({ showToast }) => {
  const { currentUser } = useApp();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [roleBusyId, setRoleBusyId] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);
  const [purgingInvalid, setPurgingInvalid] = useState(false);

  // Utilitaire d'assainissement utilisateurs (User Sanitization)
  const [sanitizerOpen, setSanitizerOpen] = useState(false);
  const [checkInvalidEmail, setCheckInvalidEmail] = useState(true);
  const [checkPlaceholderData, setCheckPlaceholderData] = useState(true);
  const [checkUnverified, setCheckUnverified] = useState(true);
  const [scanningSanitizer, setScanningSanitizer] = useState(false);
  const [executingSanitizer, setExecutingSanitizer] = useState(false);
  const [sanitizationPreview, setSanitizationPreview] = useState<SanitizationPreview | null>(null);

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

  const handleToggleAdminRole = async (user: AdminUserRow, nextRole: 'super_admin' | 'customer') => {
    setRoleBusyId(user.id);
    try {
      const res = await apiFetchJson<{ success: boolean; user?: AdminUserRow; error?: string }>(
        `/api/admin/users/${encodeURIComponent(user.id)}/role`,
        {
          method: 'PATCH',
          requireAdminKey: true,
          body: JSON.stringify({ role: nextRole }),
        }
      );
      if (res?.success) {
        setUsers((prev) => prev.map((u) => (u.id === user.id ? { ...u, role: nextRole } : u)));
        emitStoreSync('user_role_updated');
        showToast(
          nextRole === 'super_admin'
            ? `${user.email} dispose désormais d’un accès administrateur complet.`
            : `Accès administrateur retiré pour ${user.email}.`,
          'success'
        );
      }
    } catch (err: any) {
      showToast(err?.message || 'Impossible de modifier le rôle de cet utilisateur.', 'error');
    } finally {
      setRoleBusyId(null);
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

  const handlePreviewSanitization = async () => {
    setScanningSanitizer(true);
    setSanitizerOpen(true);
    try {
      const res = await apiFetchJson<SanitizationPreview & { success: boolean }>(
        '/api/admin/users/sanitize/preview',
        {
          method: 'POST',
          body: JSON.stringify({
            checkInvalidEmail,
            checkPlaceholderData,
            checkUnverified,
            checkMx: true,
          }),
        }
      );
      setSanitizationPreview({
        scannedCount: res.scannedCount,
        verifiedCount: res.verifiedCount,
        flaggedCount: res.flaggedCount,
        supabaseConnected: res.supabaseConnected,
        flagged: Array.isArray(res.flagged) ? res.flagged : [],
      });
      if (res.flaggedCount === 0) {
        showToast('Analyse terminée : tous les comptes sont valides et vérifiés.', 'success');
      } else {
        showToast(`${res.flaggedCount} compte(s) invalide(s) ou fictif(s) détecté(s).`, 'info');
      }
    } catch (err: any) {
      showToast(err?.message || 'Échec de l’analyse d’assainissement.', 'error');
    } finally {
      setScanningSanitizer(false);
    }
  };

  const handleExecuteSanitization = async () => {
    setExecutingSanitizer(true);
    try {
      const res = await apiFetchJson<{
        success: boolean;
        deletedCount: number;
        remainingVerifiedCount: number;
        message: string;
      }>('/api/admin/users/sanitize', {
        method: 'POST',
        body: JSON.stringify({
          checkInvalidEmail,
          checkPlaceholderData,
          checkUnverified,
          checkMx: true,
        }),
      });
      setSanitizationPreview(null);
      await loadUsers();
      emitStoreSync('users_sanitized');
      showToast(res.message || 'Assainissement exécuté.', res.deletedCount > 0 ? 'success' : 'info');
    } catch (err: any) {
      showToast(err?.message || 'Erreur lors de l’assainissement.', 'error');
    } finally {
      setExecutingSanitizer(false);
    }
  };

  const nonAdminCount = users.filter((u) => u.role !== 'super_admin').length;
  const invalidEmailCount = users.filter(
    (u) => u.role !== 'super_admin' && (u.emailValid === false || u.hasPlaceholderData)
  ).length;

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
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Pilotage · Comptes vérifiés
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white tabular-nums">
            Comptes &amp; Utilisateurs ({users.length})
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Chaque compte inscrit sur le site public est synchronisé avec Supabase et protégé contre les adresses invalides.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => void loadUsers()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[#121212] px-3.5 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>

          <button
            type="button"
            onClick={() => setSanitizerOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-3.5 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>
              {invalidEmailCount > 0
                ? `Assainissement (${invalidEmailCount})`
                : 'Assainissement utilisateurs'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handlePurgeInvalidEmails()}
            disabled={purgingInvalid}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/15 text-xs font-agrandir-semibold text-neutral-200 cursor-pointer disabled:opacity-50"
          >
            {purgingInvalid ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5 text-amber-300" />
            )}
            <span>{purgingInvalid ? 'Vérification MX…' : 'Purge rapide MX'}</span>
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

      {/* Utilitaire d'Assainissement Utilisateurs (User Sanitization — Local + Supabase) */}
      {sanitizerOpen && (
        <div className="bg-[#0b0b0b] border border-amber-500/30 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <div className="flex items-center gap-2 text-[10px] font-agrandir-extrabold uppercase tracking-[0.2em] text-amber-300">
                <Sparkles className="w-3.5 h-3.5" />
                <span>ASSAINISSEMENT BASE UTILISATEURS</span>
              </div>
              <h3 className="text-sm font-agrandir-extrabold text-white mt-1">
                Identifier et supprimer les comptes invalides, fictifs ou non vérifiés
              </h3>
              <p className="text-xs text-neutral-400 mt-0.5">
                Analyse complète sur la base locale et Supabase (Auth + table users). Votre compte Super Administrateur est toujours protégé.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSanitizerOpen(false)}
              aria-label="Fermer l’utilitaire d’assainissement"
              className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-neutral-400 hover:text-white cursor-pointer self-start sm:self-auto"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-200">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={checkInvalidEmail}
                onChange={(e) => setCheckInvalidEmail(e.target.checked)}
                className="rounded border-white/20 bg-black accent-amber-400"
              />
              <span>E-mails invalides / jetables / sans MX</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={checkPlaceholderData}
                onChange={(e) => setCheckPlaceholderData(e.target.checked)}
                className="rounded border-white/20 bg-black accent-amber-400"
              />
              <span>Données fictives / placeholder (test, demo, fake…)</span>
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={checkUnverified}
                onChange={(e) => setCheckUnverified(e.target.checked)}
                className="rounded border-white/20 bg-black accent-amber-400"
              />
              <span>Comptes e-mail non vérifiés</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void handlePreviewSanitization()}
              disabled={scanningSanitizer || (!checkInvalidEmail && !checkPlaceholderData && !checkUnverified)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-black hover:bg-neutral-200 text-xs font-agrandir-extrabold cursor-pointer disabled:opacity-50"
            >
              {scanningSanitizer ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{scanningSanitizer ? 'Analyse DNS & Supabase…' : 'Lancer l’analyse (aperçu)'}</span>
            </button>

            {sanitizationPreview && sanitizationPreview.flaggedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleExecuteSanitization()}
                disabled={executingSanitizer}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-agrandir-extrabold cursor-pointer disabled:opacity-50"
              >
                {executingSanitizer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>
                  {executingSanitizer
                    ? 'Assainissement en cours…'
                    : `Supprimer les ${sanitizationPreview.flaggedCount} compte(s) détecté(s)`}
                </span>
              </button>
            )}
          </div>

          {sanitizationPreview && (
            <div className="space-y-3 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400">Analysés</div>
                  <div className="text-lg font-agrandir-extrabold text-white">{sanitizationPreview.scannedCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-300">Vérifiés & sains</div>
                  <div className="text-lg font-agrandir-extrabold text-emerald-300">{sanitizationPreview.verifiedCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/20">
                  <div className="text-[10px] uppercase tracking-wider text-amber-300">À supprimer</div>
                  <div className="text-lg font-agrandir-extrabold text-amber-300">{sanitizationPreview.flaggedCount}</div>
                </div>
                <div className="p-3 rounded-xl bg-white/[0.03] border border-white/10">
                  <div className="text-[10px] uppercase tracking-wider text-neutral-400 flex items-center gap-1">
                    <Database className="w-3 h-3" />
                    <span>Supabase</span>
                  </div>
                  <div className={`text-xs font-agrandir-bold mt-1.5 ${sanitizationPreview.supabaseConnected ? 'text-emerald-400' : 'text-amber-300'}`}>
                    {sanitizationPreview.supabaseConnected ? 'Synchronisé' : 'Mode local'}
                  </div>
                </div>
              </div>

              {sanitizationPreview.flaggedCount === 0 ? (
                <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Aucun compte invalide, fictif ou non vérifié détecté. Seuls des utilisateurs vérifiés sont présents.</span>
                </div>
              ) : (
                <div className="rounded-xl border border-white/10 overflow-hidden divide-y divide-white/10 max-h-64 overflow-y-auto">
                  {sanitizationPreview.flagged.map((item) => (
                    <div key={`${item.id}-${item.email}`} className="p-3 bg-black/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-agrandir-bold text-white truncate">
                          {item.email || '(e-mail manquant)'}{' '}
                          {item.username ? <span className="text-neutral-400 font-normal">(@{item.username})</span> : null}
                        </div>
                        <div className="text-[11px] text-amber-300/90 mt-0.5">
                          {item.reasons.join(' · ')}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                        {item.sources.map((src) => (
                          <span
                            key={src}
                            className="px-2 py-0.5 rounded-md bg-white/10 text-[10px] uppercase tracking-wider text-neutral-300"
                          >
                            {src === 'supabase_auth'
                              ? 'Supabase Auth'
                              : src === 'supabase_db'
                                ? 'Supabase DB'
                                : src === 'profile'
                                  ? 'Profil'
                                  : 'Local'}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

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
              const isSuperAdmin = isSuperAdminUser(u);
              const isFounder = isSuperAdminEmail(u.email);
              const isSelf =
                Boolean(currentUser?.email) &&
                String(currentUser?.email || '').toLowerCase() === String(u.email || '').toLowerCase();
              const isAgent = u.role === 'gate_agent';
              const isInvalid = u.emailValid === false;
              const canManageRole = !isFounder && !isSelf && !isAgent;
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
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white">
                          <Shield className="w-3 h-3 text-[#D4AF37]" />
                          <span>Administrateur · Accès complet</span>
                        </span>
                      ) : isAgent ? (
                        <span className="text-[11px] font-medium text-neutral-300">
                          Agent ACCESS · Limité
                        </span>
                      ) : (
                        <span className="text-[11px] text-neutral-400">
                          Membre
                        </span>
                      )}
                      <span aria-hidden="true" className="text-neutral-600">·</span>
                      {isInvalid ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                          <ShieldAlert className="w-3 h-3" />
                          E-mail invalide
                        </span>
                      ) : u.hasPlaceholderData ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-300">
                          <AlertTriangle className="w-3 h-3" />
                          Données fictives
                        </span>
                      ) : !u.emailVerified ? (
                        <span className="text-[11px] font-medium text-amber-300">
                          Non vérifié
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-400">
                          <CheckCircle2 className="w-3 h-3" />
                          Vérifié
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-neutral-400">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{u.email}</span>
                    </div>
                    {(isInvalid && u.emailInvalidReason) || u.placeholderReason ? (
                      <p className="text-[11px] text-amber-300/85 leading-snug">
                        {u.emailInvalidReason || u.placeholderReason}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
                    <span className="text-[11px] text-neutral-500 tabular-nums">
                      {u.createdAt ? new Date(u.createdAt).toLocaleDateString('fr-FR') : ''}
                    </span>
                    {canManageRole && (
                      <button
                        type="button"
                        onClick={() => void handleToggleAdminRole(u, isSuperAdmin ? 'customer' : 'super_admin')}
                        disabled={roleBusyId === u.id}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0 transition-colors ${
                          isSuperAdmin
                            ? 'bg-white/5 hover:bg-white/10 border-white/15 text-neutral-200'
                            : 'bg-white text-black hover:bg-neutral-200 border-white'
                        }`}
                      >
                        {roleBusyId === u.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : isSuperAdmin ? (
                          <ShieldOff className="w-3.5 h-3.5" />
                        ) : (
                          <Shield className="w-3.5 h-3.5" />
                        )}
                        <span>{isSuperAdmin ? 'Retirer admin' : 'Nommer admin'}</span>
                      </button>
                    )}
                    {!isSuperAdmin && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteUser(u)}
                        disabled={busyId === u.id}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 text-xs font-medium text-rose-300 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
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
