import React from 'react';
import { useApp } from '../../context/AppContext';
import {
  ArrowLeft,
  Camera,
  ChevronRight,
  Crown,
  ExternalLink,
  Gift,
  LayoutDashboard,
  Mail,
  Printer,
  QrCode,
  Shield,
  ShoppingBag,
  Sliders,
  Ticket,
  Users,
} from 'lucide-react';

export type AdminSection =
  | 'overview'
  | 'events'
  | 'orders'
  | 'users'
  | 'access'
  | 'cms'
  | 'media'
  | 'loyalty'
  | 'membership'
  | 'emails';

interface AdminSidebarProps {
  currentSection: AdminSection;
  onSelectSection: (section: AdminSection) => void;
  selectedEventId: string | null;
  selectedEventTitle?: string;
  onClearSelectedEvent: () => void;
  eventsCount: number;
  ordersCount: number;
  unreadClubCount?: number;
  onExitAdmin: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenBatchPrint?: () => void;
  onOpenScanner?: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentSection,
  onSelectSection,
  selectedEventId,
  selectedEventTitle,
  onClearSelectedEvent,
  eventsCount,
  ordersCount,
  unreadClubCount = 0,
  onExitAdmin,
  isMobileOpen,
  onCloseMobile,
  onOpenBatchPrint,
  onOpenScanner,
}) => {
  const { platformSettings } = useApp();

  const navGroups: Array<{
    heading: string;
    items: Array<{
      id: AdminSection;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      count?: number;
      highlightCount?: boolean;
    }>;
  }> = [
    {
      heading: 'Pilotage',
      items: [
        { id: 'overview', label: 'Tableau de bord', icon: LayoutDashboard },
        { id: 'events', label: 'Concerts & Billetterie', icon: Ticket, count: eventsCount },
        { id: 'orders', label: 'Commandes & Ventes', icon: ShoppingBag, count: ordersCount },
        { id: 'access', label: 'LUMARÉEL ACCESS', icon: Shield },
        { id: 'users', label: 'Comptes & Utilisateurs', icon: Users },
      ],
    },
    {
      heading: 'Site public',
      items: [{ id: 'cms', label: 'Accueil & LUMARÉEL Black Card', icon: Sliders }],
    },
    {
      heading: 'Club & Fidélité',
      items: [
        {
          id: 'media',
          label: 'Club, Communauté & Backstage',
          icon: Camera,
          count: unreadClubCount,
          highlightCount: true,
        },
        { id: 'loyalty', label: 'Les Privilèges', icon: Gift },
        { id: 'membership', label: 'Adhésions & LUMARÉEL Black Card', icon: Crown },
      ],
    },
    {
      heading: 'Communication',
      items: [{ id: 'emails', label: 'E-mails & Réception', icon: Mail }],
    },
  ];

  return (
    <>
      {isMobileOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        className={`fixed lg:sticky top-0 left-0 z-50 flex h-screen w-68 flex-col justify-between border-r border-white/10 bg-[#080808] transition-transform duration-200 ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header & Navigation */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
            <div className="flex min-w-0 flex-col gap-1">
              <img
                src="/assets/logo-lumareel.png"
                alt={platformSettings.platformName || 'LUMAREEL CO.'}
                className="h-6 w-auto object-contain object-left"
              />
              <span className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#737373]">
                Administration
              </span>
            </div>
          </div>

          {/* Active Event Context Bar */}
          {selectedEventId && (
            <div className="mx-3 mt-3 shrink-0 rounded-lg border border-white/10 bg-[#101010] p-3 space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#D4AF37]">
                Événement ouvert
              </p>
              <p className="truncate text-xs font-semibold text-white">
                {selectedEventTitle || 'Concert sélectionné'}
              </p>
              <button
                type="button"
                onClick={() => {
                  onClearSelectedEvent();
                  onSelectSection('events');
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-white/15 bg-[#171717] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1f1f1f] whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Tous les concerts</span>
              </button>
            </div>
          )}

          {/* Navigation Groups */}
          <nav
            aria-label="Navigation administration"
            className="flex-1 overflow-y-auto px-3 py-4 space-y-5"
          >
            {navGroups.map((group) => (
              <div key={group.heading} className="space-y-1">
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#737373]">
                  {group.heading}
                </p>

                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentSection === item.id && !selectedEventId;
                  const hasCount = typeof item.count === 'number' && item.count > 0;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onClearSelectedEvent();
                        onSelectSection(item.id);
                        onCloseMobile();
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-xs font-medium transition cursor-pointer ${
                        isActive
                          ? 'bg-white text-black font-semibold'
                          : 'text-[#a3a3a3] hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isActive ? 'text-black' : 'text-[#737373]'
                          }`}
                        />
                        <span className="truncate">{item.label}</span>
                      </div>

                      {hasCount && (
                        <span
                          className={`shrink-0 tabular-nums text-[11px] font-semibold leading-none ${
                            item.highlightCount
                              ? isActive
                                ? 'rounded bg-black px-1.5 py-0.5 text-[#D4AF37]'
                                : 'rounded bg-[#D4AF37] px-1.5 py-0.5 text-black'
                              : isActive
                                ? 'text-black/70'
                                : 'text-[#737373]'
                          }`}
                        >
                          {item.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        {/* Footer Actions */}
        <div className="shrink-0 space-y-2 border-t border-white/10 p-3">
          {onOpenScanner && (
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onOpenScanner();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-[#D4AF37]/35 bg-[#151208] px-3 py-2 text-xs font-semibold text-[#D4AF37] transition hover:border-[#D4AF37]/60 hover:bg-[#1e190b] cursor-pointer whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-2">
                <QrCode className="h-3.5 w-3.5" />
                Ouvrir le Scanner
              </span>
              <ChevronRight className="h-3.5 w-3.5 opacity-70" />
            </button>
          )}

          {onOpenBatchPrint && (
            <button
              type="button"
              onClick={() => {
                onOpenBatchPrint();
                onCloseMobile();
              }}
              className="flex w-full items-center justify-between gap-2 rounded-md border border-white/15 bg-[#121212] px-3 py-2 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] cursor-pointer whitespace-nowrap"
            >
              <span className="inline-flex items-center gap-2">
                <Printer className="h-3.5 w-3.5 text-[#a3a3a3]" />
                Impression billets
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-[#737373]" />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onCloseMobile();
              onExitAdmin();
            }}
            className="flex w-full items-center justify-between gap-2 rounded-md bg-white px-3 py-2 text-xs font-semibold text-black transition hover:bg-[#e5e5e5] cursor-pointer whitespace-nowrap"
          >
            <span className="inline-flex items-center gap-2">
              <ExternalLink className="h-3.5 w-3.5" />
              Voir le site public
            </span>
            <ChevronRight className="h-3.5 w-3.5 text-black/60" />
          </button>
        </div>
      </aside>
    </>
  );
};
