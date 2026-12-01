import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../context/AppContext';
import { supabase } from '../lib/supabaseClient';
import { ArrowLeft, ArrowRight, Check, ChevronLeft, ChevronUp } from 'lucide-react';
import artistThumb from '../assets/images/backstage_soundcheck_1795735706175.jpg';
import venueThumb from '../assets/images/vip_lounge_empty_stage_1795099845090.jpg';
import ideaThumb from '../assets/images/concert_memories_crowd_1795735706315.jpg';

type SuggestionType = 'artist' | 'venue' | 'event';
type VoiceTab = 'trending' | 'propose' | 'mine';
type TrendFilter = 'all' | 'abidjan' | 'international' | 'parties' | 'festivals' | 'improvements';

type IdeaStatusKey = 'reviewing' | 'preparing' | 'selected' | 'new' | 'realized' | 'received' | 'declined';

type Suggestion = {
  id: string;
  suggestion_type: SuggestionType;
  title: string;
  description?: string | null;
  status: string;
  admin_response?: string | null;
  created_at: string;
  updated_at?: string | null;
};

interface ArtistVoteCandidate {
  id: string;
  name: string;
  region: 'abidjan' | 'international';
  baseVotes: number;
}

interface CommunityIdea {
  id: string;
  title: string;
  categoryLabelFr: string;
  categoryLabelEn: string;
  filterKey: Exclude<TrendFilter, 'all'>;
  status: IdeaStatusKey;
  baseVotes: number;
}

const ARTIST_VOTE_CANDIDATES: ArtistVoteCandidate[] = [
  { id: 'artist-vote-1', name: 'Burna Boy', region: 'international', baseVotes: 418 },
  { id: 'artist-vote-2', name: 'Didi B', region: 'abidjan', baseVotes: 364 },
  { id: 'artist-vote-3', name: 'Tems', region: 'international', baseVotes: 279 },
  { id: 'artist-vote-4', name: 'Himra', region: 'abidjan', baseVotes: 236 },
  { id: 'artist-vote-5', name: 'Aya Nakamura', region: 'international', baseVotes: 194 },
];

const COMMUNITY_IDEAS_SEED: CommunityIdea[] = [
  {
    id: 'idea-seed-1',
    title: 'Faire venir Burna Boy à Abidjan',
    categoryLabelFr: 'Artistes internationaux',
    categoryLabelEn: 'International artists',
    filterKey: 'international',
    status: 'reviewing',
    baseVotes: 342,
  },
  {
    id: 'idea-seed-2',
    title: 'Festival de plage LUMAREEL',
    categoryLabelFr: 'Festivals',
    categoryLabelEn: 'Festivals',
    filterKey: 'festivals',
    status: 'preparing',
    baseVotes: 298,
  },
  {
    id: 'idea-seed-3',
    title: 'Concert intimiste de Josey',
    categoryLabelFr: 'Concerts',
    categoryLabelEn: 'Concerts',
    filterKey: 'abidjan',
    status: 'selected',
    baseVotes: 254,
  },
  {
    id: 'idea-seed-4',
    title: 'Soirée rooftop au coucher du soleil',
    categoryLabelFr: 'Concepts de soirées',
    categoryLabelEn: 'Nightlife concepts',
    filterKey: 'parties',
    status: 'new',
    baseVotes: 211,
  },
  {
    id: 'idea-seed-5',
    title: 'Transférer un billet en un geste',
    categoryLabelFr: 'Améliorations',
    categoryLabelEn: 'Improvements',
    filterKey: 'improvements',
    status: 'realized',
    baseVotes: 186,
  },
  {
    id: 'idea-seed-6',
    title: 'Session live acoustique à Cocody',
    categoryLabelFr: 'Artistes à Abidjan',
    categoryLabelEn: 'Artists in Abidjan',
    filterKey: 'abidjan',
    status: 'reviewing',
    baseVotes: 149,
  },
];

const PREVIEW_MY_SUGGESTIONS: Suggestion[] = [
  {
    id: 'demo-sug-1',
    suggestion_type: 'artist',
    title: 'Burna Boy — Esplanade Abidjan',
    description: 'Une scène plein air avec scénographie LUMAREEL et espace membres.',
    status: 'reviewing',
    admin_response:
      'Merci pour votre proposition. Notre équipe programmation étudie les disponibilités pour la prochaine saison.',
    created_at: '2026-11-23T15:00:00Z',
  },
  {
    id: 'demo-sug-2',
    suggestion_type: 'venue',
    title: 'Rooftop Plateau · Session Sunset',
    description: 'Format 300 personnes au coucher du soleil avec DJ set et live.',
    status: 'selected',
    created_at: '2026-11-18T11:30:00Z',
  },
  {
    id: 'demo-sug-3',
    suggestion_type: 'event',
    title: 'Festival de plage LUMAREEL',
    description: 'Deux jours de musique, arts visuels et gastronomie en bord de mer.',
    status: 'preparing',
    created_at: '2026-11-12T19:45:00Z',
  },
];

