export type RewardsTab =
  | 'hub'
  | 'challenges'
  | 'referral'
  | 'surprises'
  | 'flash_sales'
  | 'gifts'
  | 'points'
  | 'exchange'
  | 'rewards'
  | 'referrals';

export type LoyaltySection = 'hub' | 'challenges' | 'referral' | 'surprises' | 'flash_sales';

export type SurpriseRewardType =
  | 'concert_ticket'
  | 'vip_ticket'
  | 'backstage_access'
  | 'gift_points'
  | 'experience'
  | 'physical_gift'
  | 'exclusive_surprise'
  | 'partner_perk'
  | 'custom';

export interface LoyaltyReferral {
  id: string;
  refereeName: string;
  refereeEmail: string;
  status: 'pending' | 'verifying' | 'validated' | 'rejected';
  rewardPoints: number;
  createdAt: string;
  validatedAt?: string;
}

export interface LoyaltyTransactionItem {
  id: string;
  points: number;
  reason: string;
  source: string;
  transactionType: string;
  createdAt: string;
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
  title: string;
  description: string;
  natureLabel: string;
  coverUrl: string;
  availabilityLabel: string;
  conditions: string;
  requiresSecretCode?: boolean;
  unlocked?: boolean;
  unlockedAt?: string | null;
  rewardType?: SurpriseRewardType;
  rewardPoints?: number | null;
  rewardTitle?: string;
  rewardSubtitle?: string;
  startsAt: string | null;
  endsAt: string | null;
  status: 'draft' | 'published' | 'archived';
}

export interface ClubFlashSaleItem {
  id: string;
  title: string;
  description: string;
  coverUrl: string;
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
  referrals: LoyaltyReferral[];
  challenges: LoyaltyChallengeItem[];
  surprises: ClubSurpriseItem[];
  flashSales: ClubFlashSaleItem[];
  rules: LoyaltyRule[];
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
