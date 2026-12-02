import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  checkAccessRateLimit,
  createDeviceBindChallenge,
  evaluatePasswordStrength,
  hashAccessPassword,
  verifyAccessCsrf,
  verifyAccessPassword,
  verifyDeviceBindChallengeAndSignature,
} from '../api/_lib/accessAuth';
import { createAccessHandler } from '../api/access';

/**
 * In-memory relational Supabase-compatible table query builder
 * for deterministic, real end-to-end execution of api/access.ts handlers.
 */
class InMemorySupabase {
  tables: Record<string, any[]> = {
    users: [],
    events: [],
    access_gates: [],
    access_accounts: [],
    access_sessions: [],
    access_tokens: [],
    access_audit_logs: [],
    access_agent_invitations: [],
    access_agent_assignments: [],
    access_agent_devices: [],
    access_scan_logs: [],
  };

  from(table: string) {
    if (!this.tables[table]) this.tables[table] = [];
    const rows = this.tables[table];
    const filters: Array<(row: any) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
    let payload: any = null;
    let onConflictCols: string[] = [];
    let limitN: number | null = null;
    let expectSingle = false;
    let expectMaybeSingle = false;

    const applyFilters = (list: any[]) => list.filter((r) => filters.every((fn) => fn(r)));

    const execute = async (): Promise<{ data: any; error: any }> => {
      const nowIso = new Date().toISOString();

      if (op === 'insert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const inserted: any[] = [];
        for (const item of items) {
          if (table === 'access_accounts') {
            const dup = rows.find((r) => r.email === item.email);
            if (dup) return { data: null, error: { code: '23505', message: 'duplicate key' } };
          }
          const row = {
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || nowIso,
            updated_at: item.updated_at || nowIso,
            ...item,
          };
          rows.push(row);
          inserted.push({ ...row });
        }
        if (expectSingle) return { data: inserted[0] || null, error: null };
        if (expectMaybeSingle) return { data: inserted[0] || null, error: null };
        return { data: inserted, error: null };
      }

      if (op === 'upsert') {
        const items = Array.isArray(payload) ? payload : [payload];
        const resultRows: any[] = [];
        for (const item of items) {
          const existing =
            onConflictCols.length > 0
              ? rows.find((r) => onConflictCols.every((c) => r[c] === item[c]))
              : null;
          if (existing) {
            Object.assign(existing, item);
            resultRows.push({ ...existing });
          } else {
            const row = { id: item.id || crypto.randomUUID(), created_at: nowIso, ...item };
            rows.push(row);
            resultRows.push({ ...row });
          }
        }
        if (expectSingle || expectMaybeSingle) return { data: resultRows[0] || null, error: null };
        return { data: resultRows, error: null };
      }

      if (op === 'update') {
        const matched = applyFilters(rows);
        for (const r of matched) {
          Object.assign(r, payload);
        }
        const out = matched.map((r) => ({ ...r }));
        if (expectSingle) return { data: out[0] || null, error: null };
        if (expectMaybeSingle) return { data: out[0] || null, error: null };
        return { data: out, error: null };
      }

      if (op === 'delete') {
        const matchedSet = new Set(applyFilters(rows));
        this.tables[table] = rows.filter((r) => !matchedSet.has(r));
        return { data: null, error: null };
      }

      // select
      let matched = applyFilters(rows).map((r) => ({ ...r }));
      if (limitN !== null) matched = matched.slice(0, limitN);
      if (expectSingle) return { data: matched[0] || null, error: matched[0] ? null : { message: 'Not found' } };
      if (expectMaybeSingle) return { data: matched[0] || null, error: null };
      return { data: matched, error: null };
    };

    const builder: any = {
      select() {
        return builder;
      },
      insert(data: any) {
        op = 'insert';
        payload = data;
        return builder;
      },
      upsert(data: any, opts?: { onConflict?: string }) {
        op = 'upsert';
        payload = data;
        onConflictCols = (opts?.onConflict || '').split(',').map((s) => s.trim()).filter(Boolean);
        return builder;
      },
      update(data: any) {
        op = 'update';
        payload = data;
        return builder;
      },
      delete() {
        op = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq(col: string, val: any) {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      ilike(col: string, val: string) {
        filters.push((r) => String(r[col] || '').toLowerCase() === String(val || '').toLowerCase());
        return builder;
      },
      in(col: string, vals: any[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      gt(col: string, val: any) {
        filters.push((r) => String(r[col] || '') > String(val));
        return builder;
      },
      or(expr: string) {
        const clauses = expr.split(',').map((c) => c.trim());
        filters.push((r) =>
          clauses.some((clause) => {
            const [col, cmp, ...rest] = clause.split('.');
            const val = rest.join('.');
            if (cmp === 'eq') return String(r[col] || '') === val;
            return false;
          })
        );
        return builder;
      },
      order() {
        return builder;
      },
      limit(n: number) {
        limitN = n;
        return builder;
      },
      single() {
        expectSingle = true;
        return execute();
      },
      maybeSingle() {
        expectMaybeSingle = true;
        return execute();
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  async rpc() {
    return { data: null, error: { code: '42883', message: 'not implemented in mock' } };
  }
}

function createMockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let body: any = null;
  const res: any = {
    setHeader(name: string, value: any) {
      headers[name.toLowerCase()] = value;
    },
    getHeader(name: string) {
      return headers[name.toLowerCase()];
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(data: any) {
      body = data;
      return res;
    },
    end() {
      return res;
    },
    _result: () => ({ statusCode, body, headers }),
  };
  return res;
}

async function invoke(
  handler: any,
  opts: {
    method: string;
    path: string;
    query?: Record<string, string>;
    body?: any;
    headers?: Record<string, string>;
  }
) {
  const req: any = {
    method: opts.method,
    url: opts.path,
    query: opts.query || {},
    body: opts.body,
    headers: {
      origin: 'https://ticket.lumareel.co',
      host: 'ticket.lumareel.co',
      'x-requested-with': 'XMLHttpRequest',
      ...(opts.headers || {}),
    },
    socket: { remoteAddress: '127.0.0.1' },
  };
  const res = createMockRes();
  await handler(req, res);
  return res._result();
}

async function runTests() {
  let passed = 0;
  const test = async (name: string, fn: () => Promise<void>) => {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  };

  console.log('Running LUMARÉEL ACCESS Isolated Identity & Lifecycle Tests...\n');

  // 1. Unit tests for crypto & security primitives
  await test('scrypt password hashing, verification & strength rules', async () => {
    assert.equal(evaluatePasswordStrength('short').valid, false);
    assert.equal(evaluatePasswordStrength('abcdefgh').valid, false);
    assert.equal(evaluatePasswordStrength('Lumareel2026!').valid, true);

    const hashA = await hashAccessPassword('ClientPass#123');
    const hashB = await hashAccessPassword('AgentPass#999');
    assert.notEqual(hashA, hashB);
    assert.equal(await verifyAccessPassword('AgentPass#999', hashB), true);
    assert.equal(await verifyAccessPassword('ClientPass#123', hashB), false);
  });

  await test('ECDSA P-256 device binding challenge & signature verification', async () => {
    const { subtle } = crypto.webcrypto;
    const keyPair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const publicKeyJwk = (await subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
    const ch = createDeviceBindChallenge('acc-1', 'dev-1');
    const sigBuf = await subtle.sign(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      keyPair.privateKey,
      new TextEncoder().encode(ch.challenge)
    );
    const sigB64 = Buffer.from(sigBuf).toString('base64');

    const okRes = verifyDeviceBindChallengeAndSignature({
      accountId: 'acc-1',
      deviceId: 'dev-1',
      challenge: ch.challenge,
      signatureBase64: sigB64,
      publicKeyJwk,
    });
    assert.equal(okRes.ok, true);

    const tamperedRes = verifyDeviceBindChallengeAndSignature({
      accountId: 'acc-1',
      deviceId: 'dev-1',
      challenge: ch.challenge,
      signatureBase64: Buffer.from('tampered').toString('base64'),
      publicKeyJwk,
    });
    assert.equal(tamperedRes.ok, false);
  });

  await test('CSRF guard & rate limiter primitives', async () => {
    const blocked = verifyAccessCsrf({ method: 'POST', headers: {} } as any, true);
    assert.equal(blocked, false);
    const allowedHeader = verifyAccessCsrf(
      { method: 'POST', headers: { 'x-requested-with': 'XMLHttpRequest' } } as any,
      true
    );
    assert.equal(allowedHeader, true);

    const rl1 = checkAccessRateLimit('unit_test_scope', 'ip1', 2, 60_000);
    const rl2 = checkAccessRateLimit('unit_test_scope', 'ip1', 2, 60_000);
    const rl3 = checkAccessRateLimit('unit_test_scope', 'ip1', 2, 60_000);
    assert.equal(rl1.allowed, true);
    assert.equal(rl2.allowed, true);
    assert.equal(rl3.allowed, false);
  });

  // 2. Full end-to-end API flow proving strict identity independence
  const db = new InMemorySupabase();
  const sentEmails: Array<{ type: string; to: string; inviteUrl?: string; verifyUrl?: string; resetUrl?: string }> = [];

  // Pre-seed an existing LUMARÉEL CUSTOMER with the exact same email!
  const sharedEmail = 'nadia.kone@example.com';
  db.tables.users.push({
    id: 'customer-uuid-1',
    email: sharedEmail,
    name: 'Nadia Koné (Client)',
    role: 'customer',
    status: 'active',
  });

  const handler = createAccessHandler({
    getDb: () => db as any,
    sendEmail: async (params: any) => {
      sentEmails.push({
        type: params.type,
        to: params.to,
        inviteUrl: params.inviteUrl,
        verifyUrl: params.verifyUrl,
        resetUrl: params.resetUrl,
      });
      return { sent: true, provider: 'resend' };
    },
    requireAdmin: async () =>
      ({
        ok: true,
        user: { id: 'admin-1', email: 'admin@lumareel.co', role: 'super_admin' },
      }) as any,
  });

  let inviteRawToken = '';
  let inviteId = '';
  let verifyRawToken = '';
  let agentSessionToken = '';
  let agentCookieHeader = '';
  let agentAccountId = '';

  await test('Admin invites agent whose email ALREADY exists as LUMARÉEL customer', async () => {
    const res = await invoke(handler, {
      method: 'POST',
      path: '/api/access/agents/invite',
      body: {
        firstName: 'Nadia',
        lastName: 'Koné',
        email: sharedEmail,
        phone: '+22507000001',
        customMessage: 'Bienvenue dans l’équipe contrôle LUMARÉEL.',
      },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.mode, 'invited');
    assert.ok(res.body.inviteUrl.includes('/access/invite?token='));
    inviteId = res.body.invitation.id;
    inviteRawToken = new URL(res.body.inviteUrl).searchParams.get('token') || '';
    assert.ok(inviteRawToken.length >= 32);

    const inviteEmail = sentEmails.find((e) => e.type === 'ACCESS_INVITATION');
    assert.ok(inviteEmail);
    assert.equal(inviteEmail.to, sharedEmail);

    // Duplicate active invitation blocked
    const dupRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/agents/invite',
      body: { firstName: 'Nadia', lastName: 'Koné', email: sharedEmail },
    });
    assert.equal(dupRes.statusCode, 409);
    assert.equal(dupRes.body.code, 'DUPLICATE_INVITATION');
  });

  await test('Verify invitation link transitions status to "started"', async () => {
    const res = await invoke(handler, {
      method: 'GET',
      path: '/api/access/invitations/verify',
      query: { token: inviteRawToken },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.invitation.agentEmail, sharedEmail);
    assert.equal(db.tables.access_agent_invitations[0].status, 'started');
  });

  await test('Agent registers isolated ACCESS account without touching customer account', async () => {
    // Reject missing terms
    const noTerms = await invoke(handler, {
      method: 'POST',
      path: '/api/access/invitations/accept',
      body: {
        token: inviteRawToken,
        firstName: 'Nadia',
        lastName: 'Koné',
        password: 'AccessPassword2026!',
        passwordConfirm: 'AccessPassword2026!',
        acceptTerms: false,
      },
    });
    assert.equal(noTerms.statusCode, 400);

    // Valid signup
    const res = await invoke(handler, {
      method: 'POST',
      path: '/api/access/invitations/accept',
      body: {
        token: inviteRawToken,
        firstName: 'Nadia',
        lastName: 'Koné',
        phone: '+22507000001',
        password: 'AccessPassword2026!',
        passwordConfirm: 'AccessPassword2026!',
        acceptTerms: true,
      },
    });
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.emailVerificationRequired, true);
    assert.equal(res.body.account.status, 'pending_verification');
    assert.equal(res.body.account.emailVerified, false);
    agentAccountId = res.body.account.id;

    // Customer table must be strictly unchanged
    assert.equal(db.tables.users.length, 1);
    assert.equal(db.tables.users[0].id, 'customer-uuid-1');
    assert.equal(db.tables.users[0].role, 'customer');
    assert.notEqual(agentAccountId, 'customer-uuid-1');

    // Invitation cannot be reused
    const reuseRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/invitations/accept',
      body: {
        token: inviteRawToken,
        firstName: 'Nadia',
        lastName: 'Koné',
        password: 'AccessPassword2026!',
        passwordConfirm: 'AccessPassword2026!',
        acceptTerms: true,
      },
    });
    assert.equal(reuseRes.statusCode, 409);

    const verifyEmail = sentEmails.find((e) => e.type === 'ACCESS_EMAIL_VERIFICATION');
    assert.ok(verifyEmail?.verifyUrl);
    verifyRawToken = new URL(verifyEmail.verifyUrl!).searchParams.get('token') || '';
  });

  await test('Login is blocked before email verification', async () => {
    const res = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/login',
      body: { email: sharedEmail, password: 'AccessPassword2026!' },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.body.code, 'EMAIL_NOT_VERIFIED');
  });

  await test('Email confirmation activates account & invitation (single-use)', async () => {
    const res = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/verify-email',
      body: { token: verifyRawToken },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.activated, true);
    assert.equal(res.body.account.status, 'active');
    assert.equal(res.body.account.emailVerified, true);
    assert.equal(db.tables.access_agent_invitations[0].status, 'activated');
    assert.ok(sentEmails.some((e) => e.type === 'ACCESS_EMAIL_VERIFIED'));
    assert.ok(sentEmails.some((e) => e.type === 'ACCESS_ACCOUNT_ACTIVATED'));

    // Single-use enforcement
    const secondUse = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/verify-email',
      body: { token: verifyRawToken },
    });
    assert.equal(secondUse.statusCode, 409);
  });

  await test('Independent ACCESS login issues isolated HttpOnly cookie & grants /api/access/me', async () => {
    // Unauthenticated blocked
    const unauth = await invoke(handler, { method: 'GET', path: '/api/access/me' });
    assert.equal(unauth.statusCode, 401);

    const loginRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/login',
      body: { email: sharedEmail, password: 'AccessPassword2026!' },
    });
    assert.equal(loginRes.statusCode, 200);
    assert.ok(loginRes.body.accessToken.startsWith('lac_'));
    const setCookie = String(loginRes.headers['set-cookie'] || '');
    assert.ok(setCookie.includes('lumareel_access_session='));
    assert.ok(setCookie.includes('HttpOnly'));
    assert.ok(setCookie.includes('Path=/api/access'));

    agentSessionToken = loginRes.body.accessToken;
    agentCookieHeader = setCookie.split(';')[0];

    const meRes = await invoke(handler, {
      method: 'GET',
      path: '/api/access/me',
      headers: { cookie: agentCookieHeader },
    });
    assert.equal(meRes.statusCode, 200);
    assert.equal(meRes.body.account.id, agentAccountId);
    assert.equal(meRes.body.account.email, sharedEmail);
  });

  await test('Cryptographic ECDSA P-256 device binding + 1-device enforcement', async () => {
    const { subtle } = crypto.webcrypto;
    const kp1 = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub1 = (await subtle.exportKey('jwk', kp1.publicKey)) as JsonWebKey;

    const chRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/devices/challenge',
      headers: { 'x-access-token': agentSessionToken },
      body: { deviceId: 'dev_iphone_1' },
    });
    assert.equal(chRes.statusCode, 200);

    // Tampered signature rejected
    const badBind = await invoke(handler, {
      method: 'POST',
      path: '/api/access/devices/bind',
      headers: { 'x-access-token': agentSessionToken },
      body: {
        deviceId: 'dev_iphone_1',
        deviceLabel: 'iPhone 15',
        publicKeyJwk: pub1,
        challenge: chRes.body.challenge,
        signatureBase64: Buffer.from('bad_sig').toString('base64'),
      },
    });
    assert.equal(badBind.statusCode, 403);

    // Real valid signature succeeds
    const sigBuf = await subtle.sign(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      kp1.privateKey,
      new TextEncoder().encode(chRes.body.challenge)
    );
    const okBind = await invoke(handler, {
      method: 'POST',
      path: '/api/access/devices/bind',
      headers: { 'x-access-token': agentSessionToken },
      body: {
        deviceId: 'dev_iphone_1',
        deviceLabel: 'iPhone 15',
        publicKeyJwk: pub1,
        challenge: chRes.body.challenge,
        signatureBase64: Buffer.from(sigBuf).toString('base64'),
      },
    });
    assert.equal(okBind.statusCode, 201);
    assert.equal(okBind.body.verifiedSignature, true);

    // Second device rejected by 1-device rule
    const ch2 = await invoke(handler, {
      method: 'POST',
      path: '/api/access/devices/challenge',
      headers: { 'x-access-token': agentSessionToken },
      body: { deviceId: 'dev_android_2' },
    });
    const sig2 = await subtle.sign(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      kp1.privateKey,
      new TextEncoder().encode(ch2.body.challenge)
    );
    const secondDev = await invoke(handler, {
      method: 'POST',
      path: '/api/access/devices/bind',
      headers: { 'x-access-token': agentSessionToken },
      body: {
        deviceId: 'dev_android_2',
        deviceLabel: 'Pixel',
        publicKeyJwk: pub1,
        challenge: ch2.body.challenge,
        signatureBase64: Buffer.from(sig2).toString('base64'),
      },
    });
    assert.equal(secondDev.statusCode, 409);
    assert.equal(secondDev.body.code, 'DEVICE_ALREADY_BOUND');
  });

  await test('Independent forgot-password & reset-password revokes prior ACCESS sessions', async () => {
    const forgotRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/forgot-password',
      body: { email: sharedEmail },
    });
    assert.equal(forgotRes.statusCode, 200);

    const resetMail = sentEmails.find((e) => e.type === 'ACCESS_PASSWORD_RESET');
    assert.ok(resetMail?.resetUrl);
    const resetTok = new URL(resetMail.resetUrl!).searchParams.get('token') || '';

    const resetRes = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/reset-password',
      body: {
        token: resetTok,
        password: 'NewAccessPassword99!',
        passwordConfirm: 'NewAccessPassword99!',
      },
    });
    assert.equal(resetRes.statusCode, 200);

    // Previous session token must now be revoked (401)
    const staleMe = await invoke(handler, {
      method: 'GET',
      path: '/api/access/me',
      headers: { 'x-access-token': agentSessionToken },
    });
    assert.equal(staleMe.statusCode, 401);

    // Login with new password succeeds
    const relogin = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/login',
      body: { email: sharedEmail, password: 'NewAccessPassword99!' },
    });
    assert.equal(relogin.statusCode, 200);
    agentSessionToken = relogin.body.accessToken;
  });

  await test('Admin suspend & disable immediately revoke ACCESS sessions without affecting customer account', async () => {
    const suspRes = await invoke(handler, {
      method: 'PATCH',
      path: `/api/access/accounts/${agentAccountId}/status`,
      body: { status: 'suspended', reason: 'Pause temporaire' },
    });
    assert.equal(suspRes.statusCode, 200);
    assert.equal(suspRes.body.account.status, 'suspended');

    // Active session immediately invalidated
    const meBlocked = await invoke(handler, {
      method: 'GET',
      path: '/api/access/me',
      headers: { 'x-access-token': agentSessionToken },
    });
    assert.equal(meBlocked.statusCode, 401);

    // Login blocked with ACCOUNT_SUSPENDED
    const loginBlocked = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/login',
      body: { email: sharedEmail, password: 'NewAccessPassword99!' },
    });
    assert.equal(loginBlocked.statusCode, 403);
    assert.equal(loginBlocked.body.code, 'ACCOUNT_SUSPENDED');

    // Customer account in public.users remains completely active & intact!
    assert.equal(db.tables.users[0].status, 'active');

    // Reactivate -> login works again
    const reactRes = await invoke(handler, {
      method: 'PATCH',
      path: `/api/access/accounts/${agentAccountId}/status`,
      body: { status: 'active' },
    });
    assert.equal(reactRes.statusCode, 200);
    const loginOk = await invoke(handler, {
      method: 'POST',
      path: '/api/access/auth/login',
      body: { email: sharedEmail, password: 'NewAccessPassword99!' },
    });
    assert.equal(loginOk.statusCode, 200);

    // Disable account -> blocked & history preserved
    const disRes = await invoke(handler, {
      method: 'PATCH',
      path: `/api/access/accounts/${agentAccountId}/status`,
      body: { status: 'disabled', reason: 'Fin de collaboration' },
    });
    assert.equal(disRes.statusCode, 200);
    assert.ok(db.tables.access_audit_logs.length >= 6);
  });

  await test('Resend invitation invalidates previous token and issues new token', async () => {
    const inv2 = await invoke(handler, {
      method: 'POST',
      path: '/api/access/agents/invite',
      body: { firstName: 'Marc', lastName: 'Bamba', email: 'marc.bamba@example.com' },
    });
    assert.equal(inv2.statusCode, 201);
    const oldToken = new URL(inv2.body.inviteUrl).searchParams.get('token') || '';
    const resend = await invoke(handler, {
      method: 'POST',
      path: `/api/access/invitations/${inv2.body.invitation.id}/resend`,
    });
    assert.equal(resend.statusCode, 200);
    const newToken = new URL(resend.body.inviteUrl).searchParams.get('token') || '';
    assert.notEqual(oldToken, newToken);

    // Old token must fail
    const oldVerify = await invoke(handler, {
      method: 'GET',
      path: '/api/access/invitations/verify',
      query: { token: oldToken },
    });
    assert.equal(oldVerify.statusCode, 404);

    // New token succeeds
    const newVerify = await invoke(handler, {
      method: 'GET',
      path: '/api/access/invitations/verify',
      query: { token: newToken },
    });
    assert.equal(newVerify.statusCode, 200);
  });

  console.log(`\nALL ${passed} TESTS PASSED SUCCESSFULLY.`);
}

runTests().catch((err) => {
  console.error('\nTEST FAILURE:', err);
  process.exit(1);
});