const STATUS_BADGE_META: Record<
  string,
  { fr: string; en: string; className: string }
> = {
  reviewing: {
    fr: 'EN COURS D’ÉTUDE',
    en: 'UNDER REVIEW',
    className: 'bg-[#1D2D48] text-[#9CC2FF] border border-[#2F4670]',
  },
  preparing: {
    fr: 'EN PRÉPARATION',
    en: 'IN PREPARATION',
    className: 'bg-[#D4AF37] text-black border border-[#D4AF37]',
  },
  selected: {
    fr: 'RETENUE',
    en: 'SELECTED',
    className: 'bg-[#3A2D15] text-[#E6C262] border border-[#5B4721]',
  },
  new: {
    fr: 'NOUVELLE',
    en: 'NEW',
    className:
      'bg-black/[0.08] text-[#111111] border border-black/10 dark:bg-[#222222] dark:text-[#D4D4D4] dark:border-white/10',
  },
  received: {
    fr: 'REÇUE',
    en: 'RECEIVED',
    className:
      'bg-black/[0.08] text-[#111111] border border-black/10 dark:bg-[#222222] dark:text-[#D4D4D4] dark:border-white/10',
  },
  realized: {
    fr: 'RÉALISÉE',
    en: 'REALIZED',
    className: 'bg-[#143322] text-[#6EE7B7] border border-[#1E5035]',
  },
  declined: {
    fr: 'NON RETENUE',
    en: 'DECLINED',
    className: 'bg-red-500/15 text-red-400 border border-red-500/25',
  },
};

const ARTIST_VOTES_KEY = 'lumareel_voice_artist_votes_v1';
const IDEA_VOTES_KEY = 'lumareel_voice_idea_votes_v1';
const LOCAL_IDEAS_KEY = 'lumareel_voice_local_ideas_v1';

function readStringSet(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function readLocalSuggestions(): Suggestion[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LOCAL_IDEAS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as Suggestion[]) : [];
  } catch {
    return [];
  }
}

function normalizeOptionalUrl(raw: string): { valid: boolean; value: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, value: null };
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (!parsed.hostname.includes('.')) return { valid: false, value: null };
    return { valid: true, value: candidate };
  } catch {
    return { valid: false, value: null };
  }
}

