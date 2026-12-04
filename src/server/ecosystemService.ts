import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../../data');
const STORE_PATH = path.join(DATA_DIR, 'ecosystem-store.json');

export interface CmsMediaItem {
  id: string;
  title: string;
  altText: string;
  fileUrl: string;
  mimeType: string;
  mediaType: 'image' | 'video';
  sizeBytes: number;
  folder: 'general' | 'concerts' | 'black_card' | 'souvenirs' | 'homepage' | 'rewards';
  tags: string[];
  createdBy: string;
  createdAt: string;
}

export interface HomepageCmsConfig {
  searchPlaceholderFr: string;
  searchPlaceholderEn: string;
  announcementBanner: string;
  announcementActive: boolean;
  featuredHeroEyebrowFr: string;
  featuredHeroEyebrowEn: string;
  updatedAt: string;
}

export interface BlackCardBenefitCms {
  id: string;
  titleFr: string;
  descFr: string;
  titleEn: string;
  descEn: string;
}

export interface BlackCardCmsConfig {
  available: boolean;
  frontImageUrl: string;
  backImageUrl: string;
  priceAmount: number;
  currency: string;
  validityLabelFr: string;
  validityLabelEn: string;
  heroTitleFr: string;
  heroSubFr: string;
  heroTitleEn: string;
  heroSubEn: string;
  ctaOrderFr: string;
  ctaOrderEn: string;
  climaxTitleFr: string;
  climaxSubFr: string;
  climaxTitleEn: string;
  climaxSubEn: string;
  benefits: BlackCardBenefitCms[];
  updatedAt: string;
}

export interface SouvenirPhotoItem {
  id: string;
  photoKey: string;
  photoUrl: string;
  title: string;
  caption: string;
  artist: string;
  eventId: string;
  eventTitle: string;
  eventDate: string;
  eventVenue: string;
  albumId: string;
  aspectRatio: number; // width/height, e.g. 0.72 portrait, 1.35 landscape
  downloadable: boolean;
  isPublished: boolean;
  tags: string[];
  createdAt: string;
}

export interface SouvenirCollection {
  id: string;
  slug: string;
  title: string;
  description: string;
  coverUrl: string;
  isEditorial: boolean;
  ownerUserId?: string;
  ownerEmail?: string;
  isPublished: boolean;
  sortOrder: number;
  photoKeys: string[];
  createdAt: string;
  updatedAt: string;
}

export type LoyaltyRuleKey =
  | 'account_verified'
  | 'profile_completed'
  | 'first_ticket_purchase'
  | 'additional_ticket_purchase'
  | 'event_attendance'
  | 'official_poll'
  | 'artist_suggestion_approved'
  | 'referral_referrer'
  | 'referral_referee'
  | 'black_card_purchase'
  | 'community_participation'
  // Legacy keys kept for backward compatibility
  | 'ticket_purchase_standard'
  | 'ticket_purchase_vip'
  | 'black_card_activation'
  | 'concert_attendance'
  | string;

export interface LoyaltyRule {
  key: LoyaltyRuleKey;
  label: string;
  description: string;
  points: number;
  validationTrigger: string;
  maxPerUser: number | null;
  dailyLimit?: number | null;
  conditions?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  isActive: boolean;
  updatedAt: string;
}

export interface LoyaltyPolicySettings {
  pointsExpire: boolean;
  expirationMonths: number | null;
  cashConvertible: boolean;
  transferable: boolean;
  autoReverseOnRefund: boolean;
  updatedAt: string;
}

export interface LoyaltyAnomalyEvent {
  id: string;
  type: 'duplicate_attempt' | 'self_referral_attempt' | 'balance_drift' | 'high_velocity' | 'fraud_attempt';
  userEmail: string;
  detail: string;
  referenceId?: string;
  createdAt: string;
}

