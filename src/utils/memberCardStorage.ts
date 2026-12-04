import { MembershipCard } from '../types';

const STORAGE_KEY = 'lumareel_active_black_card_v1';

interface StoredMemberCardRecord {
  card: MembershipCard;
  ownerEmail: string;
  savedAt: string;
}

/**
 * Vérifie qu'une LUMARÉEL Black Card est réellement active et non expirée.
 * Un compte créé sans abonnement actif ou une carte en attente/suspendue/révoquée/expirée
 * retourne toujours false.
 */
export function isActiveBlackCard(card?: MembershipCard | null): card is MembershipCard {
  if (!card || !card.cardNumber) return false;
  const rawStatus = String(
    card.cardStatus || (card as unknown as { status?: string })?.status || ''
  )
    .trim()
    .toLowerCase();
  if (rawStatus !== 'active') return false;
  if (card.expiresAt) {
    const expiresMs = Date.parse(card.expiresAt);
    if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) return false;
  }
  return true;
}

export function saveStoredMemberCard(
  card: MembershipCard,
  ownerEmail?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const normalizedEmail = (ownerEmail || card?.cardholderEmail || '').trim().toLowerCase();
    if (!isActiveBlackCard(card) || !normalizedEmail) {
      clearStoredMemberCard();
      return;
    }
    const normalizedCard: MembershipCard = {
      ...card,
      cardStatus: 'active',
    };
    const record: StoredMemberCardRecord = {
      card: normalizedCard,
      ownerEmail: normalizedEmail,
      savedAt: new Date().toISOString(),
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function loadStoredMemberCard(userEmail?: string | null): MembershipCard | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const cleanUserEmail = (userEmail || '').trim().toLowerCase();
    if (!cleanUserEmail) return null;

    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredMemberCardRecord | MembershipCard;
    if (!parsed) return null;

    const record: StoredMemberCardRecord =
      'card' in parsed && parsed.card
        ? (parsed as StoredMemberCardRecord)
        : {
            card: parsed as MembershipCard,
            ownerEmail: ((parsed as MembershipCard).cardholderEmail || '').trim().toLowerCase(),
            savedAt: '',
          };

    if (!isActiveBlackCard(record.card)) {
      return null;
    }

    const cardEmail = (record.card.cardholderEmail || '').trim().toLowerCase();
    const ownerEmail = (record.ownerEmail || '').trim().toLowerCase();

    if (
      (ownerEmail && ownerEmail === cleanUserEmail) ||
      (cardEmail && cardEmail === cleanUserEmail)
    ) {
      return record.card;
    }

    return null;
  } catch {
    return null;
  }
}

export function clearStoredMemberCard(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
