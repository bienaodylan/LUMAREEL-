import { MembershipCard } from '../../types';

export type AccountSubPage =
  | 'menu'
  | 'my_page'
  | 'favorites'
  | 'community'
  | 'wallet'
  | 'surprises'
  | 'notifications'
  | 'settings'
  | 'sales_points'
  | 'support'
  | 'about';

export interface NotificationPreferences {
  ordersAndTickets: true;
  newEvents: boolean;
  favoriteArtistsAndEvents: boolean;
  flashSales: boolean;
  promotionsAndOffers: boolean;
  lumareelNews: boolean;
  clubAndBenefits: boolean;
}

export interface PrivacyPreferences {
  showDisplayNameInClub: boolean;
  personalizedRecommendations: boolean;
  allowOrganizerEventUpdates: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  ordersAndTickets: true,
  newEvents: true,
  favoriteArtistsAndEvents: true,
  flashSales: true,
  promotionsAndOffers: false,
  lumareelNews: true,
  clubAndBenefits: true,
};

export const DEFAULT_PRIVACY_PREFERENCES: PrivacyPreferences = {
  showDisplayNameInClub: true,
  personalizedRecommendations: true,
  allowOrganizerEventUpdates: true,
};

export interface MemberProfilePayload {
  userKey?: string;
  userId?: string;
  email: string;
  name: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  bio?: string;
  phone?: string;
  birthDate?: string | null;
  city?: string;
  avatarUrl?: string | null;
  avatarPath?: string | null;
  notificationPreferences?: NotificationPreferences;
  privacyPreferences?: PrivacyPreferences;
  deletionRequestedAt?: string | null;
  referralCode?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface MemberNotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  linkPage?: string;
  linkParams?: Record<string, string>;
  isRead: boolean;
  createdAt: string;
}

export interface MemberCollectionSummary {
  id: string;
  title: string;
  coverUrl: string;
  photoKeys: string[];
}

export interface SouvenirPhotoSummary {
  id: string;
  photoKey: string;
  photoUrl: string;
  title: string;
  artist?: string;
  eventTitle?: string;
}

export interface MemberHubData {
  success: boolean;
  profile: MemberProfilePayload;
  loyalty: { balance: number; earned: number; used: number };
  card: MembershipCard | null;
  notifications: MemberNotificationItem[];
  personalCollections: MemberCollectionSummary[];
  photosIndex?: SouvenirPhotoSummary[];
}

export type SupportCategory =
  | 'ticket_issue'
  | 'payment_issue'
  | 'order'
  | 'account'
  | 'lumareel_card'
  | 'gift_points'
  | 'other';

export interface MemberSupportRequestItem {
  id: string;
  userEmail: string;
  userName: string;
  category: SupportCategory;
  subject: string;
  orderReference?: string;
  message: string;
  status: 'received' | 'in_progress' | 'resolved' | 'closed';
  createdAt: string;
  updatedAt: string;
}

export function getDisplayInitials(name?: string | null, email?: string | null): string {
  const cleanName = String(name || '').trim();
  if (cleanName) {
    const parts = cleanName.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return cleanName.slice(0, 2).toUpperCase();
  }
  const cleanEmail = String(email || '').trim();
  if (cleanEmail) {
    return cleanEmail.slice(0, 2).toUpperCase();
  }
  return 'LM';
}

export function isSafeAvatarUrl(url?: string | null): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:image/')
  );
}
