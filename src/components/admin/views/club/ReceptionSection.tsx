import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  Flag,
  Inbox,
  Loader2,
  MailOpen,
  Search,
  Send,
  User,
} from 'lucide-react';
import { supabase } from '../../../../lib/supabaseClient';
import {
  MemberLookup,
  ReceptionMessage,
  ReceptionReplyEntry,
  formatFrDate,
  formatFrDateTime,
  getSuggestionStatusLabel,
  getSuggestionTypeLabel,
  isMessageTreatedOrArchived,
  isMessageUnread,
  isSafeHttpUrl,
  resilientSupabaseWrite,
} from './types';

interface ReceptionSectionProps {
  messages: ReceptionMessage[];
  memberMap: Record<string, MemberLookup>;
  onRefresh: () => Promise<void>;
  onNotify: (message: string, type?: 'success' | 'error' | 'info') => void;
}

type ReceptionFilter =
  | 'all'
  | 'unread'
  | 'proposals'
  | 'requests'
  | 'flagged'
  | 'archived';

export const ReceptionSection: React.FC<ReceptionSectionProps> = ({
  messages,
  memberMap,
  onRefresh,
  onNotify,
}) => {
  const [filter, setFilter] = useState<ReceptionFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const sortedMessages = useMemo(
    () =>
      [...messages].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      ),
    [messages]
  );

  const counts = useMemo(() => {
    return {
      all: sortedMessages.length,
      unread: sortedMessages.filter(isMessageUnread).length,
      proposals: sortedMessages.filter((m) =>
        ['artist', 'venue', 'event'].includes(m.suggestion_type)
      ).length,
      requests: sortedMessages.filter(
        (m) => !['artist', 'venue', 'event'].includes(m.suggestion_type)
      ).length,
      flagged: sortedMessages.filter((m) => Boolean(m.is_flagged)).length,
      archived: sortedMessages.filter(isMessageTreatedOrArchived).length,
    };
  }, [sortedMessages]);

  const getMemberLabel = (msg: ReceptionMessage): { name: string; email?: string } => {
    if (msg.user_id && memberMap[msg.user_id]) {
      return memberMap[msg.user_id];
    }
    if (msg.user_id) {
      return { name: `Membre #${msg.user_id.slice(0, 8).toUpperCase()}` };
    }
    return { name: 'Membre LUMAREEL' };
  };

  const filteredMessages = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sortedMessages.filter((m) => {
      if (filter === 'unread' && !isMessageUnread(m)) return false;
      if (filter === 'proposals' && !['artist', 'venue', 'event'].includes(m.suggestion_type)) {
        return false;
      }
      if (filter === 'requests' && ['artist', 'venue', 'event'].includes(m.suggestion_type)) {
        return false;
      }
      if (filter === 'flagged' && !m.is_flagged) return false;
      if (filter === 'archived' && !isMessageTreatedOrArchived(m)) return false;

      if (!q) return true;
      const member = getMemberLabel(m);
      return (
        m.title.toLowerCase().includes(q) ||
        (m.description || '').toLowerCase().includes(q) ||
        (m.concept || '').toLowerCase().includes(q) ||
        (m.city || '').toLowerCase().includes(q) ||
        (m.suggested_venue || '').toLowerCase().includes(q) ||
        (m.suggested_artists || '').toLowerCase().includes(q) ||
        member.name.toLowerCase().includes(q) ||
        (member.email || '').toLowerCase().includes(q)
      );
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortedMessages, filter, search, memberMap]);

  useEffect(() => {
    if (filteredMessages.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!selectedId || !filteredMessages.some((m) => m.id === selectedId)) {
      setSelectedId(filteredMessages[0].id);
    }
  }, [filteredMessages, selectedId]);

  const selectedMessage = useMemo(
    () => filteredMessages.find((m) => m.id === selectedId) || null,
    [filteredMessages, selectedId]
  );

  useEffect(() => {
    setReplyDraft('');
  }, [selectedId]);

  const replyHistory = useMemo<ReceptionReplyEntry[]>(() => {
    if (!selectedMessage) return [];
    if (Array.isArray(selectedMessage.admin_replies) && selectedMessage.admin_replies.length > 0) {
      return selectedMessage.admin_replies;
    }
    if (selectedMessage.admin_response && selectedMessage.admin_response.trim()) {
      return [
        {
          id: 'legacy-reply',
          author: 'LUMAREEL CO.',
          message: selectedMessage.admin_response.trim(),
          created_at: selectedMessage.updated_at || selectedMessage.created_at,
        },
      ];
    }
    return [];
  }, [selectedMessage]);

  const updateMessage = async (
    msg: ReceptionMessage,
    basePatch: Record<string, unknown>,
    extendedPatch: Record<string, unknown>,
    successToast: string,
    actionKey: string
  ) => {
    if (!supabase) return;
    setBusyAction(actionKey);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await resilientSupabaseWrite(async (useBaseOnly) =>
        supabase
          .from('club_suggestions')
          .update(
            useBaseOnly
              ? { ...basePatch, updated_at: nowIso }
              : { ...basePatch, ...extendedPatch, updated_at: nowIso }
          )
          .eq('id', msg.id)
      );
      if (error) throw error;
      await onRefresh();
      onNotify(successToast, 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible de mettre à jour ce message.',
        'error'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleMarkReadToggle = async (msg: ReceptionMessage) => {
    const unread = isMessageUnread(msg);
    if (unread) {
      await updateMessage(
        msg,
        msg.status === 'received' ? { status: 'reviewing' } : {},
        { is_read: true, read_at: new Date().toISOString() },
        'Message marqué comme lu.',
        'read'
      );
    } else {
      await updateMessage(
        msg,
        { status: 'received' },
        { is_read: false, read_at: null },
        'Message marqué comme non lu.',
        'read'
      );
    }
  };

  const handleMarkTreated = async (msg: ReceptionMessage) => {
    await updateMessage(
      msg,
      { status: 'realized' },
      { is_read: true, read_at: msg.read_at || new Date().toISOString() },
      'Message marqué comme traité.',
      'treated'
    );
  };

  const handleArchive = async (msg: ReceptionMessage) => {
    await updateMessage(
      msg,
      { status: 'declined' },
      { is_read: true, read_at: msg.read_at || new Date().toISOString() },
      'Message archivé.',
      'archive'
    );
  };

  const handleToggleFlag = async (msg: ReceptionMessage) => {
    const nextFlag = !msg.is_flagged;
    await updateMessage(
      msg,
      {},
      { is_flagged: nextFlag },
      nextFlag ? 'Message signalé pour suivi prioritaire.' : 'Signalement retiré.',
      'flag'
    );
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase || !selectedMessage) return;
    const cleanReply = replyDraft.trim();
    if (!cleanReply) return;

    setSendingReply(true);
    try {
      const nowIso = new Date().toISOString();
      const nextEntry: ReceptionReplyEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        author: 'LUMAREEL CO.',
        message: cleanReply,
        created_at: nowIso,
      };
      const updatedHistory = [...replyHistory, nextEntry];
      const nextStatus =
        selectedMessage.status === 'received' ? 'reviewing' : selectedMessage.status;

      const { error } = await resilientSupabaseWrite(async (useBaseOnly) =>
        supabase
          .from('club_suggestions')
          .update(
            useBaseOnly
              ? {
                  admin_response: cleanReply,
                  status: nextStatus,
                  updated_at: nowIso,
                }
              : {
                  admin_response: cleanReply,
                  admin_replies: updatedHistory,
                  status: nextStatus,
                  is_read: true,
                  read_at: selectedMessage.read_at || nowIso,
                  updated_at: nowIso,
                }
          )
          .eq('id', selectedMessage.id)
      );

      if (error) throw error;
      setReplyDraft('');
      await onRefresh();
      onNotify('Réponse envoyée et visible par le membre dans son espace.', 'success');
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Impossible d’envoyer la réponse.',
        'error'
      );
    } finally {
      setSendingReply(false);
    }
  };

  const selectedMember = selectedMessage ? getMemberLabel(selectedMessage) : null;
  const selectedUnread = selectedMessage ? isMessageUnread(selectedMessage) : false;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-white tracking-tight">
            Réception — Messages & Propositions membres
          </h2>
          <p className="text-sm text-[#a3a3a3]">
            Consultez les propositions envoyées par vos membres, répondez-leur directement et suivez leur traitement.
          </p>
        </div>
        <p className="text-xs text-[#a3a3a3] tabular-nums">
          {counts.unread > 0
            ? `${counts.unread} message${counts.unread > 1 ? 's' : ''} non lu${counts.unread > 1 ? 's' : ''}`
            : 'Tous les messages sont lus'}
        </p>
      </div>

      {/* Filters + Search */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Tous', count: counts.all },
              { id: 'unread', label: 'Non lus', count: counts.unread },
              { id: 'proposals', label: 'Propositions', count: counts.proposals },
              { id: 'requests', label: 'Demandes', count: counts.requests },
              { id: 'flagged', label: 'Signalements', count: counts.flagged },
              { id: 'archived', label: 'Traités & Archivés', count: counts.archived },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-white text-black'
                    : 'border border-white/10 bg-[#0d0d0d] text-[#a3a3a3] hover:border-white/25 hover:text-white'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`tabular-nums ${
                    active
                      ? 'text-black/70'
                      : tab.id === 'unread' && tab.count > 0
                        ? 'text-[#D4AF37] font-semibold'
                        : 'text-[#737373]'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full xl:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#737373]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher un membre, un sujet…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Master-Detail Split */}
      {filteredMessages.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Inbox className="h-5 w-5" />
          </div>
          <p className="text-sm font-medium text-white">
            {sortedMessages.length === 0
              ? 'Aucun message reçu pour le moment'
              : 'Aucun message dans cette vue'}
          </p>
          <p className="text-xs text-[#737373]">
            Les nouvelles propositions et demandes envoyées depuis l’espace membre apparaîtront ici en temps réel.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left list */}
          <div className="lg:col-span-5 overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
            <div className="max-h-[680px] overflow-y-auto divide-y divide-white/10">
              {filteredMessages.map((msg) => {
                const member = getMemberLabel(msg);
                const unread = isMessageUnread(msg);
                const active = msg.id === selectedMessage?.id;

                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setSelectedId(msg.id)}
                    className={`w-full text-left p-4 transition space-y-1.5 ${
                      active ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={`truncate ${unread ? 'font-semibold text-white' : 'text-[#d4d4d4]'}`}>
                        {member.name}
                      </span>
                      <span className="text-[11px] text-[#737373] tabular-nums shrink-0">
                        {formatFrDate(msg.created_at)}
                      </span>
                    </div>

                    <p
                      className={`truncate text-sm ${
                        unread ? 'font-semibold text-white' : 'font-medium text-[#d4d4d4]'
                      }`}
                    >
                      {msg.title}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#737373]">
                      <span>{getSuggestionTypeLabel(msg.suggestion_type)}</span>
                      <span>·</span>
                      <span>{getSuggestionStatusLabel(msg.status)}</span>
                      {unread && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-[#D4AF37]">Non lu</span>
                        </>
                      )}
                      {msg.is_flagged && (
                        <>
                          <span>·</span>
                          <span className="font-semibold text-red-400">Signalé</span>
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right detail reader & reply composer */}
          {selectedMessage && selectedMember && (
            <div className="lg:col-span-7 rounded-lg border border-white/10 bg-[#0b0b0b] overflow-hidden">
              {/* Message Header */}
              <div className="border-b border-white/10 p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <p className="text-xs text-[#D4AF37] font-medium">
                      {getSuggestionTypeLabel(selectedMessage.suggestion_type)} ·{' '}
                      {getSuggestionStatusLabel(selectedMessage.status)}
                      {selectedUnread ? ' · Non lu' : ''}
                    </p>
                    <h3 className="text-base font-semibold text-white break-words">
                      {selectedMessage.title}
                    </h3>
                  </div>
                  <span className="text-xs text-[#737373] tabular-nums shrink-0">
                    {formatFrDateTime(selectedMessage.created_at)}
                  </span>
                </div>

                {/* Member identity */}
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#a3a3a3]">
                  <span className="inline-flex items-center gap-1.5 text-white font-medium">
                    <User className="h-3.5 w-3.5 text-[#a3a3a3]" />
                    {selectedMember.name}
                  </span>
                  {selectedMember.email && (
                    <>
                      <span>·</span>
                      <span>{selectedMember.email}</span>
                    </>
                  )}
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleMarkReadToggle(selectedMessage)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {selectedUnread ? (
                      <CheckCheck className="h-3.5 w-3.5 text-[#D4AF37]" />
                    ) : (
                      <MailOpen className="h-3.5 w-3.5" />
                    )}
                    {selectedUnread ? 'Marquer comme lu' : 'Marquer comme non lu'}
                  </button>

                  {selectedMessage.status !== 'realized' && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleMarkTreated(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Marquer comme traité
                    </button>
                  )}

                  {selectedMessage.status !== 'declined' && (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleArchive(selectedMessage)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-[#141414] px-3 py-1.5 text-xs font-medium text-[#a3a3a3] transition hover:border-white/25 hover:text-white disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      <Archive className="h-3.5 w-3.5" />
                      Archiver
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleToggleFlag(selectedMessage)}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 whitespace-nowrap shrink-0 ${
                      selectedMessage.is_flagged
                        ? 'border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25'
                        : 'border-white/10 bg-[#141414] text-[#a3a3a3] hover:border-red-500/30 hover:text-red-300'
                    }`}
                  >
                    <Flag className="h-3.5 w-3.5" />
                    {selectedMessage.is_flagged ? 'Retirer le signalement' : 'Signaler'}
                  </button>
                </div>
              </div>

              {/* Message Content */}
              <div className="p-5 space-y-5">
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#737373]">
                    Contenu du message
                  </p>
                  <p className="text-sm text-[#e5e5e5] leading-relaxed whitespace-pre-wrap">
                    {selectedMessage.description ||
                      selectedMessage.concept ||
                      'Aucun détail complémentaire saisi par le membre.'}
                  </p>
                </div>

                {/* Structured details if present */}
                {(selectedMessage.city ||
                  selectedMessage.artist_type ||
                  selectedMessage.venue_type ||
                  selectedMessage.suggested_venue ||
                  selectedMessage.suggested_artists ||
                  selectedMessage.profile_url ||
                  selectedMessage.reference_url) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-white/10 pt-4 text-xs">
                    {selectedMessage.city && (
                      <div>
                        <span className="text-[#737373]">Ville</span>
                        <p className="text-white mt-0.5">{selectedMessage.city}</p>
                      </div>
                    )}
                    {selectedMessage.artist_type && (
                      <div>
                        <span className="text-[#737373]">Profil artiste</span>
                        <p className="text-white mt-0.5">{selectedMessage.artist_type}</p>
                      </div>
                    )}
                    {selectedMessage.venue_type && (
                      <div>
                        <span className="text-[#737373]">Type de lieu</span>
                        <p className="text-white mt-0.5">{selectedMessage.venue_type}</p>
                      </div>
                    )}
                    {selectedMessage.suggested_venue && (
                      <div>
                        <span className="text-[#737373]">Lieu suggéré</span>
                        <p className="text-white mt-0.5">{selectedMessage.suggested_venue}</p>
                      </div>
                    )}
                    {selectedMessage.suggested_artists && (
                      <div className="sm:col-span-2">
                        <span className="text-[#737373]">Artistes suggérés</span>
                        <p className="text-white mt-0.5">{selectedMessage.suggested_artists}</p>
                      </div>
                    )}
                    {isSafeHttpUrl(selectedMessage.profile_url) && (
                      <div className="sm:col-span-2">
                        <span className="text-[#737373] block">Lien de profil</span>
                        <a
                          href={selectedMessage.profile_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1.5 text-[#D4AF37] hover:underline break-all"
                        >
                          <span>{selectedMessage.profile_url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                    )}
                    {isSafeHttpUrl(selectedMessage.reference_url) && (
                      <div className="sm:col-span-2">
                        <span className="text-[#737373] block">Lien de référence</span>
                        <a
                          href={selectedMessage.reference_url!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-0.5 inline-flex items-center gap-1.5 text-[#D4AF37] hover:underline break-all"
                        >
                          <span>{selectedMessage.reference_url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" />
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {/* Exchange History */}
                {replyHistory.length > 0 && (
                  <div className="border-t border-white/10 pt-4 space-y-3">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#737373]">
                      Historique des réponses ({replyHistory.length})
                    </p>
                    <div className="space-y-2.5">
                      {replyHistory.map((entry) => (
                        <div
                          key={entry.id}
                          className="rounded-md border border-[#D4AF37]/25 bg-[#D4AF37]/[0.05] p-3.5 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[#D4AF37]">{entry.author}</span>
                            <span className="text-[11px] text-[#737373] tabular-nums">
                              {formatFrDateTime(entry.created_at)}
                            </span>
                          </div>
                          <p className="text-sm text-[#e5e5e5] leading-relaxed whitespace-pre-wrap">
                            {entry.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Reply Composer */}
                <form
                  onSubmit={handleSendReply}
                  className="border-t border-white/10 pt-4 space-y-3"
                >
                  <label className="block text-[11px] font-semibold uppercase tracking-[0.14em] text-[#a3a3a3]">
                    Répondre au membre
                  </label>
                  <textarea
                    rows={3}
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Rédigez votre réponse (elle sera enregistrée et visible dans l’espace membre LUMAREEL)…"
                    className="w-full rounded-md border border-white/15 bg-[#121212] px-3.5 py-2.5 text-sm text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
                  />
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[11px] text-[#737373]">
                      L’envoi marque automatiquement le message comme lu.
                    </span>
                    <button
                      type="submit"
                      disabled={sendingReply || !replyDraft.trim()}
                      className="inline-flex items-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2 text-xs font-semibold text-black transition hover:bg-[#e3c04f] disabled:opacity-40 whitespace-nowrap shrink-0"
                    >
                      {sendingReply ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                      Envoyer la réponse
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