function formatDate(iso: string, isEn: boolean) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(isEn ? 'en-GB' : 'fr-FR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export const SuggestionsView: React.FC<{ embedded?: boolean }> = () => {
  const { currentUser, setCurrentPage, showToast, language } = useApp();
  const isEn = language === 'en';

  const [activeTab, setActiveTab] = useState<VoiceTab>('trending');
  const [trendFilter, setTrendFilter] = useState<TrendFilter>('all');

  // Interactive voting state persisted locally
  const [votedArtistIds, setVotedArtistIds] = useState<string[]>(() =>
    readStringSet(ARTIST_VOTES_KEY)
  );
  const [votedIdeaIds, setVotedIdeaIds] = useState<string[]>(() =>
    readStringSet(IDEA_VOTES_KEY)
  );
  const [localSuggestions, setLocalSuggestions] = useState<Suggestion[]>(() =>
    readLocalSuggestions()
  );

  // Real Supabase suggestions for the connected user
  const [items, setItems] = useState<Suggestion[]>([]);

  // Proposal flow state ("Et si votre idée devenait notre prochain événement ?")
  const [selectedKind, setSelectedKind] = useState<SuggestionType | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [sending, setSending] = useState(false);

  const [title, setTitle] = useState('');
  const [reason, setReason] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [city, setCity] = useState('');
  const [suggestedArtists, setSuggestedArtists] = useState('');
  const [suggestedVenue, setSuggestedVenue] = useState('');

  const load = useCallback(async () => {
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError || !auth.user) {
        setItems([]);
        return;
      }
      const { data, error: queryError } = await supabase
        .from('club_suggestions')
        .select('id,suggestion_type,title,description,status,admin_response,created_at,updated_at')
        .eq('user_id', auth.user.id)
        .order('created_at', { ascending: false });
      if (!queryError) setItems((data as Suggestion[]) || []);
    } catch {
      setItems([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, currentUser?.id]);

  const toggleArtistVote = (artistId: string) => {
    setVotedArtistIds((prev) => {
      const exists = prev.includes(artistId);
      const next = exists ? prev.filter((id) => id !== artistId) : [...prev, artistId];
      try {
        localStorage.setItem(ARTIST_VOTES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleIdeaVote = (ideaId: string) => {
    setVotedIdeaIds((prev) => {
      const exists = prev.includes(ideaId);
      const next = exists ? prev.filter((id) => id !== ideaId) : [...prev, ideaId];
      try {
        localStorage.setItem(IDEA_VOTES_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const resetForm = () => {
    setTitle('');
    setReason('');
    setLinkUrl('');
    setCity('');
    setSuggestedArtists('');
    setSuggestedVenue('');
  };

  const chooseKind = (kind: SuggestionType) => {
    resetForm();
    setSubmitted(false);
    setSelectedKind(kind);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedKind) return;

    const cleanTitle = title.trim();
    const cleanReason = reason.trim();

    if (cleanTitle.length < 2 || cleanTitle.length > 140) {
      showToast(
        isEn
          ? 'Please enter between 2 and 140 characters.'
          : 'Veuillez saisir entre 2 et 140 caractères.',
        'error'
      );
      return;
    }

    if (cleanReason.length > 3000) {
      showToast(
        isEn ? 'Your message is too long.' : 'Votre texte est un peu trop long.',
        'error'
      );
      return;
    }

    const parsedUrl = normalizeOptionalUrl(linkUrl);
    if (!parsedUrl.valid) {
      showToast(
        isEn ? 'Please enter a valid link.' : 'Veuillez saisir un lien valide.',
        'error'
      );
      return;
    }

    setSending(true);
    let savedToServer = false;

    try {
      const { data: auth } = await supabase.auth.getUser();
      if (auth.user) {
        const payload = {
          user_id: auth.user.id,
          suggestion_type: selectedKind,
          title: cleanTitle,
          description: cleanReason,
          artist_type: null,
          profile_url: selectedKind === 'artist' ? parsedUrl.value : null,
          venue_type: null,
          city: selectedKind === 'venue' ? city.trim() || null : null,
          reference_url: selectedKind !== 'artist' ? parsedUrl.value : null,
          concept: selectedKind === 'event' ? cleanReason || null : null,
          suggested_venue: selectedKind === 'event' ? suggestedVenue.trim() || null : null,
          suggested_artists: selectedKind === 'event' ? suggestedArtists.trim() || null : null,
        };
        const { error: insertError } = await supabase.from('club_suggestions').insert(payload);
        if (!insertError) {
          savedToServer = true;
          await load();
        }
      }
    } catch {
      // fall through to local save so the submission is never lost
    }

    if (!savedToServer) {
      const localItem: Suggestion = {
        id: `local-${Date.now()}`,
        suggestion_type: selectedKind,
        title: cleanTitle,
        description: cleanReason || null,
        status: 'new',
        created_at: new Date().toISOString(),
      };
      setLocalSuggestions((prev) => {
        const next = [localItem, ...prev];
        try {
          localStorage.setItem(LOCAL_IDEAS_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }

    setSending(false);
    resetForm();
    setSubmitted(true);
    showToast(
      isEn ? 'Your suggestion has been recorded.' : 'Votre proposition a bien été enregistrée.',
      'success'
    );
  };

  // Filtered artist poll items
  const visibleArtistVotes = useMemo(() => {
    const base =
      trendFilter === 'abidjan'
        ? ARTIST_VOTE_CANDIDATES.filter((a) => a.region === 'abidjan')
        : trendFilter === 'international'
          ? ARTIST_VOTE_CANDIDATES.filter((a) => a.region === 'international')
          : ARTIST_VOTE_CANDIDATES.slice(0, 3);
    return base
      .map((a) => ({
        ...a,
        votes: a.baseVotes + (votedArtistIds.includes(a.id) ? 1 : 0),
        voted: votedArtistIds.includes(a.id),
      }))
      .sort((a, b) => b.votes - a.votes);
  }, [trendFilter, votedArtistIds]);

  const maxArtistVotes = useMemo(
    () => Math.max(1, ...visibleArtistVotes.map((a) => a.votes)),
    [visibleArtistVotes]
  );

  // Combine seed community ideas + locally proposed ideas so user submissions also appear in Tendances
  const visibleIdeas = useMemo(() => {
    const userCommunityIdeas: CommunityIdea[] = localSuggestions.map((s) => ({
      id: s.id,
      title: s.title,
      categoryLabelFr:
        s.suggestion_type === 'artist'
          ? 'Artistes à Abidjan'
          : s.suggestion_type === 'venue'
            ? 'Concepts de soirées'
            : 'Idées membres',
      categoryLabelEn:
        s.suggestion_type === 'artist'
          ? 'Artists in Abidjan'
          : s.suggestion_type === 'venue'
            ? 'Nightlife concepts'
            : 'Member ideas',
      filterKey:
        s.suggestion_type === 'artist'
          ? 'abidjan'
          : s.suggestion_type === 'venue'
            ? 'parties'
            : 'festivals',
      status: 'new',
      baseVotes: 1,
    }));

    const combined = [...COMMUNITY_IDEAS_SEED, ...userCommunityIdeas];
    const filtered =
      trendFilter === 'all'
        ? combined
        : combined.filter((item) => item.filterKey === trendFilter);

    return filtered
      .map((item) => ({
        ...item,
        votes: item.baseVotes + (votedIdeaIds.includes(item.id) ? 1 : 0),
        voted: votedIdeaIds.includes(item.id),
      }))
      .sort((a, b) => b.votes - a.votes);
  }, [trendFilter, votedIdeaIds, localSuggestions]);

  // Combined "Mes idées" list (real Supabase + local session + fictional preview fallback)
  const myIdeasList = useMemo(() => {
    const merged = [...items, ...localSuggestions];
    if (merged.length > 0) return merged;
    return PREVIEW_MY_SUGGESTIONS;
  }, [items, localSuggestions]);

  const hasPersonalIdeas = items.length > 0 || localSuggestions.length > 0;

  const proposalOptions: Array<{
    id: SuggestionType;
    title: string;
    subtitle: string;
    image: string;
  }> = [
    {
      id: 'artist',
      title: isEn ? 'An artist' : 'Un artiste',
      subtitle: isEn
        ? 'Suggest an artist you want to see on stage.'
        : 'Proposez l’artiste que vous rêvez de voir sur scène.',
      image: artistThumb,
    },
    {
      id: 'venue',
      title: isEn ? 'A venue' : 'Un lieu',
      subtitle: isEn
        ? 'Suggest a space for our next event.'
        : 'Proposez un lieu pour notre prochain événement.',
      image: venueThumb,
    },
    {
      id: 'event',
      title: isEn ? 'An idea' : 'Une idée',
      subtitle: isEn
        ? 'Suggest an original concept or experience.'
        : 'Proposez un concept ou une expérience originale.',
      image: ideaThumb,
    },
  ];

  const activeOption = proposalOptions.find((o) => o.id === selectedKind) || null;

  const filterChips: Array<{ id: TrendFilter; labelFr: string; labelEn: string }> = [
    { id: 'all', labelFr: 'Tout', labelEn: 'All' },
    { id: 'abidjan', labelFr: 'Artistes à Abidjan', labelEn: 'Artists in Abidjan' },
    { id: 'international', labelFr: 'Internationaux', labelEn: 'International' },
    { id: 'parties', labelFr: 'Soirées', labelEn: 'Nightlife' },
    { id: 'festivals', labelFr: 'Festivals', labelEn: 'Festivals' },
    { id: 'improvements', labelFr: 'Améliorations', labelEn: 'Improvements' },
  ];

  return (
    <div className="min-h-screen bg-[#FBFBFD] text-[#111111] dark:bg-black dark:text-white pt-6 sm:pt-10 pb-32 md:pb-24 transition-colors duration-200 font-agrandir-regular">
      <div className="mx-auto max-w-[680px] px-5 sm:px-8">
        {/* Retour Mes points */}
        <button
          type="button"
          onClick={() => setCurrentPage('rewards')}
          className="inline-flex items-center gap-1.5 text-[13px] text-[#6E6E73] hover:text-[#111111] dark:text-[#9A9A9A] dark:hover:text-white transition-colors mb-5 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.8} />
          <span>{isEn ? 'My points' : 'Mes points'}</span>
        </button>

        {/* En-tête éditorial — BOÎTE À SUGGESTIONS / Vos idées. Votre scène. */}
        <header className="space-y-2">
          <p className="text-[11px] font-agrandir-bold uppercase tracking-[0.22em] text-[#9E7C1E] dark:text-[#D4AF37]">
            {isEn ? 'SUGGESTION BOX' : 'BOÎTE À SUGGESTIONS'}
          </p>
          <h1 className="font-agrandir-extrabold text-[34px] sm:text-[44px] leading-[1.03] tracking-tight text-[#111111] dark:text-white">
            <span className="block">{isEn ? 'Your ideas.' : 'Vos idées.'}</span>
            <span className="block">{isEn ? 'Your stage.' : 'Votre scène.'}</span>
          </h1>
        </header>

        {/* 3 onglets principaux : Tendances | Proposer | Mes idées */}
        <nav
          aria-label={isEn ? 'Suggestion box sections' : 'Sections de la boîte à suggestions'}
          className="mt-7 flex items-center gap-6 border-b border-black/[0.08] dark:border-white/[0.12]"
        >
          {(
            [
              { id: 'trending' as const, labelFr: 'Tendances', labelEn: 'Trending' },
              { id: 'propose' as const, labelFr: 'Proposer', labelEn: 'Propose' },
              { id: 'mine' as const, labelFr: 'Mes idées', labelEn: 'My ideas' },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setActiveTab(t.id);
                  if (t.id !== 'propose') {
                    setSubmitted(false);
                  }
                }}
                className={`relative pb-3 text-[15px] font-agrandir-semibold transition-colors cursor-pointer ${
                  active
                    ? 'text-[#111111] dark:text-white'
                    : 'text-[#6E6E73] hover:text-[#111111] dark:text-[#8A8A8A] dark:hover:text-white'
                }`}
              >
                <span>{isEn ? t.labelEn : t.labelFr}</span>
                {active && (
                  <motion.span
                    layoutId="voice-tab-underline"
                    className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-[#111111] dark:bg-[#D4AF37]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <AnimatePresence mode="wait">
          {/* ================================================================= */}
          {/* ONGLET 1 : TENDANCES (Design fidèle au mockup) */}
          {/* ================================================================= */}
          {activeTab === 'trending' && (
            <motion.div
              key="tab-trending"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="mt-6 space-y-9"
            >
              {/* Filtres horizontaux */}
              <div className="-mx-5 px-5 sm:mx-0 sm:px-0 flex items-center gap-2 overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {filterChips.map((chip) => {
                  const active = trendFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setTrendFilter(chip.id)}
                      className={`shrink-0 rounded-full px-4 py-1.5 text-[13px] font-agrandir-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#111111] text-white dark:bg-white dark:text-black'
                          : 'border border-black/15 text-[#4A4A4F] hover:border-black/40 hover:text-[#111111] dark:border-white/15 dark:text-[#C8C8CC] dark:hover:border-white/35 dark:hover:text-white'
                      }`}
                    >
                      {isEn ? chip.labelEn : chip.labelFr}
                    </button>
                  );
                })}
              </div>

              {/* Section : Qui voulez-vous voir ? */}
              <section className="space-y-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="font-agrandir-extrabold text-[20px] sm:text-[22px] tracking-tight text-[#111111] dark:text-white">
                    {isEn ? 'Who do you want to see?' : 'Qui voulez-vous voir ?'}
                  </h2>
                  <span className="text-[12px] text-[#6E6E73] dark:text-[#8A8A8A] shrink-0">
                    {isEn ? 'Artist poll' : 'Vote artiste'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {visibleArtistVotes.map((artist) => {
                    const widthPct = Math.max(
                      14,
                      Math.round((artist.votes / maxArtistVotes) * 76)
                    );
                    return (
                      <button
                        key={artist.id}
                        type="button"
                        onClick={() => toggleArtistVote(artist.id)}
                        className={`relative w-full overflow-hidden rounded-[6px] border px-4 py-4 text-left transition-colors cursor-pointer ${
                          artist.voted
                            ? 'border-[#9E7C1E]/60 bg-black/[0.03] dark:border-[#D4AF37]/60 dark:bg-[#111111]'
                            : 'border-black/10 bg-black/[0.02] hover:border-black/25 dark:border-white/10 dark:bg-[#0B0B0B] dark:hover:border-white/25'
                        }`}
                      >
                        {/* Barre de progression proportionnelle */}
                        <motion.div
                          aria-hidden
                          initial={false}
                          animate={{ width: `${widthPct}%` }}
                          transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                          className={`absolute inset-y-0 left-0 pointer-events-none ${
                            artist.voted
                              ? 'bg-[#D4AF37]/25 dark:bg-[#4A3B1C]/80'
                              : 'bg-[#D4AF37]/15 dark:bg-[#2F281C]/85'
                          }`}
                        />

                        <div className="relative z-10 flex items-center justify-between gap-4">
                          <span className="font-agrandir-extrabold text-[15px] text-[#111111] dark:text-white truncate">
                            {artist.name}
                          </span>
                          <span
                            className={`text-[13px] tabular-nums shrink-0 ${
                              artist.voted
                                ? 'font-agrandir-bold text-[#9E7C1E] dark:text-[#D4AF37]'
                                : 'text-[#6E6E73] dark:text-[#A3A3A3]'
                            }`}
                          >
                            {artist.votes.toLocaleString('fr-FR')}{' '}
                            {isEn ? 'votes' : 'votes'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Section : Les idées les plus soutenues */}
              <section className="space-y-2">
                <h2 className="font-agrandir-extrabold text-[20px] sm:text-[22px] tracking-tight text-[#111111] dark:text-white pb-1">
                  {isEn ? 'Most supported ideas' : 'Les idées les plus soutenues'}
                </h2>

                {visibleIdeas.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#6E6E73] dark:text-[#8A8A8A] border-t border-b border-black/10 dark:border-white/10">
                    {isEn
                      ? 'No ideas in this category yet. Share yours in Propose.'
                      : 'Aucune idée dans cette catégorie pour le moment. Partagez la vôtre dans Proposer.'}
                  </div>
                ) : (
                  <div className="divide-y divide-black/[0.08] dark:divide-white/[0.1] border-t border-b border-black/[0.08] dark:border-white/[0.1]">
                    {visibleIdeas.map((idea, index) => {
                      const statusMeta =
                        STATUS_BADGE_META[idea.status] || STATUS_BADGE_META.new;
                      return (
                        <article
                          key={idea.id}
                          className="py-4 flex items-center justify-between gap-4"
                        >
                          <div className="flex items-start gap-4 min-w-0">
                            <span className="w-5 pt-0.5 text-[17px] font-agrandir-extrabold tabular-nums text-[#9E7C1E] dark:text-[#D4AF37] shrink-0">
                              {index + 1}
                            </span>

                            <div className="min-w-0 space-y-1.5">
                              <h3 className="font-agrandir-extrabold text-[15px] sm:text-[16px] leading-snug text-[#111111] dark:text-white">
                                {idea.title}
                              </h3>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-[12.5px] text-[#6E6E73] dark:text-[#8A8A8A]">
                                  {isEn ? idea.categoryLabelEn : idea.categoryLabelFr}
                                </span>
                                <span
                                  className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-[10px] font-agrandir-extrabold uppercase tracking-[0.08em] ${statusMeta.className}`}
                                >
                                  {isEn ? statusMeta.en : statusMeta.fr}
                                </span>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => toggleIdeaVote(idea.id)}
                            aria-pressed={idea.voted}
                            aria-label={
                              isEn ? `Support ${idea.title}` : `Soutenir ${idea.title}`
                            }
                            className={`w-[54px] shrink-0 rounded-[6px] border py-2 flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                              idea.voted
                                ? 'border-[#9E7C1E] bg-[#D4AF37]/15 text-[#9E7C1E] dark:border-[#D4AF37] dark:bg-[#D4AF37]/15 dark:text-[#D4AF37]'
                                : 'border-black/15 bg-black/[0.02] text-[#111111] hover:border-black/35 dark:border-white/15 dark:bg-[#0D0D0D] dark:text-white dark:hover:border-white/35'
                            }`}
                          >
                            <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.2} />
                            <span className="text-[12px] font-agrandir-bold tabular-nums leading-none">
                              {idea.votes.toLocaleString('fr-FR')}
                            </span>
                          </button>
                        </article>
                      );
                    })}
                  </div>
                )}

                <p className="pt-4 text-[12px] text-[#6E6E73] dark:text-[#737373]">
                  {isEn
                    ? 'A vote is not a guarantee of event organization.'
                    : 'Un vote n’est pas une promesse d’organisation.'}
                </p>
              </section>
            </motion.div>
          )}

          {/* ================================================================= */}
          {/* ONGLET 2 : PROPOSER (Conserve Un artiste, Un lieu, Une idée) */}
          {/* ================================================================= */}
          {activeTab === 'propose' && (
            <motion.div
              key="tab-propose"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="mt-8"
            >
              <AnimatePresence mode="wait">
                {submitted ? (
                  <motion.section
                    key="confirmation"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.25 }}
                    className="py-12 space-y-6"
                  >
                    <div className="w-10 h-10 rounded-full bg-[#111111] text-white dark:bg-[#D4AF37] dark:text-black flex items-center justify-center">
                      <Check className="w-5 h-5" />
                    </div>
                    <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight text-[#111111] dark:text-white leading-snug max-w-md">
                      {isEn
                        ? 'Thank you. Your idea has been sent.'
                        : 'Merci ! Votre idée a bien été envoyée.'}
                    </h2>
                    <div className="flex flex-wrap items-center gap-4">
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitted(false);
                          setSelectedKind(null);
                        }}
                        className="rounded-full bg-[#111111] text-white dark:bg-white dark:text-black px-5 py-2.5 text-[13px] font-agrandir-semibold hover:opacity-85 transition-opacity cursor-pointer"
                      >
                        {isEn ? 'Submit another idea' : 'Proposer autre chose'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSubmitted(false);
                          setSelectedKind(null);
                          setActiveTab('mine');
                        }}
                        className="text-[13px] font-medium text-[#6E6E73] hover:text-[#111111] dark:text-white/60 dark:hover:text-white transition-colors cursor-pointer"
                      >
                        {isEn ? 'View my ideas' : 'Voir mes idées'}
                      </button>
                    </div>
                  </motion.section>
                ) : !selectedKind ? (
                  <motion.section
                    key="choices"
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-8"
                  >
                    <h2 className="font-agrandir-extrabold text-[24px] sm:text-[30px] tracking-tight text-[#111111] dark:text-white leading-[1.18] max-w-lg">
                      {isEn
                        ? 'What if your idea became our next event?'
                        : 'Et si votre idée devenait notre prochain événement ?'}
                    </h2>

                    <div className="divide-y divide-black/[0.08] dark:divide-white/[0.1] border-t border-b border-black/[0.08] dark:border-white/[0.1]">
                      {proposalOptions.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => chooseKind(opt.id)}
                          className="group w-full py-5 sm:py-6 flex items-center justify-between gap-4 text-left transition-opacity hover:opacity-80 cursor-pointer"
                        >
                          <div className="flex items-center gap-4 min-w-0">
                            <img
                              src={opt.image}
                              alt=""
                              className="w-12 h-12 sm:w-14 sm:h-14 rounded-lg object-cover grayscale contrast-105 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-agrandir-semibold text-[18px] sm:text-[20px] tracking-tight text-[#111111] dark:text-white">
                                {opt.title}
                              </p>
                              <p className="mt-0.5 text-[14px] text-[#6E6E73] dark:text-white/55 leading-snug">
                                {opt.subtitle}
                              </p>
                            </div>
                          </div>

                          <ArrowRight className="w-4 h-4 text-[#86868B] dark:text-white/45 shrink-0 transition-transform duration-300 group-hover:translate-x-1 group-hover:text-[#111111] dark:group-hover:text-white" />
                        </button>
                      ))}
                    </div>
                  </motion.section>
                ) : (
                  <motion.section
                    key={`form-${selectedKind}`}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-8"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedKind(null)}
                      className="inline-flex items-center gap-1.5 text-[14px] font-medium text-[#6E6E73] hover:text-[#111111] dark:text-white/60 dark:hover:text-white transition-colors cursor-pointer"
                    >
                      <ArrowLeft className="w-4 h-4" />
                      <span>{isEn ? 'Back' : 'Retour'}</span>
                    </button>

                    <h2 className="font-agrandir-extrabold text-2xl sm:text-3xl tracking-tight text-[#111111] dark:text-white">
                      {activeOption?.title}
                    </h2>

                    <form onSubmit={handleSubmit} className="space-y-7">
                      {selectedKind === 'artist' && (
                        <>
                          <Field
                            label={isEn ? 'Artist name' : 'Nom de l’artiste'}
                            required
                            value={title}
                            onChange={setTitle}
                            placeholder={isEn ? 'Name' : 'Nom'}
                          />
                          <Field
                            label={isEn ? 'Link (optional)' : 'Lien (facultatif)'}
                            value={linkUrl}
                            onChange={setLinkUrl}
                            placeholder="https://..."
                          />
                          <TextAreaField
                            label={isEn ? 'Why this artist?' : 'Raison de la proposition'}
                            value={reason}
                            onChange={setReason}
                            placeholder={isEn ? 'A few words...' : 'Quelques mots...'}
                          />
                        </>
                      )}

                      {selectedKind === 'venue' && (
                        <>
                          <Field
                            label={isEn ? 'Venue name' : 'Nom du lieu'}
                            required
                            value={title}
                            onChange={setTitle}
                            placeholder={isEn ? 'Name' : 'Nom'}
                          />
                          <Field
                            label={isEn ? 'City or location' : 'Ville ou localisation'}
                            value={city}
                            onChange={setCity}
                            placeholder={isEn ? 'Abidjan, Cocody...' : 'Abidjan, Cocody...'}
                          />
                          <Field
                            label={isEn ? 'Link (optional)' : 'Lien (facultatif)'}
                            value={linkUrl}
                            onChange={setLinkUrl}
                            placeholder="https://..."
                          />
                          <TextAreaField
                            label={isEn ? 'Why this venue?' : 'Raison de la proposition'}
                            value={reason}
                            onChange={setReason}
                            placeholder={isEn ? 'A few words...' : 'Quelques mots...'}
                          />
                        </>
                      )}

                      {selectedKind === 'event' && (
                        <>
                          <Field
                            label={isEn ? 'Title' : 'Titre'}
                            required
                            value={title}
                            onChange={setTitle}
                            placeholder={isEn ? 'Your idea' : 'Votre idée'}
                          />
                          <TextAreaField
                            label={isEn ? 'Description' : 'Description'}
                            value={reason}
                            onChange={setReason}
                            placeholder={
                              isEn ? 'Describe the experience...' : 'Décrivez l’expérience...'
                            }
                          />
                          <Field
                            label={isEn ? 'Artist (optional)' : 'Artiste éventuel (facultatif)'}
                            value={suggestedArtists}
                            onChange={setSuggestedArtists}
                            placeholder={isEn ? 'Optional' : 'Facultatif'}
                          />
                          <Field
                            label={isEn ? 'Venue (optional)' : 'Lieu éventuel (facultatif)'}
                            value={suggestedVenue}
                            onChange={setSuggestedVenue}
                            placeholder={isEn ? 'Optional' : 'Facultatif'}
                          />
                          <Field
                            label={isEn ? 'Reference link (optional)' : 'Référence (facultatif)'}
                            value={linkUrl}
                            onChange={setLinkUrl}
                            placeholder="https://..."
                          />
                        </>
                      )}

                      <div className="pt-2">
                        <button
                          type="submit"
                          disabled={sending || title.trim().length < 2}
                          className="inline-flex items-center justify-center rounded-full bg-[#111111] text-white dark:bg-white dark:text-black px-7 py-3 text-[14px] font-medium transition-opacity hover:opacity-85 disabled:opacity-35 cursor-pointer"
                        >
                          {sending
                            ? isEn
                              ? 'Sending...'
                              : 'Envoi...'
                            : isEn
                              ? 'Send'
                              : 'Envoyer'}
                        </button>
                      </div>
                    </form>
                  </motion.section>
                )}
              </AnimatePresence>
            </motion.div>
          )}

          {/* ================================================================= */}
          {/* ONGLET 3 : MES IDÉES */}
          {/* ================================================================= */}
          {activeTab === 'mine' && (
            <motion.section
              key="tab-mine"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="mt-7 space-y-6"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="font-agrandir-extrabold text-[20px] tracking-tight text-[#111111] dark:text-white">
                    {hasPersonalIdeas
                      ? isEn
                        ? 'My proposals'
                        : 'Mes propositions'
                      : isEn
                        ? 'Example proposals'
                        : 'Aperçu de vos propositions'}
                  </h2>
                  <p className="text-[12.5px] text-[#6E6E73] dark:text-[#8A8A8A] mt-0.5">
                    {hasPersonalIdeas
                      ? isEn
                        ? 'Track the review status of every idea you shared with LUMAREEL CO.'
                        : 'Suivez l’avancement de chaque proposition envoyée à LUMAREEL CO.'
                      : isEn
                        ? 'Submit your first artist, venue or event idea to track it here.'
                        : 'Envoyez votre première idée d’artiste, de lieu ou d’événement pour la retrouver ici.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('propose');
                    setSelectedKind(null);
                    setSubmitted(false);
                  }}
                  className="shrink-0 rounded-full bg-[#111111] text-white dark:bg-white dark:text-black px-4 py-2 text-[12px] font-agrandir-semibold hover:opacity-85 transition-opacity cursor-pointer"
                >
                  {isEn ? 'Propose' : 'Proposer'}
                </button>
              </div>

              <ul className="divide-y divide-black/[0.08] dark:divide-white/[0.1] border-t border-b border-black/[0.08] dark:border-white/[0.1]">
                {myIdeasList.map((item) => {
                  const statusMeta =
                    STATUS_BADGE_META[item.status] || STATUS_BADGE_META.received;
                  const kindLabel =
                    item.suggestion_type === 'artist'
                      ? isEn
                        ? 'Artist'
                        : 'Artiste'
                      : item.suggestion_type === 'venue'
                        ? isEn
                          ? 'Venue'
                          : 'Lieu'
                        : isEn
                          ? 'Event idea'
                          : 'Idée d’événement';
                  const reply =
                    typeof item.admin_response === 'string' ? item.admin_response.trim() : '';

                  return (
                    <li key={item.id} className="py-5 space-y-2.5">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <p className="font-agrandir-extrabold text-[15px] text-[#111111] dark:text-white">
                            {item.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[#6E6E73] dark:text-[#8A8A8A]">
                            <span>{kindLabel}</span>
                            <span>·</span>
                            <span>{formatDate(item.created_at, isEn)}</span>
                          </div>
                          {item.description && (
                            <p className="text-[13px] text-[#4A4A4F] dark:text-white/65 leading-relaxed pt-0.5">
                              {item.description}
                            </p>
                          )}
                        </div>
                        <span
                          className={`shrink-0 inline-flex items-center rounded-[4px] px-2 py-0.5 text-[10px] font-agrandir-extrabold uppercase tracking-[0.08em] ${statusMeta.className}`}
                        >
                          {isEn ? statusMeta.en : statusMeta.fr}
                        </span>
                      </div>

                      {reply && (
                        <div className="rounded-md border border-black/[0.08] dark:border-white/[0.1] bg-black/[0.02] dark:bg-white/[0.03] px-4 py-3 text-[13px] leading-relaxed">
                          <p className="text-[11px] font-agrandir-semibold text-[#9E7C1E] dark:text-[#D4AF37] mb-1">
                            {isEn ? 'Reply from LUMAREEL CO.' : 'Réponse de LUMAREEL CO.'}
                          </p>
                          <p className="text-[#1D1D1F] dark:text-neutral-200 whitespace-pre-wrap">
                            {reply}
                          </p>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
};

const Field: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
}> = ({ label, value, onChange, placeholder, required }) => (
  <label className="block space-y-1.5">
    <span className="block text-[13px] font-medium text-[#6E6E73] dark:text-white/60">
      {label}
    </span>
    <input
      type="text"
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full bg-transparent border-b border-black/[0.15] focus:border-[#111111] dark:border-white/[0.18] dark:focus:border-white py-2.5 text-[15px] text-[#111111] dark:text-white placeholder:text-[#A1A1A6] dark:placeholder:text-white/35 outline-none transition-colors"
    />
  </label>
);

const TextAreaField: React.FC<{
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}> = ({ label, value, onChange, placeholder }) => (
  <label className="block space-y-1.5">
    <span className="block text-[13px] font-medium text-[#6E6E73] dark:text-white/60">
      {label}
    </span>
    <textarea
      rows={3}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className="w-full bg-transparent border-b border-black/[0.15] focus:border-[#111111] dark:border-white/[0.18] dark:focus:border-white py-2.5 text-[15px] text-[#111111] dark:text-white placeholder:text-[#A1A1A6] dark:placeholder:text-white/35 outline-none resize-none transition-colors"
    />
  </label>
);
