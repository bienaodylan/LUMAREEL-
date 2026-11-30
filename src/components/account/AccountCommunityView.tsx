import React from 'react';
import { Camera, ChevronRight, Clapperboard, CreditCard, Mic2 } from 'lucide-react';
import { MembershipCard } from '../../types';
import { AccountSubPageHeader } from './AccountSubPageHeader';

interface AccountCommunityViewProps {
  isEn: boolean;
  memberCard: MembershipCard | null;
  onBack: () => void;
  onNavigate: (page: 'member_card' | 'backstage' | 'memories' | 'suggestions') => void;
}

export const AccountCommunityView: React.FC<AccountCommunityViewProps> = ({
  isEn,
  memberCard,
  onBack,
  onNavigate,
}) => {
  const cardStatusLabel = memberCard
    ? memberCard.cardStatus === 'active'
      ? isEn
        ? 'Active'
        : 'Active'
      : memberCard.cardStatus === 'pending'
        ? isEn
          ? 'Pending activation'
          : 'En attente d’activation'
        : memberCard.cardStatus
    : isEn
      ? 'Not activated'
      : 'Non activée';

  const items: Array<{
    title: string;
    description: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    page: 'member_card' | 'backstage' | 'memories' | 'suggestions';
  }> = [
    {
      title: 'LUMAREEL Card',
      description: memberCard
        ? `${isEn ? 'Card' : 'Carte'} ${memberCard.cardNumber} · ${cardStatusLabel}`
        : isEn
          ? 'Discover membership privileges and activate your LUMAREEL Card.'
          : 'Découvrez votre adhésion, vos privilèges et les accès réservés.',
      icon: CreditCard,
      page: 'member_card',
    },
    {
      title: 'Backstage',
      description: isEn
        ? 'Exclusive rehearsal footage, behind-the-scenes videos and artist sessions.'
        : 'Accédez aux coulisses, répétitions et vidéos exclusives réservées aux membres.',
      icon: Clapperboard,
      page: 'backstage',
    },
    {
      title: isEn ? 'Souvenirs' : 'Souvenirs',
      description: isEn
        ? 'Official concert photography and editorial collections.'
        : 'Retrouvez les photographies officielles et les albums des concerts LUMAREEL.',
      icon: Camera,
      page: 'memories',
    },
    {
      title: isEn ? 'Your Voice' : 'Votre Voix',
      description: isEn
        ? 'Suggest artists, venues or concert concepts directly to the LUMAREEL team.'
        : 'Proposez des artistes, des lieux ou des concepts de concerts à l’équipe LUMAREEL.',
      icon: Mic2,
      page: 'suggestions',
    },
  ];

  return (
    <div className="space-y-8">
      <AccountSubPageHeader
        title={isEn ? 'My Community' : 'Ma communauté'}
        subtitle={
          isEn
            ? 'Your Club membership, LUMAREEL Card, benefits and community spaces.'
            : 'Votre espace Club, votre adhésion LUMAREEL Card, vos avantages et les accès communautaires disponibles.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* Statut adhésion sobre */}
      <section className="py-5 px-4 border border-black/10 dark:border-white/10 rounded-md flex items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <p className="text-[11px] uppercase tracking-[0.16em] text-black/45 dark:text-white/45 font-agrandir-semibold">
            {isEn ? 'Membership status' : 'Statut d’adhésion'}
          </p>
          <p className="text-sm font-agrandir-extrabold">
            {memberCard
              ? `LUMAREEL Black Card · ${cardStatusLabel}`
              : isEn
                ? 'LUMAREEL Member'
                : 'Membre LUMAREEL'}
          </p>
          {memberCard?.cardNumber && (
            <p className="text-xs font-mono text-black/55 dark:text-white/55">
              N° {memberCard.cardNumber}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => onNavigate('member_card')}
          className="px-3.5 py-2 rounded-md border border-black/15 dark:border-white/15 text-xs font-agrandir-semibold hover:bg-black/[0.04] dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
        >
          {memberCard
            ? isEn
              ? 'View card'
              : 'Voir ma carte'
            : isEn
              ? 'Discover'
              : 'Découvrir'}
        </button>
      </section>

      {/* Accès communautaires */}
      <section className="space-y-2">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Club spaces' : 'Accès Club & communauté'}
        </h2>

        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.title}
                type="button"
                onClick={() => onNavigate(item.page)}
                className="w-full py-4 flex items-center justify-between gap-4 text-left hover:opacity-75 transition-opacity cursor-pointer"
              >
                <div className="flex items-start gap-3.5 min-w-0">
                  <Icon className="w-4 h-4 mt-0.5 text-black/60 dark:text-white/60 shrink-0" strokeWidth={1.6} />
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-agrandir-semibold">{item.title}</p>
                    <p className="text-xs text-black/50 dark:text-white/50 leading-relaxed">
                      {item.description}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-black/35 dark:text-white/35 shrink-0" />
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
