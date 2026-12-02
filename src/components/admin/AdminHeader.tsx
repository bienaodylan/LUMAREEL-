import React from 'react';
import { ChevronRight, ExternalLink, Menu, Plus, Printer, QrCode } from 'lucide-react';
import { AdminSection } from './AdminSidebar';

interface AdminHeaderProps {
  currentSection: AdminSection;
  selectedEventTitle?: string;
  eventSubTab?: string;
  onOpenMobileMenu: () => void;
  onCreateEventClick?: () => void;
  onNavigatePublic?: () => void;
  onOpenBatchPrint?: () => void;
  onOpenScanner?: () => void;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  currentSection,
  selectedEventTitle,
  eventSubTab,
  onOpenMobileMenu,
  onCreateEventClick,
  onNavigatePublic,
  onOpenBatchPrint,
  onOpenScanner,
}) => {
  const getSectionTitle = () => {
    switch (currentSection) {
      case 'overview':
        return 'Tableau de bord';
      case 'events':
        return 'Concerts & Billetterie';
      case 'orders':
        return 'Commandes & Ventes';
      case 'users':
        return 'Comptes & Utilisateurs';
      case 'cms':
        return 'Accueil & LUMARÉEL Black Card';
      case 'media':
        return 'Club, Communauté & Backstage';
      case 'loyalty':
        return 'Gift Points & Parrainage';
      case 'membership':
        return 'Adhésions & LUMARÉEL Black Card';
      case 'access':
        return 'LUMARÉEL ACCESS';
      case 'emails':
        return 'E-mails & Réception';
      default:
        return 'Administration';
    }
  };

  const getSubTabLabel = () => {
    switch (eventSubTab) {
      case 'overview':
        return 'Vue générale';
      case 'details':
        return 'Informations';
      case 'media':
        return 'Médias & Visuels';
      case 'tickets':
        return 'Billetterie & Tarifs';
      case 'orders':
        return 'Commandes';
      case 'analytics':
        return 'Statistiques';
      case 'settings':
        return 'Paramètres';
      default:
        return '';
    }
  };

  return (
    <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-white/10 bg-[#060606]/95 px-4 py-3.5 backdrop-blur-md sm:px-8">
      {/* Left: Mobile trigger & Breadcrumb */}
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-md border border-white/15 bg-[#121212] p-2 text-white hover:border-white/30 lg:hidden"
          aria-label="Ouvrir le menu"
        >
          <Menu className="h-4 w-4" />
        </button>

        <nav aria-label="Fil d’Ariane" className="flex min-w-0 items-center gap-1.5 text-xs">
          <span className="text-[#737373] whitespace-nowrap shrink-0">Administration</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#525252]" />

          {selectedEventTitle ? (
            <>
              <span className="hidden sm:inline text-[#a3a3a3] whitespace-nowrap shrink-0">
                Concerts &amp; Billetterie
              </span>
              <ChevronRight className="hidden sm:inline h-3.5 w-3.5 shrink-0 text-[#525252]" />
              <span className="truncate font-semibold text-white max-w-[160px] sm:max-w-[260px]">
                {selectedEventTitle}
              </span>
              {eventSubTab && (
                <>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#525252]" />
                  <span className="text-[#a3a3a3] whitespace-nowrap shrink-0">
                    {getSubTabLabel()}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="truncate font-semibold text-white">{getSectionTitle()}</span>
          )}
        </nav>
      </div>

      {/* Right: Clean Single-Line Actions */}
      <div className="flex shrink-0 items-center gap-2">
        {onOpenScanner && (
          <button
            type="button"
            onClick={onOpenScanner}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#D4AF37]/40 bg-[#151208] px-3 py-1.5 text-xs font-semibold text-[#D4AF37] transition hover:border-[#D4AF37]/70 hover:bg-[#1f1a0a] cursor-pointer whitespace-nowrap shrink-0"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span>Scanner</span>
          </button>
        )}

        {onNavigatePublic && (
          <button
            type="button"
            onClick={onNavigatePublic}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121212] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] cursor-pointer whitespace-nowrap shrink-0"
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            <span>Site public</span>
          </button>
        )}

        {onOpenBatchPrint && (
          <button
            type="button"
            onClick={onOpenBatchPrint}
            className="hidden md:inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#121212] px-3 py-1.5 text-xs font-medium text-white transition hover:border-white/30 hover:bg-[#1a1a1a] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="h-3.5 w-3.5 shrink-0" />
            <span>Impression</span>
          </button>
        )}

        {onCreateEventClick && (
          <button
            type="button"
            onClick={onCreateEventClick}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#D4AF37] px-3.5 py-1.5 text-xs font-semibold text-black transition hover:bg-[#e3c04f] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Nouveau concert</span>
            <span className="sm:hidden">Créer</span>
          </button>
        )}
      </div>
    </header>
  );
};