export interface LoyaltyCampaign {
  id: string;
  title: string;
  description: string;
  ruleKey: LoyaltyRule['key'];
  bonusPoints: number;
  multiplier: number;
  maxClaims: number | null;
  claimsCount: number;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface LoyaltyReward {
  id: string;
  code?: string;
  title: string;
  description: string;
  benefitLabel: string;
  category?: string;
  pointsCost: number;
  stockLimit: number | null;
  redeemedCount: number;
  maxPerUser?: number | null;
  coverUrl: string;
  conditions: string;
  deliveryInstructions?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  status?: 'draft' | 'published' | 'paused' | 'deleted';
  deletedAt?: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
}

export interface LoyaltyTransaction {
  id: string;
  userKey: string; // normalized lowercase email or Supabase UID
  userId?: string;
  userEmail: string;
  points: number; // positive credit/earn/bonus, negative debit/redeem/reversal
  transactionType: 'credit' | 'debit' | 'reversal' | 'adjustment' | 'earn' | 'redeem' | 'bonus';
  actionType?: string;
  status: 'pending' | 'confirmed' | 'cancelled';
  reason: string;
  description?: string;
  source: string;
  triggerRef: string;
  idempotencyKey: string;
  campaignId?: string;
  reversesTransactionId?: string | null;
  createdBy?: string;
  validatedAt?: string | null;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface LoyaltyReferral {
  id: string;
  referrerKey: string;
  referrerEmail: string;
  referrerName: string;
  refereeKey: string;
  refereeEmail: string;
  refereeName: string;
  referralCode: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  refereeBonusPoints: number;
  qualifyingEventRef?: string;
  rejectionReason?: string;
  createdAt: string;
  validatedAt?: string;
}

export interface LoyaltyQuizQuestion {
  id: string;
  question: string;
  options: Array<{ id: string; text: string }>;
}

export interface LoyaltyChallenge {
  id: string;
  title: string;
  description: string;
  conditions: string;
  points: number;
  challengeType?: 'task' | 'quiz' | 'poll' | 'prediction' | 'community';
  quizQuestions?: LoyaltyQuizQuestion[];
  quizAnswerKey?: Record<string, string>;
  passingScore?: number;
  ruleKey?: LoyaltyRule['key'] | null;
  validationMode: 'automatic' | 'admin';
  status: 'draft' | 'active' | 'paused' | 'ended';
  startsAt: string | null;
  endsAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyChallengeValidation {
  id: string;
  challengeId: string;
  userKey: string;
  userEmail: string;
  userName: string;
  status: 'pending' | 'validated' | 'rejected';
  score?: number;
  pointsAwarded: number;
  validatedBy?: string;
  validatedAt?: string;
  createdAt: string;
}

export type SurpriseRewardType =
  | 'concert_ticket'
  | 'vip_ticket'
  | 'backstage_access'
  | 'car'
  | 'gift_points'
  | 'experience'
  | 'physical_gift'
  | 'exclusive_surprise'
  | 'partner_perk'
  | 'custom';

export type SurpriseRevealStyle =
  | 'spotlight_veil'
  | 'curtain_lift'
  | 'studio_zoom'
  | 'card_reveal';

export interface ClubSurpriseItem {
  id: string;
  internalName?: string;
  title: string;
  description: string;
  natureLabel: string;
  coverUrl: string;
  teaserCoverUrl?: string;
  revealStyle?: SurpriseRevealStyle;
  availabilityLabel: string;
  conditions: string;
  requiresSecretCode?: boolean;
  secretCode?: string;
  rewardType?: SurpriseRewardType;
  rewardPoints?: number | null;
  rewardTitle?: string;
  rewardSubtitle?: string;
  eventId?: string | null;
  stockLimit?: number | null;
  claimedCount?: number;
  maxPerUser?: number | null;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'disabled' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface SurpriseUnlockRecord {
  id: string;
  surpriseId: string;
  userKey: string;
  userEmail: string;
  userName: string;
  unlockedAt: string;
}

export interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  flashMode?: 'exchange' | 'unlock';
  pointsCost?: number;
  cashComplementAmount?: number;
  priceLabel: string;
  priceAmount: number | null;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number | null;
  currency: string;
  stockLimit?: number | null;
  claimedCount?: number;
  maxPerUser?: number | null;
  isFeatured?: boolean;
  availabilityLabel: string;
  conditions: string;
  actionLabel: string;
  actionUrl: string;
  eventId: string | null;
  ticketCategoryId?: string | null;
  ticketCategoryName?: string;
  visibility?: 'public' | 'members';
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface FlashSaleClaimRecord {
  id: string;
  flashSaleId: string;
  userKey: string;
  userEmail: string;
  userName: string;
  claimCode: string;
  flashMode?: 'exchange' | 'unlock';
  pointsSpent?: number;
  cashComplementAmount?: number;
  transactionId?: string | null;
  orderReference?: string;
  quantity?: number;
  claimedAt: string;
}

export interface LoyaltyRedemption {
  id: string;
  userKey: string;
  userEmail: string;
  rewardId: string;
  rewardTitle: string;
  pointsSpent: number;
  voucherCode: string;
  status: 'active' | 'used' | 'cancelled' | 'pending_admin_review';
  reviewNote?: string;
  pausedByBatchKey?: string;
  transactionId: string;
  createdAt: string;
}

export interface MemberNotificationPreferences {
  ordersAndTickets: true; // Toujours actif pour les informations essentielles de commande/billet
  newEvents: boolean;
  favoriteArtistsAndEvents: boolean;
  flashSales: boolean;
  promotionsAndOffers: boolean;
  lumareelNews: boolean;
  clubAndBenefits: boolean;
}

export interface MemberPrivacyPreferences {
  showDisplayNameInClub: boolean;
  personalizedRecommendations: boolean;
  allowOrganizerEventUpdates: boolean;
}

export type SupportRequestCategory =
  | 'ticket_issue'
  | 'payment_issue'
  | 'order'
  | 'account'
  | 'lumareel_card'
  | 'gift_points'
  | 'other';

export interface MemberSupportRequest {
  id: string;
  userId?: string;
  userEmail: string;
  userName: string;
  category: SupportRequestCategory;
  subject: string;
  orderReference?: string;
  message: string;
  status: 'received' | 'in_progress' | 'resolved' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_MEMBER_NOTIFICATION_PREFERENCES: MemberNotificationPreferences = {
  ordersAndTickets: true,
  newEvents: true,
  favoriteArtistsAndEvents: true,
  flashSales: true,
  promotionsAndOffers: false,
  lumareelNews: true,
  clubAndBenefits: true,
};

export const DEFAULT_MEMBER_PRIVACY_PREFERENCES: MemberPrivacyPreferences = {
  showDisplayNameInClub: true,
  personalizedRecommendations: true,
  allowOrganizerEventUpdates: true,
};

export interface MemberProfileRecord {
  userKey: string;
  userId?: string;
  email: string;
  name: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  bio?: string;
  phone: string;
  birthDate?: string | null;
  city: string;
  avatarUrl?: string | null;
  avatarPath?: string | null;
  notificationPreferences?: MemberNotificationPreferences;
  privacyPreferences?: MemberPrivacyPreferences;
  deletionRequestedAt?: string | null;
  referralCode: string;
  createdAt: string;
  updatedAt: string;
}

export interface MemberNotification {
  id: string;
  userKey: string;
  userEmail: string;
  type:
    | 'points'
    | 'referral'
    | 'reward'
    | 'order'
    | 'card'
    | 'souvenir'
    | 'backstage'
    | 'surprise'
    | 'flash_sale'
    | 'challenge'
    | 'system';
  title: string;
  body: string;
  linkPage?: string;
  linkParams?: Record<string, string>;
  dedupKey?: string;
  isRead: boolean;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export type NotificationSectionKey =
  | 'challenge'
  | 'surprise'
  | 'flash_sale'
  | 'backstage'
  | 'souvenirs'
  | 'gift_points';

export interface NotificationBroadcastSetting {
  sectionKey: NotificationSectionKey;
  label: string;
  enabled: boolean;
  defaultTitle: string;
  defaultMessage: string;
  targetPage: string;
  updatedAt: string;
}

export interface BackstageGalleryPhotoItem {
  id: string;
  videoId: string;
  photoUrl: string;
  storagePath?: string | null;
  caption: string;
  sortOrder: number;
  isCover: boolean;
  createdAt: string;
}

export interface SouvenirArtistRecord {
  id: string;
  slug: string;
  name: string;
  coverUrl: string;
  coverStoragePath?: string | null;
  bio: string;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface SouvenirVenueRecord {
  id: string;
  slug: string;
  name: string;
  city: string;
  country: string;
  address: string;
  coverUrl: string;
  coverStoragePath?: string | null;
  description: string;
  status: 'draft' | 'published' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditLog {
  id: string;
  actorEmail: string;
  action: string;
  entityType: string;
  entityId?: string;
  details?: Record<string, unknown>;
  createdAt: string;
}

interface EcosystemStore {
  cmsMedia: CmsMediaItem[];
  homepageCms: HomepageCmsConfig;
  blackCardCms: BlackCardCmsConfig;
  souvenirPhotos: SouvenirPhotoItem[];
  souvenirCollections: SouvenirCollection[];
  souvenirArtists: SouvenirArtistRecord[];
  souvenirVenues: SouvenirVenueRecord[];
  backstageGalleries: Record<string, BackstageGalleryPhotoItem[]>;
  loyaltyRules: LoyaltyRule[];
  loyaltyCampaigns: LoyaltyCampaign[];
  loyaltyRewards: LoyaltyReward[];
  loyaltyChallenges: LoyaltyChallenge[];
  loyaltyChallengeValidations: LoyaltyChallengeValidation[];
  clubSurprises: ClubSurpriseItem[];
  surpriseUnlocks: SurpriseUnlockRecord[];
  clubFlashSales: ClubFlashSaleItem[];
  flashSaleClaims: FlashSaleClaimRecord[];
  loyaltyTransactions: LoyaltyTransaction[];
  loyaltyReferrals: LoyaltyReferral[];
  loyaltyRedemptions: LoyaltyRedemption[];
  loyaltyPolicy?: LoyaltyPolicySettings;
  loyaltyMaterializedBalances?: Record<string, { balance: number; earned: number; used: number; updatedAt: string }>;
  loyaltyAnomalies?: LoyaltyAnomalyEvent[];
  rewardsLedgerVersion?: number;
  memberProfiles: MemberProfileRecord[];
  notifications: MemberNotification[];
  notificationBroadcastSettings: NotificationBroadcastSetting[];
  memberSectionReads: Record<string, Record<string, string>>;
  supportRequests: MemberSupportRequest[];
  auditLogs: AdminAuditLog[];
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

function canonicalizeEmail(email: string): string {
  const norm = normalizeEmail(email);
  const at = norm.indexOf('@');
  if (at <= 0) return norm;
  let local = norm.slice(0, at);
  let domain = norm.slice(at + 1);
  if (domain === 'googlemail.com') domain = 'gmail.com';
  const plus = local.indexOf('+');
  if (plus > 0) local = local.slice(0, plus);
  if (domain === 'gmail.com') {
    local = local.replace(/\./g, '');
  }
  return `${local}@${domain}`;
}

function makeSlug(input: string): string {
  return (
    String(input || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `col-${Date.now()}`
  );
}

function generateReferralCode(seedEmail: string): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${seedEmail}:${crypto.randomBytes(6).toString('hex')}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();
  return `LMR-${hash}`;
}

function createDefaultStore(): EcosystemStore {
  const now = new Date().toISOString();

  const defaultMedia: CmsMediaItem[] = [
    {
      id: 'med_bc_front',
      title: 'LUMAREEL Black Card — Recto officiel',
      altText: 'Face avant officielle de la LUMAREEL Black Card',
      fileUrl: '/assets/aistudio/IMG_6112_896cf3ce.png',
      mimeType: 'image/png',
      mediaType: 'image',
      sizeBytes: 412000,
      folder: 'black_card',
      tags: ['black-card', 'recto', 'officiel'],
      createdBy: 'system',
      createdAt: now,
    },
    {
      id: 'med_bc_back',
      title: 'LUMAREEL Black Card — Verso officiel',
      altText: 'Face arrière officielle de la LUMAREEL Black Card',
      fileUrl: '/assets/aistudio/IMG_6111_952dcd49.png',
      mimeType: 'image/png',
      mediaType: 'image',
      sizeBytes: 398000,
      folder: 'black_card',
      tags: ['black-card', 'verso', 'officiel'],
      createdBy: 'system',
      createdAt: now,
    },
    {
      id: 'med_souv_1',
      title: 'Foule et lumières — Concert Abidjan',
      altText: 'Foule et lumière de scène au concert LUMAREEL',
      fileUrl: '/media-assets/concert_memories_crowd_1795735706315.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      sizeBytes: 325000,
      folder: 'souvenirs',
      tags: ['didi-b', 'abidjan', 'scene', 'souvenirs'],
      createdBy: 'system',
      createdAt: now,
    },
    {
      id: 'med_souv_2',
      title: 'Faisceaux de scène — Palais de la Culture',
      altText: 'Faisceaux lumineux sur la grande scène LUMAREEL',
      fileUrl: '/media-assets/backstage_stage_beams_1795857146120.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      sizeBytes: 318000,
      folder: 'souvenirs',
      tags: ['scene', 'himra', 'lumiere'],
      createdBy: 'system',
      createdAt: now,
    },
    {
      id: 'med_souv_3',
      title: 'Loge artiste — Cinq minutes avant scène',
      altText: 'Préparation en coulisses avant l’entrée sur scène',
      fileUrl: '/media-assets/backstage_artist_dressing_1795857144421.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      sizeBytes: 294000,
      folder: 'souvenirs',
      tags: ['coulisses', 'backstage', 'portrait'],
      createdBy: 'system',
      createdAt: now,
    },
    {
      id: 'med_souv_4',
      title: 'Premiers rangs VIP — Soirée Signature',
      altText: 'Public aux premiers rangs face à la scène',
      fileUrl: '/media-assets/black_card_concerts_crowd_1794694902084.jpg',
      mimeType: 'image/jpeg',
      mediaType: 'image',
      sizeBytes: 342000,
      folder: 'concerts',
      tags: ['vip', 'public', 'premiers-rangs'],
      createdBy: 'system',
      createdAt: now,
    },
  ];

  const defaultPhotos: SouvenirPhotoItem[] = [
    {
      id: 'souv_01',
      photoKey: 'souv_01',
      photoUrl: '/media-assets/concert_memories_crowd_1795735706315.jpg',
      title: 'Lumières sur la fosse',
      caption: 'L’instant où toute la salle s’est levée sur le premier refrain.',
      artist: 'Didi B',
      eventId: 'evt-didi-b-abidjan-2026',
      eventTitle: 'DIDI B — MOJATRON LIVE ABIDJAN',
      eventDate: '2026-06-20',
      eventVenue: 'Parc des Expositions · Abidjan',
      albumId: 'alb-didi-b-2026',
      aspectRatio: 0.72,
      downloadable: true,
      isPublished: true,
      tags: ['fosse', 'lumiere', 'abidjan', 'didi-b'],
      createdAt: now,
    },
    {
      id: 'souv_02',
      photoKey: 'souv_02',
      photoUrl: '/media-assets/backstage_stage_beams_1795857146120.jpg',
      title: 'Faisceaux avant le rappel',
      caption: 'Mise en scène monumentale sous les projecteurs blancs.',
      artist: 'Himra',
      eventId: 'evt-himra-palais-2026',
      eventTitle: 'HIMRA — NUIT NOIRE AU PALAIS',
      eventDate: '2026-07-11',
      eventVenue: 'Palais de la Culture · Abidjan',
      albumId: 'alb-himra-2026',
      aspectRatio: 1.38,
      downloadable: true,
      isPublished: true,
      tags: ['scene', 'himra', 'palais'],
      createdAt: now,
    },
    {
      id: 'souv_03',
      photoKey: 'souv_03',
      photoUrl: '/media-assets/backstage_artist_dressing_1795857144421.jpg',
      title: 'Cinq minutes avant scène',
      caption: 'Silence concentré en coulisses juste avant l’appel du régisseur.',
      artist: 'Didi B',
      eventId: 'evt-didi-b-abidjan-2026',
      eventTitle: 'DIDI B — MOJATRON LIVE ABIDJAN',
      eventDate: '2026-06-20',
      eventVenue: 'Parc des Expositions · Abidjan',
      albumId: 'alb-didi-b-2026',
      aspectRatio: 0.68,
      downloadable: true,
      isPublished: true,
      tags: ['coulisses', 'portrait', 'didi-b'],
      createdAt: now,
    },
    {
      id: 'souv_04',
      photoKey: 'souv_04',
      photoUrl: '/media-assets/black_card_concerts_crowd_1794694902084.jpg',
      title: 'Premiers rangs en fusion',
      caption: 'Proximité absolue entre la scène et la communauté LUMAREEL.',
      artist: 'Josey',
      eventId: 'evt-josey-symphonique-2026',
      eventTitle: 'JOSEY — SOIRÉE SIGNATURE',
      eventDate: '2026-08-15',
      eventVenue: 'Sofitel Hôtel Ivoire · Abidjan',
      albumId: 'alb-josey-2026',
      aspectRatio: 0.84,
      downloadable: true,
      isPublished: true,
      tags: ['public', 'vip', 'josey'],
      createdAt: now,
    },
    {
      id: 'souv_05',
      photoKey: 'souv_05',
      photoUrl: '/media-assets/vip_lounge_empty_stage_1795099845090.jpg',
      title: 'Scène vide avant l’ouverture',
      caption: 'Le calme architectural quelques instants avant l’arrivée des membres.',
      artist: 'Josey',
      eventId: 'evt-josey-symphonique-2026',
      eventTitle: 'JOSEY — SOIRÉE SIGNATURE',
      eventDate: '2026-08-15',
      eventVenue: 'Sofitel Hôtel Ivoire · Abidjan',
      albumId: 'alb-josey-2026',
      aspectRatio: 1.45,
      downloadable: true,
      isPublished: true,
      tags: ['architecture', 'scene', 'josey'],
      createdAt: now,
    },
    {
      id: 'souv_06',
      photoKey: 'souv_06',
      photoUrl: '/media-assets/black_card_hero_night_tall_1794694902515.jpg',
      title: 'Après-concert — Nuit blanche',
      caption: 'Ambiance feutrée entre membres LUMAREEL Black Card après la dernière note.',
      artist: 'Himra',
      eventId: 'evt-himra-palais-2026',
      eventTitle: 'HIMRA — NUIT NOIRE AU PALAIS',
      eventDate: '2026-07-11',
      eventVenue: 'Palais de la Culture · Abidjan',
      albumId: 'alb-himra-2026',
      aspectRatio: 0.72,
      downloadable: true,
      isPublished: true,
      tags: ['nuit', 'lounge', 'himra'],
      createdAt: now,
    },
    {
      id: 'souv_07',
      photoKey: 'souv_07',
      photoUrl: '/media-assets/backstage_soundcheck_1795735706175.jpg',
      title: 'Balances de fin d’après-midi',
      caption: 'Réglages acoustiques millimétrés avant l’ouverture des portes.',
      artist: 'Didi B',
      eventId: 'evt-didi-b-abidjan-2026',
      eventTitle: 'DIDI B — MOJATRON LIVE ABIDJAN',
      eventDate: '2026-06-20',
      eventVenue: 'Parc des Expositions · Abidjan',
      albumId: 'alb-didi-b-2026',
      aspectRatio: 1.25,
      downloadable: true,
      isPublished: true,
      tags: ['balances', 'son', 'didi-b'],
      createdAt: now,
    },
    {
      id: 'souv_08',
      photoKey: 'souv_08',
      photoUrl: '/media-assets/black_card_hero_portrait_left_1794694901752.jpg',
      title: 'Portrait de nuit sous projecteur',
      caption: 'Éclat de lumière au milieu du public abidjanais.',
      artist: 'Himra',
      eventId: 'evt-himra-palais-2026',
      eventTitle: 'HIMRA — NUIT NOIRE AU PALAIS',
      eventDate: '2026-07-11',
      eventVenue: 'Palais de la Culture · Abidjan',
      albumId: 'alb-himra-2026',
      aspectRatio: 0.68,
      downloadable: true,
      isPublished: true,
      tags: ['portrait', 'nuit', 'himra'],
      createdAt: now,
    },
    {
      id: 'souv_09',
      photoKey: 'souv_09',
      photoUrl: '/media-assets/backstage_studio_session_1795735706831.jpg',
      title: 'Session studio nocturne',
      caption: 'Enregistrement exclusif avant la tournée nationale.',
      artist: 'Didi B',
      eventId: 'evt-didi-b-abidjan-2026',
      eventTitle: 'DIDI B — MOJATRON LIVE ABIDJAN',
      eventDate: '2026-06-20',
      eventVenue: 'Parc des Expositions · Abidjan',
      albumId: 'alb-didi-b-2026',
      aspectRatio: 1.32,
      downloadable: true,
      isPublished: true,
      tags: ['studio', 'coulisses', 'didi-b'],
      createdAt: now,
    },
    {
      id: 'souv_10',
      photoKey: 'souv_10',
      photoUrl: '/media-assets/black_card_vip_mezzanine_1794694903429.jpg',
      title: 'Mezzanine & vue panoramique',
      caption: 'Regard surplombant la salle juste avant l’entrée de l’orchestre.',
      artist: 'Josey',
      eventId: 'evt-josey-symphonique-2026',
      eventTitle: 'JOSEY — SOIRÉE SIGNATURE',
      eventDate: '2026-08-15',
      eventVenue: 'Sofitel Hôtel Ivoire · Abidjan',
      albumId: 'alb-josey-2026',
      aspectRatio: 0.78,
      downloadable: true,
      isPublished: true,
      tags: ['mezzanine', 'vip', 'josey'],
      createdAt: now,
    },
  ];

  const defaultCollections: SouvenirCollection[] = [
    {
      id: 'col_ed_nuits_abidjan',
      slug: 'nuits-dabidjan-2026',
      title: 'Nuits d’Abidjan · Édition 2026',
      description: 'Les cadres les plus intenses capturés au cœur de nos grandes soirées.',
      coverUrl: '/media-assets/concert_memories_crowd_1795735706315.jpg',
      isEditorial: true,
      isPublished: true,
      sortOrder: 1,
      photoKeys: ['souv_01', 'souv_02', 'souv_04', 'souv_08', 'souv_10'],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'col_ed_coulisses',
      slug: 'silences-de-coulisses',
      title: 'Silences de coulisses',
      description: 'Avant l’entrée sur scène, lorsque l’adrénaline monte hors champ.',
      coverUrl: '/media-assets/backstage_artist_dressing_1795857144421.jpg',
      isEditorial: true,
      isPublished: true,
      sortOrder: 2,
      photoKeys: ['souv_03', 'souv_05', 'souv_06', 'souv_07', 'souv_09'],
      createdAt: now,
      updatedAt: now,
    },
  ];

  return {
    cmsMedia: defaultMedia,
    homepageCms: {
      searchPlaceholderFr: 'Rechercher un concert, un artiste, un lieu...',
      searchPlaceholderEn: 'Search a concert, an artist, a venue...',
      announcementBanner: '',
      announcementActive: false,
      featuredHeroEyebrowFr: 'À L’AFFICHE',
      featuredHeroEyebrowEn: 'FEATURED',
      updatedAt: now,
    },
    blackCardCms: {
      available: true,
      frontImageUrl: '/assets/aistudio/IMG_6112_896cf3ce.png',
      backImageUrl: '/assets/aistudio/IMG_6111_952dcd49.png',
      priceAmount: 50000,
      currency: 'FCFA',
      validityLabelFr: '12 mois',
      validityLabelEn: '12 months',
      heroTitleFr: 'Les concerts. Mais autrement.',
      heroSubFr: 'Plus qu’une présence. Une expérience privilégiée dans l’univers LUMAREEL.',
      heroTitleEn: 'Concerts. Done differently.',
      heroSubEn: 'More than attendance. A privileged way into the LUMAREEL universe.',
      ctaOrderFr: 'Obtenir ma LUMAREEL Black Card',
      ctaOrderEn: 'Get my LUMAREEL Black Card',
      climaxTitleFr: 'La carte. L’entrée. Les premiers rangs.',
      climaxSubFr: 'Présentez simplement votre LUMAREEL Black Card et vivez chaque instant.',
      climaxTitleEn: 'The card. The entrance. The front row.',
      climaxSubEn: 'Simply present your LUMAREEL Black Card and step into the night.',
      benefits: [
        {
          id: 'priority_queue',
          titleFr: 'Accès prioritaire dans la file d’attente',
          descFr: 'Vous franchissez les portes sans attendre, par le passage dédié aux membres.',
          titleEn: 'Priority queue access',
          descEn: 'Walk straight in through the dedicated member lane without waiting in line.',
        },
        {
          id: 'reserved_parking',
          titleFr: 'Place de parking réservée',
          descFr: 'Votre emplacement vous attend déjà à l’arrivée. Plus rien à chercher avant d’entrer.',
          titleEn: 'Reserved parking spot',
          descEn: 'Your space is already waiting when you arrive. Nothing to search for.',
        },
        {
          id: 'vip_front_row',
          titleFr: 'Placement VIP aux premiers rangs',
          descFr: 'Au plus près de la scène, là où l’énergie du concert prend toute son intensité.',
          titleEn: 'Front-row VIP seating',
          descEn: 'Right up close to the stage, where every moment carries its full intensity.',
        },
        {
          id: 'free_refreshment',
          titleFr: 'Rafraîchissement offert',
          descFr: 'Une boisson vous est offerte pour accompagner le moment en toute simplicité.',
          titleEn: 'Complimentary refreshment',
          descEn: 'A drink awaits you so you can unwind and take in the atmosphere effortlessly.',
        },
        {
          id: 'presale_access',
          titleFr: 'Accès aux préventes',
          descFr: 'Vous réservez vos places avant l’ouverture au grand public, dès l’annonce des dates.',
          titleEn: 'Presale access',
          descEn: 'Reserve your tickets before general public release as soon as new dates drop.',
        },
        {
          id: 'meet_and_greet',
          titleFr: 'Accès aux Meet & Greet',
          descFr: 'Ce qui se passe hors scène peut aussi vous appartenir : la rencontre réelle avec les artistes.',
          titleEn: 'Meet & Greet access',
          descEn: 'What happens off stage can belong to you too — meeting the artists in person.',
        },
        {
          id: 'partner_discount',
          titleFr: 'Réduction sur les articles de nos partenaires',
          descFr: 'L’univers LUMAREEL se prolonge au-delà du concert, avec des tarifs préférentiels sur les articles de nos marques et boutiques partenaires.',
          titleEn: 'Discounts on partner items',
          descEn: 'The LUMAREEL universe extends beyond concert night with preferential rates across our partner brands and shops.',
        },
      ],
      updatedAt: now,
    },
    souvenirPhotos: defaultPhotos,
    souvenirCollections: defaultCollections,
    souvenirArtists: [],
    souvenirVenues: [],
    backstageGalleries: {},
    loyaltyRules: [
      {
        key: 'account_verified',
        label: 'Création et vérification du compte',
        description: 'Crédité une seule fois après vérification effective de votre adresse e-mail.',
        points: 50,
        validationTrigger: 'account_verified',
        maxPerUser: 1,
        dailyLimit: 1,
        conditions: '1 fois par compte vérifié.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'profile_completed',
        label: 'Profil complété à 100 %',
        description: 'Crédité une seule fois lorsque nom, téléphone, ville et bio sont renseignés.',
        points: 25,
        validationTrigger: 'profile_completed',
        maxPerUser: 1,
        dailyLimit: 1,
        conditions: '1 fois par compte complet.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'first_ticket_purchase',
        label: 'Premier achat de billet confirmé',
        description: 'Crédité automatiquement après confirmation serveur de votre premier paiement de billet.',
        points: 100,
        validationTrigger: 'first_paid_order',
        maxPerUser: 1,
        dailyLimit: 1,
        conditions: 'Paiement confirmé côté serveur. Réversible en cas de remboursement.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'additional_ticket_purchase',
        label: 'Achat supplémentaire',
        description: 'Crédité pour chaque commande de billet supplémentaire confirmée côté serveur.',
        points: 20,
        validationTrigger: 'completed_order',
        maxPerUser: null,
        dailyLimit: 5,
        conditions: 'Paiement confirmé uniquement. Maximum 5 commandes primées par jour.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'event_attendance',
        label: 'Présence confirmée à un événement',
        description: 'Crédité automatiquement lors du scan validé de votre billet à l’entrée.',
        points: 75,
        validationTrigger: 'ticket_checkin',
        maxPerUser: null,
        dailyLimit: 3,
        conditions: 'Scan officiel validé par un agent LUMAREEL ACCESS. 1 fois par billet.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'official_poll',
        label: 'Participation à un sondage officiel',
        description: 'Crédité une fois par sondage officiel validé dans l’espace Club.',
        points: 10,
        validationTrigger: 'poll_vote',
        maxPerUser: null,
        dailyLimit: 3,
        conditions: '1 récompense par sondage officiel.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'artist_suggestion_approved',
        label: 'Suggestion d’un artiste retenue',
        description: 'Crédité lorsque votre proposition d’artiste est validée par l’équipe LUMAREEL.',
        points: 50,
        validationTrigger: 'suggestion_approved',
        maxPerUser: null,
        dailyLimit: 2,
        conditions: 'Validation explicite par un administrateur.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'referral_referrer',
        label: 'Parrainage validé (Parrain)',
        description: 'Crédité automatiquement dès le premier achat confirmé côté serveur du filleul.',
        points: 150,
        validationTrigger: 'first_paid_order_or_card',
        maxPerUser: 50,
        dailyLimit: 5,
        conditions: 'Auto-parrainage interdit. 1 seule récompense par filleul converti.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'referral_referee',
        label: 'Bienvenue parrainage (Filleul)',
        description: 'Crédité au filleul lors de son premier achat confirmé avec un code parrain.',
        points: 50,
        validationTrigger: 'first_paid_order_or_card',
        maxPerUser: 1,
        dailyLimit: 1,
        conditions: '1 seule fois par nouveau membre parrainé après premier paiement confirmé.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'black_card_purchase',
        label: 'Achat d’une Black Card',
        description: 'Crédité automatiquement après activation confirmée de votre LUMAREEL Black Card.',
        points: 300,
        validationTrigger: 'black_card_active',
        maxPerUser: 1,
        dailyLimit: 1,
        conditions: 'Paiement Black Card confirmé côté serveur.',
        isActive: true,
        updatedAt: now,
      },
      {
        key: 'community_participation',
        label: 'Participation communautaire validée',
        description: 'Crédité pour une contribution communautaire validée par LUMAREEL.',
        points: 20,
        validationTrigger: 'community_validated',
        maxPerUser: null,
        dailyLimit: 2,
        conditions: 'Validation serveur ou équipe éditoriale.',
        isActive: true,
        updatedAt: now,
      },
    ],
    loyaltyCampaigns: [
      {
        id: 'camp_summer_ref_2026',
        title: 'Saison Concerts 2026 · Parrainage LUMAREEL',
        description: 'Invitez vos proches sur LUMAREEL : chaque premier billet validé débloque vos Gift Points automatiquement.',
        ruleKey: 'referral_referrer',
        bonusPoints: 0,
        multiplier: 1,
        maxClaims: 500,
        claimsCount: 0,
        startsAt: now,
        endsAt: '2026-12-31T23:59:59.000Z',
        isActive: false,
        createdAt: now,
      },
    ],
    loyaltyRewards: [
      {
        id: 'rew_early_access',
        code: 'EARLY_ACCESS_SALES',
        title: 'Accès anticipé aux ventes',
        description: 'Accédez à la billetterie officielle 24h avant l’ouverture au grand public sur le prochain concert LUMAREEL.',
        benefitLabel: 'Prévente prioritaire 24h',
        category: 'access',
        pointsCost: 300,
        stockLimit: 200,
        redeemedCount: 0,
        maxPerUser: 3,
        coverUrl: '/media-assets/concert_memories_crowd_1795735706315.jpg',
        conditions: 'Valable sur les prochaines ouvertures de billetterie LUMAREEL. Non convertible en espèces.',
        deliveryInstructions: 'Votre code d’accès anticipé apparaît immédiatement dans Mes récompenses et par notification.',
        startsAt: null,
        endsAt: null,
        status: 'published',
        deletedAt: null,
        isActive: true,
        sortOrder: 1,
        createdAt: now,
      },
      {
        id: 'rew_backstage_pass',
        code: 'BACKSTAGE_ONE_SHOT',
        title: 'Accès Backstage ponctuel',
        description: 'Vivez les coulisses exclusives d’un concert LUMAREEL avec un laissez-passer Backstage ponctuel.',
        benefitLabel: 'Pass Backstage 1 concert',
        category: 'backstage',
        pointsCost: 500,
        stockLimit: 50,
        redeemedCount: 0,
        maxPerUser: 2,
        coverUrl: '/media-assets/backstage_artist_dressing_1795857144421.jpg',
        conditions: 'Requiert un billet valide pour l’événement concerné. Soumis aux places disponibles.',
        deliveryInstructions: 'Présentez votre code voucher au comptoir LUMAREEL Accueil VIP le soir du concert.',
        startsAt: null,
        endsAt: null,
        status: 'published',
        deletedAt: null,
        isActive: true,
        sortOrder: 2,
        createdAt: now,
      },
      {
        id: 'rew_vip_upgrade',
        code: 'VIP_UPGRADE',
        title: 'Surclassement VIP',
        description: 'Passez de votre catégorie standard vers l’espace VIP sur l’un de nos prochains événements sélectionnés.',
        benefitLabel: 'Upgrade zone VIP',
        category: 'vip',
        pointsCost: 1000,
        stockLimit: 30,
        redeemedCount: 0,
        maxPerUser: 2,
        coverUrl: '/media-assets/backstage_stage_beams_1795857146120.jpg',
        conditions: 'Applicable sur un billet confirmé avant l’événement selon disponibilité VIP.',
        deliveryInstructions: 'Notre conciergerie active le surclassement sur présentation de votre code privilège.',
        startsAt: null,
        endsAt: null,
        status: 'published',
        deletedAt: null,
        isActive: true,
        sortOrder: 3,
        createdAt: now,
      },
      {
        id: 'rew_surprise_box',
        code: 'SURPRISE_BOX',
        title: 'Coffret surprise',
        description: 'Recevez un coffret édition limitée LUMAREEL réunissant pièces exclusives et attentions partenaires.',
        benefitLabel: 'Coffret collector LUMAREEL',
        category: 'merch',
        pointsCost: 1500,
        stockLimit: 25,
        redeemedCount: 0,
        maxPerUser: 1,
        coverUrl: '/assets/aistudio/IMG_6112_896cf3ce.png',
        conditions: 'Remise en main propre à Abidjan ou sur un événement LUMAREEL.',
        deliveryInstructions: 'L’équipe LUMAREEL vous contacte sous 48h avec votre code voucher pour organiser la remise.',
        startsAt: null,
        endsAt: null,
        status: 'published',
        deletedAt: null,
        isActive: true,
        sortOrder: 4,
        createdAt: now,
      },
      {
        id: 'rew_meet_greet',
        code: 'MEET_AND_GREET',
        title: 'Expérience Meet & Greet',
        description: 'Rencontrez un artiste invité en privé avant ou après le show, avec photo officielle signée LUMAREEL.',
        benefitLabel: 'Rencontre artiste privée',
        category: 'experience',
        pointsCost: 3000,
        stockLimit: 10,
        redeemedCount: 0,
        maxPerUser: 1,
        coverUrl: '/media-assets/backstage_stage_beams_1795857146120.jpg',
        conditions: 'Places ultra-limitées. Valable sur les dates participantes avec billet confirmé.',
        deliveryInstructions: 'Accueil dédié par la direction LUMAREEL sur présentation du voucher et pièce d’identité.',
        startsAt: null,
        endsAt: null,
        status: 'published',
        deletedAt: null,
        isActive: true,
        sortOrder: 5,
        createdAt: now,
      },
    ],
    loyaltyChallenges: [
      {
        id: 'chl_quiz_lumareel_live_1',
        title: 'Quiz LUMAREEL — Culture & Scène',
        description:
          'Répondez correctement aux 3 questions ci-dessous pour gagner instantanément +100 Gift Points sur votre compte.',
        conditions: 'Score minimum requis : 67 % (2 bonnes réponses sur 3). 1 tentative par compte.',
        points: 100,
        challengeType: 'quiz',
        quizQuestions: [
          {
            id: 'q1',
            question: 'Dans quelle ville se tiennent principalement les grands événements LUMAREEL ?',
            options: [
              { id: 'a', text: 'Abidjan' },
              { id: 'b', text: 'Dakar' },
              { id: 'c', text: 'Paris' },
              { id: 'd', text: 'Lagos' },
            ],
          },
          {
            id: 'q2',
            question: 'Quel est le nom des points de fidélité cumulés sur LUMAREEL ?',
            options: [
              { id: 'a', text: 'Star Coins' },
              { id: 'b', text: 'Gift Points' },
              { id: 'c', text: 'VIP Tokens' },
              { id: 'd', text: 'Gold Pass' },
            ],
          },
          {
            id: 'q3',
            question: 'Où retrouver les coulisses et vidéos exclusives de nos concerts ?',
            options: [
              { id: 'a', text: 'Paramètres' },
              { id: 'b', text: 'Backstage' },
              { id: 'c', text: 'Aide' },
              { id: 'd', text: 'Billetterie' },
            ],
          },
        ],
        quizAnswerKey: { q1: 'a', q2: 'b', q3: 'b' },
        passingScore: 67,
        ruleKey: null,
        validationMode: 'automatic',
        status: 'active',
        startsAt: null,
        endsAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'chl_quiz_abidjan_rap_2',
        title: 'Quiz Scène & Rap Francophone',
        description:
          'Testez vos connaissances sur les artistes et les grands rendez-vous live pour cumuler encore plus de Gift Points.',
        conditions: 'Validation automatique immédiate dès 2 bonnes réponses sur 3.',
        points: 75,
        challengeType: 'quiz',
        quizQuestions: [
          {
            id: 'q1',
            question: 'Quel album solo a consacré Tiakola sur la scène francophone en 2022 ?',
            options: [
              { id: 'a', text: 'Mélo' },
              { id: 'b', text: 'BDLM Vol. 1' },
              { id: 'c', text: 'Néo' },
              { id: 'd', text: 'Écho' },
            ],
          },
          {
            id: 'q2',
            question: 'Quelle rubrique permet de proposer les prochains artistes à programmer sur LUMAREEL ?',
            options: [
              { id: 'a', text: 'Facturation' },
              { id: 'b', text: 'Ta voix / Boîte à idées' },
              { id: 'c', text: 'Support' },
              { id: 'd', text: 'Paramètres' },
            ],
          },
          {
            id: 'q3',
            question: 'Que se passe-t-il lorsque vous validez un défi Quiz sur LUMAREEL ?',
            options: [
              { id: 'a', text: 'Vos Gift Points augmentent immédiatement' },
              { id: 'b', text: 'Votre compte est réinitialisé' },
              { id: 'c', text: 'Rien ne se passe' },
              { id: 'd', text: 'Votre carte est désactivée' },
            ],
          },
        ],
        quizAnswerKey: { q1: 'a', q2: 'b', q3: 'a' },
        passingScore: 67,
        ruleKey: null,
        validationMode: 'automatic',
        status: 'active',
        startsAt: null,
        endsAt: null,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'chl_concert_presence_3',
        title: 'Assister à un concert LUMAREEL',
        description:
          'Présentez votre billet officiel lors de votre prochain concert LUMAREEL à Abidjan pour obtenir un bonus fidélité.',
        conditions: 'Billet scanné à l’entrée ou validation par l’équipe LUMAREEL.',
        points: 150,
        challengeType: 'task',
        ruleKey: null,
        validationMode: 'admin',
        status: 'active',
        startsAt: null,
        endsAt: null,
        createdAt: now,
        updatedAt: now,
      },
    ],
    loyaltyChallengeValidations: [],
    clubSurprises: [
      {
        id: 'sur_secret_code_1',
        internalName: 'Grand Lot Voiture — Campagne Vidéo',
        title: 'Code secret LUMAREEL',
        description:
          'Repérez les indices dans nos vidéos officielles et saisissez le code à 4 chiffres.',
        natureLabel: 'Code secret',
        coverUrl: '/assets/surprise-car-reveal.jpg',
        teaserCoverUrl: '',
        revealStyle: 'spotlight_veil',
        availabilityLabel: 'Indices vidéo',
        conditions: '1 utilisation par compte membre.',
        requiresSecretCode: true,
        secretCode: '1234',
        rewardType: 'car',
        rewardPoints: null,
        rewardTitle: 'Voiture — Grand Lot LUMAREEL',
        rewardSubtitle:
          'Votre lot est confirmé et enregistré sur votre compte membre LUMAREEL.',
        eventId: null,
        stockLimit: null,
        claimedCount: 0,
        maxPerUser: 1,
        startsAt: null,
        endsAt: null,
        status: 'published',
        createdAt: now,
        updatedAt: now,
      },
    ],
    surpriseUnlocks: [],
    clubFlashSales: [
      {
        id: 'fls_tiakola_50_1',
        title: 'TIAKOLA — M’POINT M ABIDJAN',
        description:
          'Carré Or · Tarif vente flash appliqué automatiquement au paiement.',
        coverUrl: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
        priceLabel: '-50 % · 10 000 FCFA',
        priceAmount: 10000,
        originalPrice: 20000,
        promotionalPrice: 10000,
        discountType: 'percentage',
        discountValue: 50,
        currency: 'FCFA',
        stockLimit: 1,
        claimedCount: 0,
        maxPerUser: 1,
        availabilityLabel: '1 billet disponible',
        conditions: '1 billet maximum par compte.',
        actionLabel: 'Acheter',
        actionUrl: '',
        eventId: 'evt_tiakola',
        ticketCategoryId: 'cat_tiakola_or',
        ticketCategoryName: 'CARRÉ OR',
        visibility: 'members',
        startsAt: null,
        endsAt: null,
        status: 'published',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'fls_soundcheck_40_2',
        title: 'JEUNE LION EN CONCERT',
        description:
          'Pass VIP · Édition limitée réservée aux membres.',
        coverUrl: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
        priceLabel: '-40 % · 12 000 FCFA',
        priceAmount: 12000,
        originalPrice: 20000,
        promotionalPrice: 12000,
        discountType: 'percentage',
        discountValue: 40,
        currency: 'FCFA',
        stockLimit: 3,
        claimedCount: 0,
        maxPerUser: 1,
        availabilityLabel: '3 billets disponibles',
        conditions: '1 billet maximum par compte.',
        actionLabel: 'Acheter',
        actionUrl: '',
        eventId: 'evt_jeune_lion',
        ticketCategoryId: 'cat_jl_vip',
        ticketCategoryName: 'PASS VIP',
        visibility: 'members',
        startsAt: null,
        endsAt: null,
        status: 'published',
        createdAt: now,
        updatedAt: now,
      },
    ],
    flashSaleClaims: [],
    loyaltyTransactions: [],
    loyaltyReferrals: [],
    loyaltyRedemptions: [],
    memberProfiles: [],
    notifications: [],
    notificationBroadcastSettings: [
      {
        sectionKey: 'challenge',
        label: 'Défis',
        enabled: true,
        defaultTitle: 'Nouveau défi LUMAREEL',
        defaultMessage: 'Un nouveau défi est disponible dans Gift Points & Parrainage.',
        targetPage: 'rewards',
        updatedAt: now,
      },
      {
        sectionKey: 'surprise',
        label: 'Surprises',
        enabled: true,
        defaultTitle: 'Nouvelle surprise LUMAREEL',
        defaultMessage: 'Une nouvelle surprise vous attend dans votre espace LUMAREEL.',
        targetPage: 'rewards',
        updatedAt: now,
      },
      {
        sectionKey: 'flash_sale',
        label: 'Ventes flash',
        enabled: true,
        defaultTitle: 'Vente flash disponible',
        defaultMessage: 'Une nouvelle vente flash est ouverte pour une durée limitée.',
        targetPage: 'rewards',
        updatedAt: now,
      },
      {
        sectionKey: 'backstage',
        label: 'Backstage',
        enabled: true,
        defaultTitle: 'Nouvelle vidéo Backstage',
        defaultMessage: 'Une nouvelle vidéo Backstage vient d’être publiée.',
        targetPage: 'backstage',
        updatedAt: now,
      },
      {
        sectionKey: 'souvenirs',
        label: 'Souvenirs',
        enabled: true,
        defaultTitle: 'Nouveaux souvenirs disponibles',
        defaultMessage: 'De nouvelles photos de concert sont disponibles dans Souvenirs.',
        targetPage: 'memories',
        updatedAt: now,
      },
      {
        sectionKey: 'gift_points',
        label: 'Attribution Gift Points',
        enabled: true,
        defaultTitle: 'Gift Points reçus',
        defaultMessage: 'Des Gift Points ont été ajoutés à votre compte LUMAREEL.',
        targetPage: 'rewards',
        updatedAt: now,
      },
    ],
    loyaltyPolicy: {
      pointsExpire: false,
      expirationMonths: null,
      cashConvertible: false,
      transferable: false,
      autoReverseOnRefund: true,
      updatedAt: now,
    },
    loyaltyMaterializedBalances: {},
    loyaltyAnomalies: [],
    rewardsLedgerVersion: 2,
    memberSectionReads: {},
    supportRequests: [],
    auditLogs: [],
  };
}

class EcosystemService {
  private store: EcosystemStore;

  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    this.store = this.loadStore();
  }

  private loadStore(): EcosystemStore {
    try {
      if (fs.existsSync(STORE_PATH)) {
        const raw = fs.readFileSync(STORE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        const defaults = createDefaultStore();
        const migratedV2 = Number(parsed.rewardsLedgerVersion || 0) >= 2;
        const mergedRules: LoyaltyRule[] = migratedV2 && Array.isArray(parsed.loyaltyRules) && parsed.loyaltyRules.length > 0
          ? [
              ...parsed.loyaltyRules,
              ...defaults.loyaltyRules.filter(
                (defRule) => !parsed.loyaltyRules.some((r: LoyaltyRule) => r.key === defRule.key)
              ),
            ]
          : defaults.loyaltyRules;

        const existingRewards: LoyaltyReward[] = Array.isArray(parsed.loyaltyRewards)
          ? parsed.loyaltyRewards.map((r: LoyaltyReward) => ({
              ...r,
              status: r.status || (r.isActive ? 'published' : 'paused'),
            }))
          : [];

        const mergedRewards: LoyaltyReward[] =
          existingRewards.length > 0
            ? migratedV2
              ? existingRewards
              : [
                  ...defaults.loyaltyRewards.filter(
                    (defRew) => !existingRewards.some((r) => r.id === defRew.id || r.code === defRew.code)
                  ),
                  ...existingRewards,
                ]
            : defaults.loyaltyRewards;

        const mergedCampaigns: LoyaltyCampaign[] = Array.isArray(parsed.loyaltyCampaigns)
          ? parsed.loyaltyCampaigns.map((c: LoyaltyCampaign) =>
              !migratedV2 && c.id === 'camp_summer_ref_2026'
                ? { ...c, bonusPoints: 0, multiplier: 1 }
                : c
            )
          : defaults.loyaltyCampaigns;

        const loadedBlackCardPrice = Number(parsed.blackCardCms?.priceAmount);
        const safeBlackCardPrice =
          Number.isFinite(loadedBlackCardPrice) && loadedBlackCardPrice >= 500
            ? loadedBlackCardPrice
            : defaults.blackCardCms.priceAmount;

        return {
          ...defaults,
          ...parsed,
          rewardsLedgerVersion: 2,
          homepageCms: { ...defaults.homepageCms, ...(parsed.homepageCms || {}) },
          blackCardCms: {
            ...defaults.blackCardCms,
            ...(parsed.blackCardCms || {}),
            priceAmount: safeBlackCardPrice,
            benefits:
              Array.isArray(parsed.blackCardCms?.benefits) && parsed.blackCardCms.benefits.length === 7
                ? parsed.blackCardCms.benefits
                : defaults.blackCardCms.benefits,
          },
          loyaltyRules: mergedRules,
          loyaltyCampaigns: mergedCampaigns,
          loyaltyRewards: mergedRewards,
          loyaltyPolicy: {
            ...defaults.loyaltyPolicy!,
            ...(parsed.loyaltyPolicy || {}),
          },
          loyaltyMaterializedBalances:
            parsed.loyaltyMaterializedBalances && typeof parsed.loyaltyMaterializedBalances === 'object'
              ? parsed.loyaltyMaterializedBalances
              : {},
          loyaltyAnomalies: Array.isArray(parsed.loyaltyAnomalies) ? parsed.loyaltyAnomalies : [],
          loyaltyChallenges:
            Array.isArray(parsed.loyaltyChallenges) && parsed.loyaltyChallenges.length > 0
              ? parsed.loyaltyChallenges
              : defaults.loyaltyChallenges,
          loyaltyChallengeValidations: Array.isArray(parsed.loyaltyChallengeValidations)
            ? parsed.loyaltyChallengeValidations
            : [],
          clubSurprises:
            Array.isArray(parsed.clubSurprises) && parsed.clubSurprises.length > 0
              ? parsed.clubSurprises.map((s: ClubSurpriseItem) => {
                  const seedMatch = defaults.clubSurprises.find((d) => d.id === s.id);
                  if (!seedMatch) return s;
                  return {
                    ...seedMatch,
                    ...s,
                    coverUrl: s.coverUrl || seedMatch.coverUrl,
                    revealStyle: s.revealStyle || seedMatch.revealStyle,
                    rewardType:
                      s.id === 'sur_secret_code_1' && (!s.rewardType || s.rewardType === 'physical_gift')
                        ? 'car'
                        : s.rewardType || seedMatch.rewardType,
                  };
                })
              : defaults.clubSurprises,
          surpriseUnlocks: Array.isArray(parsed.surpriseUnlocks)
            ? parsed.surpriseUnlocks
            : [],
          clubFlashSales:
            Array.isArray(parsed.clubFlashSales) && parsed.clubFlashSales.length > 0
              ? parsed.clubFlashSales.map((f: ClubFlashSaleItem) => {
                  const seedMatch = defaults.clubFlashSales.find((d) => d.id === f.id);
                  if (!seedMatch) return f;
                  return {
                    ...seedMatch,
                    ...f,
                    eventId: f.eventId || seedMatch.eventId,
                    ticketCategoryId: f.ticketCategoryId || seedMatch.ticketCategoryId,
                    ticketCategoryName: f.ticketCategoryName || seedMatch.ticketCategoryName,
                    discountType: f.discountType || seedMatch.discountType,
                    discountValue: f.discountValue ?? seedMatch.discountValue,
                    originalPrice: f.originalPrice ?? seedMatch.originalPrice,
                    promotionalPrice: f.promotionalPrice ?? seedMatch.promotionalPrice,
                    maxPerUser: f.maxPerUser ?? seedMatch.maxPerUser,
                    coverUrl: f.coverUrl || seedMatch.coverUrl,
                  };
                })
              : defaults.clubFlashSales,
          flashSaleClaims: Array.isArray(parsed.flashSaleClaims)
            ? parsed.flashSaleClaims
            : [],
          souvenirArtists: Array.isArray(parsed.souvenirArtists)
            ? parsed.souvenirArtists
            : [],
          souvenirVenues: Array.isArray(parsed.souvenirVenues)
            ? parsed.souvenirVenues
            : [],
          backstageGalleries:
            parsed.backstageGalleries && typeof parsed.backstageGalleries === 'object'
              ? parsed.backstageGalleries
              : {},
          notificationBroadcastSettings:
            Array.isArray(parsed.notificationBroadcastSettings) &&
            parsed.notificationBroadcastSettings.length > 0
              ? defaults.notificationBroadcastSettings.map((def) => {
                  const found = parsed.notificationBroadcastSettings.find(
                    (s: NotificationBroadcastSetting) => s.sectionKey === def.sectionKey
                  );
                  return found ? { ...def, ...found } : def;
                })
              : defaults.notificationBroadcastSettings,
          memberSectionReads:
            parsed.memberSectionReads && typeof parsed.memberSectionReads === 'object'
              ? parsed.memberSectionReads
              : {},
        };
      }
    } catch (err) {
      console.error('[EcosystemService] Store load error, resetting defaults:', err);
    }
    const fresh = createDefaultStore();
    this.persist(fresh);
    return fresh;
  }

  private persist(data: EcosystemStore = this.store) {
    try {
      const tmp = `${STORE_PATH}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, STORE_PATH);
    } catch (err) {
      console.error('[EcosystemService] Persist error:', err);
    }
  }

  // ============================================================================
  // AUDIT LOGGING
  // ============================================================================
  public recordAudit(actorEmail: string, action: string, entityType: string, entityId?: string, details?: Record<string, unknown>) {
    const entry: AdminAuditLog = {
      id: `aud_${crypto.randomBytes(6).toString('hex')}`,
      actorEmail: normalizeEmail(actorEmail) || 'admin@lumareel.com',
      action,
      entityType,
      entityId,
      details,
      createdAt: new Date().toISOString(),
    };
    this.store.auditLogs.unshift(entry);
    if (this.store.auditLogs.length > 500) {
      this.store.auditLogs = this.store.auditLogs.slice(0, 500);
    }
    this.persist();
    return entry;
  }

  public getAuditLogs(limit = 100): AdminAuditLog[] {
    return this.store.auditLogs.slice(0, Math.min(Math.max(limit, 1), 300));
  }

  // ============================================================================
  // MEMBER PROFILES & NOTIFICATIONS
  // ============================================================================
  public ensureMemberProfile(params: {
    email: string;
    userId?: string;
    name?: string;
    displayName?: string;
    firstName?: string;
    lastName?: string;
    bio?: string;
    phone?: string;
    birthDate?: string | null;
    city?: string;
    avatarUrl?: string | null;
    avatarPath?: string | null;
  }): MemberProfileRecord {
    const email = normalizeEmail(params.email);
    if (!email) {
      throw new Error('Adresse e-mail membre requise.');
    }
    let profile = this.store.memberProfiles.find((p) => p.userKey === email);
    const now = new Date().toISOString();
    if (!profile) {
      let code = generateReferralCode(email);
      while (this.store.memberProfiles.some((p) => p.referralCode === code)) {
        code = generateReferralCode(`${email}-${Math.random()}`);
      }
      const initialName = (params.displayName || params.name || email.split('@')[0] || 'Membre LUMAREEL').trim();
      profile = {
        userKey: email,
        userId: params.userId,
        email,
        name: initialName,
        displayName: initialName,
        firstName: (params.firstName || '').trim(),
        lastName: (params.lastName || '').trim(),
        bio: (params.bio || '').trim(),
        phone: (params.phone || '').trim(),
        birthDate: params.birthDate || null,
        city: (params.city || '').trim(),
        avatarUrl: params.avatarUrl || null,
        avatarPath: params.avatarPath || null,
        notificationPreferences: { ...DEFAULT_MEMBER_NOTIFICATION_PREFERENCES },
        privacyPreferences: { ...DEFAULT_MEMBER_PRIVACY_PREFERENCES },
        deletionRequestedAt: null,
        referralCode: code,
        createdAt: now,
        updatedAt: now,
      };
      this.store.memberProfiles.unshift(profile);
      this.persist();
    } else {
      let dirty = false;
      if (params.userId && !profile.userId) {
        profile.userId = params.userId;
        dirty = true;
      }
      if (!profile.displayName) {
        profile.displayName = profile.name || params.name || email.split('@')[0];
        dirty = true;
      }
      if (!profile.notificationPreferences) {
        profile.notificationPreferences = { ...DEFAULT_MEMBER_NOTIFICATION_PREFERENCES };
        dirty = true;
      } else if (profile.notificationPreferences.ordersAndTickets !== true) {
        profile.notificationPreferences.ordersAndTickets = true;
        dirty = true;
      }
      if (!profile.privacyPreferences) {
        profile.privacyPreferences = { ...DEFAULT_MEMBER_PRIVACY_PREFERENCES };
        dirty = true;
      }
      if (params.name && (!profile.name || profile.name === email.split('@')[0])) {
        profile.name = params.name.trim();
        profile.displayName = params.name.trim();
        dirty = true;
      }
      if (dirty) {
        profile.updatedAt = now;
        this.persist();
      }
    }
    return profile;
  }

  public updateMemberProfile(
    email: string,
    updates: {
      name?: string;
      displayName?: string;
      firstName?: string;
      lastName?: string;
      bio?: string;
      phone?: string;
      birthDate?: string | null;
      city?: string;
      avatarUrl?: string | null;
      avatarPath?: string | null;
      notificationPreferences?: Partial<MemberNotificationPreferences>;
      privacyPreferences?: Partial<MemberPrivacyPreferences>;
      deletionRequestedAt?: string | null;
      userId?: string;
    }
  ): MemberProfileRecord {
    const profile = this.ensureMemberProfile({ email, userId: updates.userId });
    const nextDisplayName =
      typeof updates.displayName === 'string'
        ? updates.displayName.trim()
        : typeof updates.name === 'string'
          ? updates.name.trim()
          : undefined;

    if (typeof nextDisplayName === 'string' && nextDisplayName.length >= 2) {
      const safeName = nextDisplayName.slice(0, 60);
      profile.displayName = safeName;
      profile.name = safeName;
    }
    if (typeof updates.firstName === 'string') {
      profile.firstName = updates.firstName.trim().slice(0, 60);
    }
    if (typeof updates.lastName === 'string') {
      profile.lastName = updates.lastName.trim().slice(0, 60);
    }
    if (typeof updates.bio === 'string') {
      profile.bio = updates.bio.trim().slice(0, 200);
    }
    if (typeof updates.phone === 'string') {
      profile.phone = updates.phone.trim().slice(0, 40);
    }
    if (updates.birthDate !== undefined) {
      profile.birthDate = updates.birthDate ? String(updates.birthDate).trim().slice(0, 10) : null;
    }
    if (typeof updates.city === 'string') {
      profile.city = updates.city.trim().slice(0, 80);
    }
    if (updates.avatarUrl !== undefined) {
      profile.avatarUrl = updates.avatarUrl;
    }
    if (updates.avatarPath !== undefined) {
      profile.avatarPath = updates.avatarPath;
    }
    if (updates.notificationPreferences) {
      profile.notificationPreferences = {
        ...DEFAULT_MEMBER_NOTIFICATION_PREFERENCES,
        ...(profile.notificationPreferences || {}),
        ...updates.notificationPreferences,
        ordersAndTickets: true,
      };
    }
    if (updates.privacyPreferences) {
      profile.privacyPreferences = {
        ...DEFAULT_MEMBER_PRIVACY_PREFERENCES,
        ...(profile.privacyPreferences || {}),
        ...updates.privacyPreferences,
      };
    }
    if (updates.deletionRequestedAt !== undefined) {
      profile.deletionRequestedAt = updates.deletionRequestedAt;
    }
    profile.updatedAt = new Date().toISOString();
    this.persist();
    return profile;
  }

  public listSupportRequests(email: string): MemberSupportRequest[] {
    const clean = normalizeEmail(email);
    if (!clean) return [];
    if (!Array.isArray(this.store.supportRequests)) {
      this.store.supportRequests = [];
    }
    return this.store.supportRequests
      .filter((r) => normalizeEmail(r.userEmail) === clean)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public createSupportRequest(params: {
    id?: string;
    userId?: string;
    userEmail: string;
    userName: string;
    category: SupportRequestCategory;
    subject: string;
    orderReference?: string;
    message: string;
  }): MemberSupportRequest {
    if (!Array.isArray(this.store.supportRequests)) {
      this.store.supportRequests = [];
    }
    const now = new Date().toISOString();
    const record: MemberSupportRequest = {
      id: params.id || `sup_${crypto.randomBytes(6).toString('hex')}`,
      userId: params.userId,
      userEmail: normalizeEmail(params.userEmail),
      userName: String(params.userName || '').trim().slice(0, 80) || 'Membre LUMAREEL',
      category: params.category,
      subject: String(params.subject || '').trim().slice(0, 140),
      orderReference: params.orderReference ? String(params.orderReference).trim().slice(0, 60) : undefined,
      message: String(params.message || '').trim().slice(0, 3000),
      status: 'received',
      createdAt: now,
      updatedAt: now,
    };
    this.store.supportRequests.unshift(record);
    if (this.store.supportRequests.length > 1000) {
      this.store.supportRequests = this.store.supportRequests.slice(0, 1000);
    }
    this.persist();
    return record;
  }

  public deleteMemberByEmail(email: string): void {
    const clean = normalizeEmail(email);
    if (!clean) return;
    this.store.memberProfiles = this.store.memberProfiles.filter(
      (p) => normalizeEmail(p.email) !== clean && normalizeEmail(p.userKey) !== clean
    );
    this.store.loyaltyTransactions = this.store.loyaltyTransactions.filter(
      (t) => normalizeEmail(t.userEmail) !== clean && normalizeEmail(t.userKey) !== clean
    );
    this.store.loyaltyReferrals = this.store.loyaltyReferrals.filter(
      (r) =>
        normalizeEmail(r.referrerEmail) !== clean &&
        normalizeEmail(r.refereeEmail) !== clean
    );
    this.store.loyaltyRedemptions = this.store.loyaltyRedemptions.filter(
      (r) => normalizeEmail(r.userEmail) !== clean && normalizeEmail(r.userKey) !== clean
    );
    this.store.notifications = this.store.notifications.filter(
      (n) => normalizeEmail(n.userEmail) !== clean && normalizeEmail(n.userKey) !== clean
    );
    this.persist();
  }

  public purgeNonAdminMembers(keepEmails: string[]): number {
    const keepSet = new Set(keepEmails.map((e) => normalizeEmail(e)).filter(Boolean));
    const before = this.store.memberProfiles.length;
    this.store.memberProfiles = this.store.memberProfiles.filter((p) =>
      keepSet.has(normalizeEmail(p.email))
    );
    this.store.loyaltyTransactions = this.store.loyaltyTransactions.filter((t) =>
      keepSet.has(normalizeEmail(t.userEmail))
    );
    this.store.loyaltyReferrals = this.store.loyaltyReferrals.filter(
      (r) =>
        keepSet.has(normalizeEmail(r.referrerEmail)) &&
        keepSet.has(normalizeEmail(r.refereeEmail))
    );
    this.store.loyaltyRedemptions = this.store.loyaltyRedemptions.filter((r) =>
      keepSet.has(normalizeEmail(r.userEmail))
    );
    this.store.notifications = this.store.notifications.filter((n) =>
      keepSet.has(normalizeEmail(n.userEmail))
    );
    this.persist();
    return Math.max(0, before - this.store.memberProfiles.length);
  }

  public getMemberEmails(): string[] {
    return Array.from(
      new Set(
        this.store.memberProfiles
          .map((p) => normalizeEmail(p.email || p.userKey))
          .filter(Boolean)
      )
    );
  }

  public pushNotification(params: {
    email: string;
    type: MemberNotification['type'];
    title: string;
    body: string;
    linkPage?: string;
    linkParams?: Record<string, string>;
    dedupKey?: string;
    metadata?: Record<string, unknown>;
  }): MemberNotification {
    const email = normalizeEmail(params.email);
    if (params.dedupKey) {
      const existing = this.store.notifications.find(
        (n) => n.userKey === email && n.dedupKey === params.dedupKey
      );
      if (existing) return existing;
    }
    const notif: MemberNotification = {
      id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
      userKey: email,
      userEmail: email,
      type: params.type,
      title: String(params.title || '').trim().slice(0, 140),
      body: String(params.body || '').trim().slice(0, 400),
      linkPage: params.linkPage,
      linkParams: params.linkParams,
      dedupKey: params.dedupKey,
      isRead: false,
      metadata: params.metadata,
      createdAt: new Date().toISOString(),
    };
    this.store.notifications.unshift(notif);
    if (this.store.notifications.length > 3000) {
      this.store.notifications = this.store.notifications.slice(0, 3000);
    }
    this.persist();
    return notif;
  }

  public getNotifications(email: string): MemberNotification[] {
    const key = normalizeEmail(email);
    return this.store.notifications
      .filter((n) => n.userKey === key)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 60);
  }

  public markNotificationRead(email: string, notificationId?: string): number {
    const key = normalizeEmail(email);
    let updated = 0;
    for (const n of this.store.notifications) {
      if (n.userKey !== key) continue;
      if (!notificationId || n.id === notificationId) {
        if (!n.isRead) {
          n.isRead = true;
          updated += 1;
        }
      }
    }
    if (updated > 0) this.persist();
    return updated;
  }

  public getNotificationBroadcastSettings(): NotificationBroadcastSetting[] {
    if (!Array.isArray(this.store.notificationBroadcastSettings)) {
      this.store.notificationBroadcastSettings = createDefaultStore().notificationBroadcastSettings;
    }
    return this.store.notificationBroadcastSettings;
  }

  public updateNotificationBroadcastSetting(
    actorEmail: string,
    sectionKey: NotificationSectionKey,
    patch: Partial<NotificationBroadcastSetting>
  ): NotificationBroadcastSetting {
    const list = this.getNotificationBroadcastSettings();
    const target = list.find((s) => s.sectionKey === sectionKey);
    if (!target) throw new Error('Type de notification introuvable.');
    if (typeof patch.enabled === 'boolean') target.enabled = patch.enabled;
    if (typeof patch.defaultTitle === 'string' && patch.defaultTitle.trim()) {
      target.defaultTitle = patch.defaultTitle.trim().slice(0, 120);
    }
    if (typeof patch.defaultMessage === 'string' && patch.defaultMessage.trim()) {
      target.defaultMessage = patch.defaultMessage.trim().slice(0, 320);
    }
    if (typeof patch.targetPage === 'string' && patch.targetPage.trim()) {
      target.targetPage = patch.targetPage.trim().slice(0, 60);
    }
    target.updatedAt = new Date().toISOString();
    this.recordAudit(actorEmail, 'update_notification_setting', 'notification_setting', sectionKey, {
      enabled: target.enabled,
    });
    this.persist();
    return target;
  }

  public broadcastNotification(params: {
    actorEmail: string;
    type: MemberNotification['type'];
    title: string;
    body: string;
    linkPage?: string;
    linkParams?: Record<string, string>;
    dedupKey: string;
    preferenceKey?: keyof MemberNotificationPreferences;
    extraEmails?: string[];
  }): { sentCount: number; recipients: string[] } {
    const emailSet = new Set<string>(this.getMemberEmails());
    for (const extra of params.extraEmails || []) {
      const clean = normalizeEmail(extra);
      if (clean && clean.includes('@')) emailSet.add(clean);
    }

    const recipients: string[] = [];
    for (const email of emailSet) {
      const profile = this.store.memberProfiles.find((p) => p.userKey === email);
      if (params.preferenceKey && profile?.notificationPreferences) {
        if (profile.notificationPreferences[params.preferenceKey] === false) {
          continue;
        }
      }
      const before = this.store.notifications.some(
        (n) => n.userKey === email && n.dedupKey === params.dedupKey
      );
      if (!before) {
        this.pushNotification({
          email,
          type: params.type,
          title: params.title,
          body: params.body,
          linkPage: params.linkPage,
          linkParams: params.linkParams,
          dedupKey: params.dedupKey,
          metadata: { broadcastBy: normalizeEmail(params.actorEmail) },
        });
        recipients.push(email);
      }
    }

    if (recipients.length > 0) {
      this.recordAudit(params.actorEmail, 'broadcast_notification', 'notification', params.dedupKey, {
        type: params.type,
        title: params.title,
        recipientsCount: recipients.length,
      });
    }
    return { sentCount: recipients.length, recipients };
  }

  public markSectionSeen(email: string, sectionKey: string): string {
    const key = normalizeEmail(email);
    const cleanSection = String(sectionKey || '').trim().toLowerCase();
    const now = new Date().toISOString();
    if (!key || !cleanSection) return now;
    if (!this.store.memberSectionReads || typeof this.store.memberSectionReads !== 'object') {
      this.store.memberSectionReads = {};
    }
    if (!this.store.memberSectionReads[key]) {
      this.store.memberSectionReads[key] = {};
    }
    this.store.memberSectionReads[key][cleanSection] = now;
    this.persist();
    return now;
  }

  public getSectionReads(email: string): Record<string, string> {
    const key = normalizeEmail(email);
    if (!key || !this.store.memberSectionReads) return {};
    return { ...(this.store.memberSectionReads[key] || {}) };
  }

  // ============================================================================
  // AUTONOMOUS GIFT POINTS LEDGER ENGINE (IMMUTABLE, IDEMPOTENT & RECONCILABLE)
  // ============================================================================
  public getLoyaltyPolicy(): LoyaltyPolicySettings {
    if (!this.store.loyaltyPolicy) {
      this.store.loyaltyPolicy = {
        pointsExpire: false,
        expirationMonths: null,
        cashConvertible: false,
        transferable: false,
        autoReverseOnRefund: true,
        updatedAt: new Date().toISOString(),
      };
    }
    return this.store.loyaltyPolicy;
  }

  public adminUpdateLoyaltyPolicy(
    actorEmail: string,
    patch: Partial<LoyaltyPolicySettings>
  ): LoyaltyPolicySettings {
    const current = this.getLoyaltyPolicy();
    const updated: LoyaltyPolicySettings = {
      pointsExpire: typeof patch.pointsExpire === 'boolean' ? patch.pointsExpire : current.pointsExpire,
      expirationMonths:
        patch.expirationMonths === null
          ? null
          : typeof patch.expirationMonths === 'number' && Number.isFinite(patch.expirationMonths) && patch.expirationMonths > 0
          ? Math.round(patch.expirationMonths)
          : current.expirationMonths,
      cashConvertible:
        typeof patch.cashConvertible === 'boolean' ? patch.cashConvertible : current.cashConvertible,
      transferable: typeof patch.transferable === 'boolean' ? patch.transferable : current.transferable,
      autoReverseOnRefund:
        typeof patch.autoReverseOnRefund === 'boolean'
          ? patch.autoReverseOnRefund
          : current.autoReverseOnRefund,
      updatedAt: new Date().toISOString(),
    };
    this.store.loyaltyPolicy = updated;
    this.recordAudit(actorEmail, 'update_loyalty_policy', 'loyalty_policy', 'default', updated as unknown as Record<string, unknown>);
    this.persist();
    return updated;
  }

  private recordAnomaly(
    type: LoyaltyAnomalyEvent['type'],
    userEmail: string,
    detail: string,
    referenceId?: string
  ) {
    if (!Array.isArray(this.store.loyaltyAnomalies)) this.store.loyaltyAnomalies = [];
    this.store.loyaltyAnomalies.unshift({
      id: `ano_${crypto.randomBytes(5).toString('hex')}`,
      type,
      userEmail: normalizeEmail(userEmail),
      detail: detail.slice(0, 300),
      referenceId,
      createdAt: new Date().toISOString(),
    });
    if (this.store.loyaltyAnomalies.length > 500) {
      this.store.loyaltyAnomalies = this.store.loyaltyAnomalies.slice(0, 500);
    }
  }

  public computeBalance(email: string): { balance: number; earned: number; used: number } {
    const key = normalizeEmail(email);
    let earned = 0;
    let used = 0;
    for (const tx of this.store.loyaltyTransactions) {
      if (tx.userKey !== key || tx.status !== 'confirmed') continue;
      if (tx.points > 0) earned += tx.points;
      else used += Math.abs(tx.points);
    }
    return { balance: Math.max(0, earned - used), earned, used };
  }

  private syncMaterializedBalance(email: string): { balance: number; earned: number; used: number } {
    const key = normalizeEmail(email);
    const computed = this.computeBalance(key);
    if (!this.store.loyaltyMaterializedBalances || typeof this.store.loyaltyMaterializedBalances !== 'object') {
      this.store.loyaltyMaterializedBalances = {};
    }
    this.store.loyaltyMaterializedBalances[key] = {
      ...computed,
      updatedAt: new Date().toISOString(),
    };
    return computed;
  }

  public reconcileBalance(email: string, actorEmail = 'system') {
    const key = normalizeEmail(email);
    const ledger = this.computeBalance(key);
    const prev = this.store.loyaltyMaterializedBalances?.[key];
    const previousBalance = prev ? prev.balance : ledger.balance;
    const drift = ledger.balance - previousBalance;
    this.syncMaterializedBalance(key);
    if (drift !== 0) {
      this.recordAnomaly(
        'balance_drift',
        key,
        `Écart de solde réconcilié automatiquement (${previousBalance} → ${ledger.balance} GP, delta ${drift}).`
      );
      this.recordAudit(actorEmail, 'reconcile_points_balance', 'loyalty_balance', key, {
        previousBalance,
        reconciledBalance: ledger.balance,
        drift,
      });
    }
    this.persist();
    return {
      email: key,
      previousBalance,
      reconciledBalance: ledger.balance,
      earned: ledger.earned,
      used: ledger.used,
      drift,
    };
  }

  public reconcileAllBalances(actorEmail = 'system') {
    const keys = new Set<string>();
    for (const m of this.store.memberProfiles) {
      if (m.userKey) keys.add(m.userKey);
    }
    for (const tx of this.store.loyaltyTransactions) {
      if (tx.userKey) keys.add(tx.userKey);
    }
    const results: Array<{ email: string; previousBalance: number; reconciledBalance: number; drift: number }> = [];
    let driftsFixed = 0;
    for (const k of keys) {
      const r = this.reconcileBalance(k, actorEmail);
      if (r.drift !== 0) driftsFixed += 1;
      results.push({
        email: r.email,
        previousBalance: r.previousBalance,
        reconciledBalance: r.reconciledBalance,
        drift: r.drift,
      });
    }
    return { checkedAccounts: results.length, driftsFixed, results };
  }

  private getActiveCampaignForRule(ruleKey: LoyaltyRule['key']): LoyaltyCampaign | null {
    const nowMs = Date.now();
    return (
      this.store.loyaltyCampaigns.find((c) => {
        if (!c.isActive || c.ruleKey !== ruleKey) return false;
        if (c.startsAt && new Date(c.startsAt).getTime() > nowMs) return false;
        if (c.endsAt && new Date(c.endsAt).getTime() < nowMs) return false;
        if (c.maxClaims !== null && c.claimsCount >= c.maxClaims) return false;
        return true;
      }) || null
    );
  }

  private isRuleWithinLimits(email: string, rule: LoyaltyRule): { ok: boolean; reason?: string } {
    const nowMs = Date.now();
    if (!rule.isActive) return { ok: false, reason: 'Règle inactive.' };
    if (rule.startsAt && new Date(rule.startsAt).getTime() > nowMs) {
      return { ok: false, reason: 'Règle non encore active.' };
    }
    if (rule.endsAt && new Date(rule.endsAt).getTime() < nowMs) {
      return { ok: false, reason: 'Règle expirée.' };
    }

    const key = normalizeEmail(email);
    const matchingTxs = this.store.loyaltyTransactions.filter(
      (t) =>
        t.userKey === key &&
        t.status === 'confirmed' &&
        t.points > 0 &&
        (t.actionType === rule.key || t.source === rule.key)
    );

    if (typeof rule.maxPerUser === 'number' && rule.maxPerUser > 0 && matchingTxs.length >= rule.maxPerUser) {
      return { ok: false, reason: `Limite globale atteinte (${rule.maxPerUser}x max).` };
    }

    if (typeof rule.dailyLimit === 'number' && rule.dailyLimit > 0) {
      const todayPrefix = new Date().toISOString().slice(0, 10);
      const todayCount = matchingTxs.filter((t) => t.createdAt.slice(0, 10) === todayPrefix).length;
      if (todayCount >= rule.dailyLimit) {
        return { ok: false, reason: `Limite journalière atteinte (${rule.dailyLimit}/jour).` };
      }
    }

    return { ok: true };
  }

  public postLedgerEntry(params: {
    email: string;
    userId?: string;
    points: number; // positive for credit, negative for debit/reversal, signed for adjustment
    transactionType: 'credit' | 'debit' | 'reversal' | 'adjustment' | 'earn' | 'redeem' | 'bonus';
    actionType: string;
    reason: string;
    description?: string;
    source: string;
    triggerRef: string;
    idempotencyKey: string;
    campaignId?: string;
    reversesTransactionId?: string | null;
    createdBy?: string;
    metadata?: Record<string, unknown>;
    notify?: boolean;
  }): { created: boolean; duplicate: boolean; transaction: LoyaltyTransaction; balance: number } {
    const email = normalizeEmail(params.email);
    const signedPoints = Math.round(Number(params.points));
    if (!email || !Number.isFinite(signedPoints) || signedPoints === 0) {
      throw new Error('Paramètres de mouvement Gift Points invalides.');
    }
    const cleanIdem = String(params.idempotencyKey || '').trim();
    if (!cleanIdem) {
      throw new Error('Clé d’idempotence obligatoire pour toute opération du Points Ledger.');
    }

    const existing = this.store.loyaltyTransactions.find((t) => t.idempotencyKey === cleanIdem);
    if (existing) {
      this.recordAnomaly(
        'duplicate_attempt',
        email,
        `Tentative de crédit/débit dupliqué bloquée par idempotence (${params.actionType}).`,
        cleanIdem
      );
      this.persist();
      return {
        created: false,
        duplicate: true,
        transaction: existing,
        balance: this.computeBalance(email).balance,
      };
    }

    this.ensureMemberProfile({ email, userId: params.userId });

    // Strict non-negative balance enforcement for debits
    if (
      (params.transactionType === 'debit' || params.transactionType === 'redeem') &&
      signedPoints < 0
    ) {
      const current = this.computeBalance(email);
      if (current.balance < Math.abs(signedPoints)) {
        throw new Error(
          `Solde insuffisant (${current.balance} GP disponibles pour ${Math.abs(signedPoints)} GP requis).`
        );
      }
    }

    const now = new Date().toISOString();
    const tx: LoyaltyTransaction = {
      id: `ptx_${crypto.randomBytes(6).toString('hex')}`,
      userKey: email,
      userId: params.userId,
      userEmail: email,
      points: signedPoints,
      transactionType: params.transactionType,
      actionType: params.actionType,
      status: 'confirmed',
      reason: params.reason,
      description: params.description || params.reason,
      source: params.source,
      triggerRef: params.triggerRef,
      idempotencyKey: cleanIdem,
      campaignId: params.campaignId,
      reversesTransactionId: params.reversesTransactionId || null,
      createdBy: params.createdBy || 'system',
      validatedAt: now,
      metadata: params.metadata,
      createdAt: now,
    };

    this.store.loyaltyTransactions.unshift(tx);
    const updatedBalance = this.syncMaterializedBalance(email);

    // High-velocity anomaly watch (> 8 credits in 10 minutes)
    if (signedPoints > 0) {
      const tenMinAgo = Date.now() - 10 * 60 * 1000;
      const recentCredits = this.store.loyaltyTransactions.filter(
        (t) => t.userKey === email && t.points > 0 && new Date(t.createdAt).getTime() >= tenMinAgo
      ).length;
      if (recentCredits > 8) {
        this.recordAnomaly(
          'high_velocity',
          email,
          `Activité inhabituelle détectée : ${recentCredits} crédits en moins de 10 minutes.`,
          tx.id
        );
      }
    }

    if (params.notify !== false && signedPoints > 0) {
      this.pushNotification({
        email,
        type: 'points',
        title: `+${tx.points} Gift Points crédités`,
        body: tx.reason,
        linkPage: 'rewards',
        dedupKey: `ledger_credit:${tx.id}`,
        metadata: { transactionId: tx.id, points: tx.points, actionType: tx.actionType },
      });
    }

    this.persist();
    return { created: true, duplicate: false, transaction: tx, balance: updatedBalance.balance };
  }

  public awardPoints(params: {
    email: string;
    userId?: string;
    points: number;
    reason: string;
    source: string;
    triggerRef: string;
    idempotencyKey: string;
    transactionType?: LoyaltyTransaction['transactionType'];
    actionType?: string;
    createdBy?: string;
    campaignId?: string;
    metadata?: Record<string, unknown>;
    notify?: boolean;
  }): { created: boolean; duplicate?: boolean; transaction: LoyaltyTransaction; balance: number } {
    if (!Number.isFinite(params.points) || params.points <= 0) {
      throw new Error('Paramètres de crédit Gift Points invalides.');
    }
    return this.postLedgerEntry({
      email: params.email,
      userId: params.userId,
      points: Math.round(params.points),
      transactionType: params.transactionType || 'credit',
      actionType: params.actionType || params.source,
      reason: params.reason,
      description: params.reason,
      source: params.source,
      triggerRef: params.triggerRef,
      idempotencyKey: params.idempotencyKey,
      campaignId: params.campaignId,
      createdBy: params.createdBy || 'system',
      metadata: params.metadata,
      notify: params.notify,
    });
  }

  public reverseTransaction(params: {
    originalTransactionId: string;
    reason: string;
    actorEmail?: string;
    idempotencyKey?: string;
  }): { created: boolean; transaction: LoyaltyTransaction; balance: number } {
    const orig = this.store.loyaltyTransactions.find((t) => t.id === params.originalTransactionId);
    if (!orig) {
      throw new Error('Transaction d’origine introuvable pour régularisation inverse.');
    }
    if (orig.points <= 0) {
      throw new Error('Seule une transaction créditrice peut faire l’objet d’une annulation inverse.');
    }
    const cleanReason = String(params.reason || '').trim();
    if (cleanReason.length < 4) {
      throw new Error('Un motif explicite est requis pour créer une écriture inverse.');
    }
    const idem = params.idempotencyKey || `reversal:${orig.id}`;
    const res = this.postLedgerEntry({
      email: orig.userEmail,
      userId: orig.userId,
      points: -Math.abs(orig.points),
      transactionType: 'reversal',
      actionType: `reversal:${orig.actionType || orig.source}`,
      reason: cleanReason,
      description: `Annulation inverse de ${orig.id} — ${cleanReason}`,
      source: 'refund_reversal',
      triggerRef: orig.triggerRef || orig.id,
      idempotencyKey: idem,
      reversesTransactionId: orig.id,
      createdBy: params.actorEmail || 'system',
      metadata: {
        reversedTransactionId: orig.id,
        originalIdempotencyKey: orig.idempotencyKey,
        reason: cleanReason,
      },
      notify: false,
    });
    if (res.created && params.actorEmail) {
      this.recordAudit(params.actorEmail, 'reverse_loyalty_transaction', 'loyalty_transaction', res.transaction.id, {
        originalTransactionId: orig.id,
        points: res.transaction.points,
        reason: cleanReason,
      });
    }
    return { created: res.created, transaction: res.transaction, balance: res.balance };
  }

  public redeemReward(params: {
    email: string;
    userId?: string;
    rewardId: string;
    idempotencyKey?: string;
  }): {
    redemption: LoyaltyRedemption;
    balance: number;
    duplicate?: boolean;
  } {
    const email = normalizeEmail(params.email);
    if (!email) throw new Error('Authentification requise.');
    this.ensureMemberProfile({ email, userId: params.userId });

    // Check explicit client idempotency key first to protect against concurrent double-click
    const explicitIdem = String(params.idempotencyKey || '').trim();
    if (explicitIdem) {
      const existingTx = this.store.loyaltyTransactions.find((t) => t.idempotencyKey === explicitIdem);
      if (existingTx) {
        const existingRed = this.store.loyaltyRedemptions.find((r) => r.transactionId === existingTx.id);
        if (existingRed) {
          return {
            redemption: existingRed,
            balance: this.computeBalance(email).balance,
            duplicate: true,
          };
        }
      }
    }

    const reward = this.store.loyaltyRewards.find(
      (r) =>
        r.id === params.rewardId &&
        r.isActive &&
        r.status !== 'deleted' &&
        r.status !== 'draft' &&
        r.status !== 'paused' &&
        !r.deletedAt
    );
    if (!reward) {
      throw new Error('Récompense introuvable ou indisponible.');
    }

    const nowMs = Date.now();
    if (reward.startsAt && new Date(reward.startsAt).getTime() > nowMs) {
      throw new Error('Cette récompense n’est pas encore ouverte à l’échange.');
    }
    if (reward.endsAt && new Date(reward.endsAt).getTime() < nowMs) {
      throw new Error('Cette récompense a expiré.');
    }
    if (reward.stockLimit !== null && reward.redeemedCount >= reward.stockLimit) {
      throw new Error('Cette récompense est actuellement épuisée.');
    }

    if (typeof reward.maxPerUser === 'number' && reward.maxPerUser > 0) {
      const userRedemptionsCount = this.store.loyaltyRedemptions.filter(
        (r) => r.userKey === email && r.rewardId === reward.id && r.status !== 'cancelled'
      ).length;
      if (userRedemptionsCount >= reward.maxPerUser) {
        throw new Error(
          `Limite atteinte : vous pouvez obtenir cette récompense au maximum ${reward.maxPerUser} fois.`
        );
      }
    }

    const summary = this.computeBalance(email);
    if (summary.balance < reward.pointsCost) {
      throw new Error(
        `Solde insuffisant (${summary.balance} GP disponibles pour ${reward.pointsCost} GP requis).`
      );
    }

    const voucherCode = `LMR-GIFT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const idempotencyKey = explicitIdem || `redeem:${email}:${reward.id}:${voucherCode}`;

    const ledgerRes = this.postLedgerEntry({
      email,
      userId: params.userId,
      points: -reward.pointsCost,
      transactionType: 'debit',
      actionType: 'reward_redemption',
      reason: `Récompense débloquée : ${reward.title}`,
      description: `Échange catalogue Rewards · ${reward.title} (${voucherCode})`,
      source: 'reward_redemption',
      triggerRef: voucherCode,
      idempotencyKey,
      createdBy: email,
      metadata: { rewardId: reward.id, rewardCode: reward.code, voucherCode },
      notify: false,
    });

    const redemption: LoyaltyRedemption = {
      id: `red_${crypto.randomBytes(6).toString('hex')}`,
      userKey: email,
      userEmail: email,
      rewardId: reward.id,
      rewardTitle: reward.title,
      pointsSpent: reward.pointsCost,
      voucherCode,
      status: 'active',
      transactionId: ledgerRes.transaction.id,
      createdAt: new Date().toISOString(),
    };

    reward.redeemedCount += 1;
    this.store.loyaltyRedemptions.unshift(redemption);

    this.pushNotification({
      email,
      type: 'reward',
      title: `Récompense débloquée · ${reward.benefitLabel || reward.title}`,
      body: `Code privilège : ${voucherCode} (${reward.pointsCost} GP utilisés).`,
      linkPage: 'rewards',
      dedupKey: `reward_redeem:${redemption.id}`,
      metadata: { voucherCode, rewardId: reward.id },
    });

    this.persist();
    return {
      redemption,
      balance: ledgerRes.balance,
    };
  }

  // ============================================================================
  // AUTOMATED REFERRAL ENGINE (ANTI-ABUSE, CANONICAL DEDUP & VALIDATION HOOKS)
  // ============================================================================
  public applyReferralCode(params: {
    refereeEmail: string;
    refereeName?: string;
    refereeUserId?: string;
    referralCode: string;
  }): { applied: boolean; referral?: LoyaltyReferral; message: string } {
    const refereeEmail = normalizeEmail(params.refereeEmail);
    const refereeCanonical = canonicalizeEmail(refereeEmail);
    const cleanCode = String(params.referralCode || '').trim().toUpperCase();
    if (!refereeEmail) {
      throw new Error('Compte utilisateur requis.');
    }
    if (cleanCode.length < 5) {
      throw new Error('Code de parrainage invalide.');
    }

    const refereeProfile = this.ensureMemberProfile({
      email: refereeEmail,
      userId: params.refereeUserId,
      name: params.refereeName,
    });

    // Block duplicate signup / multiple referrals for same referee (exact OR canonical alias)
    const existingForReferee = this.store.loyaltyReferrals.find(
      (r) => r.refereeKey === refereeEmail || canonicalizeEmail(r.refereeEmail) === refereeCanonical
    );
    if (existingForReferee) {
      return {
        applied: false,
        referral: existingForReferee,
        message: 'Un parrainage est déjà rattaché à ce compte.',
      };
    }

    const referrerProfile = this.store.memberProfiles.find((p) => p.referralCode === cleanCode);
    if (!referrerProfile) {
      throw new Error('Code de parrainage introuvable.');
    }

    // Strict self-referral prevention (same email, canonical alias, same userId, or same referral code)
    if (
      referrerProfile.userKey === refereeEmail ||
      canonicalizeEmail(referrerProfile.email) === refereeCanonical ||
      (params.refereeUserId && referrerProfile.userId && referrerProfile.userId === params.refereeUserId) ||
      referrerProfile.referralCode === refereeProfile.referralCode
    ) {
      this.recordAnomaly(
        'self_referral_attempt',
        refereeEmail,
        `Tentative d’auto-parrainage bloquée avec le code ${cleanCode} (parrain: ${referrerProfile.email}).`,
        cleanCode
      );
      this.persist();
      throw new Error('L’auto-parrainage est strictement interdit.');
    }

    const referrerRule = this.store.loyaltyRules.find((r) => r.key === 'referral_referrer');
    const refereeRule = this.store.loyaltyRules.find((r) => r.key === 'referral_referee');
    const maxRefs = referrerRule?.maxPerUser ?? 50;
    const currentReferrerTotal = this.store.loyaltyReferrals.filter(
      (r) => r.referrerKey === referrerProfile.userKey && r.status !== 'rejected'
    ).length;

    if (maxRefs !== null && currentReferrerTotal >= maxRefs) {
      throw new Error('Ce code a atteint la limite maximale de parrainages autorisée.');
    }

    const campaign = this.getActiveCampaignForRule('referral_referrer');
    const basePoints = referrerRule?.isActive ? referrerRule.points : 150;
    const expectedReward = Math.round(basePoints * (campaign?.multiplier || 1) + (campaign?.bonusPoints || 0));
    const refereeBonus = refereeRule?.isActive ? refereeRule.points : 50;

    const referral: LoyaltyReferral = {
      id: `ref_${crypto.randomBytes(6).toString('hex')}`,
      referrerKey: referrerProfile.userKey,
      referrerEmail: referrerProfile.email,
      referrerName: referrerProfile.name,
      refereeKey: refereeEmail,
      refereeEmail,
      refereeName: refereeProfile.name,
      referralCode: cleanCode,
      status: 'pending',
      rewardPoints: expectedReward,
      refereeBonusPoints: refereeBonus,
      createdAt: new Date().toISOString(),
    };

    this.store.loyaltyReferrals.unshift(referral);

    this.pushNotification({
      email: referrerProfile.email,
      type: 'referral',
      title: 'Nouvel invité inscrit via votre lien',
      body: `${refereeProfile.name} vient de rejoindre LUMAREEL. Vos ${expectedReward} Gift Points seront crédités automatiquement dès son premier achat confirmé.`,
      linkPage: 'rewards',
      linkParams: { section: 'referral' },
      dedupKey: `ref_signup:${referral.id}`,
      metadata: { referralId: referral.id },
    });

    this.persist();
    return {
      applied: true,
      referral,
      message: 'Code de parrainage enregistré. Les points seront validés automatiquement après confirmation serveur de votre premier achat.',
    };
  }

  public validatePendingReferralForUser(params: {
    refereeEmail: string;
    qualifyingEventRef: string;
    triggerType: 'ticket_order' | 'black_card';
  }): LoyaltyReferral | null {
    const key = normalizeEmail(params.refereeEmail);
    const pending = this.store.loyaltyReferrals.find((r) => r.refereeKey === key && r.status === 'pending');
    if (!pending) return null;

    // Anti-abuse check: block if same order/card ref already validated another referral or self-referral slipped in
    if (
      canonicalizeEmail(pending.referrerEmail) === canonicalizeEmail(pending.refereeEmail) ||
      this.store.loyaltyReferrals.some(
        (r) => r.qualifyingEventRef === params.qualifyingEventRef && r.status === 'validated'
      )
    ) {
      return null;
    }

    // One single reward per referee (never validate twice)
    if (this.store.loyaltyReferrals.some((r) => r.refereeKey === key && r.status === 'validated')) {
      return null;
    }

    const referrerRule = this.store.loyaltyRules.find((r) => r.key === 'referral_referrer');
    if (referrerRule && !referrerRule.isActive) return null;

    const maxRefs = referrerRule?.maxPerUser ?? 50;
    const validatedCount = this.store.loyaltyReferrals.filter(
      (r) => r.referrerKey === pending.referrerKey && r.status === 'validated'
    ).length;

    if (maxRefs !== null && validatedCount >= maxRefs) {
      pending.status = 'rejected';
      pending.rejectionReason = 'Plafond de parrainages atteint pour le parrain.';
      this.persist();
      return null;
    }

    const campaign = this.getActiveCampaignForRule('referral_referrer');
    const basePoints = referrerRule?.points ?? 150;
    const finalPoints = Math.round(basePoints * (campaign?.multiplier || 1) + (campaign?.bonusPoints || 0));

    pending.status = 'validated';
    pending.qualifyingEventRef = params.qualifyingEventRef;
    pending.rewardPoints = finalPoints;
    pending.validatedAt = new Date().toISOString();

    if (campaign) {
      campaign.claimsCount += 1;
    }

    this.awardPoints({
      email: pending.referrerEmail,
      points: finalPoints,
      reason:
        params.triggerType === 'black_card'
          ? `Parrainage validé · ${pending.refereeName} a activé sa LUMAREEL Black Card`
          : `Parrainage validé · Premier achat confirmé de ${pending.refereeName}`,
      source: 'referral',
      actionType: 'referral_referrer',
      triggerRef: pending.id,
      idempotencyKey: `referral_referrer:${pending.id}`,
      campaignId: campaign?.id,
      notify: true,
    });

    const refereeRule = this.store.loyaltyRules.find((r) => r.key === 'referral_referee');
    const welcomePts = refereeRule?.isActive ? refereeRule.points : pending.refereeBonusPoints;
    if (welcomePts > 0) {
      this.awardPoints({
        email: pending.refereeEmail,
        points: welcomePts,
        reason: 'Bonus de bienvenue parrainage validé',
        source: 'referral_welcome',
        actionType: 'referral_referee',
        triggerRef: pending.id,
        idempotencyKey: `referral_referee:${pending.id}`,
        transactionType: 'credit',
        notify: true,
      });
    }

    this.persist();
    return pending;
  }

  // ============================================================================
  // OFFICIAL PHASE 3 AUTOMATED ACTION TRIGGERS (SERVER-SIDE & IDEMPOTENT ONLY)
  // ============================================================================
  public onAccountVerified(params: { email: string; userId?: string; name?: string }) {
    const email = normalizeEmail(params.email);
    if (!email) return null;
    this.ensureMemberProfile({ email, userId: params.userId, name: params.name });
    const rule = this.store.loyaltyRules.find((r) => r.key === 'account_verified');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;
    return this.awardPoints({
      email,
      userId: params.userId,
      points: rule.points,
      reason: 'Création et vérification du compte LUMAREEL',
      source: 'account_verified',
      actionType: 'account_verified',
      triggerRef: params.userId || email,
      idempotencyKey: `account_verified:${email}`,
      notify: true,
    });
  }

  public onProfileCompleted(params: { email: string; userId?: string }) {
    const email = normalizeEmail(params.email);
    if (!email) return null;
    const profile = this.ensureMemberProfile({ email, userId: params.userId });
    const isComplete =
      Boolean(String(profile.name || profile.displayName || '').trim()) &&
      Boolean(String(profile.phone || '').trim()) &&
      Boolean(String(profile.city || '').trim());
    if (!isComplete) return null;

    const rule = this.store.loyaltyRules.find((r) => r.key === 'profile_completed');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;
    return this.awardPoints({
      email,
      userId: params.userId,
      points: rule.points,
      reason: 'Profil membre complété à 100 %',
      source: 'profile_completed',
      actionType: 'profile_completed',
      triggerRef: email,
      idempotencyKey: `profile_completed:${email}`,
      notify: true,
    });
  }

  public onOrderCompleted(params: {
    customerEmail: string;
    customerName?: string;
    orderId: string;
    categoryName?: string;
    quantity?: number;
    eventTitle?: string;
  }) {
    const email = normalizeEmail(params.customerEmail);
    if (!email || !params.orderId) return null;
    this.ensureMemberProfile({ email, name: params.customerName });

    // Determine whether this is the member's FIRST confirmed ticket purchase or an additional purchase
    const hasPriorTicketCredit = this.store.loyaltyTransactions.some(
      (t) =>
        t.userKey === email &&
        t.status === 'confirmed' &&
        t.points > 0 &&
        (t.actionType === 'first_ticket_purchase' ||
          t.actionType === 'additional_ticket_purchase' ||
          t.source === 'ticket_purchase') &&
        t.triggerRef !== params.orderId
    );

    const ruleKey: LoyaltyRule['key'] = hasPriorTicketCredit
      ? 'additional_ticket_purchase'
      : 'first_ticket_purchase';
    const rule = this.store.loyaltyRules.find((r) => r.key === ruleKey);

    let awardResult = null;
    if (rule && rule.points > 0) {
      const check = this.isRuleWithinLimits(email, rule);
      const idempotencyKey = `ticket_purchase:${params.orderId}`;
      const alreadyExists = this.store.loyaltyTransactions.some((t) => t.idempotencyKey === idempotencyKey);
      if (check.ok || alreadyExists) {
        const campaign = this.getActiveCampaignForRule(ruleKey);
        const pts = Math.round(rule.points * (campaign?.multiplier || 1) + (campaign?.bonusPoints || 0));
        awardResult = this.awardPoints({
          email,
          points: pts,
          reason: hasPriorTicketCredit
            ? `Achat supplémentaire confirmé · ${params.eventTitle || 'Concert LUMAREEL'}`
            : `Premier achat de billet confirmé · ${params.eventTitle || 'Concert LUMAREEL'}`,
          source: 'ticket_purchase',
          actionType: ruleKey,
          triggerRef: params.orderId,
          idempotencyKey,
          campaignId: campaign?.id,
          notify: true,
        });
      }
    }

    this.validatePendingReferralForUser({
      refereeEmail: email,
      qualifyingEventRef: `order:${params.orderId}`,
      triggerType: 'ticket_order',
    });

    return awardResult;
  }

  public onOrderRefunded(params: {
    orderId: string;
    customerEmail?: string;
    reason?: string;
    actorEmail?: string;
  }) {
    const policy = this.getLoyaltyPolicy();
    if (!policy.autoReverseOnRefund) return null;

    const cleanOrderId = String(params.orderId || '').trim();
    if (!cleanOrderId) return null;

    const orig = this.store.loyaltyTransactions.find(
      (t) =>
        (t.idempotencyKey === `ticket_purchase:${cleanOrderId}` ||
          t.idempotencyKey === `ticket_order:${cleanOrderId}` ||
          (t.source === 'ticket_purchase' && t.triggerRef === cleanOrderId)) &&
        t.points > 0
    );
    if (!orig) return null;

    return this.reverseTransaction({
      originalTransactionId: orig.id,
      reason: params.reason || `Remboursement / annulation de la commande ${cleanOrderId}`,
      actorEmail: params.actorEmail || 'system',
      idempotencyKey: `refund_reversal:order:${cleanOrderId}`,
    });
  }

  public onTicketCheckedIn(params: {
    ticketId: string;
    email: string;
    eventTitle?: string;
    actorEmail?: string;
  }) {
    const email = normalizeEmail(params.email);
    const ticketId = String(params.ticketId || '').trim();
    if (!email || !ticketId) return null;
    this.ensureMemberProfile({ email });

    const rule = this.store.loyaltyRules.find((r) => r.key === 'event_attendance');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;

    return this.awardPoints({
      email,
      points: rule.points,
      reason: `Présence confirmée · ${params.eventTitle || 'Événement LUMAREEL'}`,
      source: 'event_attendance',
      actionType: 'event_attendance',
      triggerRef: ticketId,
      idempotencyKey: `event_attendance:${ticketId}`,
      createdBy: params.actorEmail || 'gate_agent',
      notify: true,
    });
  }

  public onPollParticipated(params: { pollId: string; email: string; userId?: string; title?: string }) {
    const email = normalizeEmail(params.email);
    const pollId = String(params.pollId || '').trim();
    if (!email || !pollId) return null;
    const rule = this.store.loyaltyRules.find((r) => r.key === 'official_poll');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;
    return this.awardPoints({
      email,
      userId: params.userId,
      points: rule.points,
      reason: `Participation au sondage officiel${params.title ? ` · ${params.title}` : ''}`,
      source: 'official_poll',
      actionType: 'official_poll',
      triggerRef: pollId,
      idempotencyKey: `official_poll:${pollId}:${email}`,
      notify: true,
    });
  }

  public onSuggestionApproved(params: {
    suggestionId: string;
    email: string;
    artistName?: string;
    actorEmail?: string;
  }) {
    const email = normalizeEmail(params.email);
    const suggestionId = String(params.suggestionId || '').trim();
    if (!email || !suggestionId) return null;
    const rule = this.store.loyaltyRules.find((r) => r.key === 'artist_suggestion_approved');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;
    return this.awardPoints({
      email,
      points: rule.points,
      reason: `Suggestion d’artiste retenue${params.artistName ? ` · ${params.artistName}` : ''}`,
      source: 'artist_suggestion_approved',
      actionType: 'artist_suggestion_approved',
      triggerRef: suggestionId,
      idempotencyKey: `suggestion_approved:${suggestionId}`,
      createdBy: params.actorEmail || 'admin',
      notify: true,
    });
  }

  public onCommunityParticipationValidated(params: {
    referenceId: string;
    email: string;
    label?: string;
    actorEmail?: string;
  }) {
    const email = normalizeEmail(params.email);
    const refId = String(params.referenceId || '').trim();
    if (!email || !refId) return null;
    const rule = this.store.loyaltyRules.find((r) => r.key === 'community_participation');
    if (!rule || rule.points <= 0 || !this.isRuleWithinLimits(email, rule).ok) return null;
    return this.awardPoints({
      email,
      points: rule.points,
      reason: params.label || 'Participation communautaire validée LUMAREEL',
      source: 'community_participation',
      actionType: 'community_participation',
      triggerRef: refId,
      idempotencyKey: `community_participation:${refId}:${email}`,
      createdBy: params.actorEmail || 'admin',
      notify: true,
    });
  }

  public onBlackCardActivated(params: {
    email: string;
    name?: string;
    userId?: string;
    cardNumber: string;
  }) {
    const email = normalizeEmail(params.email);
    if (!email) return;
    this.ensureMemberProfile({ email, name: params.name, userId: params.userId });

    const rule =
      this.store.loyaltyRules.find((r) => r.key === 'black_card_purchase' && r.isActive) ||
      this.store.loyaltyRules.find((r) => r.key === 'black_card_activation' && r.isActive);
    if (rule && rule.points > 0 && this.isRuleWithinLimits(email, rule).ok) {
      const campaign = this.getActiveCampaignForRule(rule.key);
      const pts = Math.round(rule.points * (campaign?.multiplier || 1) + (campaign?.bonusPoints || 0));
      this.awardPoints({
        email,
        userId: params.userId,
        points: pts,
        reason: `Achat et activation LUMAREEL Black Card (${params.cardNumber})`,
        source: 'black_card_purchase',
        actionType: 'black_card_purchase',
        triggerRef: params.cardNumber,
        idempotencyKey: `black_card_purchase:${params.cardNumber}`,
        campaignId: campaign?.id,
        notify: true,
      });
    }

    this.pushNotification({
      email,
      type: 'card',
      title: 'Votre LUMAREEL Black Card est active',
      body: `Référence ${params.cardNumber}. Vos 7 privilèges sont disponibles immédiatement.`,
      linkPage: 'member_card',
      dedupKey: `card_active:${params.cardNumber}`,
    });

    this.validatePendingReferralForUser({
      refereeEmail: email,
      qualifyingEventRef: `card:${params.cardNumber}`,
      triggerType: 'black_card',
    });
  }

  public getMemberLoyaltyDashboard(params: { email: string; userId?: string; name?: string }) {
    const profile = this.ensureMemberProfile(params);
    const key = profile.userKey;
    const summary = this.computeBalance(key);
    const referrals = this.store.loyaltyReferrals.filter((r) => r.referrerKey === key);
    const referredBy = this.store.loyaltyReferrals.find((r) => r.refereeKey === key) || null;
    const nowMs = Date.now();
    const rules = this.store.loyaltyRules.filter((r) => r.isActive);
    const referralRule = rules.find((r) => r.key === 'referral_referrer');
    const referralRulePoints = referralRule ? referralRule.points : 0;

    const userValidations = (this.store.loyaltyChallengeValidations || []).filter(
      (v) => v.userKey === key
    );
    const validationByChallenge = new Map(userValidations.map((v) => [v.challengeId, v]));

    const challenges = (this.store.loyaltyChallenges || [])
      .filter((c) => c.status === 'active' || c.status === 'ended')
      .map((c) => {
        const isExpired = Boolean(c.endsAt && new Date(c.endsAt).getTime() < nowMs);
        const effectiveStatus: LoyaltyChallenge['status'] =
          c.status === 'active' && isExpired ? 'ended' : c.status;
        const validation = validationByChallenge.get(c.id) || null;
        // Ne jamais exposer quizAnswerKey au client public
        const { quizAnswerKey: _hiddenKey, ...safeChallenge } = c;
        return {
          ...safeChallenge,
          status: effectiveStatus,
          userValidationStatus: validation?.status || null,
          userScore: typeof validation?.score === 'number' ? validation.score : null,
          validatedAt: validation?.validatedAt || null,
        };
      });

    const userUnlocks = (this.store.surpriseUnlocks || []).filter((u) => u.userKey === key);
    const unlockBySurprise = new Map(userUnlocks.map((u) => [u.surpriseId, u]));

    const surprises = (this.store.clubSurprises || [])
      .filter((s) => s.status === 'published')
      .filter((s) => !s.endsAt || new Date(s.endsAt).getTime() >= nowMs)
      .map((s) => {
        const { secretCode: _hiddenCode, ...safeBase } = s;
        const unlock = unlockBySurprise.get(s.id) || null;
        const claimedCount = (this.store.surpriseUnlocks || []).filter((u) => u.surpriseId === s.id).length;
        if (s.requiresSecretCode) {
          return {
            ...safeBase,
            claimedCount,
            requiresSecretCode: true,
            unlocked: Boolean(unlock),
            unlockedAt: unlock?.unlockedAt || null,
            // Cacher le cadeau et le visuel final tant que le code secret 4 chiffres n'est pas validé
            rewardTitle: unlock ? s.rewardTitle || s.title : '',
            rewardSubtitle: unlock ? s.rewardSubtitle || '' : '',
            coverUrl: unlock ? s.coverUrl : '',
            teaserCoverUrl: s.teaserCoverUrl || '',
            revealStyle: s.revealStyle || 'spotlight_veil',
          };
        }
        return {
          ...safeBase,
          claimedCount,
          requiresSecretCode: false,
          unlocked: true,
          unlockedAt: null,
          revealStyle: s.revealStyle || 'spotlight_veil',
        };
      });

    const userClaims = (this.store.flashSaleClaims || []).filter((cl) => cl.userKey === key);
    const claimByFlash = new Map<string, FlashSaleClaimRecord>();
    const claimCountByFlash = new Map<string, number>();
    for (const cl of userClaims) {
      if (!claimByFlash.has(cl.flashSaleId)) claimByFlash.set(cl.flashSaleId, cl);
      claimCountByFlash.set(cl.flashSaleId, (claimCountByFlash.get(cl.flashSaleId) || 0) + Math.max(1, Number(cl.quantity || 1)));
    }

    const flashSales = (this.store.clubFlashSales || [])
      .filter((f) => f.status === 'published')
      .filter((f) => !f.endsAt || new Date(f.endsAt).getTime() >= nowMs)
      .map((f) => {
        const upcoming = Boolean(f.startsAt && new Date(f.startsAt).getTime() > nowMs);
        const stockLimit =
          typeof f.stockLimit === 'number' && Number.isFinite(f.stockLimit) && f.stockLimit > 0
            ? f.stockLimit
            : null;
        const claimedCount = Math.max(0, Number(f.claimedCount || 0));
        const remainingStock = stockLimit !== null ? Math.max(0, stockLimit - claimedCount) : null;
        const userClaim = claimByFlash.get(f.id) || null;
        const userClaimedCount = claimCountByFlash.get(f.id) || 0;
        const originalPrice =
          typeof f.originalPrice === 'number' && Number.isFinite(f.originalPrice) && f.originalPrice > 0
            ? f.originalPrice
            : null;
        const promotionalPrice = this.computePromotionalUnitPrice({
          originalPrice: originalPrice ?? f.priceAmount ?? null,
          discountType: f.discountType,
          discountValue: f.discountValue,
          explicitPromotionalPrice: f.promotionalPrice ?? f.priceAmount ?? null,
        });
        return {
          ...f,
          originalPrice,
          promotionalPrice,
          priceAmount: promotionalPrice ?? f.priceAmount ?? null,
          maxPerUser:
            typeof f.maxPerUser === 'number' && Number.isFinite(f.maxPerUser) && f.maxPerUser > 0
              ? f.maxPerUser
              : null,
          stockLimit,
          claimedCount,
          remainingStock,
          userClaimed: Boolean(userClaim),
          userClaimedCount,
          userClaimCode: userClaim?.claimCode || null,
          isUpcoming: upcoming,
        };
      });

    const transactions = (this.store.loyaltyTransactions || [])
      .filter((tx) => tx.userKey === key)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 50)
      .map((tx) => ({
        id: tx.id,
        points: tx.points,
        reason: tx.reason,
        description: tx.description || tx.reason,
        source: tx.source,
        actionType: tx.actionType || tx.source,
        transactionType: tx.transactionType,
        status: tx.status,
        referenceId: tx.triggerRef,
        createdAt: tx.createdAt,
        validatedAt: tx.validatedAt || tx.createdAt,
      }));

    const userRedemptions = (this.store.loyaltyRedemptions || [])
      .filter((r) => r.userKey === key)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const rewards = (this.store.loyaltyRewards || [])
      .filter(
        (r) =>
          r.isActive &&
          r.status !== 'deleted' &&
          r.status !== 'draft' &&
          r.status !== 'paused' &&
          !r.deletedAt
      )
      .filter((r) => !r.endsAt || new Date(r.endsAt).getTime() >= nowMs)
      .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
      .map((r) => {
        const remainingStock =
          typeof r.stockLimit === 'number' && r.stockLimit > 0
            ? Math.max(0, r.stockLimit - Number(r.redeemedCount || 0))
            : null;
        const userRedemptionsCount = userRedemptions.filter(
          (red) => red.rewardId === r.id && red.status !== 'cancelled'
        ).length;
        return {
          ...r,
          remainingStock,
          userRedemptionsCount,
          canRedeem:
            summary.balance >= r.pointsCost &&
            (remainingStock === null || remainingStock > 0) &&
            (!r.maxPerUser || userRedemptionsCount < r.maxPerUser),
        };
      });

    const validatedReferralsCount = referrals.filter((r) => r.status === 'validated').length;
    const referralStats = {
      totalInvited: referrals.length,
      validated: validatedReferralsCount,
      pending: referrals.filter((r) => r.status === 'pending' || r.status === 'verifying').length,
      conversionRate: referrals.length > 0 ? Math.round((validatedReferralsCount / referrals.length) * 100) : 0,
      pointsEarned: referrals
        .filter((r) => r.status === 'validated')
        .reduce((sum, r) => sum + Number(r.rewardPoints || 0), 0),
      refereeBonusPoints: rules.find((r) => r.key === 'referral_referee')?.points ?? 50,
    };

    return {
      profile,
      balance: summary.balance,
      earned: summary.earned,
      spent: summary.used,
      transactions,
      rewards,
      redemptions: userRedemptions,
      flashClaims: userClaims,
      referralRulePoints,
      referralStats,
      referrals,
      referredBy,
      challenges,
      surprises,
      flashSales,
      rules,
      policy: this.getLoyaltyPolicy(),
    };
  }

  public computePromotionalUnitPrice(params: {
    originalPrice: number | null;
    discountType?: 'percentage' | 'fixed';
    discountValue?: number | null;
    explicitPromotionalPrice?: number | null;
  }): number | null {
    const base =
      typeof params.originalPrice === 'number' && Number.isFinite(params.originalPrice) && params.originalPrice >= 0
        ? params.originalPrice
        : null;
    const val =
      typeof params.discountValue === 'number' && Number.isFinite(params.discountValue) && params.discountValue > 0
        ? params.discountValue
        : null;

    if (base !== null && val !== null && params.discountType) {
      if (params.discountType === 'percentage') {
        const clampedPct = Math.min(100, Math.max(0, val));
        return Math.max(0, Math.round(base * (1 - clampedPct / 100)));
      }
      if (params.discountType === 'fixed') {
        return Math.max(0, Math.round(base - val));
      }
    }

    if (
      typeof params.explicitPromotionalPrice === 'number' &&
      Number.isFinite(params.explicitPromotionalPrice) &&
      params.explicitPromotionalPrice >= 0
    ) {
      return Math.round(params.explicitPromotionalPrice);
    }

    return base;
  }

  public resolveFlashSaleForOrder(params: {
    flashSaleId: string;
    eventId: string;
    items: Array<{ categoryId: string; quantity: number }>;
    categories: Array<{ id: string; name: string; price: number }>;
    userEmail: string;
    userId?: string;
  }): {
    flashSaleId: string;
    flashSaleTitle: string;
    categoryId: string;
    originalUnitPrice: number;
    promotionalUnitPrice: number;
    quantity: number;
  } {
    if (!Array.isArray(this.store.clubFlashSales)) this.store.clubFlashSales = [];
    if (!Array.isArray(this.store.flashSaleClaims)) this.store.flashSaleClaims = [];

    const offer = this.store.clubFlashSales.find((f) => f.id === params.flashSaleId);
    if (!offer || offer.status !== 'published') {
      throw new Error('Cette vente flash n’est plus disponible.');
    }
    const nowMs = Date.now();
    if (offer.startsAt && new Date(offer.startsAt).getTime() > nowMs) {
      throw new Error('Cette vente flash n’a pas encore commencé.');
    }
    if (offer.endsAt && new Date(offer.endsAt).getTime() < nowMs) {
      throw new Error('Cette vente flash est expirée.');
    }
    if (offer.eventId && offer.eventId !== params.eventId) {
      throw new Error('Cette vente flash ne correspond pas à cet événement.');
    }

    const targetCategoryId = offer.ticketCategoryId || params.items[0]?.categoryId;
    const matchingLine = params.items.find((i) => i.categoryId === targetCategoryId);
    if (!matchingLine || matchingLine.quantity <= 0) {
      throw new Error('Sélectionnez la catégorie de billet éligible à cette vente flash.');
    }
    if (params.items.length > 1) {
      throw new Error('Une vente flash s’applique uniquement à la catégorie promotionnelle sélectionnée.');
    }

    const category = params.categories.find((c) => c.id === matchingLine.categoryId);
    if (!category) {
      throw new Error('Catégorie de billet introuvable pour cette vente flash.');
    }

    const stockLimit =
      typeof offer.stockLimit === 'number' && offer.stockLimit > 0 ? offer.stockLimit : null;
    const claimedCount = Math.max(0, Number(offer.claimedCount || 0));
    if (stockLimit !== null && claimedCount + matchingLine.quantity > stockLimit) {
      const left = Math.max(0, stockLimit - claimedCount);
      throw new Error(
        left === 0
          ? 'Cette vente flash est épuisée.'
          : `Il ne reste que ${left} billet${left > 1 ? 's' : ''} en vente flash.`
      );
    }

    const profile = this.ensureMemberProfile({
      email: params.userEmail,
      userId: params.userId,
    });
    const maxPerUser =
      typeof offer.maxPerUser === 'number' && offer.maxPerUser > 0 ? offer.maxPerUser : null;
    if (maxPerUser !== null) {
      const alreadyBoughtByUser = this.store.flashSaleClaims
        .filter((cl) => cl.flashSaleId === offer.id && cl.userKey === profile.userKey)
        .reduce((sum, cl) => sum + Math.max(1, Number(cl.quantity || 1)), 0);
      if (alreadyBoughtByUser + matchingLine.quantity > maxPerUser) {
        throw new Error(
          `Limite atteinte : maximum ${maxPerUser} billet${maxPerUser > 1 ? 's' : ''} par compte pour cette vente flash.`
        );
      }
    }

    const originalUnitPrice = Math.max(0, Math.round(Number(category.price)));
    const computedPromo = this.computePromotionalUnitPrice({
      originalPrice: originalUnitPrice,
      discountType: offer.discountType,
      discountValue: offer.discountValue,
      explicitPromotionalPrice: offer.promotionalPrice ?? offer.priceAmount ?? null,
    });
    const promotionalUnitPrice = Math.min(
      originalUnitPrice,
      Math.max(0, Math.round(computedPromo ?? originalUnitPrice))
    );

    return {
      flashSaleId: offer.id,
      flashSaleTitle: offer.title,
      categoryId: category.id,
      originalUnitPrice,
      promotionalUnitPrice,
      quantity: matchingLine.quantity,
    };
  }

  public recordFlashSaleOrderCompletion(params: {
    flashSaleId: string;
    userEmail: string;
    userName?: string;
    quantity: number;
    orderReference: string;
  }) {
    if (!Array.isArray(this.store.clubFlashSales)) this.store.clubFlashSales = [];
    if (!Array.isArray(this.store.flashSaleClaims)) this.store.flashSaleClaims = [];
    const offer = this.store.clubFlashSales.find((f) => f.id === params.flashSaleId);
    if (!offer) return null;

    // Idempotence par référence de commande
    const existing = this.store.flashSaleClaims.find(
      (cl) => cl.flashSaleId === offer.id && cl.orderReference === params.orderReference
    );
    if (existing) return existing;

    const profile = this.ensureMemberProfile({
      email: params.userEmail,
      name: params.userName,
    });
    const qty = Math.max(1, Math.round(Number(params.quantity || 1)));
    offer.claimedCount = Math.max(0, Number(offer.claimedCount || 0)) + qty;

    const claim: FlashSaleClaimRecord = {
      id: `fcl_${crypto.randomBytes(6).toString('hex')}`,
      flashSaleId: offer.id,
      userKey: profile.userKey,
      userEmail: profile.email,
      userName: profile.displayName || profile.name || profile.email.split('@')[0],
      claimCode: params.orderReference,
      orderReference: params.orderReference,
      quantity: qty,
      claimedAt: new Date().toISOString(),
    };
    this.store.flashSaleClaims.unshift(claim);
    this.persist();
    return claim;
  }

  public submitMemberQuiz(params: {
    email: string;
    userId?: string;
    name?: string;
    challengeId: string;
    answers: Record<string, string>;
  }): {
    success: true;
    already_attempted: boolean;
    status: 'validated' | 'rejected';
    score: number;
    passing_score: number;
    points_awarded: number;
    balance: number;
  } {
    if (!Array.isArray(this.store.loyaltyChallenges)) this.store.loyaltyChallenges = [];
    if (!Array.isArray(this.store.loyaltyChallengeValidations)) {
      this.store.loyaltyChallengeValidations = [];
    }

    const challenge = this.store.loyaltyChallenges.find((c) => c.id === params.challengeId);
    if (!challenge || challenge.challengeType !== 'quiz') {
      throw new Error('Quiz introuvable.');
    }
    if (challenge.status !== 'active') {
      throw new Error('Ce quiz n’est plus actif.');
    }
    if (challenge.endsAt && new Date(challenge.endsAt).getTime() < Date.now()) {
      throw new Error('Ce quiz est terminé.');
    }

    const questions = Array.isArray(challenge.quizQuestions) ? challenge.quizQuestions : [];
    const answerKey = challenge.quizAnswerKey || {};
    if (questions.length === 0) {
      throw new Error('Ce quiz ne contient aucune question.');
    }

    const profile = this.ensureMemberProfile({
      email: params.email,
      userId: params.userId,
      name: params.name,
    });
    const key = profile.userKey;
    const passingScore = Math.min(100, Math.max(1, Number(challenge.passingScore || 70)));

    const existing = this.store.loyaltyChallengeValidations.find(
      (v) => v.challengeId === challenge.id && v.userKey === key
    );
    if (existing) {
      return {
        success: true,
        already_attempted: true,
        status: existing.status === 'validated' ? 'validated' : 'rejected',
        score: typeof existing.score === 'number' ? existing.score : existing.status === 'validated' ? 100 : 0,
        passing_score: passingScore,
        points_awarded: existing.pointsAwarded || 0,
        balance: this.computeBalance(key).balance,
      };
    }

    const submitted = params.answers && typeof params.answers === 'object' ? params.answers : {};
    let correct = 0;
    for (const q of questions) {
      if (submitted[q.id] && answerKey[q.id] && String(submitted[q.id]) === String(answerKey[q.id])) {
        correct += 1;
      }
    }

    const score = Math.round((correct / questions.length) * 100);
    const passed = score >= passingScore;
    const status: 'validated' | 'rejected' = passed ? 'validated' : 'rejected';
    const pointsAwarded = passed ? challenge.points : 0;
    const now = new Date().toISOString();

    if (passed && pointsAwarded > 0) {
      this.awardPoints({
        email: profile.email,
        userId: profile.userId,
        points: pointsAwarded,
        reason: `Quiz réussi : ${challenge.title}`,
        source: 'challenge',
        triggerRef: challenge.id,
        idempotencyKey: `quiz:${challenge.id}:${key}`,
        transactionType: 'earn',
        metadata: { challengeId: challenge.id, score },
        notify: true,
      });
    }

    const validation: LoyaltyChallengeValidation = {
      id: `chv_${crypto.randomBytes(6).toString('hex')}`,
      challengeId: challenge.id,
      userKey: key,
      userEmail: profile.email,
      userName: profile.displayName || profile.name || profile.email.split('@')[0],
      status,
      score,
      pointsAwarded,
      validatedAt: passed ? now : undefined,
      createdAt: now,
    };
    this.store.loyaltyChallengeValidations.unshift(validation);
    this.persist();

    return {
      success: true,
      already_attempted: false,
      status,
      score,
      passing_score: passingScore,
      points_awarded: pointsAwarded,
      balance: this.computeBalance(key).balance,
    };
  }

  public unlockMemberSurprise(params: {
    email: string;
    userId?: string;
    name?: string;
    code: string;
    surpriseId?: string;
  }) {
    if (!Array.isArray(this.store.clubSurprises)) this.store.clubSurprises = [];
    if (!Array.isArray(this.store.surpriseUnlocks)) this.store.surpriseUnlocks = [];

    const cleanCode = String(params.code || '').replace(/\D/g, '').slice(0, 4);
    if (!/^\d{4}$/.test(cleanCode)) {
      throw new Error('Veuillez saisir un code valide à 4 chiffres.');
    }

    const nowMs = Date.now();
    const allSecretSurprises = this.store.clubSurprises.filter(
      (s) => s.requiresSecretCode && (!params.surpriseId || s.id === params.surpriseId)
    );

    const matchedAny = allSecretSurprises.find(
      (s) => String(s.secretCode || '').replace(/\D/g, '') === cleanCode
    );
    if (!matchedAny) {
      throw new Error('Code invalide. Vérifiez les indices et réessayez.');
    }
    if (matchedAny.status !== 'published') {
      throw new Error('Cette surprise n’est plus disponible.');
    }
    if (matchedAny.startsAt && new Date(matchedAny.startsAt).getTime() > nowMs) {
      throw new Error('Cette surprise n’est pas encore active.');
    }
    if (matchedAny.endsAt && new Date(matchedAny.endsAt).getTime() < nowMs) {
      throw new Error('Ce code a expiré.');
    }

    const matched = matchedAny;
    const profile = this.ensureMemberProfile({
      email: params.email,
      userId: params.userId,
      name: params.name,
    });
    const key = profile.userKey;
    const now = new Date().toISOString();

    const totalUnlocksForSurprise = this.store.surpriseUnlocks.filter(
      (u) => u.surpriseId === matched.id
    );
    const userUnlocksForSurprise = totalUnlocksForSurprise.filter((u) => u.userKey === key);
    let unlock = userUnlocksForSurprise[0];
    const alreadyUnlocked = Boolean(unlock);

    if (!unlock) {
      if (
        typeof matched.stockLimit === 'number' &&
        matched.stockLimit > 0 &&
        totalUnlocksForSurprise.length >= matched.stockLimit
      ) {
        throw new Error('Cette surprise est épuisée.');
      }

      unlock = {
        id: `sun_${crypto.randomBytes(6).toString('hex')}`,
        surpriseId: matched.id,
        userKey: key,
        userEmail: profile.email,
        userName: profile.displayName || profile.name || profile.email.split('@')[0],
        unlockedAt: now,
      };
      this.store.surpriseUnlocks.unshift(unlock);
      matched.claimedCount = totalUnlocksForSurprise.length + 1;

      if (
        matched.rewardType === 'gift_points' &&
        typeof matched.rewardPoints === 'number' &&
        matched.rewardPoints > 0
      ) {
        this.awardPoints({
          email: profile.email,
          userId: profile.userId,
          points: Math.round(matched.rewardPoints),
          reason: `Surprise débloquée : ${matched.rewardTitle || matched.title}`,
          source: 'campaign',
          triggerRef: matched.id,
          idempotencyKey: `surprise:${matched.id}:${key}`,
          transactionType: 'bonus',
          metadata: { surpriseId: matched.id },
          notify: true,
        });
      }
      this.persist();
    }

    return {
      success: true,
      alreadyUnlocked,
      balance: this.computeBalance(key).balance,
      surprise: {
        id: matched.id,
        title: matched.title,
        natureLabel: matched.natureLabel,
        coverUrl: matched.coverUrl,
        teaserCoverUrl: matched.teaserCoverUrl || '',
        revealStyle: matched.revealStyle || 'spotlight_veil',
        rewardType: matched.rewardType || 'exclusive_surprise',
        rewardPoints: matched.rewardPoints ?? null,
        rewardTitle: matched.rewardTitle || matched.title,
        rewardSubtitle: matched.rewardSubtitle || matched.description,
        claimedCount: totalUnlocksForSurprise.length + (alreadyUnlocked ? 0 : 1),
        stockLimit: matched.stockLimit ?? null,
        unlocked: true,
        unlockedAt: unlock.unlockedAt,
      },
    };
  }

  public claimMemberFlashSale(params: {
    email: string;
    userId?: string;
    name?: string;
    flashSaleId: string;
    idempotencyKey?: string;
  }) {
    if (!Array.isArray(this.store.clubFlashSales)) this.store.clubFlashSales = [];
    if (!Array.isArray(this.store.flashSaleClaims)) this.store.flashSaleClaims = [];

    const offer = this.store.clubFlashSales.find((f) => f.id === params.flashSaleId);
    if (!offer || offer.status !== 'published') {
      throw new Error('Cette offre Flash Reward n’est plus disponible.');
    }
    const nowMs = Date.now();
    if (offer.startsAt && new Date(offer.startsAt).getTime() > nowMs) {
      throw new Error('Cette offre Flash Reward n’a pas encore commencé.');
    }
    if (offer.endsAt && new Date(offer.endsAt).getTime() < nowMs) {
      throw new Error('Cette offre Flash Reward est terminée.');
    }

    const profile = this.ensureMemberProfile({
      email: params.email,
      userId: params.userId,
      name: params.name,
    });
    const key = profile.userKey;

    const stockLimit =
      typeof offer.stockLimit === 'number' && offer.stockLimit > 0 ? offer.stockLimit : null;
    const maxPerUser =
      typeof offer.maxPerUser === 'number' && offer.maxPerUser > 0 ? offer.maxPerUser : 1;

    const userClaimsForOffer = this.store.flashSaleClaims.filter(
      (c) => c.flashSaleId === offer.id && c.userKey === key
    );
    if (userClaimsForOffer.length >= maxPerUser) {
      const remainingStock =
        stockLimit !== null ? Math.max(0, stockLimit - Number(offer.claimedCount || 0)) : null;
      return {
        success: true,
        alreadyClaimed: true,
        claim: userClaimsForOffer[0],
        remainingStock,
        balance: this.computeBalance(key).balance,
      };
    }

    const currentClaimed = Math.max(0, Number(offer.claimedCount || 0));
    if (stockLimit !== null && currentClaimed >= stockLimit) {
      throw new Error('Épuisé — tout le stock de ce Flash Reward a déjà été attribué.');
    }

    const flashMode: 'exchange' | 'unlock' = offer.flashMode === 'unlock' ? 'unlock' : 'exchange';
    const pointsCost = Math.max(0, Math.round(Number(offer.pointsCost || 0)));
    const cashComplementAmount = Math.max(
      0,
      Math.round(Number(offer.cashComplementAmount ?? offer.promotionalPrice ?? offer.priceAmount ?? 0))
    );

    const claimCode = `FLASH-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    let txId: string | null = null;
    if (pointsCost > 0) {
      const idem =
        String(params.idempotencyKey || '').trim() ||
        `flash_claim:${offer.id}:${key}:${userClaimsForOffer.length + 1}`;
      const ledgerRes = this.postLedgerEntry({
        email: profile.email,
        userId: profile.userId,
        points: -pointsCost,
        transactionType: 'debit',
        actionType: flashMode === 'unlock' ? 'flash_reward_unlock' : 'flash_reward_exchange',
        reason:
          flashMode === 'unlock'
            ? `Flash Reward débloqué (Mode B) : ${offer.title}`
            : `Flash Reward obtenu (Mode A) : ${offer.title}`,
        description: `${offer.title} · Code ${claimCode}`,
        source: 'flash_reward',
        triggerRef: offer.id,
        idempotencyKey: idem,
        createdBy: profile.email,
        metadata: {
          flashSaleId: offer.id,
          flashMode,
          pointsCost,
          cashComplementAmount: flashMode === 'unlock' ? cashComplementAmount : 0,
          claimCode,
        },
        notify: false,
      });
      txId = ledgerRes.transaction.id;
    }

    offer.claimedCount = currentClaimed + 1;
    const claim: FlashSaleClaimRecord = {
      id: `fcl_${crypto.randomBytes(6).toString('hex')}`,
      flashSaleId: offer.id,
      userKey: key,
      userEmail: profile.email,
      userName: profile.displayName || profile.name || profile.email.split('@')[0],
      claimCode,
      flashMode,
      pointsSpent: pointsCost,
      cashComplementAmount: flashMode === 'unlock' ? cashComplementAmount : 0,
      transactionId: txId,
      quantity: 1,
      claimedAt: new Date().toISOString(),
    };
    this.store.flashSaleClaims.unshift(claim);

    this.pushNotification({
      email: profile.email,
      type: 'flash_sale',
      title: `Flash Reward confirmé · ${offer.title}`,
      body:
        flashMode === 'unlock' && cashComplementAmount > 0
          ? `Offre débloquée (${pointsCost} GP). Complément préférentiel : ${cashComplementAmount.toLocaleString('fr-FR')} ${offer.currency || 'FCFA'}. Code : ${claimCode}.`
          : `Récompense flash réservée${pointsCost > 0 ? ` (${pointsCost} GP)` : ''}. Code : ${claimCode}.`,
      linkPage: 'rewards',
      dedupKey: `flash_claim:${claim.id}`,
      metadata: { flashSaleId: offer.id, claimCode },
    });

    this.persist();

    const remainingStock = stockLimit !== null ? Math.max(0, stockLimit - offer.claimedCount) : null;
    return {
      success: true,
      alreadyClaimed: false,
      claim,
      remainingStock,
      balance: this.computeBalance(key).balance,
    };
  }

  // ============================================================================
  // SOUVENIRS DISCOVERY & COLLECTIONS (EDITORIAL + MEMBER PERSONAL)
  // ============================================================================
  public getPublicSouvenirsFeed(userEmail?: string) {
    const photos = this.store.souvenirPhotos.filter((p) => p.isPublished);
    const editorialCollections = this.store.souvenirCollections
      .filter((c) => c.isEditorial && c.isPublished)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    let personalCollections: SouvenirCollection[] = [];
    if (userEmail) {
      const key = normalizeEmail(userEmail);
      personalCollections = this.store.souvenirCollections
        .filter((c) => !c.isEditorial && c.ownerEmail === key)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    }

    return {
      photos,
      editorialCollections,
      personalCollections,
    };
  }

  public createMemberCollection(params: {
    email: string;
    userId?: string;
    title: string;
    description?: string;
    initialPhotoKey?: string;
  }): SouvenirCollection {
    const email = normalizeEmail(params.email);
    const title = String(params.title || '').trim();
    if (!title || title.length < 2) {
      throw new Error('Donne un nom à ta collection (min. 2 caractères).');
    }
    const now = new Date().toISOString();
    const initialPhoto = params.initialPhotoKey
      ? this.store.souvenirPhotos.find((p) => p.photoKey === params.initialPhotoKey)
      : undefined;

    const col: SouvenirCollection = {
      id: `mcol_${crypto.randomBytes(6).toString('hex')}`,
      slug: `${makeSlug(title)}-${crypto.randomBytes(2).toString('hex')}`,
      title: title.slice(0, 80),
      description: String(params.description || '').trim().slice(0, 220),
      coverUrl: initialPhoto?.photoUrl || '',
      isEditorial: false,
      ownerUserId: params.userId,
      ownerEmail: email,
      isPublished: false,
      sortOrder: 0,
      photoKeys: initialPhoto ? [initialPhoto.photoKey] : [],
      createdAt: now,
      updatedAt: now,
    };
    this.store.souvenirCollections.unshift(col);
    this.persist();
    return col;
  }

  public togglePhotoInMemberCollection(params: {
    email: string;
    collectionId: string;
    photoKey: string;
  }): { collection: SouvenirCollection; saved: boolean } {
    const email = normalizeEmail(params.email);
    const col = this.store.souvenirCollections.find(
      (c) => c.id === params.collectionId && !c.isEditorial && c.ownerEmail === email
    );
    if (!col) {
      throw new Error('Collection introuvable ou non autorisée.');
    }
    const photo = this.store.souvenirPhotos.find((p) => p.photoKey === params.photoKey);
    const idx = col.photoKeys.indexOf(params.photoKey);
    let saved = false;
    if (idx >= 0) {
      col.photoKeys.splice(idx, 1);
      saved = false;
    } else {
      col.photoKeys.unshift(params.photoKey);
      saved = true;
      if (!col.coverUrl && photo?.photoUrl) {
        col.coverUrl = photo.photoUrl;
      }
    }
    col.updatedAt = new Date().toISOString();
    this.persist();
    return { collection: col, saved };
  }

  public deleteMemberCollection(email: string, collectionId: string): boolean {
    const key = normalizeEmail(email);
    const before = this.store.souvenirCollections.length;
    this.store.souvenirCollections = this.store.souvenirCollections.filter(
      (c) => !(c.id === collectionId && !c.isEditorial && c.ownerEmail === key)
    );
    const deleted = this.store.souvenirCollections.length < before;
    if (deleted) this.persist();
    return deleted;
  }

  // ============================================================================
  // ADMIN CMS, MEDIA LIBRARY, SOUVENIRS & LOYALTY MANAGEMENT
  // ============================================================================
  public getPublicCms() {
    return {
      homepage: this.store.homepageCms,
      blackCard: this.store.blackCardCms,
    };
  }

  public updateHomepageCms(actorEmail: string, patch: Partial<HomepageCmsConfig>): HomepageCmsConfig {
    this.store.homepageCms = {
      ...this.store.homepageCms,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    this.recordAudit(actorEmail, 'update_homepage_cms', 'cms_settings', 'homepage');
    this.persist();
    return this.store.homepageCms;
  }

  public updateBlackCardCms(actorEmail: string, patch: Partial<BlackCardCmsConfig>): BlackCardCmsConfig {
    this.store.blackCardCms = {
      ...this.store.blackCardCms,
      ...patch,
      priceAmount:
        patch.priceAmount !== undefined && Number.isFinite(Number(patch.priceAmount)) && Number(patch.priceAmount) > 0
          ? Number(patch.priceAmount)
          : this.store.blackCardCms.priceAmount,
      updatedAt: new Date().toISOString(),
    };
    this.recordAudit(actorEmail, 'update_black_card_cms', 'cms_settings', 'black_card', {
      priceAmount: this.store.blackCardCms.priceAmount,
      available: this.store.blackCardCms.available,
    });
    this.persist();
    return this.store.blackCardCms;
  }

  public listMedia(usedUrls: Set<string>): Array<CmsMediaItem & { isUsed: boolean }> {
    // Also detect internal usage across CMS, Souvenirs, Rewards
    const allUsed = new Set<string>(usedUrls);
    allUsed.add(this.store.blackCardCms.frontImageUrl);
    allUsed.add(this.store.blackCardCms.backImageUrl);
    this.store.souvenirPhotos.forEach((p) => allUsed.add(p.photoUrl));
    this.store.souvenirCollections.forEach((c) => c.coverUrl && allUsed.add(c.coverUrl));
    this.store.loyaltyRewards.forEach((r) => r.coverUrl && allUsed.add(r.coverUrl));
    (this.store.clubSurprises || []).forEach((s) => s.coverUrl && allUsed.add(s.coverUrl));
    (this.store.clubFlashSales || []).forEach((f) => f.coverUrl && allUsed.add(f.coverUrl));

    return this.store.cmsMedia.map((m) => ({
      ...m,
      isUsed: allUsed.has(m.fileUrl),
    }));
  }

  public registerMedia(actorEmail: string, item: Omit<CmsMediaItem, 'id' | 'createdAt' | 'createdBy'>): CmsMediaItem {
    const created: CmsMediaItem = {
      ...item,
      id: `med_${crypto.randomBytes(6).toString('hex')}`,
      createdBy: normalizeEmail(actorEmail) || 'admin@lumareel.com',
      createdAt: new Date().toISOString(),
    };
    this.store.cmsMedia.unshift(created);
    this.recordAudit(actorEmail, 'upload_media', 'cms_media', created.id, { title: created.title, folder: created.folder });
    this.persist();
    return created;
  }

  public deleteMedia(actorEmail: string, mediaId: string): CmsMediaItem | null {
    const idx = this.store.cmsMedia.findIndex((m) => m.id === mediaId);
    if (idx < 0) return null;
    const [removed] = this.store.cmsMedia.splice(idx, 1);
    this.recordAudit(actorEmail, 'delete_media', 'cms_media', mediaId, { fileUrl: removed.fileUrl });
    this.persist();
    return removed;
  }

  public adminAddSouvenirPhoto(actorEmail: string, input: Partial<SouvenirPhotoItem>): SouvenirPhotoItem {
    const id = `souv_${crypto.randomBytes(5).toString('hex')}`;
    const photo: SouvenirPhotoItem = {
      id,
      photoKey: id,
      photoUrl: String(input.photoUrl || '').trim(),
      title: String(input.title || 'Instant concert LUMAREEL').trim(),
      caption: String(input.caption || '').trim(),
      artist: String(input.artist || 'LUMAREEL').trim(),
      eventId: String(input.eventId || 'evt-general').trim(),
      eventTitle: String(input.eventTitle || 'Concert LUMAREEL').trim(),
      eventDate: String(input.eventDate || new Date().toISOString().slice(0, 10)).trim(),
      eventVenue: String(input.eventVenue || 'Abidjan').trim(),
      albumId: String(input.albumId || `alb-${makeSlug(input.eventTitle || 'general')}`),
      aspectRatio: Number(input.aspectRatio) > 0.3 && Number(input.aspectRatio) < 2.5 ? Number(input.aspectRatio) : 0.8,
      downloadable: input.downloadable !== false,
      isPublished: input.isPublished !== false,
      tags: Array.isArray(input.tags) ? input.tags : [],
      createdAt: new Date().toISOString(),
    };
    if (!photo.photoUrl) throw new Error('URL ou fichier image requis.');
    this.store.souvenirPhotos.unshift(photo);
    this.recordAudit(actorEmail, 'add_souvenir_photo', 'souvenir_photo', photo.id, { artist: photo.artist, eventTitle: photo.eventTitle });
    this.persist();
    return photo;
  }

  public adminDeleteSouvenirPhoto(actorEmail: string, photoId: string): boolean {
    const before = this.store.souvenirPhotos.length;
    this.store.souvenirPhotos = this.store.souvenirPhotos.filter((p) => p.id !== photoId);
    if (this.store.souvenirPhotos.length < before) {
      this.store.souvenirCollections.forEach((c) => {
        c.photoKeys = c.photoKeys.filter((k) => k !== photoId);
      });
      this.recordAudit(actorEmail, 'delete_souvenir_photo', 'souvenir_photo', photoId);
      this.persist();
      return true;
    }
    return false;
  }

  public adminSaveEditorialCollection(
    actorEmail: string,
    input: Partial<SouvenirCollection> & { id?: string }
  ): SouvenirCollection {
    const now = new Date().toISOString();
    const existing = input.id
      ? this.store.souvenirCollections.find((c) => c.id === input.id && c.isEditorial)
      : undefined;

    if (existing) {
      existing.title = String(input.title ?? existing.title).trim();
      existing.description = String(input.description ?? existing.description).trim();
      existing.coverUrl = String(input.coverUrl ?? existing.coverUrl).trim();
      existing.isPublished = input.isPublished ?? existing.isPublished;
      existing.sortOrder = input.sortOrder ?? existing.sortOrder;
      if (Array.isArray(input.photoKeys)) existing.photoKeys = input.photoKeys;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_editorial_collection', 'souvenir_collection', existing.id, { title: existing.title });
      this.persist();
      return existing;
    }

    const title = String(input.title || '').trim();
    if (!title) throw new Error('Titre de la collection éditoriale requis.');
    const created: SouvenirCollection = {
      id: `col_ed_${crypto.randomBytes(5).toString('hex')}`,
      slug: makeSlug(title),
      title,
      description: String(input.description || '').trim(),
      coverUrl: String(input.coverUrl || '').trim(),
      isEditorial: true,
      isPublished: input.isPublished !== false,
      sortOrder: this.store.souvenirCollections.filter((c) => c.isEditorial).length + 1,
      photoKeys: Array.isArray(input.photoKeys) ? input.photoKeys : [],
      createdAt: now,
      updatedAt: now,
    };
    this.store.souvenirCollections.push(created);
    this.recordAudit(actorEmail, 'create_editorial_collection', 'souvenir_collection', created.id, { title: created.title });
    this.persist();
    return created;
  }

  public adminDeleteEditorialCollection(actorEmail: string, collectionId: string): boolean {
    const before = this.store.souvenirCollections.length;
    this.store.souvenirCollections = this.store.souvenirCollections.filter(
      (c) => !(c.id === collectionId && c.isEditorial)
    );
    if (this.store.souvenirCollections.length < before) {
      this.recordAudit(actorEmail, 'delete_editorial_collection', 'souvenir_collection', collectionId);
      this.persist();
      return true;
    }
    return false;
  }

  public getLoyaltySecurityReport() {
    const anomalies = (this.store.loyaltyAnomalies || []).slice(0, 100);
    const adjustments = (this.store.loyaltyTransactions || [])
      .filter((t) => t.transactionType === 'adjustment' || t.transactionType === 'reversal' || t.source === 'admin_manual')
      .slice(0, 60);

    // Check any balance drift without mutating
    const driftedAccounts: Array<{ email: string; ledgerBalance: number; materializedBalance: number; drift: number }> = [];
    const matMap = this.store.loyaltyMaterializedBalances || {};
    for (const [email, mat] of Object.entries(matMap)) {
      const ledger = this.computeBalance(email);
      if (ledger.balance !== mat.balance) {
        driftedAccounts.push({
          email,
          ledgerBalance: ledger.balance,
          materializedBalance: mat.balance,
          drift: ledger.balance - mat.balance,
        });
      }
    }

    return {
      anomaliesCount: anomalies.length + driftedAccounts.length,
      anomalies,
      driftedAccounts,
      recentAdjustments: adjustments,
    };
  }

  public getAdminLoyaltyOverview() {
    const members = this.store.memberProfiles.map((m) => {
      const bal = this.computeBalance(m.email);
      const referralsCount = this.store.loyaltyReferrals.filter((r) => r.referrerKey === m.userKey).length;
      const validatedReferrals = this.store.loyaltyReferrals.filter(
        (r) => r.referrerKey === m.userKey && r.status === 'validated'
      ).length;
      const redemptionsCount = (this.store.loyaltyRedemptions || []).filter((r) => r.userKey === m.userKey).length;
      return {
        ...m,
        ...bal,
        referralsCount,
        validatedReferrals,
        redemptionsCount,
      };
    });

    let totalDistributed = 0;
    let totalRedeemed = 0;
    const rewardedUsers = new Set<string>();
    for (const tx of this.store.loyaltyTransactions || []) {
      if (tx.status !== 'confirmed') continue;
      if (tx.points > 0) {
        totalDistributed += tx.points;
        rewardedUsers.add(tx.userKey);
      } else {
        totalRedeemed += Math.abs(tx.points);
      }
    }
    const pointsInCirculation = members.reduce((sum, m) => sum + m.balance, 0);
    const totalReferrals = this.store.loyaltyReferrals.length;
    const validatedReferralsTotal = this.store.loyaltyReferrals.filter((r) => r.status === 'validated').length;
    const referralConversionRate =
      totalReferrals > 0 ? Math.round((validatedReferralsTotal / totalReferrals) * 100) : 0;

    const securityReport = this.getLoyaltySecurityReport();
    const popularRewards = [...(this.store.loyaltyRewards || [])]
      .filter((r) => r.status !== 'deleted' && !r.deletedAt)
      .sort((a, b) => (b.redeemedCount || 0) - (a.redeemedCount || 0))
      .slice(0, 5)
      .map((r) => ({
        id: r.id,
        title: r.title,
        pointsCost: r.pointsCost,
        redeemedCount: r.redeemedCount,
        stockLimit: r.stockLimit,
      }));

    return {
      kpis: {
        totalDistributed,
        totalRedeemed,
        pointsInCirculation,
        rewardedMembersCount: rewardedUsers.size,
        popularRewards,
        anomaliesCount: securityReport.anomaliesCount,
        referralConversionRate,
        totalRedemptions: (this.store.loyaltyRedemptions || []).length,
        totalFlashClaims: (this.store.flashSaleClaims || []).length,
      },
      rules: this.store.loyaltyRules,
      campaigns: this.store.loyaltyCampaigns,
      rewards: (this.store.loyaltyRewards || []).filter((r) => r.status !== 'deleted' && !r.deletedAt),
      redemptions: (this.store.loyaltyRedemptions || []).slice(0, 150),
      challenges: this.store.loyaltyChallenges || [],
      challengeValidations: (this.store.loyaltyChallengeValidations || []).slice(0, 150),
      surprises: this.store.clubSurprises || [],
      flashSales: this.store.clubFlashSales || [],
      flashClaims: (this.store.flashSaleClaims || []).slice(0, 150),
      referrals: this.store.loyaltyReferrals,
      transactions: (this.store.loyaltyTransactions || []).slice(0, 150),
      securityReport,
      policy: this.getLoyaltyPolicy(),
      members,
    };
  }

  public adminGetMemberLoyaltyHistory(targetEmail: string) {
    const key = normalizeEmail(targetEmail);
    const profile = this.store.memberProfiles.find((m) => m.userKey === key) || null;
    const summary = this.computeBalance(key);
    const transactions = (this.store.loyaltyTransactions || [])
      .filter((t) => t.userKey === key)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const redemptions = (this.store.loyaltyRedemptions || []).filter((r) => r.userKey === key);
    const flashClaims = (this.store.flashSaleClaims || []).filter((f) => f.userKey === key);
    const referrals = (this.store.loyaltyReferrals || []).filter(
      (r) => r.referrerKey === key || r.refereeKey === key
    );
    return {
      profile,
      ...summary,
      transactions,
      redemptions,
      flashClaims,
      referrals,
    };
  }

  public adminCreateLoyaltyRule(
    actorEmail: string,
    input: Partial<LoyaltyRule> & { key: string; label: string; points: number }
  ): LoyaltyRule {
    const cleanKey = makeSlug(input.key).replace(/-/g, '_');
    if (!cleanKey) throw new Error('Clé de règle invalide.');
    if (this.store.loyaltyRules.some((r) => r.key === cleanKey)) {
      throw new Error('Une règle avec cette clé existe déjà.');
    }
    const label = String(input.label || '').trim();
    if (!label) throw new Error('Le libellé de la règle est requis.');
    const points = Math.max(0, Math.round(Number(input.points || 0)));
    const created: LoyaltyRule = {
      key: cleanKey,
      label: label.slice(0, 120),
      description: String(input.description || '').trim().slice(0, 400),
      points,
      validationTrigger: String(input.validationTrigger || 'custom_validated').trim(),
      maxPerUser:
        input.maxPerUser === null || input.maxPerUser === undefined || input.maxPerUser === ('' as any)
          ? null
          : Math.max(1, Math.round(Number(input.maxPerUser))),
      dailyLimit:
        input.dailyLimit === null || input.dailyLimit === undefined || input.dailyLimit === ('' as any)
          ? null
          : Math.max(1, Math.round(Number(input.dailyLimit))),
      conditions: String(input.conditions || '').trim().slice(0, 300),
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      isActive: input.isActive !== false,
      updatedAt: new Date().toISOString(),
    };
    this.store.loyaltyRules.push(created);
    this.recordAudit(actorEmail, 'create_loyalty_rule', 'loyalty_rule', cleanKey, {
      label: created.label,
      points: created.points,
    });
    this.persist();
    return created;
  }

  public adminUpdateLoyaltyRule(actorEmail: string, key: LoyaltyRule['key'], patch: Partial<LoyaltyRule>): LoyaltyRule {
    const rule = this.store.loyaltyRules.find((r) => r.key === key);
    if (!rule) throw new Error('Règle introuvable.');
    if (typeof patch.label === 'string' && patch.label.trim()) {
      rule.label = patch.label.trim().slice(0, 120);
    }
    if (patch.points !== undefined && Number.isFinite(Number(patch.points)) && Number(patch.points) >= 0) {
      rule.points = Math.round(Number(patch.points));
    }
    if (patch.maxPerUser !== undefined) {
      rule.maxPerUser =
        patch.maxPerUser === null || patch.maxPerUser === ('' as any)
          ? null
          : Math.max(1, Math.round(Number(patch.maxPerUser)));
    }
    if (patch.dailyLimit !== undefined) {
      rule.dailyLimit =
        patch.dailyLimit === null || patch.dailyLimit === ('' as any)
          ? null
          : Math.max(1, Math.round(Number(patch.dailyLimit)));
    }
    if (typeof patch.conditions === 'string') rule.conditions = patch.conditions.trim().slice(0, 300);
    if (patch.startsAt !== undefined) rule.startsAt = patch.startsAt || null;
    if (patch.endsAt !== undefined) rule.endsAt = patch.endsAt || null;
    if (typeof patch.isActive === 'boolean') rule.isActive = patch.isActive;
    if (typeof patch.description === 'string') rule.description = patch.description.trim();
    rule.updatedAt = new Date().toISOString();
    this.recordAudit(actorEmail, 'update_loyalty_rule', 'loyalty_rule', key, {
      points: rule.points,
      isActive: rule.isActive,
      dailyLimit: rule.dailyLimit,
      maxPerUser: rule.maxPerUser,
    });
    this.persist();
    return rule;
  }

  public adminSaveLoyaltyReward(actorEmail: string, input: Partial<LoyaltyReward> & { id?: string }): LoyaltyReward {
    const existing = input.id ? this.store.loyaltyRewards.find((r) => r.id === input.id) : undefined;
    if (existing) {
      if (input.title) existing.title = input.title.trim().slice(0, 120);
      if (input.code !== undefined) existing.code = String(input.code || '').trim().toUpperCase().slice(0, 48);
      if (input.category !== undefined) existing.category = String(input.category || 'privilege').trim().slice(0, 40);
      if (input.description !== undefined) existing.description = input.description.trim().slice(0, 800);
      if (input.benefitLabel !== undefined) existing.benefitLabel = input.benefitLabel.trim().slice(0, 120);
      if (input.pointsCost !== undefined && Number(input.pointsCost) > 0) {
        existing.pointsCost = Math.round(Number(input.pointsCost));
      }
      if (input.stockLimit !== undefined) {
        existing.stockLimit =
          input.stockLimit === null || input.stockLimit === ('' as any)
            ? null
            : Math.max(1, Math.round(Number(input.stockLimit)));
      }
      if (input.maxPerUser !== undefined) {
        existing.maxPerUser =
          input.maxPerUser === null || input.maxPerUser === ('' as any)
            ? null
            : Math.max(1, Math.round(Number(input.maxPerUser)));
      }
      if (input.coverUrl !== undefined) existing.coverUrl = input.coverUrl.trim().slice(0, 600);
      if (input.conditions !== undefined) existing.conditions = input.conditions.trim().slice(0, 400);
      if (input.deliveryInstructions !== undefined) {
        existing.deliveryInstructions = input.deliveryInstructions.trim().slice(0, 400);
      }
      if (input.startsAt !== undefined) existing.startsAt = input.startsAt || null;
      if (input.endsAt !== undefined) existing.endsAt = input.endsAt || null;
      if (input.status && ['draft', 'published', 'paused', 'deleted'].includes(input.status)) {
        existing.status = input.status;
        existing.isActive = input.status === 'published';
      } else if (typeof input.isActive === 'boolean') {
        existing.isActive = input.isActive;
        existing.status = input.isActive ? 'published' : 'paused';
      }
      this.recordAudit(actorEmail, 'update_loyalty_reward', 'loyalty_reward', existing.id, {
        title: existing.title,
        pointsCost: existing.pointsCost,
        status: existing.status,
      });
      this.persist();
      return existing;
    }
    if (!input.title || !input.pointsCost || Number(input.pointsCost) <= 0) {
      throw new Error('Titre et coût en Gift Points requis.');
    }
    const status =
      input.status && ['draft', 'published', 'paused'].includes(input.status)
        ? input.status
        : input.isActive === false
        ? 'paused'
        : 'published';
    const created: LoyaltyReward = {
      id: `rew_${crypto.randomBytes(5).toString('hex')}`,
      code:
        String(input.code || '')
          .trim()
          .toUpperCase()
          .slice(0, 48) || `REW_${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
      title: input.title.trim().slice(0, 120),
      description: String(input.description || '').trim().slice(0, 800),
      benefitLabel: String(input.benefitLabel || input.title).trim().slice(0, 120),
      category: String(input.category || 'privilege').trim().slice(0, 40),
      pointsCost: Math.round(Number(input.pointsCost)),
      stockLimit:
        input.stockLimit && Number(input.stockLimit) > 0 ? Math.max(1, Math.round(Number(input.stockLimit))) : null,
      redeemedCount: 0,
      maxPerUser:
        input.maxPerUser && Number(input.maxPerUser) > 0 ? Math.max(1, Math.round(Number(input.maxPerUser))) : null,
      coverUrl: String(input.coverUrl || '').trim().slice(0, 600),
      conditions: String(input.conditions || '').trim().slice(0, 400),
      deliveryInstructions: String(input.deliveryInstructions || '').trim().slice(0, 400),
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      status,
      deletedAt: null,
      isActive: status === 'published',
      sortOrder: this.store.loyaltyRewards.length + 1,
      createdAt: new Date().toISOString(),
    };
    this.store.loyaltyRewards.push(created);
    this.recordAudit(actorEmail, 'create_loyalty_reward', 'loyalty_reward', created.id, {
      title: created.title,
      pointsCost: created.pointsCost,
    });
    this.persist();
    return created;
  }

  public adminToggleRewardStatus(
    actorEmail: string,
    rewardId: string,
    status: 'draft' | 'published' | 'paused'
  ): LoyaltyReward {
    const reward = this.store.loyaltyRewards.find((r) => r.id === rewardId && !r.deletedAt);
    if (!reward) throw new Error('Récompense introuvable.');
    reward.status = status;
    reward.isActive = status === 'published';
    this.recordAudit(actorEmail, 'toggle_loyalty_reward_status', 'loyalty_reward', reward.id, { status });
    this.persist();
    return reward;
  }

  public adminSoftDeleteReward(actorEmail: string, rewardId: string): boolean {
    const reward = this.store.loyaltyRewards.find((r) => r.id === rewardId && !r.deletedAt);
    if (!reward) return false;
    reward.status = 'deleted';
    reward.isActive = false;
    reward.deletedAt = new Date().toISOString();
    this.recordAudit(actorEmail, 'soft_delete_loyalty_reward', 'loyalty_reward', reward.id, {
      title: reward.title,
    });
    this.persist();
    return true;
  }

  public adminAdjustPoints(params: {
    actorEmail: string;
    targetEmail: string;
    points: number; // positive or negative signed adjustment
    reason: string;
    transactionType?: 'adjustment' | 'reversal';
    idempotencyKey?: string;
  }) {
    const targetEmail = normalizeEmail(params.targetEmail);
    if (!targetEmail || !targetEmail.includes('@')) {
      throw new Error('Adresse e-mail du membre invalide.');
    }
    const cleanReason = String(params.reason || '').trim();
    if (cleanReason.length < 5) {
      throw new Error('Un motif explicite (minimum 5 caractères) est obligatoire pour tout ajustement.');
    }
    const delta = Math.round(Number(params.points));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 1000000) {
      throw new Error('Montant d’ajustement invalide (non nul, max ±1 000 000 GP).');
    }

    const current = this.computeBalance(targetEmail);
    if (delta < 0 && current.balance + delta < 0) {
      throw new Error(
        `Impossible de débiter ${Math.abs(delta)} GP : le solde actuel du membre est de ${current.balance} GP.`
      );
    }

    const idem =
      String(params.idempotencyKey || '').trim() ||
      `admin_adj:${targetEmail}:${delta}:${crypto.randomBytes(6).toString('hex')}`;

    const res = this.postLedgerEntry({
      email: targetEmail,
      points: delta,
      transactionType: params.transactionType === 'reversal' ? 'reversal' : 'adjustment',
      actionType: 'admin_adjustment',
      reason: cleanReason.slice(0, 240),
      description: `Ajustement administrateur par ${normalizeEmail(params.actorEmail)} — ${cleanReason}`,
      source: 'admin_adjustment',
      triggerRef: idem,
      idempotencyKey: idem,
      createdBy: normalizeEmail(params.actorEmail),
      metadata: {
        actorEmail: normalizeEmail(params.actorEmail),
        reason: cleanReason,
        previousBalance: current.balance,
      },
      notify: delta > 0,
    });

    this.recordAudit(params.actorEmail, 'admin_adjust_points', 'loyalty_transaction', res.transaction.id, {
      targetEmail,
      delta,
      reason: cleanReason,
      newBalance: res.balance,
    });

    return {
      created: res.created,
      transaction: res.transaction,
      balance: res.balance,
    };
  }

  public adminSaveLoyaltyCampaign(actorEmail: string, input: Partial<LoyaltyCampaign> & { id?: string }): LoyaltyCampaign {
    const existing = input.id ? this.store.loyaltyCampaigns.find((c) => c.id === input.id) : undefined;
    if (existing) {
      if (input.title) existing.title = input.title.trim();
      if (input.description !== undefined) existing.description = input.description.trim();
      if (input.bonusPoints !== undefined) existing.bonusPoints = Math.max(0, Math.round(Number(input.bonusPoints)));
      if (input.multiplier !== undefined) existing.multiplier = Math.max(1, Number(input.multiplier));
      if (input.maxClaims !== undefined) existing.maxClaims = input.maxClaims === null ? null : Math.max(1, Number(input.maxClaims));
      if (input.startsAt !== undefined) existing.startsAt = input.startsAt;
      if (input.endsAt !== undefined) existing.endsAt = input.endsAt;
      if (typeof input.isActive === 'boolean') existing.isActive = input.isActive;
      this.recordAudit(actorEmail, 'update_loyalty_campaign', 'loyalty_campaign', existing.id, { title: existing.title });
      this.persist();
      return existing;
    }
    if (!input.title || !input.ruleKey) throw new Error('Titre et règle cible requis.');
    const created: LoyaltyCampaign = {
      id: `camp_${crypto.randomBytes(5).toString('hex')}`,
      title: input.title.trim(),
      description: String(input.description || '').trim(),
      ruleKey: input.ruleKey,
      bonusPoints: Math.max(0, Math.round(Number(input.bonusPoints || 0))),
      multiplier: Math.max(1, Number(input.multiplier || 1)),
      maxClaims: input.maxClaims ? Math.max(1, Number(input.maxClaims)) : null,
      claimsCount: 0,
      startsAt: input.startsAt || new Date().toISOString(),
      endsAt: input.endsAt || null,
      isActive: input.isActive !== false,
      createdAt: new Date().toISOString(),
    };
    this.store.loyaltyCampaigns.unshift(created);
    this.recordAudit(actorEmail, 'create_loyalty_campaign', 'loyalty_campaign', created.id, { title: created.title });
    this.persist();
    return created;
  }

  public adminRejectReferral(actorEmail: string, referralId: string, reason = 'Refusé par l’administration (anti-abus)'): LoyaltyReferral | null {
    const ref = this.store.loyaltyReferrals.find(
      (r) => r.id === referralId && (r.status === 'pending' || r.status === 'verifying')
    );
    if (!ref) return null;
    ref.status = 'rejected';
    ref.rejectionReason = reason;
    this.recordAudit(actorEmail, 'reject_referral', 'loyalty_referral', referralId, { reason });
    this.persist();
    return ref;
  }

  public adminUpdateReferralStatus(
    actorEmail: string,
    referralId: string,
    nextStatus: 'pending' | 'verifying' | 'rejected',
    reason?: string
  ): LoyaltyReferral | null {
    const ref = this.store.loyaltyReferrals.find((r) => r.id === referralId);
    if (!ref || ref.status === 'validated') return null;
    ref.status = nextStatus;
    if (nextStatus === 'rejected') {
      ref.rejectionReason = String(reason || 'Refusé par l’administration (anti-abus)').trim().slice(0, 240);
    } else {
      ref.rejectionReason = undefined;
    }
    this.recordAudit(actorEmail, 'update_referral_status', 'loyalty_referral', referralId, {
      status: nextStatus,
      reason: ref.rejectionReason,
    });
    this.persist();
    return ref;
  }

  public adminSaveChallenge(
    actorEmail: string,
    input: Partial<LoyaltyChallenge> & {
      id?: string;
      quizQuestions?: Array<{
        id?: string;
        question?: string;
        options?: Array<{ id?: string; text?: string }>;
        correctOptionId?: string;
      }>;
    }
  ): LoyaltyChallenge {
    if (!Array.isArray(this.store.loyaltyChallenges)) this.store.loyaltyChallenges = [];
    const now = new Date().toISOString();
    const existing = input.id ? this.store.loyaltyChallenges.find((c) => c.id === input.id) : undefined;
    const validStatuses: Array<LoyaltyChallenge['status']> = ['draft', 'active', 'paused', 'ended'];
    const safeStatus =
      input.status && validStatuses.includes(input.status) ? input.status : existing?.status || 'draft';
    const validTypes = ['task', 'quiz', 'poll', 'prediction', 'community'] as const;
    const safeType =
      input.challengeType && validTypes.includes(input.challengeType)
        ? input.challengeType
        : existing?.challengeType || 'task';
    const safeValidationMode: LoyaltyChallenge['validationMode'] =
      safeType === 'quiz'
        ? 'automatic'
        : input.validationMode === 'automatic'
          ? 'automatic'
          : input.validationMode === 'admin'
            ? 'admin'
            : existing?.validationMode || 'admin';

    const parseQuizPayload = () => {
      if (safeType !== 'quiz' || !Array.isArray(input.quizQuestions)) {
        return {
          questions: existing?.quizQuestions || [],
          answerKey: existing?.quizAnswerKey || {},
        };
      }
      const questions: LoyaltyQuizQuestion[] = [];
      const answerKey: Record<string, string> = {};
      input.quizQuestions.forEach((raw, idx) => {
        const qText = String(raw?.question || '').trim().slice(0, 500);
        const qId = String(raw?.id || `q${idx + 1}`).slice(0, 32);
        const cleanOpts = (Array.isArray(raw?.options) ? raw.options : [])
          .map((o, oIdx) => ({
            id: String(o?.id || `o${oIdx + 1}`).slice(0, 32),
            text: String(o?.text || '').trim().slice(0, 240),
          }))
          .filter((o) => o.text);
        if (!qText || cleanOpts.length < 2) return;
        const correctId = String((raw as { correctOptionId?: string })?.correctOptionId || cleanOpts[0].id);
        questions.push({ id: qId, question: qText, options: cleanOpts });
        answerKey[qId] = cleanOpts.some((o) => o.id === correctId) ? correctId : cleanOpts[0].id;
      });
      if (questions.length === 0) {
        throw new Error('Ajoutez au moins une question avec deux réponses pour un quiz.');
      }
      return { questions, answerKey };
    };

    const parsedQuiz = input.quizQuestions ? parseQuizPayload() : null;
    const safePassingScore =
      input.passingScore !== undefined
        ? Math.min(100, Math.max(1, Math.round(Number(input.passingScore) || 70)))
        : existing?.passingScore || 70;

    if (existing) {
      if (typeof input.title === 'string' && input.title.trim()) existing.title = input.title.trim().slice(0, 120);
      if (typeof input.description === 'string') existing.description = input.description.trim().slice(0, 600);
      if (typeof input.conditions === 'string') existing.conditions = input.conditions.trim().slice(0, 400);
      if (input.points !== undefined && Number.isFinite(Number(input.points)) && Number(input.points) > 0) {
        existing.points = Math.round(Number(input.points));
      }
      existing.challengeType = safeType;
      if (parsedQuiz) {
        existing.quizQuestions = parsedQuiz.questions;
        existing.quizAnswerKey = parsedQuiz.answerKey;
      }
      existing.passingScore = safePassingScore;
      if (input.ruleKey !== undefined) existing.ruleKey = input.ruleKey || null;
      existing.validationMode = safeValidationMode;
      existing.status = safeStatus;
      if (input.startsAt !== undefined) existing.startsAt = input.startsAt || null;
      if (input.endsAt !== undefined) existing.endsAt = input.endsAt || null;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_challenge', 'loyalty_challenge', existing.id, {
        title: existing.title,
        points: existing.points,
        status: existing.status,
      });
      this.persist();
      return existing;
    }

    const title = String(input.title || '').trim();
    const points = Math.round(Number(input.points || 0));
    if (!title || points <= 0) {
      throw new Error('Nom du défi et nombre de Gift Points (> 0) requis.');
    }

    const created: LoyaltyChallenge = {
      id: `chl_${crypto.randomBytes(6).toString('hex')}`,
      title: title.slice(0, 120),
      description: String(input.description || '').trim().slice(0, 600),
      conditions: String(input.conditions || '').trim().slice(0, 400),
      points,
      challengeType: safeType,
      quizQuestions: parsedQuiz ? parsedQuiz.questions : [],
      quizAnswerKey: parsedQuiz ? parsedQuiz.answerKey : {},
      passingScore: safePassingScore,
      ruleKey: input.ruleKey || null,
      validationMode: safeValidationMode,
      status: safeStatus,
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      createdAt: now,
      updatedAt: now,
    };
    this.store.loyaltyChallenges.unshift(created);
    this.recordAudit(actorEmail, 'create_challenge', 'loyalty_challenge', created.id, {
      title: created.title,
      points: created.points,
    });
    this.persist();
    return created;
  }

