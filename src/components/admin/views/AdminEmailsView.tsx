import React, { useMemo, useState } from 'react';
import { TransactionalEmail } from '../../../types';
import { Eye, Inbox, Mail, Search, X } from 'lucide-react';
import { AdminInboxView } from './AdminInboxView';

interface AdminEmailsViewProps {
  emails: TransactionalEmail[];
}

export const AdminEmailsView: React.FC<AdminEmailsViewProps> = ({ emails }) => {
  const [activeTab, setActiveTab] = useState<'sent' | 'inbox'>('sent');
  const [search, setSearch] = useState('');
  const [selectedEmail, setSelectedEmail] = useState<TransactionalEmail | null>(null);

  const filteredEmails = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return emails;
    return emails.filter(
      (eml) =>
        eml.recipient.toLowerCase().includes(q) ||
        eml.subject.toLowerCase().includes(q) ||
        (eml.orderRef && eml.orderRef.toLowerCase().includes(q)) ||
        (eml.customerName && eml.customerName.toLowerCase().includes(q))
    );
  }, [emails, search]);

  return (
    <div className="space-y-6">
      {/* Unified Communication Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Communication · E-mails &amp; messagerie
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            E-mails &amp; Réception
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Consultez les confirmations de billets envoyées et les messages entrants adressés à LUMAREEL CO.
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#0b0b0b] px-3.5 py-2 shrink-0 self-start sm:self-auto">
          <img
            src="/assets/logo-lumareel-avatar.png"
            alt="LUMAREEL CO."
            className="h-8 w-8 rounded-full border border-white/15 object-cover bg-black"
          />
          <div>
            <p className="text-xs font-semibold text-white">LUMAREEL CO.</p>
            <p className="text-[11px] text-[#737373]">billets@lumareel.co</p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('sent')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              activeTab === 'sent'
                ? 'bg-white text-black'
                : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            <span>E-mails envoyés</span>
            <span
              className={`tabular-nums ${
                activeTab === 'sent' ? 'text-black/70' : 'text-[#737373]'
              }`}
            >
              {emails.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              activeTab === 'inbox'
                ? 'bg-white text-black'
                : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
            }`}
          >
            <Inbox className="h-3.5 w-3.5" />
            <span>Boîte de réception</span>
          </button>
        </div>

        {activeTab === 'sent' && (
          <div className="relative w-full md:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Destinataire, objet, référence…"
              className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
            />
          </div>
        )}
      </div>

      {activeTab === 'inbox' ? (
        <AdminInboxView />
      ) : filteredEmails.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Mail className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-white">Aucun e-mail envoyé enregistré</p>
          <p className="text-xs text-[#737373]">
            Les confirmations de billets et notifications expédiées apparaîtront ici.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-[#101010] text-[11px] font-medium text-[#737373]">
                  <th className="px-4 py-3">Destinataire</th>
                  <th className="px-4 py-3">Objet</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3 text-right">Date</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {filteredEmails.map((eml) => (
                  <tr key={eml.id} className="transition hover:bg-white/[0.02]">
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-white">{eml.recipient}</p>
                      {eml.customerName && (
                        <p className="text-[11px] text-[#737373]">{eml.customerName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 max-w-sm">
                      <p className="truncate font-medium text-white">{eml.subject}</p>
                      {eml.orderRef && (
                        <p className="text-[11px] font-mono text-[#737373]">Réf. {eml.orderRef}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-[#a3a3a3] whitespace-nowrap">
                      {eml.type === 'ticket_confirmation' ? 'Confirmation billet' : eml.type}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="font-medium text-emerald-400">Envoyé</span>
                    </td>
                    <td className="px-4 py-3.5 text-right text-[#a3a3a3] tabular-nums whitespace-nowrap">
                      {new Date(eml.timestamp).toLocaleString('fr-FR', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => setSelectedEmail(eml)}
                        className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-2.5 py-1 text-xs font-medium text-white hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Aperçu
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Email Preview Modal */}
      {selectedEmail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#0b0b0b] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-4">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#D4AF37]">
                  Aperçu e-mail envoyé
                </p>
                <h3 className="truncate text-sm font-semibold text-white mt-0.5">
                  {selectedEmail.subject}
                </h3>
                <p className="text-xs text-[#737373] mt-0.5">À : {selectedEmail.recipient}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEmail(null)}
                className="rounded-md border border-white/10 p-1.5 text-[#a3a3a3] hover:text-white"
                aria-label="Fermer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 text-sm text-[#d4d4d4] whitespace-pre-wrap leading-relaxed">
              {selectedEmail.htmlContent ? (
                <div className="overflow-hidden rounded-md border border-white/10 bg-white">
                  <iframe
                    title="Aperçu HTML de l’e-mail"
                    srcDoc={selectedEmail.htmlContent}
                    sandbox=""
                    referrerPolicy="no-referrer"
                    className="h-[55vh] w-full border-0"
                  />
                </div>
              ) : (
                selectedEmail.contentPreview || 'Contenu de l’e-mail archivé.'
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
