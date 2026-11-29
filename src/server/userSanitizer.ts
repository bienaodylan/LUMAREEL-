import { db, isAdminEmail } from './db';
import { ecosystemService } from './ecosystemService';
import { validateRealEmail } from './emailValidator';
import { deleteUserFromSupabase, getSupabaseAdminClient, listUsersFromSupabase } from './supabaseBackend';

export type SanitizationReasonCode =
  | 'invalid_email'
  | 'placeholder_data'
  | 'unverified_account';

export interface SanitizationCandidate {
  id: string;
  email: string;
  username?: string;
  name?: string;
  emailVerified: boolean;
  sources: Array<'local' | 'supabase_db' | 'supabase_auth' | 'profile'>;
  reasonCodes: SanitizationReasonCode[];
  reasons: string[];
  createdAt?: string;
}

export interface SanitizationOptions {
  checkInvalidEmail?: boolean;
  checkPlaceholderData?: boolean;
  checkUnverified?: boolean;
  checkMx?: boolean;
}

export interface SanitizationPreviewResult {
  scannedCount: number;
  verifiedCount: number;
  flaggedCount: number;
  supabaseConnected: boolean;
  flagged: SanitizationCandidate[];
}

export interface SanitizationExecuteResult {
  scannedCount: number;
  deletedCount: number;
  remainingVerifiedCount: number;
  supabaseConnected: boolean;
  deletedUsers: SanitizationCandidate[];
}

const PLACEHOLDER_TOKENS = new Set([
  'test',
  'tester',
  'testing',
  'testuser',
  'test_user',
  'test123',
  'test1234',
  'demo',
  'demouser',
  'demo_user',
  'demo123',
  'fake',
  'fakeuser',
  'dummy',
  'placeholder',
  'sample',
  'example',
  'exemple',
  'asdf',
  'asdfgh',
  'qwerty',
  'azerty',
  'johndoe',
  'john_doe',
  'janedoe',
  'jane_doe',
  'foobar',
  'foo',
  'bar',
  'baz',
  'lorem',
  'ipsum',
  'user',
  'user1',
  'user123',
  'member',
  'membre',
  'guest',
  'invite',
  'temp',
  'tmp',
  'null',
  'undefined',
  'unknown',
  'anonymous',
  'anon',
  'none',
  'na',
  'xxx',
  'aaa',
  'abc',
  'abcd',
  '1234',
  '12345',
  '123456',
]);

const PLACEHOLDER_PATTERNS: RegExp[] = [
  /^(test|demo|fake|dummy|sample|placeholder|temp|tmp|user|guest)[-_.\d]*$/i,
  /^lorem\s*ipsum$/i,
  /^(john|jane)\s*doe$/i,
  /^(.)\1{4,}$/,
  /^(abc|qwe|aze|asd|123){2,}/i,
];