  public adminDeleteChallenge(actorEmail: string, challengeId: string): boolean {
    if (!Array.isArray(this.store.loyaltyChallenges)) return false;
    const before = this.store.loyaltyChallenges.length;
    this.store.loyaltyChallenges = this.store.loyaltyChallenges.filter((c) => c.id !== challengeId);
    if (this.store.loyaltyChallenges.length < before) {
      this.recordAudit(actorEmail, 'delete_challenge', 'loyalty_challenge', challengeId);
      this.persist();
      return true;
    }
    return false;
  }

  public adminValidateChallengeForMember(params: {
    actorEmail: string;
    challengeId: string;
    memberEmail: string;
    memberName?: string;
  }): { validation: LoyaltyChallengeValidation; awarded: boolean; balance: number } {
    if (!Array.isArray(this.store.loyaltyChallenges)) this.store.loyaltyChallenges = [];
    if (!Array.isArray(this.store.loyaltyChallengeValidations)) {
      this.store.loyaltyChallengeValidations = [];
    }

    const challenge = this.store.loyaltyChallenges.find((c) => c.id === params.challengeId);
    if (!challenge) throw new Error('Défi introuvable.');
    if (challenge.status !== 'active') {
      throw new Error('Ce défi doit être actif pour être validé.');
    }
    if (challenge.endsAt && new Date(challenge.endsAt).getTime() < Date.now()) {
      throw new Error('La période de ce défi est expirée.');
    }

    const email = normalizeEmail(params.memberEmail);
    if (!email || !email.includes('@')) {
      throw new Error('Adresse e-mail membre valide requise.');
    }

    const existing = this.store.loyaltyChallengeValidations.find(
      (v) => v.challengeId === challenge.id && v.userKey === email && v.status === 'validated'
    );
    if (existing) {
      return {
        validation: existing,
        awarded: false,
        balance: this.computeBalance(email).balance,
      };
    }

    const profile = this.ensureMemberProfile({ email, name: params.memberName });
    const now = new Date().toISOString();
    const award = this.awardPoints({
      email,
      userId: profile.userId,
      points: challenge.points,
      reason: `Défi validé : ${challenge.title}`,
      source: 'challenge',
      triggerRef: challenge.id,
      idempotencyKey: `challenge:${challenge.id}:${email}`,
      transactionType: 'earn',
      metadata: { challengeId: challenge.id, validatedBy: params.actorEmail },
      notify: true,
    });

    const validation: LoyaltyChallengeValidation = {
      id: `chv_${crypto.randomBytes(6).toString('hex')}`,
      challengeId: challenge.id,
      userKey: email,
      userEmail: email,
      userName: profile.displayName || profile.name || email.split('@')[0],
      status: 'validated',
      pointsAwarded: challenge.points,
      validatedBy: normalizeEmail(params.actorEmail),
      validatedAt: now,
      createdAt: now,
    };
    this.store.loyaltyChallengeValidations.unshift(validation);
    this.recordAudit(params.actorEmail, 'validate_challenge_member', 'loyalty_challenge', challenge.id, {
      memberEmail: email,
      points: challenge.points,
    });
    this.persist();
    return {
      validation,
      awarded: award.created,
      balance: this.computeBalance(email).balance,
    };
  }

