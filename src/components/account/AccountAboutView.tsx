import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileText, Mail, Shield } from 'lucide-react';
import { AccountSubPageHeader } from './AccountSubPageHeader';

interface AccountAboutViewProps {
  isEn: boolean;
  onBack: () => void;
}

type LegalDocId = 'terms' | 'privacy' | 'legal';

export const AccountAboutView: React.FC<AccountAboutViewProps> = ({ isEn, onBack }) => {
  const [openDoc, setOpenDoc] = useState<LegalDocId | null>(null);

  const docs: Array<{
    id: LegalDocId;
    title: string;
    icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
    paragraphs: string[];
  }> = [
    {
      id: 'terms',
      title: isEn ? 'Terms of Use' : 'Conditions d’utilisation',
      icon: FileText,
      paragraphs: isEn
        ? [
            'By using the LUMAREEL CO. platform, you agree to provide accurate information when booking tickets or managing your account.',
            'Each issued ticket contains a unique verification code valid for a single admission. Official ticket transfers reassign validity exclusively to the new recipient.',
            'Access to Club, Backstage and LUMAREEL Card benefits is reserved to active members in compliance with LUMAREEL CO. guidelines.',
          ]
        : [
            'En utilisant la plateforme LUMAREEL CO., vous vous engagez à fournir des informations exactes lors de vos réservations et de la gestion de votre compte.',
            'Chaque billet émis dispose d’un code de vérification unique valable pour une seule entrée. Lors d’un transfert officiel de billet, les droits d’accès sont intégralement transférés au nouveau titulaire.',
            'Les accès Club, Backstage et LUMAREEL Card sont réservés aux membres actifs conformément aux règles d’utilisation de LUMAREEL CO.',
          ],
    },
    {
      id: 'privacy',
      title: isEn ? 'Privacy Policy' : 'Politique de confidentialité',
      icon: Shield,
      paragraphs: isEn
        ? [
            'LUMAREEL CO. collects only the data necessary to operate your account, issue and verify tickets, deliver order confirmations and manage your optional notification preferences.',
            'Your display name and profile photo can be updated or removed at any time from My Page without affecting your past bookings.',
            'You may request account deletion from Settings at any time. Billing and ticket records required by law are archived securely in accordance with applicable regulations.',
          ]
        : [
            'LUMAREEL CO. collecte uniquement les données nécessaires au fonctionnement de votre compte, à l’émission et au contrôle de vos billets, à l’envoi de vos confirmations et à la gestion de vos préférences.',
            'Vous pouvez modifier votre nom affiché ainsi que votre photo de profil à tout moment depuis Ma page, sans impact sur l’historique de vos commandes.',
            'Vous pouvez demander la suppression de votre compte depuis Paramètres. Les données nécessaires à la traçabilité des commandes et aux obligations légales sont archivées conformément à la réglementation applicable.',
          ],
    },
    {
      id: 'legal',
      title: isEn ? 'Legal Notices' : 'Mentions légales',
      icon: FileText,
      paragraphs: isEn
        ? [
            'Publisher: LUMAREEL CO. — Cultural Production, Live Events & Ticketing Platform.',
            'Official domain: lumareel.co · Member support: support@lumareel.co.',
            'All trademarks, event photography, audio-visual productions and editorial materials published on LUMAREEL CO. are protected by intellectual property laws.',
          ]
        : [
            'Éditeur : LUMAREEL CO. — Production culturelle, événements live et billetterie officielle.',
            'Site officiel : lumareel.co · Assistance membres : support@lumareel.co.',
            'L’ensemble des marques, photographies d’événements, productions audiovisuelles et contenus éditoriaux présents sur LUMAREEL CO. sont protégés par le droit de la propriété intellectuelle.',
          ],
    },
  ];

  return (
    <div className="space-y-9">
      <AccountSubPageHeader
        title={isEn ? 'About LUMAREEL' : 'À propos de LUMAREEL'}
        subtitle={
          isEn
            ? 'Platform information, terms and legal documentation.'
            : 'Présentation de la plateforme, engagements et informations légales.'
        }
        backLabel={isEn ? 'My Account' : 'Mon compte'}
        onBack={onBack}
      />

      {/* PRÉSENTATION */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          LUMAREEL CO.
        </h2>
        <div className="border-t border-b border-black/10 dark:border-white/10 py-5 space-y-3">
          <p className="text-sm text-[#111111] dark:text-white leading-relaxed">
            {isEn
              ? 'LUMAREEL CO. brings together live music productions, secured official ticketing, exclusive Backstage media, curated Souvenirs and the LUMAREEL Card community.'
              : 'LUMAREEL CO. réunit des productions musicales live, une billetterie officielle sécurisée, des contenus exclusifs Backstage, des archives Souvenirs et la communauté LUMAREEL Card.'}
          </p>
          <p className="text-xs text-black/55 dark:text-white/55 leading-relaxed">
            {isEn
              ? 'Every concert, ticket and member space is designed to provide a direct, reliable and refined experience.'
              : 'Chaque événement, billet et espace membre est conçu pour vous offrir une expérience directe, fiable et soignée.'}
          </p>
        </div>
      </section>

      {/* DOCUMENTS LÉGAUX */}
      <section className="space-y-3">
        <h2 className="text-[11px] uppercase tracking-[0.16em] font-agrandir-semibold text-black/45 dark:text-white/45">
          {isEn ? 'Legal information' : 'Informations légales'}
        </h2>
        <div className="divide-y divide-black/10 dark:divide-white/10 border-t border-b border-black/10 dark:border-white/10">
          {docs.map((doc) => {
            const Icon = doc.icon;
            const expanded = openDoc === doc.id;
            return (
              <div key={doc.id} className="py-4">
                <button
                  type="button"
                  onClick={() => setOpenDoc(expanded ? null : doc.id)}
                  aria-expanded={expanded}
                  className="w-full flex items-center justify-between gap-4 text-left cursor-pointer hover:opacity-75 transition-opacity"
                >
                  <span className="text-sm font-agrandir-semibold flex items-center gap-2.5">
                    <Icon className="w-4 h-4 opacity-60" strokeWidth={1.6} />
                    <span>{doc.title}</span>
                  </span>
                  {expanded ? (
                    <ChevronUp className="w-4 h-4 text-black/40 dark:text-white/40 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-black/40 dark:text-white/40 shrink-0" />
                  )}
                </button>
                {expanded && (
                  <div className="pt-3 pl-6.5 space-y-2.5 text-xs text-black/60 dark:text-white/60 leading-relaxed">
                    {doc.paragraphs.map((text, idx) => (
                      <p key={idx}>{text}</p>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* VERSION & CONTACT */}
      <section className="flex flex-wrap items-center justify-between gap-4 text-xs text-black/45 dark:text-white/45 pt-1">
        <span>LUMAREEL CO. · Version 2.6</span>
        <a
          href="mailto:support@lumareel.co"
          className="inline-flex items-center gap-1.5 hover:text-black dark:hover:text-white transition-colors"
        >
          <Mail className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>support@lumareel.co</span>
        </a>
      </section>
    </div>
  );
};
