import React from 'react';
import { Bookmark, ChevronRight, Heart, Trash2 } from 'lucide-react';
import { ConcertEvent } from '../../types';
import { AccountSubPageHeader } from './AccountSubPageHeader';
import { MemberCollectionSummary } from './types';

interface AccountFavoritesViewProps {
  isEn: boolean;
  favoriteEvents: ConcertEvent[];
  personalCollections: MemberCollectionSummary[];
  onBack: () => void;
  onOpenEvent: (event: ConcertEvent) => void;
  onRemoveFavoriteEvent: (eventId: string) => void;
  onOpenMemories: () => void;
  onExploreEvents: () => void;
}

export const AccountFavoritesView: React.FC<AccountFavoritesViewProps> = ({
  isEn,
  favoriteEvents,
  personalCollections,
  onBack,
  onOpenEvent,
  onRemoveFavoriteEvent,
  onOpenMemories,
  onExploreEvents,
}) => {
  return (
    <div className="space-y-8">
      <AccountSubPageHeader
        title={isEn ? 'My Favorites' : 'Mes favoris'}
        subtitle={
          isEn
            ? 'Your saved events, artists and Souvenirs collections.'
            : 'Retrouvez les événements, artistes et collections Souvenirs que vous avez enregistrés.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* Événements et artistes enregistrés */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Saved events & artists' : 'Événements et artistes enregistrés'}
        </h2>

        {favoriteEvents.length === 0 ? (
          <div className="py-8 border-t border-b border-black/10 dark:border-white/10 space-y-3">
            <div className="flex items-center gap-2.5 text-black/60 dark:text-white/60">
              <Heart className="w-4 h-4" strokeWidth={1.6} />
              <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                {isEn ? 'No saved events yet' : 'Aucun événement enregistré pour le moment'}
              </p>
            </div>
            <p className="text-xs text-black/50 dark:text-white/50">
              {isEn
                ? 'Tap the heart icon on any concert to find it quickly here.'
                : 'Ajoutez un concert à vos favoris depuis la programmation pour le retrouver ici.'}
            </p>
            <button
              type="button"
              onClick={onExploreEvents}
              className="px-4 py-2 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
            >
              {isEn ? 'Browse concerts' : 'Découvrir la programmation'}
            </button>
          </div>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
            {favoriteEvents.map((ev) => (
              <div
                key={ev.id}
                className="py-3.5 flex items-center justify-between gap-4"
              >
                <button
                  type="button"
                  onClick={() => onOpenEvent(ev)}
                  className="flex items-center gap-3.5 min-w-0 flex-1 text-left hover:opacity-80 transition-opacity cursor-pointer"
                >
                  {(ev.officialPoster || ev.bannerImage) && (
                    <img
                      src={ev.officialPoster || ev.bannerImage}
                      alt={ev.title}
                      className="w-12 h-14 rounded object-cover bg-black/10 dark:bg-white/10 shrink-0"
                    />
                  )}
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-agrandir-extrabold truncate">{ev.title}</p>
                    <p className="text-xs text-black/55 dark:text-white/55 truncate">
                      {[ev.artist, ev.venue, ev.city].filter(Boolean).join(' · ')}
                    </p>
                    {ev.date && (
                      <p className="text-[11px] tabular-nums text-black/40 dark:text-white/40">
                        {ev.date}
                      </p>
                    )}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => onRemoveFavoriteEvent(ev.id)}
                  aria-label={isEn ? 'Remove from favorites' : 'Retirer des favoris'}
                  className="p-2 text-black/45 dark:text-white/45 hover:text-red-600 dark:hover:text-red-400 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-4 h-4" strokeWidth={1.6} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Collections Souvenirs enregistrées */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
            {isEn ? 'Saved Souvenirs collections' : 'Collections Souvenirs enregistrées'}
          </h2>
          <button
            type="button"
            onClick={onOpenMemories}
            className="text-xs font-agrandir-semibold text-black/60 dark:text-white/60 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
          >
            {isEn ? 'Open Souvenirs' : 'Ouvrir Souvenirs'}
          </button>
        </div>

        {personalCollections.length === 0 ? (
          <div className="py-7 border-t border-b border-black/10 dark:border-white/10 space-y-2">
            <div className="flex items-center gap-2.5 text-black/60 dark:text-white/60">
              <Bookmark className="w-4 h-4" strokeWidth={1.6} />
              <p className="text-sm font-agrandir-semibold text-[#111111] dark:text-white">
                {isEn ? 'No saved Souvenirs yet' : 'Aucune collection enregistrée'}
              </p>
            </div>
            <p className="text-xs text-black/50 dark:text-white/50">
              {isEn
                ? 'Save official concert photos from Souvenirs to organize your personal collections.'
                : 'Enregistrez vos photos préférées depuis la rubrique Souvenirs pour constituer vos collections personnelles.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
            {personalCollections.map((col) => (
              <button
                key={col.id}
                type="button"
                onClick={onOpenMemories}
                className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  {col.coverUrl ? (
                    <img
                      src={col.coverUrl}
                      alt={col.title}
                      className="w-11 h-11 rounded object-cover bg-black/10 dark:bg-white/10 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0">
                      <Bookmark className="w-4 h-4 opacity-50" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-agrandir-semibold truncate">{col.title}</p>
                    <p className="text-xs tabular-nums text-black/50 dark:text-white/50">
                      {col.photoKeys.length}{' '}
                      {isEn
                        ? col.photoKeys.length > 1
                          ? 'photos'
                          : 'photo'
                        : col.photoKeys.length > 1
                          ? 'photos'
                          : 'photo'}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