  public adminSaveSurprise(
    actorEmail: string,
    input: Partial<ClubSurpriseItem> & { id?: string }
  ): ClubSurpriseItem {
    if (!Array.isArray(this.store.clubSurprises)) this.store.clubSurprises = [];
    const now = new Date().toISOString();
    const existing = input.id ? this.store.clubSurprises.find((s) => s.id === input.id) : undefined;
    const validStatuses: Array<ClubSurpriseItem['status']> = ['draft', 'published', 'disabled', 'archived'];
    const safeStatus =
      input.status && validStatuses.includes(input.status) ? input.status : existing?.status || 'draft';

    const validRevealStyles: SurpriseRevealStyle[] = [
      'spotlight_veil',
      'curtain_lift',
      'studio_zoom',
      'card_reveal',
    ];
    const safeRevealStyle =
      input.revealStyle && validRevealStyles.includes(input.revealStyle)
        ? input.revealStyle
        : existing?.revealStyle || 'spotlight_veil';

    const sanitizeCode = (raw?: string) => String(raw || '').replace(/\D/g, '').slice(0, 4);
    const parseOptPositiveInt = (val: unknown): number | null => {
      if (val === undefined || val === null || val === '') return null;
      const n = Number(val);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
    };

    if (existing) {
      if (typeof input.internalName === 'string') existing.internalName = input.internalName.trim().slice(0, 120);
      if (typeof input.title === 'string' && input.title.trim()) existing.title = input.title.trim().slice(0, 120);
      if (typeof input.description === 'string') existing.description = input.description.trim().slice(0, 800);
      if (typeof input.natureLabel === 'string') existing.natureLabel = input.natureLabel.trim().slice(0, 100);
      if (typeof input.coverUrl === 'string') existing.coverUrl = input.coverUrl.trim().slice(0, 600);
      if (typeof input.teaserCoverUrl === 'string') existing.teaserCoverUrl = input.teaserCoverUrl.trim().slice(0, 600);
      existing.revealStyle = safeRevealStyle;
      if (typeof input.availabilityLabel === 'string') {
        existing.availabilityLabel = input.availabilityLabel.trim().slice(0, 120);
      }
      if (typeof input.conditions === 'string') existing.conditions = input.conditions.trim().slice(0, 400);
      if (typeof input.requiresSecretCode === 'boolean') existing.requiresSecretCode = input.requiresSecretCode;
      if (typeof input.secretCode === 'string') {
        const cleanCode = sanitizeCode(input.secretCode);
        if (existing.requiresSecretCode && cleanCode.length !== 4) {
          throw new Error('Le code secret doit contenir exactement 4 chiffres.');
        }
        existing.secretCode = cleanCode;
      }
      if (typeof input.rewardTitle === 'string') existing.rewardTitle = input.rewardTitle.trim().slice(0, 160);
      if (typeof input.rewardSubtitle === 'string') {
        existing.rewardSubtitle = input.rewardSubtitle.trim().slice(0, 500);
      }
      if (typeof input.rewardType === 'string') {
        existing.rewardType = input.rewardType as SurpriseRewardType;
      }
      if (input.rewardPoints !== undefined) {
        existing.rewardPoints =
          input.rewardPoints === null || input.rewardPoints === ('' as any)
            ? null
            : Math.max(0, Math.round(Number(input.rewardPoints)));
      }
      if (input.eventId !== undefined) {
        existing.eventId = input.eventId ? String(input.eventId).trim() : null;
      }
      if (input.stockLimit !== undefined) {
        existing.stockLimit = parseOptPositiveInt(input.stockLimit);
      }
      if (input.maxPerUser !== undefined) {
        existing.maxPerUser = parseOptPositiveInt(input.maxPerUser) ?? 1;
      }
      if (input.startsAt !== undefined) existing.startsAt = input.startsAt || null;
      if (input.endsAt !== undefined) existing.endsAt = input.endsAt || null;
      existing.status = safeStatus;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_surprise', 'club_surprise', existing.id, {
        title: existing.title,
        status: existing.status,
      });
      this.persist();
      return existing;
    }

