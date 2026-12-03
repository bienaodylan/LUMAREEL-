import assert from 'node:assert/strict';
import {
  clearStoredMemberCard,
  isActiveBlackCard,
  loadStoredMemberCard,
  saveStoredMemberCard,
} from '../src/utils/memberCardStorage';
import { MembershipCard } from '../src/types';

// Minimal in-memory localStorage shim for Node testing
const store = new Map<string, string>();
(globalThis as any).window = {
  localStorage: {
    getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => {
      store.clear();
    },
  },
};

const futureIso = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const pastIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

const makeCard = (overrides: Partial<MembershipCard> = {}): MembershipCard => ({
  id: 'card_test_1',
  userId: 'usr_sub_1',
  planId: 'plan_founders_annual',
  editionId: 'ed_founders_2026',
  cardNumber: 'LMR-2026-0001',
  cardSequence: 1,
  cardholderName: 'ALICE SUBSCRIBER',
  cardholderEmail: 'alice@example.com',
  cardStatus: 'active',
  issuedAt: new Date().toISOString(),
  validFrom: new Date().toISOString(),
  expiresAt: futureIso,
  physicalCardStatus: 'in_production',
  qrToken: 'qr_token_test',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  ...overrides,
});

// 1. Active non-expired card is valid only for its owner email
const activeCard = makeCard();
assert.equal(isActiveBlackCard(activeCard), true, 'Active non-expired card must be valid');
saveStoredMemberCard(activeCard, 'alice@example.com');
assert.equal(
  loadStoredMemberCard('alice@example.com')?.cardNumber,
  'LMR-2026-0001',
  'Subscriber email must load own active card'
);

// 2. Logged-out users NEVER get cached Black Card
assert.equal(loadStoredMemberCard(null), null, 'Logged-out user (null) must not get cached card');
assert.equal(loadStoredMemberCard(''), null, 'Logged-out user (empty) must not get cached card');

// 3. Newly created / different account on the same browser NEVER inherits another user's Black Card
assert.equal(
  loadStoredMemberCard('newuser@example.com'),
  null,
  'New account with different email must not inherit cached Black Card'
);

// 4. Legacy storage record missing ownerEmail must NOT leak to unrelated accounts
store.set(
  'lumareel_active_black_card_v1',
  JSON.stringify({
    card: makeCard({ cardholderEmail: '' }),
    savedAt: new Date().toISOString(),
  })
);
assert.equal(
  loadStoredMemberCard('newuser@example.com'),
  null,
  'Record with missing ownerEmail/cardholderEmail must never match a new account'
);

// 5. Pending, suspended, revoked, and expired cards are rejected
for (const status of ['pending', 'suspended', 'revoked', 'expired'] as const) {
  const nonActiveCard = makeCard({ cardStatus: status });
  assert.equal(isActiveBlackCard(nonActiveCard), false, `Card with status ${status} must be rejected`);
  saveStoredMemberCard(nonActiveCard, 'alice@example.com');
  assert.equal(
    loadStoredMemberCard('alice@example.com'),
    null,
    `Card with status ${status} must not be persisted or returned`
  );
}

const expiredCard = makeCard({ cardStatus: 'active', expiresAt: pastIso });
assert.equal(isActiveBlackCard(expiredCard), false, 'Expired card must be rejected even if cardStatus is active');
saveStoredMemberCard(expiredCard, 'alice@example.com');
assert.equal(loadStoredMemberCard('alice@example.com'), null, 'Expired card must not be returned');

// 6. clearStoredMemberCard clears stored card completely
saveStoredMemberCard(activeCard, 'alice@example.com');
clearStoredMemberCard();
assert.equal(loadStoredMemberCard('alice@example.com'), null, 'Cleared card must return null');

console.log('ALL BLACK CARD ENTITLEMENT ASSERTIONS PASSED');
