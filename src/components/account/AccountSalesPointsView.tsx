import React from 'react';
import { ArrowUpRight, Clock, MapPin, ShieldCheck, Ticket } from 'lucide-react';
import { AccountSubPageHeader } from './AccountSubPageHeader';

interface AccountSalesPointsViewProps {
  isEn: boolean;
  onBack: () => void;
  onOpenTicketing: () => void;
  onOpenSupport: () => void;
}

export const AccountSalesPointsView: React.FC<AccountSalesPointsViewProps> = ({
  isEn,
  onBack,
  onOpenTicketing,
  onOpenSupport,
}) => {
  const desks = [
    {
      city: 'Abidjan',
      name: isEn ? 'LUMAREEL Official Desk — Plateau / Cocody' : 'Guichet officiel LUMAREEL — Abidjan',
      details: isEn
        ? 'Physical ticket issuance, LUMAREEL Black Card pickup and VIP accreditation.'
        : 'Retrait de billets officiels, remise de la LUMAREEL Black Card et accréditations.',
      hours: isEn ? 'Mon – Sat · 09:30 – 18:30 (GMT)' : 'Lun – Sam · 09h30 – 18h30 (GMT)',
    },
    {
      city: isEn ? 'Event Venues' : 'Salles & Événements',
      name: isEn ? 'Official On-Site Box Office' : 'Billetterie officielle sur site',
      details: isEn
        ? 'Available on concert days from door opening for last-minute access and QR verification.'
        : 'Ouverte les jours d’événements dès l’ouverture des portes pour l’accueil et le contrôle QR.',
      hours: isEn ? 'Event days · From 2h before doors' : 'Jours d’événements · Dès 2h avant l’ouverture',
    },
  ];

  return (
    <div className="space-y-9">
      <AccountSubPageHeader
        title={isEn ? 'Points of Sale' : 'Point de vente'}
        subtitle={
          isEn
            ? 'Official LUMAREEL CO. ticketing channels and authorized box offices.'
            : 'Canaux officiels de billetterie et points de retrait agréés LUMAREEL CO.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* BILLETTERIE EN LIGNE OFFICIELLE */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Official online ticketing' : 'Billetterie en ligne officielle'}
        </h2>
        <div className="border-t border-b border-black/10 dark:border-white/10 py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-agrandir-semibold flex items-center gap-2">
              <Ticket className="w-4 h-4 opacity-60" strokeWidth={1.6} />
              <span>lumareel.co</span>
            </p>
            <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed">
              {isEn
                ? 'Instant secured QR tickets delivered directly to your account and email.'
                : 'Émission immédiate de vos billets sécurisés par QR code dans votre compte et par e-mail.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenTicketing}
            className="min-h-[40px] px-4 rounded-md bg-[#111111] text-white dark:bg-white dark:text-black text-xs font-agrandir-extrabold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <span>{isEn ? 'View events' : 'Voir les événements'}</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </section>

      {/* GUICHETS AGRÉÉS */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Authorized desks' : 'Points de vente physiques'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {desks.map((desk) => (
            <div key={desk.name} className="py-4 space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-agrandir-semibold flex items-center gap-2">
                  <MapPin className="w-4 h-4 opacity-60 shrink-0" strokeWidth={1.6} />
                  <span>{desk.name}</span>
                </p>
                <span className="text-[11px] text-black/45 dark:text-white/45 shrink-0">
                  {desk.city}
                </span>
              </div>
              <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed pl-6">
                {desk.details}
              </p>
              <p className="text-[11px] text-black/45 dark:text-white/45 flex items-center gap-1.5 pl-6">
                <Clock className="w-3 h-3" strokeWidth={1.6} />
                <span>{desk.hours}</span>
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* GARANTIE AUTHENTICITÉ */}
      <section className="border-t border-b border-black/10 dark:border-white/10 py-4 space-y-2.5">
        <p className="text-xs font-agrandir-semibold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 opacity-65 shrink-0" strokeWidth={1.6} />
          <span>
            {isEn ? 'Official ticket authenticity' : 'Authenticité des billets LUMAREEL CO.'}
          </span>
        </p>
        <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed">
          {isEn
            ? 'For your security, purchase your tickets exclusively through lumareel.co or our official desks. To request group bookings or verify a reseller, contact our team.'
            : 'Pour votre sécurité, procurez-vous vos billets uniquement sur lumareel.co ou auprès de nos guichets officiels. Pour une commande de groupe ou vérifier un point partenaire, contactez notre assistance.'}
        </p>
        <button
          type="button"
          onClick={onOpenSupport}
          className="text-xs font-agrandir-semibold underline text-black/75 dark:text-white/75 hover:text-black dark:hover:text-white cursor-pointer"
        >
          {isEn ? 'Contact LUMAREEL Support' : 'Contacter le support LUMAREEL'}
        </button>
      </section>
    </div>
  );
};