    const title = String(input.title || '').trim();
    if (!title) throw new Error('Le nom de la surprise est requis.');
    const requiresSecretCode = Boolean(input.requiresSecretCode);
    const cleanCode = sanitizeCode(input.secretCode);
    if (requiresSecretCode && cleanCode.length !== 4) {
      throw new Error('Le code secret doit contenir exactement 4 chiffres.');
    }

    const created: ClubSurpriseItem = {
      id: `sur_${crypto.randomBytes(6).toString('hex')}`,
      internalName: String(input.internalName || '').trim().slice(0, 120),
      title: title.slice(0, 120),
      description: String(input.description || '').trim().slice(0, 800),
      natureLabel: String(input.natureLabel || '').trim().slice(0, 100),
      coverUrl: String(input.coverUrl || '').trim().slice(0, 600),
      teaserCoverUrl: String(input.teaserCoverUrl || '').trim().slice(0, 600),
      revealStyle: safeRevealStyle,
      availabilityLabel: String(input.availabilityLabel || '').trim().slice(0, 120),
      conditions: String(input.conditions || '').trim().slice(0, 400),
      requiresSecretCode,
      secretCode: requiresSecretCode ? cleanCode : '',
      rewardType: (input.rewardType as SurpriseRewardType) || 'exclusive_surprise',
      rewardPoints:
        input.rewardPoints !== undefined && input.rewardPoints !== null && input.rewardPoints !== ('' as any)
          ? Math.max(0, Math.round(Number(input.rewardPoints)))
          : null,
      rewardTitle: String(input.rewardTitle || '').trim().slice(0, 160),
      rewardSubtitle: String(input.rewardSubtitle || '').trim().slice(0, 500),
      eventId: input.eventId ? String(input.eventId).trim() : null,
      stockLimit: parseOptPositiveInt(input.stockLimit),
      claimedCount: 0,
      maxPerUser: parseOptPositiveInt(input.maxPerUser) ?? 1,
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      status: safeStatus,
      createdAt: now,
      updatedAt: now,
    };
    this.store.clubSurprises.unshift(created);
    this.recordAudit(actorEmail, 'create_surprise', 'club_surprise', created.id, {
      title: created.title,
      status: created.status,
    });
    this.persist();
    return created;
  }

