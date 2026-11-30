import React, { useMemo, useState } from 'react';
import { ConcertEvent } from '../../../types';
import { ArrowRight, ExternalLink, Plus, Search, Ticket } from 'lucide-react';

interface AdminEventsListViewProps {
  events: ConcertEvent[];
  onSelectEvent: (eventId: string) => void;
  onCreateEvent: () => void;
  onPreviewPublic: (slug: string) => void;
}

export const AdminEventsListView: React.FC<AdminEventsListViewProps> = ({
  events,
  onSelectEvent,
  onCreateEvent,
  onPreviewPublic,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'published' | 'draft' | 'archived'>(
    'all'
  );

  const counts = useMemo(
    () => ({
      all: events.length,
      published: events.filter((e) => e.status === 'published').length,
      draft: events.filter((e) => e.status === 'draft').length,
      archived: events.filter((e) => e.status === 'cancelled' || e.status === 'completed').length,
    }),
    [events]
  );

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((evt) => {
      const matchesStatus =
        statusFilter === 'all' ||
        (statusFilter === 'published' && evt.status === 'published') ||
        (statusFilter === 'draft' && evt.status === 'draft') ||
        (statusFilter === 'archived' &&
          (evt.status === 'cancelled' || evt.status === 'completed'));

      if (!matchesStatus) return false;
      if (!q) return true;
      return (
        evt.title.toLowerCase().includes(q) ||
        evt.artist.toLowerCase().includes(q) ||
        evt.venue.toLowerCase().includes(q) ||
        (evt.city || '').toLowerCase().includes(q)
      );
    });
  }, [events, statusFilter, search]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#D4AF37]">
            Pilotage · Billetterie &amp; programmation publique
          </p>
          <h1 className="text-2xl font-semibold tracking-tight text-white">
            Concerts &amp; Billetterie
          </h1>
          <p className="text-sm text-[#a3a3a3]">
            Les événements publiés ici sont immédiatement visibles et réservables sur la page d’accueil publique.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateEvent}
          className="inline-flex items-center justify-center gap-2 rounded-md bg-[#D4AF37] px-4 py-2.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          Nouveau concert
        </button>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'Tous', count: counts.all },
              { id: 'published', label: 'Publiés', count: counts.published },
              { id: 'draft', label: 'Brouillons', count: counts.draft },
              { id: 'archived', label: 'Clôturés', count: counts.archived },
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
            placeholder="Rechercher un artiste, une salle…"
            className="w-full rounded-md border border-white/10 bg-[#0c0c0c] py-2 pl-9 pr-3 text-xs text-white placeholder-[#737373] focus:border-[#D4AF37]/60 focus:outline-none"
          />
        </div>
      </div>

      {/* Events List */}
      {filteredEvents.length === 0 ? (
        <div className="rounded-lg border border-white/10 bg-[#0b0b0b] p-10 text-center space-y-3">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-lg border border-white/10 bg-[#141414] text-[#a3a3a3]">
            <Ticket className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-medium text-white">
              {events.length === 0
                ? 'Aucun concert créé pour le moment'
                : 'Aucun concert ne correspond à votre filtre'}
            </p>
            <p className="text-xs text-[#737373]">
              Créez un concert officiel pour configurer ses visuels, ses quotas et sa billetterie.
            </p>
          </div>
          {events.length === 0 && (
            <button
              type="button"
              onClick={onCreateEvent}
              className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-[#e5e5e5]"
            >
              <Plus className="h-3.5 w-3.5" />
              Créer un concert
            </button>
          )}
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0b0b]">
          <div className="divide-y divide-white/10">
            {filteredEvents.map((evt) => {
              const totalSold = (evt.categories || []).reduce((acc, c) => acc + c.sold, 0);
              const totalQuota = (evt.categories || []).reduce((acc, c) => acc + c.quota, 0);
              const totalRevenue = (evt.categories || []).reduce(
                (acc, c) => acc + c.sold * c.price,
                0
              );
              const fillPct =
                totalQuota > 0 ? Math.min(100, Math.round((totalSold / totalQuota) * 100)) : 0;

              return (
                <div
                  key={evt.id}
                  className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 p-4 transition hover:bg-white/[0.02]"
                >
                  <div className="flex items-center gap-4 min-w-0 flex-1">
                    <img
                      src={evt.officialPoster || evt.bannerImage || '/assets/logo-lumareel.png'}
                      alt={evt.title}
                      className="h-16 w-14 shrink-0 rounded-md border border-white/10 object-cover bg-black"
                    />

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                        <h3 className="truncate text-sm font-semibold text-white">
                          {evt.artist} — {evt.title}
                        </h3>
                        <span
                          className={`text-xs font-medium ${
                            evt.status === 'published'
                              ? 'text-emerald-400'
                              : evt.status === 'draft'
                                ? 'text-[#D4AF37]'
                                : 'text-[#737373]'
                          }`}
                        >
                          {evt.status === 'published'
                            ? 'Publié'
                            : evt.status === 'draft'
                              ? 'Brouillon'
                              : 'Clôturé'}
                        </span>
                        {evt.isFeatured && (
                          <span className="text-xs text-[#D4AF37]">· À la une</span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#737373] tabular-nums">
                        <span>{evt.date}</span>
                        {evt.time && (
                          <>
                            <span>·</span>
                            <span>{evt.time}</span>
                          </>
                        )}
                        <span>·</span>
                        <span className="text-[#a3a3a3]">{evt.venue}</span>
                        <span>·</span>
                        <span>
                          {totalSold.toLocaleString('fr-FR')} / {totalQuota.toLocaleString('fr-FR')}{' '}
                          billets ({fillPct}%)
                        </span>
                        <span>·</span>
                        <span className="text-white font-medium">
                          {totalRevenue.toLocaleString('fr-FR')} FCFA
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPreviewPublic(evt.slug)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#141414] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1c1c1c] whitespace-nowrap shrink-0"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Voir sur le site
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectEvent(evt.id)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white px-3.5 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] whitespace-nowrap shrink-0"
                    >
                      Ouvrir la fiche
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
