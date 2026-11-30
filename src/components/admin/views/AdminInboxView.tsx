import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Inbox, Search, RefreshCw, X, Paperclip, AlertCircle } from 'lucide-react';
import { getAuthHeaders } from '../../../lib/apiClient';

type InboxEmailSummary = {
  id: string;
  sender: string;
  recipients: string[];
  subject: string;
  received_at: string;
};

type InboxEmail = InboxEmailSummary & {
  cc: string[];
  bcc: string[];
  text_body: string | null;
  html_body: string | null;
  attachments: Array<{ filename?: string; content_type?: string; size?: number }>;
  message_id: string | null;
};

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('fr-FR', {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

export const AdminInboxView: React.FC = () => {
  const [emails, setEmails] = useState<InboxEmailSummary[]>([]);
  const [selectedEmail, setSelectedEmail] = useState<InboxEmail | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [error, setError] = useState('');

  const loadEmails = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const response = await fetch('/api/admin/inbound-emails', {
        method: 'GET',
        credentials: 'include',
        headers,
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.error || 'Chargement impossible.');
      setEmails(Array.isArray(data.emails) ? data.emails : []);
    } catch (err: any) {
      setError(err?.message || 'Impossible de charger les messages.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadEmails(); }, [loadEmails]);

  const filteredEmails = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return emails;
    return emails.filter((email) =>
      email.sender.toLowerCase().includes(query) ||
      email.subject.toLowerCase().includes(query) ||
      email.recipients.some((recipient) => recipient.toLowerCase().includes(query))
    );
  }, [emails, search]);

  const openEmail = async (id: string) => {
    setDetailLoading(true);
    setError('');
    try {
      const headers = await getAuthHeaders({}, { requireAdminKey: true });
      const response = await fetch(`/api/admin/inbound-emails?id=${encodeURIComponent(id)}`, {
        credentials: 'include',
        headers,
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(data.error || 'Impossible d’ouvrir ce message.');
      setSelectedEmail(data.email);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’ouvrir ce message.');
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <section className="space-y-4 font-agrandir-regular text-white">
      <div className="flex flex-col gap-3 rounded-lg border border-white/10 bg-[#0b0b0b] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-agrandir-semibold text-white">Messages entrants — reception.lumareel.co</p>
          <p className="mt-0.5 text-[11px] tabular-nums text-neutral-400">
            {emails.length} message{emails.length > 1 ? 's' : ''} chargé{emails.length > 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 sm:w-72">
            <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un message..."
              className="w-full rounded-md border border-white/10 bg-black py-2 pl-9 pr-3 text-xs text-white outline-none transition-colors focus:border-white/30"
            />
          </div>
          <button
            type="button"
            onClick={() => void loadEmails()}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-white/10 bg-transparent px-3.5 py-2 text-xs text-neutral-200 transition-colors hover:border-white/25 hover:bg-white/[0.04] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] gap-3 border-b border-white/10 bg-white/[0.02] px-4 py-3 text-[10px] uppercase tracking-[0.16em] text-neutral-500 sm:px-5">
          <span>Expéditeur</span><span>Objet</span><span className="text-right">Reçu le</span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-5 py-14 text-xs text-neutral-400">
            <RefreshCw className="h-4 w-4 animate-spin" /> Chargement des messages…
          </div>
        ) : filteredEmails.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <Inbox className="h-7 w-7 text-neutral-600" />
            <p className="mt-3 text-sm text-neutral-300">Aucun message trouvé</p>
            <p className="mt-1 text-xs text-neutral-500">
              {search ? 'Essayez une autre recherche.' : 'Les nouveaux e-mails reçus apparaîtront ici.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {filteredEmails.map((email) => (
              <button
                key={email.id}
                type="button"
                onClick={() => void openEmail(email.id)}
                className="grid w-full grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03] sm:px-5"
              >
                <span className="min-w-0 truncate text-xs text-neutral-300">{email.sender || 'Expéditeur inconnu'}</span>
                <span className="min-w-0 truncate text-xs font-agrandir-semibold text-white">{email.subject || '(Sans objet)'}</span>
                <span className="whitespace-nowrap text-right text-[11px] tabular-nums text-neutral-500">{formatDate(email.received_at)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {detailLoading && <p className="text-xs text-neutral-400">Ouverture du message…</p>}

      {selectedEmail && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center overflow-y-auto bg-black/85 p-3 backdrop-blur-sm sm:p-6">
          <div className="my-auto flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-lg border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5 sm:p-6">
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#D4AF37]">Message reçu</p>
                <h2 className="mt-1.5 break-words text-lg font-agrandir-bold text-white">{selectedEmail.subject || '(Sans objet)'}</h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmail(null)}
                aria-label="Fermer"
                className="rounded-md border border-white/10 p-2 text-neutral-400 transition-colors hover:border-white/25 hover:bg-white/5 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid gap-3 border-b border-white/10 bg-black/40 p-5 text-xs sm:grid-cols-2 sm:p-6">
              <div><span className="block text-[10px] uppercase tracking-wider text-neutral-500">De</span><span className="mt-1 block break-all text-neutral-200">{selectedEmail.sender}</span></div>
              <div><span className="block text-[10px] uppercase tracking-wider text-neutral-500">À</span><span className="mt-1 block break-all text-neutral-200">{selectedEmail.recipients?.join(', ')}</span></div>
              {selectedEmail.cc?.length > 0 && <div><span className="block text-[10px] uppercase tracking-wider text-neutral-500">Cc</span><span className="mt-1 block break-all text-neutral-300">{selectedEmail.cc.join(', ')}</span></div>}
              <div><span className="block text-[10px] uppercase tracking-wider text-neutral-500">Date de réception</span><span className="mt-1 block tabular-nums text-neutral-300">{formatDate(selectedEmail.received_at)}</span></div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              {selectedEmail.html_body ? (
                <div className="overflow-hidden rounded-md border border-white/10 bg-white">
                  <iframe title="Contenu HTML du message" srcDoc={selectedEmail.html_body} sandbox="" referrerPolicy="no-referrer" className="h-[55vh] w-full border-0" />
                </div>
              ) : (
                <pre className="whitespace-pre-wrap break-words rounded-md border border-white/10 bg-black p-4 text-xs leading-6 text-neutral-200">{selectedEmail.text_body || 'Ce message ne contient pas de texte lisible.'}</pre>
              )}
              {selectedEmail.attachments?.length > 0 && (
                <div className="mt-5 border-t border-white/10 pt-4">
                  <p className="mb-2 text-[10px] uppercase tracking-wider text-neutral-500">Pièces jointes</p>
                  <div className="flex flex-wrap gap-2">
                    {selectedEmail.attachments.map((attachment, index) => (
                      <span key={index} className="inline-flex items-center gap-2 rounded-md border border-white/10 bg-black px-3 py-1.5 text-[11px] text-neutral-300">
                        <Paperclip className="h-3 w-3" /> {attachment.filename || `Pièce jointe ${index + 1}`}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex justify-end border-t border-white/10 p-4">
              <button
                type="button"
                onClick={() => setSelectedEmail(null)}
                className="rounded-md bg-white px-4 py-2 text-xs font-agrandir-bold text-black transition-colors hover:bg-neutral-200"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