  public adminDeleteSurprise(actorEmail: string, surpriseId: string): boolean {
    if (!Array.isArray(this.store.clubSurprises)) return false;
    const before = this.store.clubSurprises.length;
    this.store.clubSurprises = this.store.clubSurprises.filter((s) => s.id !== surpriseId);
    if (this.store.clubSurprises.length < before) {
      this.recordAudit(actorEmail, 'delete_surprise', 'club_surprise', surpriseId);
      this.persist();
      return true;
    }
    return false;
  }

  public adminSaveFlashSale(
    actorEmail: string,
    input: Partial<ClubFlashSaleItem> & { id?: string }
  ): ClubFlashSaleItem {
    if (!Array.isArray(this.store.clubFlashSales)) this.store.clubFlashSales = [];
    const now = new Date().toISOString();
    const existing = input.id ? this.store.clubFlashSales.find((f) => f.id === input.id) : undefined;
    const validStatuses: Array<ClubFlashSaleItem['status']> = ['draft', 'published', 'archived'];
    const safeStatus =
      input.status && validStatuses.includes(input.status) ? input.status : existing?.status || 'draft';

    const sanitizeUrl = (url?: string | null) => {
      const clean = String(url || '').trim().slice(0, 600);
      if (!clean) return '';
      if (clean.startsWith('https://') || clean.startsWith('http://') || clean.startsWith('/')) {
        return clean;
      }
      return '';
    };

    const parseOptionalNum = (val: unknown, min = 0): number | null => {
      if (val === undefined || val === null || val === '') return null;
      const num = Number(val);
      if (!Number.isFinite(num)) return null;
      return Math.max(min, Math.round(num));
    };

    const normalizeDiscount = (
      discountType: 'percentage' | 'fixed' | undefined,
      discountValue: number | null,
      originalPrice: number | null,
      explicitPromo: number | null
    ) => {
      let safeValue = discountValue;
      if (discountType === 'percentage' && safeValue !== null) {
        safeValue = Math.min(100, Math.max(1, safeValue));
      } else if (discountType === 'fixed' && safeValue !== null) {
        safeValue = Math.max(0, safeValue);
        if (originalPrice !== null) safeValue = Math.min(originalPrice, safeValue);
      }
      const computedPromo = this.computePromotionalUnitPrice({
        originalPrice,
        discountType,
        discountValue: safeValue,
        explicitPromotionalPrice: explicitPromo,
      });
      return { discountValue: safeValue, promotionalPrice: computedPromo };
    };

    if (existing) {
      if (typeof input.title === 'string' && input.title.trim()) existing.title = input.title.trim().slice(0, 120);
      if (typeof input.description === 'string') existing.description = input.description.trim().slice(0, 800);
      if (typeof input.coverUrl === 'string') existing.coverUrl = input.coverUrl.trim().slice(0, 600);
      if (input.flashMode === 'exchange' || input.flashMode === 'unlock') {
        existing.flashMode = input.flashMode;
      }
      if (input.pointsCost !== undefined) {
        existing.pointsCost = parseOptionalNum(input.pointsCost, 0) ?? 0;
      }
      if (input.cashComplementAmount !== undefined) {
        existing.cashComplementAmount = parseOptionalNum(input.cashComplementAmount, 0) ?? 0;
      }
      if (typeof input.priceLabel === 'string') existing.priceLabel = input.priceLabel.trim().slice(0, 120);
      if (input.originalPrice !== undefined) existing.originalPrice = parseOptionalNum(input.originalPrice, 0);
      if (input.discountType === 'percentage' || input.discountType === 'fixed') {
        existing.discountType = input.discountType;
      }
      if (input.discountValue !== undefined) existing.discountValue = parseOptionalNum(input.discountValue, 0);
      if (input.priceAmount !== undefined) {
        existing.priceAmount = parseOptionalNum(input.priceAmount, 0);
      }
      if (input.promotionalPrice !== undefined) {
        existing.promotionalPrice = parseOptionalNum(input.promotionalPrice, 0);
      }
      const normalized = normalizeDiscount(
        existing.discountType,
        existing.discountValue ?? null,
        existing.originalPrice ?? null,
        existing.promotionalPrice ?? existing.priceAmount ?? null
      );
      existing.discountValue = normalized.discountValue;
      existing.promotionalPrice = normalized.promotionalPrice;
      if (normalized.promotionalPrice !== null) {
        existing.priceAmount = normalized.promotionalPrice;
      }
      if (typeof input.currency === 'string' && input.currency.trim()) {
        existing.currency = input.currency.trim().slice(0, 12);
      }
      if (input.stockLimit !== undefined) {
        existing.stockLimit = parseOptionalNum(input.stockLimit, 1);
      }
      if (input.maxPerUser !== undefined) {
        existing.maxPerUser = parseOptionalNum(input.maxPerUser, 1);
      }
      if (typeof input.availabilityLabel === 'string') {
        existing.availabilityLabel = input.availabilityLabel.trim().slice(0, 120);
      }
      if (typeof input.conditions === 'string') existing.conditions = input.conditions.trim().slice(0, 400);
      if (typeof input.actionLabel === 'string') existing.actionLabel = input.actionLabel.trim().slice(0, 60);
      if (input.actionUrl !== undefined) existing.actionUrl = sanitizeUrl(input.actionUrl);
      if (input.eventId !== undefined) existing.eventId = input.eventId ? String(input.eventId).trim() : null;
      if (input.ticketCategoryId !== undefined) {
        existing.ticketCategoryId = input.ticketCategoryId ? String(input.ticketCategoryId).trim() : null;
      }
      if (typeof input.ticketCategoryName === 'string') {
        existing.ticketCategoryName = input.ticketCategoryName.trim().slice(0, 100);
      }
      if (input.visibility === 'public' || input.visibility === 'members') {
        existing.visibility = input.visibility;
      }
      if (typeof input.isFeatured === 'boolean') {
        existing.isFeatured = input.isFeatured;
      }
      if (input.startsAt !== undefined) existing.startsAt = input.startsAt || null;
      if (input.endsAt !== undefined) existing.endsAt = input.endsAt || null;
      existing.status = safeStatus;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_flash_sale', 'club_flash_sale', existing.id, {
        title: existing.title,
        status: existing.status,
        flashMode: existing.flashMode || 'exchange',
        pointsCost: existing.pointsCost || 0,
      });
      this.persist();
      return existing;
    }

