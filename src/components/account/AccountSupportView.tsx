import React, { useCallback, useEffect, useState } from 'react';
import { Check, HelpCircle, Loader2, Mail, Send } from 'lucide-react';
import { Order } from '../../types';
import { apiFetchJson } from '../../lib/apiClient';
import { AccountSubPageHeader } from './AccountSubPageHeader';
import { MemberSupportRequestItem, SupportCategory } from './types';

interface AccountSupportViewProps {
  isEn: boolean;
  orders: Order[];
  userEmail: string;
  onBack: () => void;
}

const SUPPORT_CATEGORIES: Array<{
  id: SupportCategory;
  labelFr: string;
  labelEn: string;
}> = [
  { id: 'ticket_issue', labelFr: 'Problème de billet', labelEn: 'Ticket issue' },
  { id: 'payment_issue', labelFr: 'Problème de paiement', labelEn: 'Payment issue' },
  { id: 'order', labelFr: 'Commande', labelEn: 'Order' },
  { id: 'account', labelFr: 'Compte', labelEn: 'Account' },
  { id: 'lumareel_card', labelFr: 'LUMAREEL Card', labelEn: 'LUMAREEL Card' },
  { id: 'gift_points', labelFr: 'Gift Points', labelEn: 'Gift Points' },
  { id: 'other', labelFr: 'Autre demande', labelEn: 'Other request' },
];

