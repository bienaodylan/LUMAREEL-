import React from 'react';
import { Menu, Plus, ChevronRight, ExternalLink, QrCode, Printer } from 'lucide-react';
import { AdminSection } from './AdminSidebar';

interface AdminHeaderProps {
  currentSection: AdminSection;
  selectedEventTitle?: string;
  eventSubTab?: string;
  onOpenMobileMenu: () => void;
  onCreateEventClick?: () => void;
  onNavigatePublic?: () => void;
  onOpenBatchPrint?: () => void;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  currentSection,
  selectedEventTitle,
  eventSubTab,
  onOpenMobileMenu,
  onCreateEventClick,
  onNavigatePublic,
  onOpenBatchPrint,
}) => {
  const getSectionTitle = () => {
    switch (currentSection) {
      case 'overview':
        return 'Tableau de bord';
      case 'users':
        return 'Comptes & Utilisateurs';
      case 'activity_logs':
        return 'Journal d’activité (Lecture seule)';
      case 'cms':
        return 'CMS · Accueil & LUMARÉEL Black Card';
      case 'media_library':
        return 'Médiathèque Centrale';
      case 'souvenirs':
        return 'Souvenirs & Collections Éditoriales';
      case 'loyalty':
        return 'Gift Points, Parrainage & Audit';
      case 'workshop':
        return 'Cartes Club & Encodage Puces (NFC/RFID)';
      case 'membership':
        return 'Adhésions & Membres';
      case 'events':
        return 'Concerts & Événements';
      case 'orders':
        return 'Commandes & Ventes';
      case 'media':
        return 'Club · Contenus & communauté';
      case 'archives':
        return 'Archives & CMS Vidéo';
      case 'inbox':
        return 'Boîte de réception';
      case 'emails':
        return 'Journal Transactionnel';
      default:
        return 'Administration';
    }
  };

  const getSubTabLabel = () => {
    switch (eventSubTab) {
      case 'overview': return 'Vue générale';
      case 'details': return 'Informations';
      case 'media': return 'Médias & Visuels';
      case 'tickets': return 'Billetterie & Tarifs';
      case 'orders': return 'Commandes';
      case 'analytics': return 'Statistiques';
      case 'settings': return 'Paramètres';
      default: return '';
    }
  };

  return (
    <header className="sticky top-0 z-30 bg-[#060606]/90 backdrop-blur-md border-b border-white/10 px-4 sm:px-8 py-3.5 flex items-center justify-between gap-4">
      
      {/* Left: Mobile hamburger & Breadcrumbs */}
      <div className="flex items-center gap-3">
        <button
          onClick={onOpenMobileMenu}
          className="lg:hidden p-2 rounded-xl bg-white/5 border border-white/10 text-white hover:bg-white/10"
          aria-label="Menu"
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* Hierarchical Breadcrumbs */}
        <nav className="flex items-center gap-1.5 text-xs font-agrandir-regular">
          <span className="text-[#666]">Administration</span>
          <ChevronRight className="w-3 h-3 text-[#444]" />

          {selectedEventTitle ? (
            <>
              <span className="text-[#888]">Événements</span>
              <ChevronRight className="w-3 h-3 text-[#444]" />
              <span className="text-white font-agrandir-bold truncate max-w-[140px] sm:max-w-[220px]">
                {selectedEventTitle}
              </span>
              {eventSubTab && (
                <>
                  <ChevronRight className="w-3 h-3 text-[#444]" />
                  <span className="text-neutral-300 font-agrandir-semibold">
                    {getSubTabLabel()}
                  </span>
                </>
              )}
            </>
          ) : (
            <span className="text-white font-agrandir-bold">
              {getSectionTitle()}
            </span>
          )}
        </nav>
      </div>

      {/* Right: Quick actions */}
      <div className="flex items-center gap-2.5">
        {onNavigatePublic && (
          <button
            type="button"
            onClick={onNavigatePublic}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.16] border border-white/20 text-xs font-agrandir-bold text-white transition-colors cursor-pointer"
            title="Ouvrir le site public LUMARÉEL"
          >
            <ExternalLink className="w-3.5 h-3.5 text-white shrink-0" />
            <span className="hidden sm:inline">Public Site</span>
            <span className="sm:hidden">Public Site</span>
          </button>
        )}

        {onOpenBatchPrint && (
          <button
            type="button"
            onClick={onOpenBatchPrint}
            className="hidden md:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.15] border border-white/20 text-xs font-agrandir-semibold text-white transition-colors cursor-pointer"
            title="Demande d'impression de billets physiques sécurisés"
          >
            <Printer className="w-3.5 h-3.5 text-white" />
            <span>Impression Billets</span>
          </button>
        )}

        {onCreateEventClick && (
          <button
            type="button"
            onClick={onCreateEventClick}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white hover:bg-neutral-200 text-black font-agrandir-extrabold text-xs uppercase tracking-wider transition-colors cursor-pointer shadow-lg"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Créer un événement</span>
            <span className="sm:hidden">Créer</span>
          </button>
        )}
      </div>

    </header>
  );
};