    const title = String(input.title || '').trim();
    if (!title) throw new Error('Le nom de la vente flash est requis.');

    const originalPrice = parseOptionalNum(input.originalPrice, 0);
    const discountType: 'percentage' | 'fixed' | undefined =
      input.discountType === 'percentage' || input.discountType === 'fixed'
        ? input.discountType
        : undefined;
    const rawDiscountValue = parseOptionalNum(input.discountValue, 0);
    const rawPromo = parseOptionalNum(input.promotionalPrice ?? input.priceAmount, 0);
    const normalized = normalizeDiscount(discountType, rawDiscountValue, originalPrice, rawPromo);
    const flashMode: 'exchange' | 'unlock' = input.flashMode === 'unlock' ? 'unlock' : 'exchange';
    const pointsCost = parseOptionalNum(input.pointsCost, 0) ?? 0;
    const cashComplementAmount = parseOptionalNum(input.cashComplementAmount, 0) ?? 0;

    const created: ClubFlashSaleItem = {
      id: `fls_${crypto.randomBytes(6).toString('hex')}`,
      title: title.slice(0, 120),
      description: String(input.description || '').trim().slice(0, 800),
      coverUrl: String(input.coverUrl || '').trim().slice(0, 600),
      flashMode,
      pointsCost,
      cashComplementAmount,
      priceLabel: String(input.priceLabel || '').trim().slice(0, 120),
      priceAmount: normalized.promotionalPrice,
      originalPrice,
      promotionalPrice: normalized.promotionalPrice,
      discountType,
      discountValue: normalized.discountValue,
      currency: String(input.currency || 'FCFA').trim().slice(0, 12),
      stockLimit: parseOptionalNum(input.stockLimit, 1),
      claimedCount: 0,
      maxPerUser: parseOptionalNum(input.maxPerUser, 1),
      isFeatured: Boolean(input.isFeatured),
      availabilityLabel: String(input.availabilityLabel || '').trim().slice(0, 120),
      conditions: String(input.conditions || '').trim().slice(0, 400),
      actionLabel: String(input.actionLabel || (flashMode === 'unlock' ? 'Débloquer l’offre' : 'Obtenir')).trim().slice(0, 60),
      actionUrl: sanitizeUrl(input.actionUrl),
      eventId: input.eventId ? String(input.eventId).trim() : null,
      ticketCategoryId: input.ticketCategoryId ? String(input.ticketCategoryId).trim() : null,
      ticketCategoryName: String(input.ticketCategoryName || '').trim().slice(0, 100),
      visibility: input.visibility === 'public' ? 'public' : 'members',
      startsAt: input.startsAt || null,
      endsAt: input.endsAt || null,
      status: safeStatus,
      createdAt: now,
      updatedAt: now,
    };
    this.store.clubFlashSales.unshift(created);
    this.recordAudit(actorEmail, 'create_flash_sale', 'club_flash_sale', created.id, {
      title: created.title,
      status: created.status,
    });
    this.persist();
    return created;
  }

