export type RewardsTab =
  | 'hub'
  | 'points'
  | 'rewards'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'flash_sales'
  | 'gifts'
  | 'exchange'
  | 'referrals';

export type LoyaltySection =
  | 'hub'
  | 'points'
  | 'rewards'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'flash_sales';

export type SurpriseRewardType =
  | 'car'
  | 'concert_ticket'
  | 'vip_ticket'
  | 'backstage_access'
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

export interface LoyaltyReferral {
  id: string;
  refereeName: string;
  refereeEmail: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  createdAt: string;
  validatedAt?: string;
}

export interface ReferralStats {
  total?: number;
  totalInvited?: number;
  validated: number;
  pending: number;
  rejected?: number;
  conversionRate: number;
  pointsEarned?: number;
  refereeBonusPoints?: number;
}

export interface LoyaltyTransactionItem {
  id: string;
  points: number;
  reason: string;
  description?: string;
  source: string;
  actionType?: string;
  transactionType: 'credit' | 'debit' | 'reversal' | 'adjustment' | string;
  referenceId?: string | null;
  status?: 'validated' | 'pending' | 'reversed' | 'rejected' | string;
  createdAt: string;
  validatedAt?: string | null;
}

export interface LoyaltyRewardItem {
  id: string;
  title: string;
  description: string;
  category:
    | 'early_access'
    | 'backstage'
    | 'vip_upgrade'
    | 'gift_box'
    | 'meet_greet'
    | 'experience'
    | 'partner'
    | 'custom';
  pointsCost: number;
  stockLimit: number | null;
  redeemedCount: number;
  remainingStock: number | null;
  maxPerUser: number | null;
  userRedeemedCount?: number;
  userRedemptionsCount?: number;
  conditions: string;
  deliveryInstructions: string;
  coverUrl?: string;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'paused' | 'archived';
  isActive: boolean;
}

export interface LoyaltyRedemptionItem {
  id: string;
  rewardId: string;
  rewardTitle: string;
  pointsCost: number;
  voucherCode: string;
  status: 'active' | 'used' | 'cancelled' | string;
  createdAt: string;
}

export interface LoyaltyPolicySettings {
  pointsExpire: boolean;
  expiryDays?: number | null;
  expirationMonths?: number | null;
  cashConvertible: boolean;
  transferable: boolean;
  autoReverseOnRefund: boolean;
  referralRefereeWelcomePoints?: number;
  updatedAt?: string;
  updatedBy?: string | null;
}

export interface LoyaltyChallengeItem {
  id: string;
  title: string;
  description: string;
  conditions: string;
  points: number;
  challengeType?: 'task' | 'quiz' | 'poll' | 'prediction' | 'community';
  quizQuestions?: Array<{
    id: string;
    question: string;
    options: Array<{ id: string; text: string }>;
  }>;
  passingScore?: number;
  userScore?: number | null;
  ruleKey?: string | null;
  validationMode: 'automatic' | 'admin';
  status: 'draft' | 'active' | 'paused' | 'ended';
  startsAt: string | null;
  endsAt: string | null;
  userValidationStatus: 'pending' | 'validated' | 'rejected' | null;
  validatedAt: string | null;
}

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
  unlocked?: boolean;
  unlockedAt?: string | null;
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
}

export interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
  flashMode?: 'exchange' | 'unlock';
  pointsCost?: number;
  cashComplementAmount?: number | null;
  priceLabel: string;
  priceAmount: number | null;
  originalPrice?: number | null;
  promotionalPrice?: number | null;
  discountType?: 'percentage' | 'fixed';
  discountValue?: number | null;
  currency: string;
  availabilityLabel: string;
  conditions: string;
  actionLabel: string;
  actionUrl: string;
  eventId: string | null;
  ticketCategoryId?: string | null;
  ticketCategoryName?: string;
  stockLimit?: number | null;
  claimedCount?: number;
  remainingStock?: number | null;
  maxPerUser?: number | null;
  userClaimed?: boolean;
  userClaimedCount?: number;
  userClaimCode?: string | null;
  isFeatured?: boolean;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
  isUpcoming?: boolean;
}

export interface LoyaltyRule {
  key: string;
  label: string;
  description: string;
  points: number;
  maxPerUser?: number | null;
  dailyLimit?: number | null;
  isActive?: boolean;
}

export interface LoyaltyDashboardData {
  profile: {
    referralCode: string;
    name: string;
    displayName?: string;
    email: string;
  };
  balance: number;
  earned: number;
  spent?: number;
  transactions?: LoyaltyTransactionItem[];
  referralRulePoints: number;
  referralRefereePoints?: number;
  referralStats?: ReferralStats;
  referrals: LoyaltyReferral[];
  rewards?: LoyaltyRewardItem[];
  redemptions?: LoyaltyRedemptionItem[];
  flashClaims?: Array<{
    id: string;
    flashSaleId: string;
    flashSaleTitle?: string;
    claimCode: string;
    pointsSpent?: number;
    createdAt: string;
  }>;
  challenges: LoyaltyChallengeItem[];
  surprises: ClubSurpriseItem[];
  flashSales: ClubFlashSaleItem[];
  rules: LoyaltyRule[];
  policy?: LoyaltyPolicySettings;
}

export const isSafeMediaUrl = (url?: string | null): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
};
