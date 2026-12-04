/**
 * Réglementation & Gouvernance des Prix LUMARÉEL
 *
 * Garantit qu'aucun tarif (billetterie ou LUMARÉEL Black Card) ne puisse varier
 * silencieusement ou accidentellement sans déverrouillage, validation des bornes,
 * motif explicite et journalisation serveur.
 */

export const MIN_REGULATED_PRICE_FCFA = 500;
export const MAX_REGULATED_PRICE_FCFA = 5_000_000;
export const HIGH_INCREASE_WARNING_PERCENT = 20;
export const OFFICIAL_DEFAULT_BLACK_CARD_PRICE_FCFA = 50_000;

export interface PriceChangeAuthorization {
  confirmed: boolean;
  reason: string;
}

export interface PriceChangeDiff {
  itemId: string;
  itemLabel: string;
  oldPrice: number;
  newPrice: number;
  deltaAmount: number;
  deltaPercent: number;
  isHighIncrease: boolean;
}

export interface PriceAuditEntry {
  id: string;
  entityType: 'event_ticket' | 'membership_plan' | 'black_card_cms';
  entityId: string;
  itemLabel: string;
  oldPrice: number;
  newPrice: number;
  currency: string;
  deltaPercent: number;
  reason: string;
  actorEmail: string;
  createdAt: string;
}

export function validateRegulatedPrice(rawPrice: unknown): {
  valid: boolean;
  normalizedPrice: number;
  error?: string;
} {
  const num = Number(rawPrice);
  if (!Number.isFinite(num) || num <= 0) {
    return {
      valid: false,
      normalizedPrice: 0,
      error: 'Le tarif doit être un montant positif valide en FCFA.',
    };
  }
  const normalized = Math.round(num);
  if (Math.abs(num - normalized) > 0.001) {
    return {
      valid: false,
      normalizedPrice: normalized,
      error: 'Le tarif doit être un nombre entier en FCFA (sans décimales).',
    };
  }
  if (normalized < MIN_REGULATED_PRICE_FCFA) {
    return {
      valid: false,
      normalizedPrice: normalized,
      error: `Le tarif réglementé ne peut pas être inférieur à ${MIN_REGULATED_PRICE_FCFA.toLocaleString('fr-FR')} FCFA.`,
    };
  }
  if (normalized > MAX_REGULATED_PRICE_FCFA) {
    return {
      valid: false,
      normalizedPrice: normalized,
      error: `Le tarif réglementé ne peut pas dépasser ${MAX_REGULATED_PRICE_FCFA.toLocaleString('fr-FR')} FCFA.`,
    };
  }
  return { valid: true, normalizedPrice: normalized };
}

export function computePriceDeltaPercent(oldPrice: number, newPrice: number): number {
  if (!Number.isFinite(oldPrice) || oldPrice <= 0) return 0;
  return Number((((newPrice - oldPrice) / oldPrice) * 100).toFixed(2));
}

export function isValidPriceChangeReason(reason?: string | null): boolean {
  const clean = String(reason || '').trim();
  return clean.length >= 5 && clean.length <= 240;
}

export function detectEventPriceChanges(
  existingCategories: Array<{ id?: string; name?: string; price?: number }> = [],
  nextCategories: Array<{ id?: string; name?: string; price?: number }> = []
): PriceChangeDiff[] {
  const existingById = new Map<string, { id?: string; name?: string; price?: number }>();
  for (const cat of existingCategories) {
    if (cat?.id) existingById.set(String(cat.id), cat);
  }

  const diffs: PriceChangeDiff[] = [];
  nextCategories.forEach((nextCat, index) => {
    const idKey = nextCat?.id ? String(nextCat.id) : '';
    const existing = (idKey && existingById.get(idKey)) || existingCategories[index];
    if (!existing) return;

    const oldPrice = Math.round(Number(existing.price || 0));
    const newPrice = Math.round(Number(nextCat.price || 0));
    if (oldPrice !== newPrice) {
      const deltaAmount = newPrice - oldPrice;
      const deltaPercent = computePriceDeltaPercent(oldPrice, newPrice);
      diffs.push({
        itemId: idKey || `cat_${index}`,
        itemLabel: String(nextCat.name || existing.name || `Catégorie ${index + 1}`).trim(),
        oldPrice,
        newPrice,
        deltaAmount,
        deltaPercent,
        isHighIncrease: deltaPercent > HIGH_INCREASE_WARNING_PERCENT,
      });
    }
  });

  return diffs;
}

/**
 * Empêche toute incrémentation accidentelle d'un champ prix via la molette souris.
 */
export function preventNumberInputScroll(e: { currentTarget: HTMLInputElement }): void {
  e.currentTarget.blur();
}

/**
 * Empêche les incréments accidentels via les flèches Haut/Bas sur un champ prix.
 */
export function preventNumberInputArrowStep(e: { key: string; preventDefault: () => void }): void {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
  }
}