  public adminDeleteFlashSale(actorEmail: string, flashSaleId: string): boolean {
    if (!Array.isArray(this.store.clubFlashSales)) return false;
    const before = this.store.clubFlashSales.length;
    this.store.clubFlashSales = this.store.clubFlashSales.filter((f) => f.id !== flashSaleId);
    if (this.store.clubFlashSales.length < before) {
      this.recordAudit(actorEmail, 'delete_flash_sale', 'club_flash_sale', flashSaleId);
      this.persist();
      return true;
    }
    return false;
  }

  // ============================================================================
  // ADMIN MANUAL GIFT POINTS ATTRIBUTION (SÉCURISÉ & IDEMPOTENT)
  // ============================================================================
  public adminSearchMembers(query: string) {
    const q = String(query || '').trim().toLowerCase();
    const list = this.store.memberProfiles
      .filter((m) => {
        if (!q) return true;
        return (
          String(m.email || '').toLowerCase().includes(q) ||
          String(m.displayName || '').toLowerCase().includes(q) ||
          String(m.name || '').toLowerCase().includes(q) ||
          String(m.firstName || '').toLowerCase().includes(q) ||
          String(m.lastName || '').toLowerCase().includes(q) ||
          String(m.userId || '').toLowerCase().includes(q) ||
          String(m.referralCode || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 40)
      .map((m) => {
        const bal = this.computeBalance(m.email);
        return {
          userId: m.userId || null,
          email: m.email,
          name: m.displayName || m.name || m.email.split('@')[0],
          firstName: m.firstName || '',
          lastName: m.lastName || '',
          avatarUrl: m.avatarUrl || null,
          referralCode: m.referralCode,
          balance: bal.balance,
          earned: bal.earned,
        };
      });
    return list;
  }

  public adminAwardManualGiftPoints(params: {
    actorEmail: string;
    recipientEmail: string;
    recipientName?: string;
    recipientUserId?: string;
    points: number;
    reason?: string;
    idempotencyKey?: string;
    notify?: boolean;
  }): {
    created: boolean;
    transaction: LoyaltyTransaction;
    balance: number;
    notification: MemberNotification | null;
    recipient: { email: string; name: string; userId?: string };
  } {
    const recipientEmail = normalizeEmail(params.recipientEmail);
    if (!recipientEmail || !recipientEmail.includes('@')) {
      throw new Error('Adresse e-mail du membre destinataire invalide.');
    }
    const points = Math.round(Number(params.points));
    if (!Number.isFinite(points) || points <= 0 || points > 1000000) {
      throw new Error('Le nombre de Gift Points doit être un entier positif (1 à 1 000 000).');
    }

    const profile = this.ensureMemberProfile({
      email: recipientEmail,
      name: params.recipientName,
      userId: params.recipientUserId,
    });

    const cleanReason =
      String(params.reason || '').trim().slice(0, 240) || 'Attribution spéciale LUMAREEL';
    const idempotencyKey =
      String(params.idempotencyKey || '').trim().slice(0, 120) ||
      `manual_gp:${recipientEmail}:${points}:${crypto.randomBytes(6).toString('hex')}`;

    const award = this.awardPoints({
      email: recipientEmail,
      userId: profile.userId || params.recipientUserId,
      points,
      reason: cleanReason,
      source: 'admin_manual',
      triggerRef: idempotencyKey,
      idempotencyKey,
      transactionType: 'bonus',
      metadata: {
        actorEmail: normalizeEmail(params.actorEmail),
        manualAttribution: true,
        reason: cleanReason,
      },
      notify: false,
    });

    let notification: MemberNotification | null = null;
    if (award.created && params.notify !== false) {
      notification = this.pushNotification({
        email: recipientEmail,
        type: 'points',
        title: `+${points.toLocaleString('fr-FR')} Gift Points reçus`,
        body: `Vous avez reçu +${points.toLocaleString('fr-FR')} Gift Points — ${cleanReason}.`,
        linkPage: 'rewards',
        dedupKey: `manual_gp_notif:${award.transaction.id}`,
        metadata: {
          transactionId: award.transaction.id,
          points,
          reason: cleanReason,
        },
      });
    }

    if (award.created) {
      this.recordAudit(params.actorEmail, 'admin_award_manual_gift_points', 'loyalty_transaction', award.transaction.id, {
        recipientEmail,
        points,
        reason: cleanReason,
      });
    }

    return {
      created: award.created,
      transaction: award.transaction,
      balance: this.computeBalance(recipientEmail).balance,
      notification,
      recipient: {
        email: profile.email,
        name: profile.displayName || profile.name || profile.email.split('@')[0],
        userId: profile.userId,
      },
    };
  }

  // ============================================================================
  // BACKSTAGE ASSOCIATED PHOTO GALLERIES
  // ============================================================================
  public getBackstageGallery(videoId: string): BackstageGalleryPhotoItem[] {
    if (!this.store.backstageGalleries || typeof this.store.backstageGalleries !== 'object') {
      this.store.backstageGalleries = {};
    }
    const list = this.store.backstageGalleries[videoId] || [];
    return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  public getAllBackstageGalleries(): Record<string, BackstageGalleryPhotoItem[]> {
    return this.store.backstageGalleries || {};
  }

  public saveBackstageGallery(
    actorEmail: string,
    videoId: string,
    photos: Array<{
      id?: string;
      photoUrl: string;
      storagePath?: string | null;
      caption?: string;
      sortOrder?: number;
      isCover?: boolean;
    }>
  ): BackstageGalleryPhotoItem[] {
    const cleanVideoId = String(videoId || '').trim();
    if (!cleanVideoId) throw new Error('Identifiant vidéo requis.');
    if (!this.store.backstageGalleries || typeof this.store.backstageGalleries !== 'object') {
      this.store.backstageGalleries = {};
    }
    const now = new Date().toISOString();
    const cleaned: BackstageGalleryPhotoItem[] = (Array.isArray(photos) ? photos : [])
      .map((p, idx) => ({
        id: p.id && String(p.id).trim() ? String(p.id).trim() : `bg_${crypto.randomBytes(5).toString('hex')}`,
        videoId: cleanVideoId,
        photoUrl: String(p.photoUrl || '').trim().slice(0, 800),
        storagePath: p.storagePath ? String(p.storagePath).trim().slice(0, 500) : null,
        caption: String(p.caption || '').trim().slice(0, 220),
        sortOrder: Number.isFinite(Number(p.sortOrder)) ? Number(p.sortOrder) : idx,
        isCover: Boolean(p.isCover),
        createdAt: now,
      }))
      .filter((p) => Boolean(p.photoUrl));

    this.store.backstageGalleries[cleanVideoId] = cleaned;
    this.recordAudit(actorEmail, 'save_backstage_gallery', 'backstage_gallery', cleanVideoId, {
      photoCount: cleaned.length,
    });
    this.persist();
    return cleaned;
  }

  // ============================================================================
  // SOUVENIRS: ARTISTS & VENUES (RELATIONAL & REUSABLE)
  // ============================================================================
  public getSouvenirArtists(includeDrafts = false): SouvenirArtistRecord[] {
    const list = Array.isArray(this.store.souvenirArtists) ? this.store.souvenirArtists : [];
    return list
      .filter((a) => includeDrafts || a.status === 'published')
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  public adminSaveSouvenirArtist(
    actorEmail: string,
    input: Partial<SouvenirArtistRecord> & { id?: string }
  ): SouvenirArtistRecord {
    if (!Array.isArray(this.store.souvenirArtists)) this.store.souvenirArtists = [];
    const now = new Date().toISOString();
    const existing = input.id
      ? this.store.souvenirArtists.find((a) => a.id === input.id)
      : undefined;
    const validStatuses: Array<SouvenirArtistRecord['status']> = ['draft', 'published', 'archived'];
    const safeStatus =
      input.status && validStatuses.includes(input.status)
        ? input.status
        : existing?.status || 'published';

    if (existing) {
      if (typeof input.name === 'string' && input.name.trim()) {
        existing.name = input.name.trim().slice(0, 120);
        existing.slug = makeSlug(existing.name);
      }
      if (typeof input.coverUrl === 'string') existing.coverUrl = input.coverUrl.trim().slice(0, 800);
      if (input.coverStoragePath !== undefined) {
        existing.coverStoragePath = input.coverStoragePath ? String(input.coverStoragePath).trim() : null;
      }
      if (typeof input.bio === 'string') existing.bio = input.bio.trim().slice(0, 800);
      existing.status = safeStatus;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_souvenir_artist', 'souvenir_artist', existing.id, {
        name: existing.name,
      });
      this.persist();
      return existing;
    }

    const name = String(input.name || '').trim();
    if (!name) throw new Error('Le nom de l’artiste est requis.');
    const created: SouvenirArtistRecord = {
      id: `art_${crypto.randomBytes(5).toString('hex')}`,
      slug: makeSlug(name),
      name: name.slice(0, 120),
      coverUrl: String(input.coverUrl || '').trim().slice(0, 800),
      coverStoragePath: input.coverStoragePath ? String(input.coverStoragePath).trim() : null,
      bio: String(input.bio || '').trim().slice(0, 800),
      status: safeStatus,
      createdAt: now,
      updatedAt: now,
    };
    this.store.souvenirArtists.unshift(created);
    this.recordAudit(actorEmail, 'create_souvenir_artist', 'souvenir_artist', created.id, {
      name: created.name,
    });
    this.persist();
    return created;
  }

  public adminDeleteSouvenirArtist(actorEmail: string, artistId: string): boolean {
    if (!Array.isArray(this.store.souvenirArtists)) return false;
    const before = this.store.souvenirArtists.length;
    this.store.souvenirArtists = this.store.souvenirArtists.filter((a) => a.id !== artistId);
    if (this.store.souvenirArtists.length < before) {
      this.recordAudit(actorEmail, 'delete_souvenir_artist', 'souvenir_artist', artistId);
      this.persist();
      return true;
    }
    return false;
  }

  public getSouvenirVenues(includeDrafts = false): SouvenirVenueRecord[] {
    const list = Array.isArray(this.store.souvenirVenues) ? this.store.souvenirVenues : [];
    return list
      .filter((v) => includeDrafts || v.status === 'published')
      .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  }

  public adminSaveSouvenirVenue(
    actorEmail: string,
    input: Partial<SouvenirVenueRecord> & { id?: string }
  ): SouvenirVenueRecord {
    if (!Array.isArray(this.store.souvenirVenues)) this.store.souvenirVenues = [];
    const now = new Date().toISOString();
    const existing = input.id
      ? this.store.souvenirVenues.find((v) => v.id === input.id)
      : undefined;
    const validStatuses: Array<SouvenirVenueRecord['status']> = ['draft', 'published', 'archived'];
    const safeStatus =
      input.status && validStatuses.includes(input.status)
        ? input.status
        : existing?.status || 'published';

    if (existing) {
      if (typeof input.name === 'string' && input.name.trim()) {
        existing.name = input.name.trim().slice(0, 140);
        existing.slug = makeSlug(existing.name);
      }
      if (typeof input.city === 'string') existing.city = input.city.trim().slice(0, 80);
      if (typeof input.country === 'string') existing.country = input.country.trim().slice(0, 80);
      if (typeof input.address === 'string') existing.address = input.address.trim().slice(0, 220);
      if (typeof input.coverUrl === 'string') existing.coverUrl = input.coverUrl.trim().slice(0, 800);
      if (input.coverStoragePath !== undefined) {
        existing.coverStoragePath = input.coverStoragePath ? String(input.coverStoragePath).trim() : null;
      }
      if (typeof input.description === 'string') existing.description = input.description.trim().slice(0, 800);
      existing.status = safeStatus;
      existing.updatedAt = now;
      this.recordAudit(actorEmail, 'update_souvenir_venue', 'souvenir_venue', existing.id, {
        name: existing.name,
      });
      this.persist();
      return existing;
    }

    const name = String(input.name || '').trim();
    if (!name) throw new Error('Le nom du lieu est requis.');
    // Prevent duplicate venue by normalized name
    const existingByName = this.store.souvenirVenues.find(
      (v) => makeSlug(v.name) === makeSlug(name)
    );
    if (existingByName) {
      return this.adminSaveSouvenirVenue(actorEmail, { ...input, id: existingByName.id });
    }

    const created: SouvenirVenueRecord = {
      id: `ven_${crypto.randomBytes(5).toString('hex')}`,
      slug: makeSlug(name),
      name: name.slice(0, 140),
      city: String(input.city || '').trim().slice(0, 80),
      country: String(input.country || '').trim().slice(0, 80),
      address: String(input.address || '').trim().slice(0, 220),
      coverUrl: String(input.coverUrl || '').trim().slice(0, 800),
      coverStoragePath: input.coverStoragePath ? String(input.coverStoragePath).trim() : null,
      description: String(input.description || '').trim().slice(0, 800),
      status: safeStatus,
      createdAt: now,
      updatedAt: now,
    };
    this.store.souvenirVenues.unshift(created);
    this.recordAudit(actorEmail, 'create_souvenir_venue', 'souvenir_venue', created.id, {
      name: created.name,
    });
    this.persist();
    return created;
  }

  public adminDeleteSouvenirVenue(actorEmail: string, venueId: string): boolean {
    if (!Array.isArray(this.store.souvenirVenues)) return false;
    const before = this.store.souvenirVenues.length;
    this.store.souvenirVenues = this.store.souvenirVenues.filter((v) => v.id !== venueId);
    if (this.store.souvenirVenues.length < before) {
      this.recordAudit(actorEmail, 'delete_souvenir_venue', 'souvenir_venue', venueId);
      this.persist();
      return true;
    }
    return false;
  }

  // --- REWARDS AUTOMATION & ZERO-RESET INTEGRATION HELPERS ---
  public listAllLoyaltyAccountsForAutomation() {
    const emailSet = new Set<string>();
    for (const m of this.store.memberProfiles || []) {
      if (m.email) emailSet.add(normalizeEmail(m.email));
    }
    for (const tx of this.store.loyaltyTransactions || []) {
      if (tx.userEmail) emailSet.add(normalizeEmail(tx.userEmail));
    }

    const result: Array<{
      email: string;
      userId?: string;
      name: string;
      birthDate?: string | null;
      notificationPreferences: MemberNotificationPreferences;
      balance: number;
      earned: number;
      spent: number;
      transactionCount: number;
      attendanceCount: number;
      referralsCount: number;
      validatedReferralsCount: number;
      lastActivityAt: string | null;
      createdAt: string | null;
    }> = [];

    for (const email of emailSet) {
      const profile = this.store.memberProfiles.find((m) => m.userKey === email);
      const bal = this.computeBalance(email);
      const txs = (this.store.loyaltyTransactions || []).filter((t) => t.userKey === email);
      const attendanceCount = txs.filter(
        (t) =>
          t.status === 'confirmed' &&
          (t.actionType === 'event_attendance' ||
            t.actionType === 'concert_attendance' ||
            t.source === 'event_attendance' ||
            t.source === 'concert_attendance')
      ).length;
      const referralsCount = (this.store.loyaltyReferrals || []).filter(
        (r) => r.referrerKey === email
      ).length;
      const validatedReferralsCount = (this.store.loyaltyReferrals || []).filter(
        (r) => r.referrerKey === email && r.status === 'validated'
      ).length;
      const latestTx = txs
        .map((t) => t.createdAt)
        .filter(Boolean)
        .sort()
        .pop();

      result.push({
        email,
        userId: profile?.userId,
        name: profile?.displayName || profile?.name || email.split('@')[0],
        birthDate: profile?.birthDate || null,
        notificationPreferences: {
          ...DEFAULT_MEMBER_NOTIFICATION_PREFERENCES,
          ...(profile?.notificationPreferences || {}),
        },
        balance: bal.balance,
        earned: bal.earned,
        spent: bal.used,
        transactionCount: txs.length,
        attendanceCount,
        referralsCount,
        validatedReferralsCount,
        lastActivityAt: latestTx || profile?.updatedAt || profile?.createdAt || null,
        createdAt: profile?.createdAt || null,
      });
    }

    return result;
  }

  public getLegacyRedemptionsPendingReview(): LoyaltyRedemption[] {
    return (this.store.loyaltyRedemptions || []).filter(
      (r) => r.status === 'pending_admin_review'
    );
  }

  public pauseActiveRedemptionsForZeroReset(batchKey: string): {
    pausedCount: number;
    redemptions: LoyaltyRedemption[];
  } {
    const paused: LoyaltyRedemption[] = [];
    for (const r of this.store.loyaltyRedemptions || []) {
      if (r.status === 'active') {
        r.status = 'pending_admin_review';
        r.pausedByBatchKey = batchKey;
        r.reviewNote = `Mis en révision administrative lors de la remise à zéro (${batchKey})`;
        paused.push(r);
      }
    }
    if (paused.length > 0) {
      this.persist();
    }
    return { pausedCount: paused.length, redemptions: paused };
  }

  public decideLegacyRedemption(params: {
    redemptionId: string;
    decision: 'approve' | 'cancel';
    actorEmail: string;
    note?: string;
  }): LoyaltyRedemption {
    const target = (this.store.loyaltyRedemptions || []).find(
      (r) => r.id === params.redemptionId
    );
    if (!target) {
      throw new Error('Bon hérité introuvable.');
    }
    if (target.status !== 'pending_admin_review') {
      throw new Error(`Ce bon n’est plus en attente de révision (statut actuel : ${target.status}).`);
    }
    target.status = params.decision === 'approve' ? 'active' : 'cancelled';
    target.reviewNote =
      String(params.note || '').trim() ||
      (params.decision === 'approve'
        ? `Validé manuellement par ${params.actorEmail}`
        : `Annulé par ${params.actorEmail} suite à la remise à zéro`);

    this.recordAudit(
      params.actorEmail,
      params.decision === 'approve' ? 'approve_legacy_redemption' : 'cancel_legacy_redemption',
      'loyalty_redemption',
      target.id,
      { voucherCode: target.voucherCode, userEmail: target.userEmail, note: target.reviewNote }
    );
    this.persist();
    return target;
  }

  // --- READ-ONLY RECONCILIATION & BREAKDOWN HELPERS ---
  public getLoyaltySnapshotReadOnly() {
    return {
      memberProfiles: [...(this.store.memberProfiles || [])],
      transactions: [...(this.store.loyaltyTransactions || [])],
      referrals: [...(this.store.loyaltyReferrals || [])],
      redemptions: [...(this.store.loyaltyRedemptions || [])],
      materializedBalances: { ...(this.store.loyaltyMaterializedBalances || {}) },
    };
  }

  public computeBalanceBreakdown(email: string): {
    balance: number;
    earned: number;
    spent: number;
    cancelled: number;
    pending: number;
  } {
    const key = normalizeEmail(email);
    let earned = 0;
    let spent = 0;
    let cancelled = 0;
    let pending = 0;
    for (const tx of this.store.loyaltyTransactions || []) {
      if (tx.userKey !== key) continue;
      if (tx.status === 'pending') {
        pending += Math.abs(tx.points);
        continue;
      }
      if (tx.status === 'cancelled') {
        cancelled += Math.abs(tx.points);
        continue;
      }
      if (tx.status !== 'confirmed') continue;
      if (tx.points > 0) {
        earned += tx.points;
      } else {
        const abs = Math.abs(tx.points);
        if (tx.transactionType === 'reversal' || tx.transactionType === 'adjustment') {
          cancelled += abs;
        } else {
          spent += abs;
        }
      }
    }
    return {
      balance: Math.max(0, earned - spent - cancelled),
      earned,
      spent,
      cancelled,
      pending,
    };
  }
}

export const ecosystemService = new EcosystemService();