export const AccountSupportView: React.FC<AccountSupportViewProps> = ({
  isEn,
  orders,
  userEmail,
  onBack,
}) => {
  const [category, setCategory] = useState<SupportCategory>('ticket_issue');
  const [orderReference, setOrderReference] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [requests, setRequests] = useState<MemberSupportRequestItem[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);

  const loadRequests = useCallback(async () => {
    setLoadingRequests(true);
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        requests?: MemberSupportRequestItem[];
      }>('/api/member/support-requests');
      if (res?.success && Array.isArray(res.requests)) {
        setRequests(res.requests);
      }
    } catch {
      // keep current state on transient network failure
    } finally {
      setLoadingRequests(false);
    }
  }, []);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const getCategoryLabel = (cat: SupportCategory): string => {
    const found = SUPPORT_CATEGORIES.find((item) => item.id === cat);
    if (!found) return isEn ? 'Other request' : 'Autre demande';
    return isEn ? found.labelEn : found.labelFr;
  };

  const getStatusLabel = (status: MemberSupportRequestItem['status']): string => {
    switch (status) {
      case 'in_progress':
        return isEn ? 'In progress' : 'En cours';
      case 'resolved':
        return isEn ? 'Resolved' : 'Résolue';
      case 'closed':
        return isEn ? 'Closed' : 'Clôturée';
      case 'received':
      default:
        return isEn ? 'Received' : 'Reçue';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (cleanSubject.length < 3) {
      setFeedback({
        type: 'error',
        text: isEn
          ? 'Please enter a subject (at least 3 characters).'
          : 'Veuillez préciser l’objet de votre demande (3 caractères minimum).',
      });
      return;
    }

    if (cleanMessage.length < 10) {
      setFeedback({
        type: 'error',
        text: isEn
          ? 'Please describe your request in at least 10 characters.'
          : 'Veuillez détailler votre message (10 caractères minimum).',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetchJson<{
        success?: boolean;
        request?: MemberSupportRequestItem;
        message?: string;
        error?: string;
      }>('/api/member/support-requests', {
        method: 'POST',
        body: JSON.stringify({
          category,
          subject: cleanSubject,
          orderReference: orderReference.trim() || undefined,
          message: cleanMessage,
        }),
      });

      if (!res?.success) {
        setFeedback({
          type: 'error',
          text:
            res?.error ||
            (isEn
              ? 'Unable to send your request right now.'
              : 'Impossible d’envoyer votre demande pour le moment.'),
        });
        return;
      }

      if (res.request) {
        setRequests((prev) => [res.request as MemberSupportRequestItem, ...prev]);
      } else {
        void loadRequests();
      }

      setSubject('');
      setMessage('');
      setOrderReference('');
      setFeedback({
        type: 'success',
        text:
          res.message ||
          (isEn
            ? 'Your request has been sent to LUMAREEL CO. Support.'
            : 'Votre demande a bien été transmise au support LUMAREEL CO.'),
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text:
          err?.message ||
          (isEn
            ? 'Unable to send your request right now.'
            : 'Impossible d’envoyer votre demande pour le moment.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-9">
      <AccountSubPageHeader
        title={isEn ? 'Support & Assistance' : 'Support & assistance'}
        subtitle={
          isEn
            ? 'Contact LUMAREEL CO. Support regarding your tickets, orders, card or account.'
            : 'Contactez l’équipe LUMAREEL CO. pour toute question concernant vos billets, commandes, carte ou compte.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* FORMULAIRE DE DEMANDE */}
      <section className="space-y-5">
        <div className="space-y-1">
          <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
            {isEn ? 'New request' : 'Nouvelle demande'}
          </h2>
          <p className="text-xs text-black/55 dark:text-white/55">
            {isEn
              ? `Our team will respond directly to ${userEmail}.`
              : `Notre équipe vous répondra directement à l’adresse ${userEmail}.`}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <label className="block text-xs font-agrandir-semibold text-black/75 dark:text-white/75">
              {isEn ? 'Topic' : 'Sujet de votre demande'}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {SUPPORT_CATEGORIES.map((item) => {
                const active = category === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setCategory(item.id)}
                    className={`min-h-[38px] px-3 rounded-md border text-xs text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#111111] bg-[#111111] text-white dark:border-white dark:bg-white dark:text-black font-agrandir-extrabold'
                        : 'border-black/12 dark:border-white/12 text-black/70 dark:text-white/70 hover:border-black/35 dark:hover:border-white/35'
                    }`}
                  >
                    {isEn ? item.labelEn : item.labelFr}
                  </button>
                );
              })}
            </div>
          </div>

          {(category === 'ticket_issue' || category === 'payment_issue' || category === 'order') && (
            <div className="space-y-1.5">
              <label className="block text-xs font-agrandir-semibold text-black/75 dark:text-white/75">
                {isEn ? 'Order reference (optional)' : 'Référence de commande (facultatif)'}
              </label>
              {orders.length > 0 ? (
                <select
                  value={orderReference}
                  onChange={(e) => setOrderReference(e.target.value)}
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                >
                  <option value="">
                    {isEn ? 'Select an order (optional)' : 'Sélectionnez une commande (facultatif)'}
                  </option>
                  {orders.slice(0, 20).map((order) => (
                    <option key={order.id} value={order.reference || order.id}>
                      {order.reference || order.id} — {order.eventTitle || 'LUMAREEL'} ({Number(order.totalAmount || 0).toLocaleString('fr-FR')} {order.currency || 'FCFA'})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={orderReference}
                  onChange={(e) => setOrderReference(e.target.value)}
                  placeholder={isEn ? 'e.g. ORD-2026-...' : 'Ex. ORD-2026-...'}
                  maxLength={80}
                  className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
                />
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="support-subject"
              className="block text-xs font-agrandir-semibold text-black/75 dark:text-white/75"
            >
              {isEn ? 'Subject' : 'Objet'}
            </label>
            <input
              id="support-subject"
              type="text"
              required
              maxLength={140}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={
                isEn
                  ? 'Briefly summarize your request'
                  : 'Résumez votre demande en quelques mots'
              }
              className="w-full min-h-[42px] rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 text-sm outline-none focus:border-black dark:focus:border-white"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="support-message"
              className="block text-xs font-agrandir-semibold text-black/75 dark:text-white/75"
            >
              {isEn ? 'Message' : 'Message'}
            </label>
            <textarea
              id="support-message"
              rows={4}
              required
              maxLength={2000}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={
                isEn
                  ? 'Describe the situation clearly so our team can assist you quickly.'
                  : 'Décrivez votre situation avec précision afin que notre équipe puisse vous aider rapidement.'
              }
              className="w-full rounded-md border border-black/15 dark:border-white/15 bg-white dark:bg-[#0B0B0B] px-3 py-2.5 text-sm outline-none focus:border-black dark:focus:border-white resize-y"
            />
          </div>

          {feedback && (
            <div
              className={`flex items-start gap-2 text-xs ${
                feedback.type === 'success'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-red-600 dark:text-red-400'
              }`}
            >
              {feedback.type === 'success' && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] px-5 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-2 disabled:opacity-45 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" strokeWidth={1.7} />
              )}
              <span>{isEn ? 'Send request' : 'Envoyer la demande'}</span>
            </button>

            <a
              href="mailto:support@lumareel.co"
              className="inline-flex items-center gap-1.5 text-xs text-black/55 dark:text-white/55 hover:text-black dark:hover:text-white transition-colors"
            >
              <Mail className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>support@lumareel.co</span>
            </a>
          </div>
        </form>
      </section>

      {/* HISTORIQUE DES DEMANDES */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Your requests' : 'Vos demandes envoyées'}
        </h2>

        {loadingRequests ? (
          <div className="py-6 border-t border-b border-black/10 dark:border-white/10 flex items-center gap-2 text-xs text-black/50 dark:text-white/50">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>{isEn ? 'Loading your requests…' : 'Chargement de vos demandes…'}</span>
          </div>
        ) : requests.length === 0 ? (
          <div className="py-7 border-t border-b border-black/10 dark:border-white/10 flex items-center gap-2.5 text-xs text-black/55 dark:text-white/55">
            <HelpCircle className="w-4 h-4 shrink-0 opacity-60" strokeWidth={1.6} />
            <span>
              {isEn
                ? 'You have not submitted any support requests yet.'
                : 'Vous n’avez envoyé aucune demande d’assistance pour le moment.'}
            </span>
          </div>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
            {requests.map((req) => (
              <div key={req.id} className="py-4 space-y-1.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-agrandir-semibold truncate">{req.subject}</p>
                    <p className="text-[11px] text-black/50 dark:text-white/50">
                      {getCategoryLabel(req.category)}
                      {req.orderReference ? ` · Réf. ${req.orderReference}` : ''}
                    </p>
                  </div>
                  <span className="text-[11px] font-agrandir-semibold text-black/65 dark:text-white/65 shrink-0">
                    {getStatusLabel(req.status)}
                  </span>
                </div>
                <p className="text-xs text-black/60 dark:text-white/60 leading-relaxed line-clamp-2">
                  {req.message}
                </p>
                <p className="text-[11px] text-black/40 dark:text-white/40">
                  {new Date(req.createdAt).toLocaleDateString(isEn ? 'en-US' : 'fr-FR', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