function normalizeToken(value?: string | null): string {
  return String(value || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const EXPLICIT_DUMMY_SEGMENTS = new Set([
  'placeholder',
  'dummy',
  'fake',
  'fakeuser',
  'testuser',
  'demouser',
  'lorem',
  'ipsum',
  'asdf',
  'asdfgh',
  'qwerty',
  'azerty',
]);

function isPlaceholderPhrase(raw: string): boolean {
  if (!raw) return false;
  if (PLACEHOLDER_TOKENS.has(raw) || PLACEHOLDER_PATTERNS.some((re) => re.test(raw))) {
    return true;
  }
  const segments = raw
    .split(/[\s._-]+/)
    .map((s) => s.replace(/\d+$/g, '').trim())
    .filter(Boolean);
  if (segments.length === 0) return true;
  // Flag if any segment is an unmistakable dummy marker (placeholder, dummy, fake, lorem, qwerty…)
  if (segments.some((seg) => EXPLICIT_DUMMY_SEGMENTS.has(seg))) {
    return true;
  }
  // Flag if every non-numeric segment is a placeholder token (e.g. "Test Demo", "demo_user_99", "test.guest")
  if (segments.every((seg) => PLACEHOLDER_TOKENS.has(seg))) {
    return true;
  }
  return false;
}

export function detectPlaceholderData(input: {
  email?: string;
  username?: string;
  name?: string;
}): string | null {
  const email = normalizeToken(input.email);
  const username = normalizeToken(input.username);
  const name = normalizeToken(input.name);
  const localPart = email.includes('@') ? email.split('@')[0] : email;
  const domain = email.includes('@') ? email.split('@')[1] : '';

  if (
    domain === 'membres.lumareel.co' ||
    domain === 'example.com' ||
    domain === 'example.org' ||
    domain === 'example.net' ||
    domain === 'test.com' ||
    domain === 'fake.com' ||
    domain === 'localhost' ||
    domain.endsWith('.test') ||
    domain.endsWith('.invalid') ||
    domain.endsWith('.example')
  ) {
    return `Domaine fictif ou interne détecté (${domain})`;
  }

  if (isPlaceholderPhrase(localPart)) {
    return `Identifiant e-mail fictif / test (« ${localPart} »)`;
  }

  if (!username && !name) {
    return 'Nom d’utilisateur et nom complet manquants';
  }

  if (username) {
    if (username.length < 2) {
      return 'Nom d’utilisateur trop court / incomplet';
    }
    if (isPlaceholderPhrase(username)) {
      return `Nom d’utilisateur générique ou fictif (« ${username} »)`;
    }
  }

  if (name) {
    if (name.length < 2) {
      return 'Nom d’affichage incomplet';
    }
    if (isPlaceholderPhrase(name)) {
      return `Nom d’affichage fictif / placeholder (« ${name} »)`;
    }
  }

  return null;
}

interface UnifiedAccountRecord {
  id: string;
  email: string;
  username?: string;
  name?: string;
  emailVerified: boolean;
  createdAt?: string;
  sources: Set<'local' | 'supabase_db' | 'supabase_auth' | 'profile'>;
}

async function collectAllUnifiedAccounts(): Promise<{
  accounts: UnifiedAccountRecord[];
  supabaseConnected: boolean;
}> {
  const byEmail = new Map<string, UnifiedAccountRecord>();

  const upsertRecord = (entry: {
    id: string;
    email: string;
    username?: string;
    name?: string;
    emailVerified: boolean;
    createdAt?: string;
    source: 'local' | 'supabase_db' | 'supabase_auth' | 'profile';
  }) => {
    const cleanEmail = String(entry.email || '').trim().toLowerCase();
    const key = cleanEmail || `id:${entry.id}`;
    const existing = byEmail.get(key);
    if (!existing) {
      byEmail.set(key, {
        id: entry.id,
        email: cleanEmail,
        username: entry.username,
        name: entry.name,
        emailVerified: entry.emailVerified,
        createdAt: entry.createdAt,
        sources: new Set([entry.source]),
      });
      return;
    }
    existing.sources.add(entry.source);
    if (!existing.username && entry.username) existing.username = entry.username;
    if (!existing.name && entry.name) existing.name = entry.name;
    // Supabase Auth is the strictest source of truth for verification when present
    if (entry.source === 'supabase_auth') {
      existing.id = entry.id;
      existing.emailVerified = entry.emailVerified;
    } else if (!existing.sources.has('supabase_auth')) {
      existing.emailVerified = existing.emailVerified && entry.emailVerified;
    }
  };

  // 1. Local Express DB users
  for (const u of db.getAllUsers()) {
    upsertRecord({
      id: u.id,
      email: u.email,
      username: u.username,
      name: u.name,
      emailVerified: Boolean(u.emailVerified),
      createdAt: u.createdAt,
      source: 'local',
    });
  }

  // 2. Ecosystem member profiles
  for (const memberEmail of ecosystemService.getMemberEmails()) {
    upsertRecord({
      id: `profile:${memberEmail}`,
      email: memberEmail,
      emailVerified: true,
      source: 'profile',
    });
  }

  // 3. Supabase public.users + Supabase Auth (when service key is available)
  let supabaseConnected = false;
  const adminClient = getSupabaseAdminClient();
  if (adminClient) {
    try {
      const supaUsers = await listUsersFromSupabase();
      supabaseConnected = true;
      for (const su of supaUsers) {
        upsertRecord({
          id: su.id,
          email: su.email,
          username: su.username,
          name: su.name,
          emailVerified: Boolean(su.emailVerified),
          createdAt: su.createdAt,
          source: 'supabase_db',
        });
      }

      const { data: authList, error: authErr } = await adminClient.auth.admin.listUsers({
        page: 1,
        perPage: 1000,
      });
      if (!authErr && Array.isArray(authList?.users)) {
        supabaseConnected = true;
        for (const au of authList.users) {
          upsertRecord({
            id: au.id,
            email: au.email || '',
            username: typeof au.user_metadata?.username === 'string' ? au.user_metadata.username : undefined,
            name: typeof au.user_metadata?.name === 'string' ? au.user_metadata.name : undefined,
            emailVerified: Boolean(au.email_confirmed_at),
            createdAt: au.created_at,
            source: 'supabase_auth',
          });
        }
      }
    } catch (err: any) {
      console.warn('[UserSanitizer] Lecture Supabase échouée :', err?.message || err);
    }
  }

  return {
    accounts: Array.from(byEmail.values()),
    supabaseConnected,
  };
}

export async function previewUserSanitization(
  options: SanitizationOptions = {}
): Promise<SanitizationPreviewResult> {
  const checkInvalidEmail = options.checkInvalidEmail !== false;
  const checkPlaceholderData = options.checkPlaceholderData !== false;
  const checkUnverified = options.checkUnverified !== false;
  const checkMx = options.checkMx !== false;

  const { accounts, supabaseConnected } = await collectAllUnifiedAccounts();
  const flagged: SanitizationCandidate[] = [];

  for (const acc of accounts) {
    if (isAdminEmail(acc.email)) continue;

    const reasonCodes: SanitizationReasonCode[] = [];
    const reasons: string[] = [];

    if (checkInvalidEmail) {
      const emailCheck = await validateRealEmail(acc.email || '', { checkMx });
      if (!emailCheck.valid) {
        reasonCodes.push('invalid_email');
        reasons.push(emailCheck.error || 'Format d’adresse e-mail invalide ou domaine sans serveur mail (MX)');
      }
    }

    if (checkPlaceholderData) {
      const placeholderReason = detectPlaceholderData({
        email: acc.email,
        username: acc.username,
        name: acc.name,
      });
      if (placeholderReason) {
        reasonCodes.push('placeholder_data');
        reasons.push(placeholderReason);
      }
    }

    if (checkUnverified && !acc.emailVerified) {
      reasonCodes.push('unverified_account');
      reasons.push('Adresse e-mail non vérifiée');
    }

    if (reasonCodes.length > 0) {
      flagged.push({
        id: acc.id,
        email: acc.email,
        username: acc.username,
        name: acc.name,
        emailVerified: acc.emailVerified,
        sources: Array.from(acc.sources),
        reasonCodes,
        reasons,
        createdAt: acc.createdAt,
      });
    }
  }

  return {
    scannedCount: accounts.length,
    verifiedCount: Math.max(0, accounts.length - flagged.length),
    flaggedCount: flagged.length,
    supabaseConnected,
    flagged,
  };
}

export async function executeUserSanitization(
  actorEmail: string,
  options: SanitizationOptions = {}
): Promise<SanitizationExecuteResult> {
  const preview = await previewUserSanitization(options);
  const deletedUsers: SanitizationCandidate[] = [];

  for (const candidate of preview.flagged) {
    if (isAdminEmail(candidate.email)) continue;

    let deletedAnywhere = false;
    if (candidate.email) {
      const localDel = db.deleteUser(candidate.email);
      if (localDel.success) deletedAnywhere = true;
      ecosystemService.deleteMemberByEmail(candidate.email);
    }
    if (!deletedAnywhere && candidate.id && !candidate.id.startsWith('profile:')) {
      const localById = db.deleteUser(candidate.id);
      if (localById.success) deletedAnywhere = true;
    }

    const supaDel = await deleteUserFromSupabase(candidate.email || candidate.id);
    if (supaDel) deletedAnywhere = true;

    if (deletedAnywhere || candidate.sources.includes('profile')) {
      deletedUsers.push(candidate);
    }
  }

  if (deletedUsers.length > 0) {
    db.recordActivityLog({
      type: 'users_purged_invalid',
      target: `${deletedUsers.length} compte(s) assaini(s)`,
      actor: actorEmail || 'Administrateur',
      summary: `Assainissement utilisateurs : ${deletedUsers.length} compte(s) invalide(s)/fictif(s) supprimé(s) (${deletedUsers
        .slice(0, 3)
        .map((u) => u.email || u.id)
        .join(', ')}${deletedUsers.length > 3 ? '…' : ''})`,
      metadata: {
        deletedCount: deletedUsers.length,
        supabaseConnected: preview.supabaseConnected,
      },
    });
  }

  return {
    scannedCount: preview.scannedCount,
    deletedCount: deletedUsers.length,
    remainingVerifiedCount: Math.max(0, preview.scannedCount - deletedUsers.length),
    supabaseConnected: preview.supabaseConnected,
    deletedUsers,
  };
}
