import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';
import multer from 'multer';
import crypto from 'crypto';
import QRCode from 'qrcode';
import { db, isAdminEmail } from './src/server/db';
import { validateRealEmail, canonicalizeEmail } from './src/server/emailValidator';
import { membershipService } from './src/server/membershipService';
import { jekopayService, JekoPayChannel } from './src/server/jekopayService';
import { lumareelTvService } from './src/server/tvService';
import { ecosystemService } from './src/server/ecosystemService';
import { rewardsAutomationService } from './src/server/rewardsAutomationService';
import { surpriseEngineService } from './src/server/surpriseEngineService';
import { reconciliationService } from './src/server/reconciliationService';
import {
  getResendFromAddress,
  isDeliverableEmailAddress,
  isResendConfigured,
  normalizeLumareelBrand,
  sendBlackCardActivationEmail,
  sendPasswordResetEmail,
  sendRegistrationVerificationEmail,
  sendResendEmail,
  sendTicketConfirmationEmail,
  sendTicketDeliveryEmail,
  sendTicketTransferEmail,
  sendTicketTransferSenderNoticeEmail,
} from './api/_lib/emailService';
import {
  REGISTRATION_OTP_RESEND_COOLDOWN_MS,
  REGISTRATION_OTP_TTL_MINUTES,
  checkRegistrationOtpSendLimit,
  consumeRegistrationChallengeNonce,
  generateSixDigitOtp,
  recordRegistrationOtpSent,
  sealRegistrationChallenge,
  verifyRegistrationChallenge,
} from './api/_lib/registrationOtp';
import {
  checkSupabaseHealth,
  deleteArchiveFromSupabase,
  deleteEventFromSupabase,
  deleteUserFromSupabase,
  getPublicSupabaseClientConfig,
  hydrateBackendFromSupabase,
  listUsersFromSupabase,
  syncArchiveToSupabase,
  syncEventToSupabase,
  syncOrderAndTicketsToSupabase,
  syncSettingsToSupabase,
} from './src/server/supabaseBackend';
import {
  detectPlaceholderData,
  executeUserSanitization,
  previewUserSanitization,
} from './src/server/userSanitizer';
import {
  createAdminApiKeyMiddleware,
  issueAdminSessionApiKey,
  verifyAdminApiKeyHeader,
} from './src/server/adminApiKeyMiddleware';
import { isAdminRole, normalizeAccountRole } from './src/utils/adminAccess';
import {
  detectEventPriceChanges,
  isValidPriceChangeReason,
  validateRegulatedPrice,
} from './src/utils/priceRegulation';
import { createClient } from '@supabase/supabase-js';

// Load optional .env.local without overriding real host environment variables
dotenv.config({ path: '.env.local', override: false });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);


const LOCAL_AUTH_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const LOCAL_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 jours
const AUTH_USERNAME_RE = /^[a-z0-9][a-z0-9_]{2,19}$/;
const AUTH_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const AUTH_RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'lumareel', 'support', 'help', 'security',
  'official', 'staff', 'moderator', 'root', 'system', 'null', 'undefined',
]);

interface LocalTokenPayload {
  sub: string;
  email: string;
  username?: string;
  name?: string;
  role: string;
  exp: number;
}

function createLocalAuthToken(user: { id: string; email: string; username?: string; name?: string; role: string }): string {
  const payload: LocalTokenPayload = {
    sub: user.id,
    email: user.email.trim().toLowerCase(),
    username: user.username,
    name: user.name,
    role: normalizeAccountRole(user.role, user.email),
    exp: Date.now() + LOCAL_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', LOCAL_AUTH_SECRET).update(encoded).digest('base64url');
  return `lmr.${encoded}.${sig}`;
}

function verifyLocalAuthToken(token: string): LocalTokenPayload | null {
  if (!token || !token.startsWith('lmr.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', LOCAL_AUTH_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as LocalTokenPayload;
    if (!parsed?.sub || !parsed?.email || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function getSupabaseServerConfig() {
  const url = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const anonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const serviceKey = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    ''
  ).trim();
  return { url, anonKey, serviceKey };
}

const SESSION_COOKIE_NAME = 'lumareel_session';

function parseCookies(req: Request): Record<string, string> {
  const raw = String(req.headers.cookie || '');
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function setSessionCookie(res: Response, token: string): void {
  const maxAgeSec = Math.floor(LOCAL_TOKEN_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Path=/',
    `Max-Age=${maxAgeSec}`,
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res: Response): void {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Secure',
    'SameSite=None',
    'Partitioned',
    'Path=/',
    'Max-Age=0',
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isOriginAllowed(origin: string | undefined): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === 'lumareel.co' ||
      host.endsWith('.lumareel.co') ||
      host.endsWith('.run.app') ||
      host.endsWith('.vercel.app')
    ) {
      return true;
    }
    const configured = [
      process.env.APP_PUBLIC_URL || '',
      process.env.APP_URL || '',
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ]
      .map((s) => s.trim())
      .filter(Boolean);
    for (const entry of configured) {
      try {
        const allowedUrl = new URL(entry.startsWith('http') ? entry : `https://${entry}`);
        if (allowedUrl.origin.toLowerCase() === parsed.origin.toLowerCase()) {
          return true;
        }
      } catch {
        // ignore invalid origin config entry
      }
    }
    return false;
  } catch {
    return false;
  }
}

function verifyCsrfForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  // Custom header cannot be sent cross-origin without a CORS preflight approval
  const xRequestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (xRequestedWith.toLowerCase() === 'xmlhttprequest') {
    return true;
  }
  const origin = String(req.headers.origin || '').trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
  if (origin && hostHeader) {
    try {
      const parsedOrigin = new URL(origin);
      if (parsedOrigin.host.toLowerCase() === hostHeader) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

function createAuthRateLimiter(options: { windowMs: number; max: number; keyPrefix: string }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: () => void) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    const ip = forwarded || req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${options.keyPrefix}:${ip}`;
    const now = Date.now();
    const entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      if (buckets.size > 5000) {
        for (const [k, v] of buckets.entries()) {
          if (v.resetAt <= now) buckets.delete(k);
        }
      }
      return next();
    }
    entry.count += 1;
    if (entry.count > options.max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({
        success: false,
        error: `Trop de tentatives. Veuillez réessayer dans ${Math.ceil(retrySec / 60)} minute(s).`,
      });
    }
    return next();
  };
}

// Verified member session (accepts Authorization: Bearer token OR HttpOnly lumareel_session cookie).
async function requireMemberSession(req: Request, res: Response) {
  const bearer = String(req.headers.authorization || '');
  const bearerToken = bearer.startsWith('Bearer ') ? bearer.slice(7).trim() : '';
  const cookieToken = !bearerToken ? parseCookies(req)[SESSION_COOKIE_NAME] || '' : '';
  const token = bearerToken || cookieToken;
  const usedCookie = !bearerToken && Boolean(cookieToken);

  if (!token) {
    res.status(401).json({ success: false, error: 'Authentification requise.' });
    return null;
  }

  if (usedCookie && !verifyCsrfForCookieMutation(req)) {
    res.status(403).json({ success: false, error: 'Requête refusée (vérification d’origine).' });
    return null;
  }

  // 1. Verify signed LUMAREEL local session token
  const localPayload = verifyLocalAuthToken(token);
  if (localPayload) {
    const storedUser = db.getUserByEmail(localPayload.email) || db.getUserById(localPayload.sub);
    const effectiveEmail = (storedUser?.email || localPayload.email).toLowerCase();
    const effectiveRole = normalizeAccountRole(storedUser?.role || localPayload.role, effectiveEmail);
    return {
      user: {
        id: storedUser?.id || localPayload.sub,
        email: effectiveEmail,
        username: storedUser?.username || localPayload.username,
        name: storedUser?.name || localPayload.name || effectiveEmail.split('@')[0],
        role: effectiveRole,
      },
      client: null as any,
      source: 'local' as const,
    };
  }

  // 2. Verify Supabase JWT
  const { url, anonKey, serviceKey } = getSupabaseServerConfig();
  if (!url || !anonKey) {
    res.status(401).json({ success: false, error: 'Session invalide ou expirée.' });
    return null;
  }
  try {
    const client = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: 'Bearer ' + token } },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) {
      res.status(401).json({ success: false, error: 'Session invalide ou expirée.' });
      return null;
    }
    const email = (data.user.email || '').toLowerCase();
    let resolvedRole = normalizeAccountRole(data.user.user_metadata?.role as string, email);
    if (resolvedRole !== 'super_admin' && serviceKey) {
      const adminSb = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: dbUser } = await adminSb
        .from('users')
        .select('role')
        .or(`id.eq.${data.user.id},email.ilike.${email}`)
        .limit(1)
        .maybeSingle();
      if (dbUser?.role) {
        resolvedRole = normalizeAccountRole(String(dbUser.role), email);
      }
    }
    return {
      user: {
        ...data.user,
        email,
        role: resolvedRole,
      },
      client,
      source: 'supabase' as const,
    };
  } catch {
    res.status(401).json({ success: false, error: 'Session invalide ou expirée.' });
    return null;
  }
}

async function requireMemberAdmin(req: Request, res: Response, roles: string[] = ['super_admin']) {
  // 1. Validate x-admin-api-key (verified by middleware or directly checked here)
  const keyCheck = (req as any).adminApiKeyAuth || verifyAdminApiKeyHeader(req);
  if (keyCheck?.valid && keyCheck.mode === 'master_key') {
    return {
      user: { id: 'usr_admin_key', email: 'bienaodylan428@gmail.com', role: 'super_admin' },
      client: null as any,
      source: 'admin_api_key' as const,
    };
  }

  // Backward-compatible legacy x-admin-key header check for server-to-server scripts
  const configuredAdminKey = String(process.env.ADMIN_API_KEY || '').trim();
  const legacyKey = String(req.headers['x-admin-key'] || '').trim();
  if (configuredAdminKey && legacyKey && legacyKey.length === configuredAdminKey.length) {
    if (crypto.timingSafeEqual(Buffer.from(legacyKey), Buffer.from(configuredAdminKey))) {
      return {
        user: { id: 'usr_admin_key', email: 'bienaodylan428@gmail.com', role: 'super_admin' },
        client: null as any,
        source: 'admin_api_key' as const,
      };
    }
  }

  const session = await requireMemberSession(req, res);
  if (!session) {
    return null;
  }

  // Defense-in-depth: if a session-scoped x-admin-api-key is attached, verify it belongs to this exact admin user
  if (
    keyCheck?.valid &&
    keyCheck.mode === 'session_key' &&
    keyCheck.email &&
    String(session.user.email || '').toLowerCase() !== keyCheck.email.toLowerCase()
  ) {
    res.status(403).json({
      success: false,
      code: 'ADMIN_API_KEY_SESSION_MISMATCH',
      error: 'Clé x-admin-api-key non associée à cette session administrateur.',
    });
    return null;
  }

  const normalizedSessionRole = normalizeAccountRole((session.user as any).role, session.user.email);
  (session.user as any).role = normalizedSessionRole;

  if (isAdminEmail(session.user.email)) {
    return session;
  }

  // All administrators (super_admin, box_office, admin) share 100% identical full admin access.
  // Only gate_agent stays restricted to access-control routes.
  const allowsFullAdmin = roles.some((r) => isAdminRole(r));
  if (normalizedSessionRole === 'super_admin' && allowsFullAdmin) {
    return session;
  }
  if (roles.includes(normalizedSessionRole)) {
    return session;
  }

  if (session.source === 'local') {
    res.status(403).json({ success: false, error: 'Accès administrateur non autorisé.' });
    return null;
  }

  if (session.client) {
    const { data: role, error } = await session.client.rpc('lumareel_current_admin_role');
    const normalizedRpcRole = normalizeAccountRole(role ? String(role) : null, session.user.email);
    if (!error && ((normalizedRpcRole === 'super_admin' && allowsFullAdmin) || roles.includes(normalizedRpcRole))) {
      (session.user as any).role = normalizedRpcRole;
      return session;
    }
  }

  res.status(403).json({ success: false, error: 'Accès administrateur non autorisé.' });
  return null;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(
    express.json({
      limit: '50mb',
      verify: (req: any, _res, buf) => {
        if (req.originalUrl && req.originalUrl.includes('/webhook')) {
          req.rawBody = buf.toString('utf8');
        }
      },
    })
  );
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Normaliser toutes les erreurs serveur (5xx) sur /api en "Erreur 404" propre
  app.use('/api', (_req: Request, res: Response, next: NextFunction) => {
    const originalStatus = res.status.bind(res);
    const originalJson = res.json.bind(res);
    let force404 = false;

    res.status = ((code: number) => {
      if (code >= 500) {
        force404 = true;
        return originalStatus(404);
      }
      return originalStatus(code);
    }) as typeof res.status;

    res.json = ((body: any) => {
      if (force404 || res.statusCode >= 500) {
        originalStatus(404);
        return originalJson({ success: false, error: 'Erreur 404' });
      }
      if (res.statusCode === 404 && body && typeof body === 'object' && !body.error) {
        return originalJson({ ...body, success: false, error: 'Erreur 404' });
      }
      return originalJson(body);
    }) as typeof res.json;

    next();
  });

  // Explicit CORS allowlist + safe response headers (iframe-compatible: no X-Frame-Options)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Origin, X-Requested-With, Content-Type, Accept, Authorization, x-member-email, x-admin-key, x-admin-api-key'
    );
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Strict x-admin-api-key validation middleware on all sensitive Admin Dashboard operations
  app.use(createAdminApiKeyMiddleware());

  const loginRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'login' });
  const registerRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 8, keyPrefix: 'register' });
  const forgotRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 5, keyPrefix: 'forgot' });
  const resetRateLimiter = createAuthRateLimiter({ windowMs: 15 * 60 * 1000, max: 10, keyPrefix: 'reset' });

  // Hydrate Express backend from Supabase on startup whenever Supabase credentials are configured
  void hydrateBackendFromSupabase();

  // Public non-sensitive health endpoint verifying live Supabase Auth & Database connectivity
  app.get('/api/health', async (_req: Request, res: Response) => {
    const supabaseHealth = await checkSupabaseHealth();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      timestamp: new Date().toISOString(),
      supabase: {
        configured: supabaseHealth.configured,
        serviceConfigured: supabaseHealth.serviceConfigured,
        connected: supabaseHealth.connected,
        authConnected: supabaseHealth.authConnected,
        dbConnected: supabaseHealth.dbConnected,
        authLatencyMs: supabaseHealth.authLatencyMs,
        dbLatencyMs: supabaseHealth.dbLatencyMs,
        latencyMs: supabaseHealth.latencyMs,
      },
    });
  });

  // Public non-secret client config (strictly limited to public Supabase URL + anon/publishable key)
  app.get('/api/public-config', (_req: Request, res: Response) => {
    const pub = getPublicSupabaseClientConfig();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      supabaseConfigured: pub.configured,
      supabaseUrl: pub.supabaseUrl,
      supabaseAnonKey: pub.supabaseAnonKey,
    });
  });

  // Ensure public/uploads and public/uploads/videos directories exist
  const uploadsDir = path.join(__dirname, 'public', 'uploads');
  const videoUploadsDir = path.join(uploadsDir, 'videos');
  const dataDir = path.join(__dirname, 'data');
  const mediaHubFilePath = path.join(dataDir, 'media-hub.json');
  if (!fs.existsSync(uploadsDir)) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }
  if (!fs.existsSync(videoUploadsDir)) {
    fs.mkdirSync(videoUploadsDir, { recursive: true });
  }
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const readServerMediaHub = (): any[] => {
    try {
      if (!fs.existsSync(mediaHubFilePath)) return [];
      const raw = fs.readFileSync(mediaHubFilePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const writeServerMediaHub = (items: any[]): void => {
    try {
      fs.writeFileSync(mediaHubFilePath, JSON.stringify(items, null, 2), 'utf8');
    } catch (err) {
      console.error('[MediaHub] Save error:', err);
    }
  };

  // Multer Storage Configuration (Images)
  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, uploadsDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname);
      const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      cb(null, `${Date.now()}-${baseName}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 15 * 1024 * 1024 }, // 15MB limit
  });

  // Multer Storage Configuration (Videos imported from computer)
  const videoStorage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, videoUploadsDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname) || '.mp4';
      const baseName = path.basename(file.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      cb(null, `${Date.now()}-${baseName}${ext.toLowerCase()}`);
    },
  });

  const videoUpload = multer({
    storage: videoStorage,
    limits: { fileSize: 250 * 1024 * 1024 }, // 250MB limit
    fileFilter: (_req, file, cb) => {
      const isVideoMime = (file.mimetype || '').startsWith('video/');
      const isVideoExt = /\.(mp4|webm|mov|m4v|ogg)$/i.test(file.originalname || '');
      if (isVideoMime || isVideoExt) {
        cb(null, true);
      } else {
        cb(new Error('Formats vidéo acceptés : MP4, WebM, MOV, M4V.'));
      }
    },
  });

  const eventUploadFields = upload.fields([
    { name: 'officialPoster', maxCount: 1 },
    { name: 'artistPortrait', maxCount: 1 },
    { name: 'bannerImage', maxCount: 1 },
  ]);

  // Serve static uploaded files & authentic concert photography assets
  app.use('/uploads', express.static(uploadsDir));
  app.use('/media-assets', express.static(path.join(__dirname, 'src', 'assets', 'images')));

  // Direct Image File Upload Route (Multer)
  app.post('/api/upload', upload.single('file'), (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Aucun fichier reçu.' });
      }
      const fileUrl = `/uploads/${req.file.filename}`;
      res.json({ success: true, url: fileUrl, filename: req.file.filename });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Direct Video File Upload Route (Multer — up to 250MB)
  app.post('/api/upload/video', videoUpload.single('file'), (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Aucun fichier vidéo reçu.' });
      }
      const fileUrl = `/uploads/videos/${req.file.filename}`;
      res.json({
        success: true,
        url: fileUrl,
        filename: req.file.filename,
        size: req.file.size,
        mimeType: req.file.mimetype,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Persistent Media Hub / LUMAREEL TV routes (connected Admin <-> Public)
  app.get('/api/media-hub', (_req: Request, res: Response) => {
    try {
      const items = readServerMediaHub();
      res.json({ success: true, items });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/media-hub', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
    try {
      const item = req.body;
      if (!item || !item.id || !item.title) {
        return res.status(400).json({ success: false, error: 'Contenu média invalide.' });
      }
      const existing = readServerMediaHub();
      const idx = existing.findIndex((x: any) => x.id === item.id);
      const next =
        idx >= 0
          ? existing.map((x: any) => (x.id === item.id ? item : x))
          : [item, ...existing];
      writeServerMediaHub(next);
      res.status(201).json({ success: true, item, items: next });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/media-hub/:id', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
    try {
      const existing = readServerMediaHub();
      const next = existing.filter((x: any) => x.id !== req.params.id);
      writeServerMediaHub(next);
      res.json({ success: true, items: next });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // --- API ROUTES ---

  // 1. Events (Search & Discovery)
  app.get('/api/events', (req: Request, res: Response) => {
    try {
      let events = db.getAllEvents();
      const { q, city, status, organizerType } = req.query;

      if (q && typeof q === 'string') {
        const query = q.toLowerCase();
        events = events.filter(e =>
          e.title.toLowerCase().includes(query) ||
          e.artist.toLowerCase().includes(query) ||
          e.venue.toLowerCase().includes(query) ||
          e.city.toLowerCase().includes(query)
        );
      }

      if (city && typeof city === 'string' && city !== 'all') {
        events = events.filter(e => e.city.toLowerCase() === city.toLowerCase());
      }

      if (status && typeof status === 'string' && status !== 'all') {
        events = events.filter(e => e.status === status);
      }

      if (organizerType && typeof organizerType === 'string' && organizerType !== 'all') {
        events = events.filter(e => e.organizerType === organizerType);
      }

      res.json({ success: true, events });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/events/featured', (_req: Request, res: Response) => {
    try {
      const event = db.getFeaturedEvent();
      res.json({ success: true, event });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/events/:idOrSlug', (req: Request, res: Response) => {
    try {
      const event = db.getEvent(req.params.idOrSlug);
      if (!event) {
        return res.status(404).json({ success: false, error: 'Concert introuvable.' });
      }
      res.json({ success: true, event });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Helper to extract and format event payload from either JSON body or multipart form-data
  const extractEventPayload = (req: Request) => {
    const body: any = { ...req.body };
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;

    if (files) {
      if (files.officialPoster && files.officialPoster[0]) {
        body.officialPoster = `/uploads/${files.officialPoster[0].filename}`;
      }
      if (files.artistPortrait && files.artistPortrait[0]) {
        body.artistPortrait = `/uploads/${files.artistPortrait[0].filename}`;
      }
      if (files.bannerImage && files.bannerImage[0]) {
        body.bannerImage = `/uploads/${files.bannerImage[0].filename}`;
      }
    }

    if (typeof body.categories === 'string') {
      try {
        body.categories = JSON.parse(body.categories);
      } catch {
        // keep as is
      }
    }

    if (typeof body.isFeatured === 'string') {
      body.isFeatured = body.isFeatured === 'true';
    }

    if (body.platformFeePercent !== undefined && typeof body.platformFeePercent === 'string') {
      const fee = Number(body.platformFeePercent);
      if (!isNaN(fee)) body.platformFeePercent = fee;
    }

    return body;
  };

  // POST /api/events (create or upsert with Multer upload support + price governance)
  app.post('/api/events', eventUploadFields, async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const payload = extractEventPayload(req);
      if (!payload.title && !payload.artist) {
        return res.status(400).json({ success: false, error: 'Le titre ou le nom de l’artiste est obligatoire.' });
      }
      if (!payload.title && payload.artist) {
        payload.title = `${payload.artist.toUpperCase()} EN CONCERT`;
      }
      if (Array.isArray(payload.categories)) {
        for (const cat of payload.categories) {
          const check = validateRegulatedPrice(cat?.price);
          if (!check.valid) {
            return res.status(400).json({ success: false, error: `${cat?.name || 'Catégorie billet'} : ${check.error}` });
          }
          cat.price = check.normalizedPrice;
        }
      }
      const event = db.saveEvent(payload);
      await syncEventToSupabase(event);
      res.status(201).json({ success: true, event });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // PUT /api/events/:id (update or upsert event with strict price governance & audit trail)
  app.put('/api/events/:id', eventUploadFields, async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const payload = extractEventPayload(req);
      const existingEvent = db.getEvent(req.params.id);

      if (Array.isArray(payload.categories)) {
        for (const cat of payload.categories) {
          const check = validateRegulatedPrice(cat?.price);
          if (!check.valid) {
            return res.status(400).json({ success: false, error: `${cat?.name || 'Catégorie billet'} : ${check.error}` });
          }
          cat.price = check.normalizedPrice;
        }
      }

      if (existingEvent && Array.isArray(payload.categories)) {
        const diffs = detectEventPriceChanges(existingEvent.categories || [], payload.categories);
        if (diffs.length > 0) {
          const authorized =
            payload.priceChangeAuthorized === true || String(payload.priceChangeAuthorized) === 'true';
          const reason = String(payload.priceChangeReason || '').trim();
          if (!authorized || !isValidPriceChangeReason(reason)) {
            return res.status(409).json({
              success: false,
              code: 'PRICE_CHANGE_LOCKED',
              error:
                'Modification tarifaire verrouillée : déverrouillez les prix et renseignez un motif explicite (min. 5 caractères) pour confirmer.',
              diffs,
            });
          }
          const actorEmail = String(admin.user.email || 'admin@lumareel.com').toLowerCase();
          for (const d of diffs) {
            db.recordActivityLog({
              type: 'price_changed',
              target: `${existingEvent.title} · ${d.itemLabel}`,
              actor: actorEmail,
              summary: `Tarif modifié (${d.oldPrice.toLocaleString('fr-FR')} → ${d.newPrice.toLocaleString('fr-FR')} FCFA) — ${reason}`,
              metadata: {
                entityType: 'event_category',
                entityId: existingEvent.id,
                categoryId: d.itemId,
                previousPrice: d.oldPrice,
                nextPrice: d.newPrice,
                deltaPercent: d.deltaPercent,
                reason,
              },
            });
          }
          const sb = getServerSupabaseAdminClient();
          if (sb) {
            try {
              await sb.from('price_change_audit_logs').insert(
                diffs.map((d) => ({
                  entity_type: 'event_category',
                  entity_id: existingEvent.id,
                  entity_label: `${existingEvent.title} · ${d.itemLabel}`,
                  previous_price: d.oldPrice,
                  next_price: d.newPrice,
                  currency: 'FCFA',
                  reason,
                  actor_email: actorEmail,
                  metadata: { categoryId: d.itemId, deltaPercent: d.deltaPercent },
                }))
              );
            } catch {
              // non-blocking audit mirror
            }
          }
        }
      }

      delete payload.priceChangeAuthorized;
      delete payload.priceChangeReason;

      let updated = db.updateEvent(req.params.id, payload);
      if (!updated) {
        updated = db.saveEvent({ ...payload, id: req.params.id });
      }
      await syncEventToSupabase(updated);
      res.json({ success: true, event: updated });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // DELETE /api/events/:id (delete existing event)
  app.delete('/api/events/:id', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const deleted = db.deleteEvent(req.params.id);
      await deleteEventFromSupabase(req.params.id);
      if (!deleted) {
        return res.status(404).json({ success: false, error: 'Concert introuvable.' });
      }
      res.json({ success: true, message: 'Concert supprimé avec succès.' });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // News & Communiqués
  app.get('/api/news', (_req: Request, res: Response) => {
    try {
      const news = db.getAllNews();
      res.json({ success: true, news });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/news/:slug', (req: Request, res: Response) => {
    try {
      const article = db.getNewsBySlug(req.params.slug);
      if (!article) return res.status(404).json({ success: false, error: 'Article introuvable.' });
      res.json({ success: true, article });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // External Organizers Marketplace
  app.get('/api/organizers', (_req: Request, res: Response) => {
    try {
      const organizers = db.getAllOrganizers();
      res.json({ success: true, organizers });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/organizers/register', (req: Request, res: Response) => {
    try {
      const { companyName, contactName, email, phone, city, country } = req.body;
      if (!companyName || !contactName || !email) {
        return res.status(400).json({ success: false, error: 'Informations obligatoires manquantes.' });
      }
      const organizer = db.registerOrganizer({ companyName, contactName, email, phone, city, country });
      res.json({
        success: true,
        message: 'Dossier d’organisateur reçu. Votre compte est en attente de vérification par l’équipe LUMAREEL.',
        organizer,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/organizers/:id/events', (req: Request, res: Response) => {
    try {
      const events = db.getOrganizerEvents(req.params.id);
      res.json({ success: true, events });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 2. Archives & Works
  app.get('/api/archives', (req: Request, res: Response) => {
    try {
      const includeDrafts = req.query.all === 'true';
      const archives = db.getAllArchives(includeDrafts);
      res.json({ success: true, archives });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/archives', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const archive = db.saveArchive(req.body);
      await syncArchiveToSupabase(archive);
      res.status(201).json({ success: true, archive });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put('/api/archives/:id', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const archive = db.saveArchive({ ...req.body, id: req.params.id });
      await syncArchiveToSupabase(archive);
      res.json({ success: true, archive });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/archives/:id', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const deleted = db.deleteArchive(req.params.id);
      await deleteArchiveFromSupabase(req.params.id);
      res.json({ success: true, deleted });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/works', (_req: Request, res: Response) => {
    try {
      const works = db.getAllWorks();
      res.json({ success: true, works });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 3. Contact Inquiries
  app.post('/api/contact', (req: Request, res: Response) => {
    try {
      const { name, email, subject, message, organization } = req.body;
      if (!name || !email || !message) {
        return res.status(400).json({ success: false, error: 'Champs requis manquants.' });
      }
      res.json({
        success: true,
        message: 'Votre message a été transmis à la direction artistique de LUMAREEL CO. Nous reviendrons vers vous sous 48 heures.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 4. Authentication (Inscription par nom d'utilisateur + e-mail + mot de passe & détection Admin)
  app.post('/api/auth/username-available', async (req: Request, res: Response) => {
    try {
      const candidate = String(req.body?.username || '').trim().toLowerCase();
      if (!AUTH_USERNAME_RE.test(candidate) || AUTH_RESERVED_USERNAMES.has(candidate)) {
        return res.json({ success: true, available: false, reason: 'invalid' });
      }
      if (db.getUserByUsername(candidate)) {
        return res.json({ success: true, available: false });
      }
      const { url, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        try {
          const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data } = await adminClient.from('users').select('id').eq('username', candidate).limit(1);
          if (data && data.length > 0) {
            return res.json({ success: true, available: false });
          }
        } catch {
          // Ignore Supabase lookup failure and rely on local check
        }
      }
      return res.json({ success: true, available: true });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/auth/email-available', async (req: Request, res: Response) => {
    try {
      const rawEmail = String(req.body?.email || '').trim().toLowerCase();
      const validation = await validateRealEmail(rawEmail, { checkMx: true });
      if (!validation.valid) {
        return res.json({
          success: true,
          valid: false,
          available: false,
          reason: validation.reason || 'invalid',
          error: validation.error,
          suggestion: validation.suggestion,
        });
      }

      if (db.getUserByEmail(validation.normalizedEmail)) {
        return res.json({
          success: true,
          valid: true,
          available: false,
          reason: 'taken',
          error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
        });
      }

      const { url, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        try {
          const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data } = await adminClient
            .from('users')
            .select('id,email')
            .ilike('email', validation.normalizedEmail)
            .limit(1);
          if (data && data.length > 0) {
            return res.json({
              success: true,
              valid: true,
              available: false,
              reason: 'taken',
              error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
            });
          }
        } catch {
          // rely on local check if Supabase unreachable
        }
      }

      return res.json({
        success: true,
        valid: true,
        available: true,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/auth/login', loginRateLimiter, async (req: Request, res: Response) => {
    try {
      const identifier = String(req.body?.identifier || req.body?.email || req.body?.username || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!identifier || !password) {
        return res.status(400).json({ success: false, error: 'Identifiant (e-mail ou nom d’utilisateur) et mot de passe requis.' });
      }

      // 1. Try local Express database first (works immediately in preview & self-hosted deployments)
      const localResult = db.authenticateUser(identifier, password);
      if (localResult.success && localResult.user) {
        const localToken = createLocalAuthToken(localResult.user);
        let supaSession: { access_token: string; refresh_token: string } | undefined;

        const { url, anonKey } = getSupabaseServerConfig();
        if (url && anonKey) {
          try {
            const pubClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
            const { data: sData } = await pubClient.auth.signInWithPassword({
              email: localResult.user.email,
              password,
            });
            if (sData?.session) {
              supaSession = {
                access_token: sData.session.access_token,
                refresh_token: sData.session.refresh_token,
              };
            }
          } catch {
            // Continue seamlessly with signed localToken
          }
        }

        const memberProfile = ecosystemService.ensureMemberProfile({
          email: localResult.user.email,
          userId: localResult.user.id,
          name: localResult.user.name,
        });
        const userWithReferral = {
          ...localResult.user,
          referralCode: memberProfile.referralCode,
        };

        setSessionCookie(res, localToken);
        const adminApiKey = issueAdminSessionApiKey({
          id: localResult.user.id,
          email: localResult.user.email,
          role: localResult.user.role,
        });
        return res.json({
          success: true,
          user: userWithReferral,
          localToken,
          ...(adminApiKey ? { adminApiKey } : {}),
          session: supaSession,
        });
      }

      // 2. Try Supabase Auth if configured (for accounts created directly in Supabase)
      const { url, anonKey, serviceKey } = getSupabaseServerConfig();
      if (url && anonKey) {
        try {
          let emailToUse = identifier.includes('@') ? identifier : '';
          if (!emailToUse && serviceKey) {
            const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
            const { data: rows } = await adminClient.from('users').select('email').ilike('username', identifier).limit(1);
            const found = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
            if (found?.email) emailToUse = String(found.email).trim().toLowerCase();
          }

          if (emailToUse) {
            const pubClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
            let { data, error } = await pubClient.auth.signInWithPassword({ email: emailToUse, password });
            if ((error || !data.user || !data.session) && serviceKey && String(error?.message || '').toLowerCase().includes('not confirmed')) {
              const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
              const { data: listed } = await adminClient.auth.admin.listUsers({ perPage: 500 });
              const matched = listed?.users?.find((u) => String(u.email || '').trim().toLowerCase() === emailToUse);
              if (matched?.id) {
                await adminClient.auth.admin.updateUserById(matched.id, { email_confirm: true });
                const retry = await pubClient.auth.signInWithPassword({ email: emailToUse, password });
                data = retry.data;
                error = retry.error;
              }
            }
            if (!error && data.user && data.session) {
              const adminClient = serviceKey
                ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
                : null;
              const cleanEmail = (data.user.email || emailToUse).toLowerCase();
              const { data: profileById } = await (adminClient || pubClient)
                .from('users')
                .select('id,username,name,role')
                .eq('id', data.user.id)
                .maybeSingle();
              let profile = profileById;
              if (!profile && adminClient) {
                const { data: profileByEmail } = await adminClient
                  .from('users')
                  .select('id,username,name,role')
                  .ilike('email', cleanEmail)
                  .limit(1)
                  .maybeSingle();
                profile = profileByEmail;
              }

              const username = profile?.username || (data.user.user_metadata?.username as string) || cleanEmail.split('@')[0];
              const role = normalizeAccountRole(
                profile?.role || (data.user.user_metadata?.role as string),
                cleanEmail
              );

              if (adminClient && role === 'super_admin' && profile?.role !== 'super_admin') {
                await adminClient.from('users').update({ role: 'super_admin' }).eq('id', data.user.id);
              }

              const memberProfile = ecosystemService.ensureMemberProfile({
                email: cleanEmail,
                userId: data.user.id,
                name: profile?.name || username,
              });
              if (adminClient) {
                try {
                  await adminClient
                    .from('club_member_profiles')
                    .upsert(
                      {
                        user_id: data.user.id,
                        referral_code: memberProfile.referralCode,
                      },
                      { onConflict: 'user_id', ignoreDuplicates: true }
                    );
                } catch {
                  // non-blocking
                }
              }

              const safeUser = {
                id: data.user.id,
                email: cleanEmail,
                username,
                name: profile?.name || username,
                role,
                emailVerified: true,
                createdAt: data.user.created_at,
                referralCode: memberProfile.referralCode,
              };
              const localToken = createLocalAuthToken(safeUser);
              setSessionCookie(res, localToken);
              const adminApiKey = issueAdminSessionApiKey({
                id: safeUser.id,
                email: safeUser.email,
                role: safeUser.role,
              });
              return res.json({
                success: true,
                user: safeUser,
                localToken,
                ...(adminApiKey ? { adminApiKey } : {}),
                session: {
                  access_token: data.session.access_token,
                  refresh_token: data.session.refresh_token,
                },
              });
            }
            if (error) {
              const errMsg = String(error.message || '').toLowerCase();
              console.warn('[auth/login] Supabase Auth rejected login:', error.status, error.message);
              if (error.status === 429 || errMsg.includes('rate limit') || errMsg.includes('too many')) {
                return res.status(429).json({
                  success: false,
                  error: 'Trop de tentatives de connexion. Patientez quelques instants avant de réessayer.',
                });
              }
              if (
                (error.status && error.status >= 500) ||
                errMsg.includes('api key') ||
                errMsg.includes('fetch failed') ||
                errMsg.includes('provider') ||
                errMsg.includes('disabled')
              ) {
                return res.status(503).json({
                  success: false,
                  error: 'Service d’authentification Supabase momentanément indisponible ou mal configuré.',
                });
              }
            }
          }
        } catch (supaErr: any) {
          console.warn('[auth/login] Supabase connection error:', supaErr?.message || supaErr);
        }
      } else if (db.getAllUsers().length === 0) {
        return res.status(401).json({
          success: false,
          error:
            'Cet aperçu n’est pas encore connecté à votre base Supabase et ne contient aucun compte local. Créez votre compte via l’onglet Inscription ou configurez vos clés Supabase dans Settings → Secrets.',
        });
      }

      return res.status(401).json({
        success: false,
        error: !url
          ? 'Identifiants incorrects. Note : cet aperçu fonctionne en base locale (non reliée à votre base Supabase).'
          : 'Identifiants incorrects.',
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  const handleRegisterStart = async (req: Request, res: Response) => {
    try {
      const cleanUsername = String(req.body?.username || req.body?.name || '').trim().toLowerCase();
      const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      const referral = String(req.body?.referralCode || '').trim().toUpperCase();

      if (!AUTH_USERNAME_RE.test(cleanUsername) || AUTH_RESERVED_USERNAMES.has(cleanUsername)) {
        return res.status(400).json({
          success: false,
          error: 'Nom d’utilisateur invalide : 3 à 20 caractères, lettres minuscules, chiffres ou tirets bas.',
        });
      }

      // Mode réel strict : vérification syntaxe, domaine, faute Gmail, jetables et enregistrements DNS MX réels
      const emailCheck = await validateRealEmail(cleanEmail, { checkMx: true });
      if (!emailCheck.valid) {
        return res.status(400).json({
          success: false,
          error: emailCheck.error || 'Veuillez saisir une adresse e-mail réelle et valide.',
          suggestion: emailCheck.suggestion,
          reason: emailCheck.reason,
        });
      }

      if (
        password.length < 8 ||
        !/[a-z]/.test(password) ||
        !/[A-Z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[^A-Za-z0-9\s]/.test(password)
      ) {
        return res.status(400).json({
          success: false,
          error:
            'Le mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
        });
      }

      // Unicité stricte (exacte + canonique Gmail/alias)
      if (db.getUserByEmail(emailCheck.normalizedEmail)) {
        return res.status(409).json({
          success: false,
          error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
        });
      }
      if (db.getUserByUsername(cleanUsername)) {
        return res.status(409).json({
          success: false,
          error: 'Ce nom d’utilisateur est déjà utilisé.',
        });
      }

      const { url, serviceKey } = getSupabaseServerConfig();
      const adminClient =
        url && serviceKey
          ? createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
          : null;

      if (adminClient) {
        const { data: existingUsername } = await adminClient
          .from('users')
          .select('id')
          .eq('username', cleanUsername)
          .maybeSingle();
        if (existingUsername) {
          return res.status(409).json({
            success: false,
            error: 'Ce nom d’utilisateur est déjà utilisé.',
          });
        }
        const { data: existingSupaUsers } = await adminClient
          .from('users')
          .select('id,email')
          .limit(1000);
        const canonicalTarget = canonicalizeEmail(emailCheck.normalizedEmail);
        if (
          Array.isArray(existingSupaUsers) &&
          existingSupaUsers.some((row: any) => canonicalizeEmail(String(row?.email || '')) === canonicalTarget)
        ) {
          return res.status(409).json({
            success: false,
            error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
          });
        }
      }

      if (!isResendConfigured()) {
        return res.status(503).json({
          success: false,
          error:
            'Le service d’envoi d’e-mails (RESEND_API_KEY) n’est pas configuré sur le serveur. Impossible d’envoyer le code de confirmation.',
        });
      }

      const limitCheck = await checkRegistrationOtpSendLimit(emailCheck.normalizedEmail, adminClient);
      if (!limitCheck.allowed) {
        return res.status(429).json({
          success: false,
          error: limitCheck.error || 'Veuillez patienter avant de demander un nouveau code.',
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
      }

      const verificationCode = generateSixDigitOtp();
      const sendResult = await sendRegistrationVerificationEmail({
        to: emailCheck.normalizedEmail,
        username: cleanUsername,
        verificationCode,
        expiresMinutes: REGISTRATION_OTP_TTL_MINUTES,
        db: adminClient,
      });
      if (!sendResult.sent) {
        return res.status(502).json({
          success: false,
          error: 'Impossible d’envoyer le code de confirmation à cette adresse e-mail. Vérifiez votre adresse et réessayez.',
        });
      }

      recordRegistrationOtpSent(emailCheck.normalizedEmail);
      const { token: challengeToken } = sealRegistrationChallenge({
        username: cleanUsername,
        email: emailCheck.normalizedEmail,
        referralCode: referral.length >= 5 ? referral : null,
        code: verificationCode,
      });

      return res.status(200).json({
        success: true,
        requiresEmailVerification: true,
        challengeToken,
        email: emailCheck.normalizedEmail,
        expiresMinutes: REGISTRATION_OTP_TTL_MINUTES,
        cooldownSeconds: Math.round(REGISTRATION_OTP_RESEND_COOLDOWN_MS / 1000),
        message: `Un code de confirmation à 6 chiffres a été envoyé à ${emailCheck.normalizedEmail}.`,
      });
    } catch (error: any) {
      const msg = String(error?.message || 'Erreur lors de l’envoi du code de confirmation.');
      return res.status(500).json({ success: false, error: msg });
    }
  };

  const handleRegisterVerify = async (req: Request, res: Response) => {
    try {
      const challengeToken = String(req.body?.challengeToken || '').trim();
      const code = String(req.body?.code ?? req.body?.verificationCode ?? '').trim();
      const password = String(req.body?.password || '');

      const verification = verifyRegistrationChallenge(challengeToken, code);
      if (!verification.valid) {
        return res.status(400).json({
          success: false,
          error: verification.error,
          expired: verification.expired,
          locked: verification.locked,
        });
      }

      if (
        password.length < 8 ||
        !/[a-z]/.test(password) ||
        !/[A-Z]/.test(password) ||
        !/[0-9]/.test(password) ||
        !/[^A-Za-z0-9\s]/.test(password)
      ) {
        return res.status(400).json({
          success: false,
          error:
            'Le mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
        });
      }

      const cleanUsername = verification.username;
      const verifiedEmail = verification.email;
      const referral = verification.referralCode;

      if (db.getUserByEmail(verifiedEmail)) {
        return res.status(409).json({
          success: false,
          error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
        });
      }
      if (db.getUserByUsername(cleanUsername)) {
        return res.status(409).json({
          success: false,
          error: 'Ce nom d’utilisateur est déjà utilisé.',
        });
      }

      const assignedRole = isAdminEmail(verifiedEmail) ? 'super_admin' : 'customer';
      let supaSession: { access_token: string; refresh_token: string } | undefined;

      // Sync with Supabase Auth if service role key is configured
      const { url, anonKey, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: existingSupaUsers } = await adminClient
          .from('users')
          .select('id,email')
          .limit(1000);
        const canonicalTarget = canonicalizeEmail(verifiedEmail);
        if (
          Array.isArray(existingSupaUsers) &&
          existingSupaUsers.some((row: any) => canonicalizeEmail(String(row?.email || '')) === canonicalTarget)
        ) {
          return res.status(409).json({
            success: false,
            error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
          });
        }

        const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
          email: verifiedEmail,
          password,
          email_confirm: true,
          user_metadata: {
            username: cleanUsername,
            name: cleanUsername,
            role: assignedRole,
            referral_code: referral.length >= 5 ? referral : null,
          },
        });
        if (createErr) {
          const msg = String(createErr.message || '').toLowerCase();
          if (
            createErr.code === '23505' ||
            msg.includes('already') ||
            msg.includes('exists') ||
            msg.includes('registered') ||
            msg.includes('duplicate')
          ) {
            return res.status(409).json({
              success: false,
              error: 'Cette adresse e-mail est déjà utilisée. Un e-mail ne peut être utilisé qu’une seule fois.',
            });
          }
          if (msg.includes('invalid') || msg.includes('email')) {
            return res.status(400).json({
              success: false,
              error: 'Adresse e-mail refusée par le service d’authentification. Utilisez une adresse e-mail réelle.',
            });
          }
          console.warn('[auth/register-verify] Supabase createUser warning:', createErr.message);
        } else if (created?.user) {
          await adminClient.from('users').upsert(
            {
              id: created.user.id,
              email: verifiedEmail,
              name: cleanUsername,
              username: cleanUsername,
              role: assignedRole,
              email_verified: true,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' }
          );
          if (anonKey) {
            const pubClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
            const { data: signInData } = await pubClient.auth.signInWithPassword({
              email: verifiedEmail,
              password,
            });
            if (signInData?.session) {
              supaSession = {
                access_token: signInData.session.access_token,
                refresh_token: signInData.session.refresh_token,
              };
            }
          }
        }
      }

      consumeRegistrationChallengeNonce(verification.nonce, verification.expiresAt);

      const user = db.registerUser(cleanUsername, verifiedEmail, assignedRole, password, cleanUsername);
      const safeUser = db.sanitizeUser(user);
      const localToken = createLocalAuthToken(safeUser);

      // Register in unified member hub / ecosystem and generate personal referral code
      let generatedReferralCode = '';
      try {
        const memberProfile = ecosystemService.ensureMemberProfile({
          email: safeUser.email,
          userId: safeUser.id,
          name: safeUser.name,
        });
        generatedReferralCode = memberProfile.referralCode;
        if (referral.length >= 5) {
          try {
            ecosystemService.applyReferralCode({
              refereeEmail: safeUser.email,
              refereeName: safeUser.name,
              refereeUserId: safeUser.id,
              referralCode: referral,
            });
          } catch {
            // non-blocking if code invalid or self-referral
          }
        }
        const { url: supaUrl, serviceKey: supaServiceKey } = getSupabaseServerConfig();
        if (supaUrl && supaServiceKey && generatedReferralCode) {
          try {
            const adminClient = createClient(supaUrl, supaServiceKey, {
              auth: { persistSession: false, autoRefreshToken: false },
            });
            const { data: uRow } = await adminClient
              .from('users')
              .select('id')
              .eq('email', safeUser.email.toLowerCase())
              .maybeSingle();
            if (uRow?.id) {
              await adminClient
                .from('club_member_profiles')
                .upsert(
                  { user_id: uRow.id, referral_code: generatedReferralCode },
                  { onConflict: 'user_id', ignoreDuplicates: true }
                );
            }
          } catch {
            // non-blocking
          }
        }
      } catch {
        // non-blocking
      }

      const safeUserWithReferral = {
        ...safeUser,
        ...(generatedReferralCode ? { referralCode: generatedReferralCode } : {}),
      };

      // Attribution automatique et idempotente des Gift Points de bienvenue (vérification compte — 50 pts)
      try {
        ecosystemService.onAccountVerified({
          email: safeUser.email,
          userId: safeUser.id,
          name: safeUser.name || safeUser.username,
        });
      } catch {
        // non-blocking
      }

      // Journal d'audit en lecture seule : nouvelle inscription confirmée par e-mail
      db.recordActivityLog({
        type: 'user_registered',
        target: safeUser.email,
        actor: `@${safeUser.username || safeUser.name}`,
        summary:
          safeUser.role === 'super_admin'
            ? `Inscription compte Administrateur (@${safeUser.username || safeUser.name})`
            : `Inscription nouveau membre confirmé (@${safeUser.username || safeUser.name})`,
        metadata: {
          userId: safeUser.id,
          username: safeUser.username || safeUser.name,
          role: safeUser.role,
          emailVerified: true,
        },
      });

      setSessionCookie(res, localToken);
      const adminApiKey = issueAdminSessionApiKey({
        id: safeUser.id,
        email: safeUser.email,
        role: safeUser.role,
      });
      return res.status(201).json({
        success: true,
        user: safeUserWithReferral,
        localToken,
        ...(adminApiKey ? { adminApiKey } : {}),
        session: supaSession,
      });
    } catch (error: any) {
      const msg = String(error?.message || 'Erreur lors de la création du compte.');
      const status = msg.includes('déjà utilisé') ? 409 : 500;
      return res.status(status).json({ success: false, error: msg });
    }
  };

  app.post('/api/auth/register-start', registerRateLimiter, handleRegisterStart);
  app.post('/api/auth/register-verify', registerRateLimiter, handleRegisterVerify);
  app.post('/api/auth/register', registerRateLimiter, async (req: Request, res: Response) => {
    if (req.body?.challengeToken && (req.body?.code || req.body?.verificationCode)) {
      return handleRegisterVerify(req, res);
    }
    return handleRegisterStart(req, res);
  });

  app.post('/api/auth/logout', (_req: Request, res: Response) => {
    clearSessionCookie(res);
    return res.json({ success: true });
  });

  app.post('/api/auth/forgot-password', forgotRateLimiter, async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !AUTH_EMAIL_RE.test(email)) {
        return res.status(400).json({
          success: false,
          error: 'Veuillez saisir une adresse e-mail valide.',
        });
      }

      const reset = db.createPasswordResetCode(email);
      if (reset) {
        if (isResendConfigured()) {
          await sendPasswordResetEmail({
            to: reset.user.email,
            username: reset.user.username || reset.user.name,
            resetCode: reset.code,
            expiresMinutes: reset.expiresMinutes,
          });
        } else {
          console.warn(`[auth/forgot-password] RESEND_API_KEY manquante — impossible d'envoyer le code par e-mail à ${reset.user.email}.`);
        }
      } else {
        // Fallback Supabase Auth si le compte existe uniquement dans Supabase
        const { url, serviceKey } = getSupabaseServerConfig();
        if (url && serviceKey) {
          try {
            const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
            const { data: listed } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
            const targetUser = listed?.users?.find((u) => String(u.email || '').trim().toLowerCase() === email);
            if (targetUser?.id) {
              const code = String(crypto.randomInt(100000, 1000000));
              const expiresMinutes = 15;
              const expiresAt = Date.now() + expiresMinutes * 60 * 1000;
              const codeHash = crypto
                .createHash('sha256')
                .update(`${code}:${targetUser.id}:${expiresAt}`)
                .digest('hex');
              const existingAppMeta =
                targetUser.app_metadata && typeof targetUser.app_metadata === 'object'
                  ? targetUser.app_metadata
                  : {};
              await adminClient.auth.admin.updateUserById(targetUser.id, {
                app_metadata: {
                  ...existingAppMeta,
                  pwd_reset_hash: codeHash,
                  pwd_reset_exp: expiresAt,
                  pwd_reset_attempts: 0,
                },
              });
              if (isResendConfigured()) {
                await sendPasswordResetEmail({
                  to: email,
                  username: String(targetUser.user_metadata?.username || targetUser.user_metadata?.name || email.split('@')[0]),
                  resetCode: code,
                  expiresMinutes,
                });
              }
            }
          } catch {
            // non-blocking anti-enumeration
          }
        }
      }

      // Réponse générique anti-énumération : ne révèle jamais si un compte existe ou non
      return res.json({
        success: true,
        emailServiceReady: isResendConfigured(),
        message: isResendConfigured()
          ? 'Si un compte correspond à cette adresse, un code de réinitialisation à 6 chiffres vient d’être envoyé par e-mail.'
          : 'Demande enregistrée. Note : le service d’envoi d’e-mails (RESEND_API_KEY) doit être configuré sur le serveur pour expédier le code.',
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Erreur lors de la demande.' });
    }
  });

  app.post('/api/auth/reset-password', resetRateLimiter, async (req: Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const code = String(req.body?.code || '').trim();
      const newPassword = String(req.body?.newPassword || req.body?.password || '');

      if (!email || !code || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Adresse e-mail, code de vérification et nouveau mot de passe requis.',
        });
      }

      if (
        newPassword.length < 8 ||
        !/[a-z]/.test(newPassword) ||
        !/[A-Z]/.test(newPassword) ||
        !/[0-9]/.test(newPassword) ||
        !/[^A-Za-z0-9\s]/.test(newPassword)
      ) {
        return res.status(400).json({
          success: false,
          error:
            'Le mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
        });
      }

      const result = db.verifyAndResetPassword(email, code, newPassword);
      if (result.success && result.user) {
        // Synchronise également dans Supabase Auth si configuré
        const { url, serviceKey } = getSupabaseServerConfig();
        if (url && serviceKey) {
          try {
            const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
            const { data: listed } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
            const target = listed?.users?.find((u) => (u.email || '').toLowerCase() === result.user!.email.toLowerCase());
            if (target?.id) {
              await adminClient.auth.admin.updateUserById(target.id, { password: newPassword, email_confirm: true });
            }
          } catch {
            // non-blocking mirror
          }
        }

        db.recordActivityLog({
          type: 'password_reset',
          target: result.user.email,
          actor: `@${result.user.username || result.user.name}`,
          summary: `Mot de passe réinitialisé avec succès (@${result.user.username || result.user.name})`,
          metadata: { userId: result.user.id },
        });

        return res.json({
          success: true,
          message: 'Mot de passe mis à jour. Vous pouvez maintenant vous connecter.',
        });
      }

      // Fallback Supabase Auth app_metadata si le compte existe uniquement dans Supabase
      const { url, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: listed } = await adminClient.auth.admin.listUsers({ perPage: 1000 });
        const targetUser = listed?.users?.find((u) => String(u.email || '').trim().toLowerCase() === email);
        const appMeta =
          targetUser?.app_metadata && typeof targetUser.app_metadata === 'object'
            ? (targetUser.app_metadata as Record<string, any>)
            : null;
        if (targetUser?.id && appMeta?.pwd_reset_hash && appMeta?.pwd_reset_exp) {
          if (Number(appMeta.pwd_reset_exp) < Date.now()) {
            return res.status(400).json({ success: false, error: 'Ce code a expiré. Demandez un nouveau code.' });
          }
          const attempts = Number(appMeta.pwd_reset_attempts || 0);
          if (attempts >= 5) {
            return res.status(400).json({ success: false, error: 'Trop de tentatives. Demandez un nouveau code.' });
          }
          const candidateHash = crypto
            .createHash('sha256')
            .update(`${code}:${targetUser.id}:${appMeta.pwd_reset_exp}`)
            .digest('hex');
          const storedHash = String(appMeta.pwd_reset_hash);
          const isMatch =
            candidateHash.length === storedHash.length &&
            crypto.timingSafeEqual(Buffer.from(candidateHash), Buffer.from(storedHash));
          if (!isMatch) {
            await adminClient.auth.admin.updateUserById(targetUser.id, {
              app_metadata: { ...appMeta, pwd_reset_attempts: attempts + 1 },
            });
            return res.status(400).json({ success: false, error: 'Code de réinitialisation invalide ou expiré.' });
          }
          const { error: updateErr } = await adminClient.auth.admin.updateUserById(targetUser.id, {
            password: newPassword,
            email_confirm: true,
            app_metadata: {
              ...appMeta,
              pwd_reset_hash: null,
              pwd_reset_exp: null,
              pwd_reset_attempts: 0,
            },
          });
          if (updateErr) {
            return res.status(500).json({ success: false, error: 'Impossible de mettre à jour le mot de passe.' });
          }
          return res.json({
            success: true,
            message: 'Mot de passe mis à jour. Vous pouvez maintenant vous connecter.',
          });
        }
      }

      return res.status(400).json({
        success: false,
        error: result.error || 'Code de réinitialisation invalide ou expiré.',
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Erreur lors de la réinitialisation.' });
    }
  });

  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const session = await requireMemberSession(req, res);
    if (!session) return;
    try {
      const email = (session.user.email || '').toLowerCase();
      const stored = db.getUserByEmail(email);
      const memberProfile = ecosystemService.ensureMemberProfile({
        email,
        userId: session.user.id,
        name: stored?.name || (session.user as any).name,
      });
      const resolvedRole = normalizeAccountRole(
        stored?.role || (session.user as any).role,
        email
      );
      const baseUser = stored
        ? { ...db.sanitizeUser(stored), role: resolvedRole }
        : {
            id: session.user.id,
            email,
            username: (session.user as any).username || email.split('@')[0],
            name: (session.user as any).name || email.split('@')[0],
            role: resolvedRole,
            emailVerified: true,
            createdAt: new Date().toISOString(),
          };
      const effectiveDisplayName =
        memberProfile.displayName || memberProfile.name || baseUser.name || email.split('@')[0];
      const effectiveUser = {
        ...baseUser,
        name: effectiveDisplayName,
        displayName: effectiveDisplayName,
        firstName: memberProfile.firstName || '',
        lastName: memberProfile.lastName || '',
        bio: memberProfile.bio || '',
        phone: memberProfile.phone || '',
        city: memberProfile.city || '',
        birthDate: memberProfile.birthDate || null,
        avatarUrl:
          memberProfile.avatarUrl ??
          ('avatarUrl' in baseUser ? baseUser.avatarUrl : null) ??
          null,
        referralCode: memberProfile.referralCode,
      };
      const adminApiKey = issueAdminSessionApiKey({
        id: effectiveUser.id,
        email: effectiveUser.email,
        role: effectiveUser.role,
      });
      return res.json({
        success: true,
        user: effectiveUser,
        ...(adminApiKey ? { adminApiKey } : {}),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Émet une clé x-admin-api-key éphémère signée HMAC pour une session Super Admin déjà authentifiée
  app.post('/api/admin/session-key', async (req: Request, res: Response) => {
    const session = await requireMemberSession(req, res);
    if (!session) return;
    const email = String(session.user.email || '').toLowerCase();
    const role = normalizeAccountRole((session.user as any).role, email);
    const adminApiKey = issueAdminSessionApiKey({
      id: String(session.user.id || email),
      email,
      role,
    });
    if (!adminApiKey) {
      return res.status(403).json({
        success: false,
        error: 'Droits administrateur requis pour obtenir une clé de session x-admin-api-key.',
      });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      success: true,
      adminApiKey,
      expiresInSeconds: 7200,
    });
  });

  // Statut de mise en production (Super Administrateur uniquement — aucune valeur de secret exposée)
  app.get('/api/admin/production-readiness', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const { url, anonKey, serviceKey } = getSupabaseServerConfig();
    const supabaseHealth = await checkSupabaseHealth();
    const jekoReady = jekopayService.isConfigured() && jekopayService.hasWebhookSecret();
    const publicDomain = (
      process.env.APP_PUBLIC_URL ||
      process.env.APP_URL ||
      (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '')
    ).trim();
    const resendReady = isResendConfigured();
    const sessionSecretFixed = Boolean((process.env.SESSION_SECRET || '').trim());

    const checks = [
      {
        id: 'database',
        label: 'Base de données Cloud (Supabase)',
        ready: Boolean(url && (serviceKey || anonKey) && supabaseHealth.connected),
        detail:
          supabaseHealth.connected
            ? `Connectée en direct (${supabaseHealth.latencyMs ?? 0} ms${serviceKey ? ' · clé serveur active' : ' · clé publique'})`
            : url && (serviceKey || anonKey)
              ? `Variables présentes mais connexion en échec : ${supabaseHealth.error || 'vérifiez les tables SQL'}`
              : 'Mode disque local — renseignez VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY',
      },
      {
        id: 'payments',
        label: 'Paiements réels (JekoPay)',
        ready: jekoReady,
        detail: jekoReady
          ? 'Clés API et signature webhook configurées'
          : 'Renseignez JEKOPAY_API_KEY_ID, JEKOPAY_API_KEY_SECRET, JEKOPAY_STORE_ID et JEKOPAY_WEBHOOK_SECRET',
      },
      {
        id: 'emails',
        label: 'E-mails transactionnels (Resend)',
        ready: resendReady,
        detail: resendReady
          ? `Expéditeur actif : ${getResendFromAddress()}`
          : 'Renseignez RESEND_API_KEY et RESEND_FROM_EMAIL pour les billets & réinitialisations',
      },
      {
        id: 'domain',
        label: 'Domaine public (APP_PUBLIC_URL)',
        ready: Boolean(publicDomain),
        detail: publicDomain ? publicDomain : 'Renseignez APP_PUBLIC_URL (ex. https://lumareel.co) pour les liens de retour',
      },
      {
        id: 'sessions',
        label: 'Sessions persistantes & sécurité',
        ready: true,
        detail: sessionSecretFixed
          ? 'Cookies sécurisés + clé de session dédiée + protection anti-abus actifs'
          : 'Cookies sécurisés + protection anti-abus actifs (clé de session générée automatiquement)',
      },
    ];

    const readyCount = checks.filter((c) => c.ready).length;
    return res.json({
      success: true,
      readyCount,
      totalCount: checks.length,
      allReady: readyCount === checks.length,
      usersCount: db.getAllUsers().length,
      checks,
    });
  });

  // Suppression de son propre compte par un utilisateur authentifié
  app.delete('/api/auth/account', async (req: Request, res: Response) => {
    const session = await requireMemberSession(req, res);
    if (!session) return;
    try {
      const email = (session.user.email || '').toLowerCase();
      if (!email) {
        return res.status(400).json({ success: false, error: 'Compte introuvable.' });
      }
      const result = db.deleteUser(email);
      ecosystemService.deleteMemberByEmail(email);
      await deleteUserFromSupabase(email);
      clearSessionCookie(res);
      if (!result.success) {
        return res.json({ success: true, message: 'Votre compte a été supprimé avec succès.' });
      }
      return res.json({ success: true, message: 'Votre compte a été supprimé avec succès.' });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Liste des comptes utilisateurs enregistrés (synchronisée avec Supabase + statut de validité e-mail)
  app.get('/api/admin/users', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const supaUsers = await listUsersFromSupabase();
      for (const su of supaUsers) {
        db.upsertExternalUser(su);
      }
      const rawUsers = db.getAllUsers();
      const users = await Promise.all(
        rawUsers.map(async (u) => {
          const check = await validateRealEmail(u.email || '', { checkMx: false });
          const placeholderReason = isAdminEmail(u.email)
            ? null
            : detectPlaceholderData({
                email: u.email,
                username: u.username,
                name: u.name,
              });
          const sanitized = db.sanitizeUser(u);
          return {
            ...sanitized,
            role: normalizeAccountRole(sanitized.role, sanitized.email),
            emailValid: check.valid,
            emailInvalidReason: check.valid ? undefined : check.error,
            hasPlaceholderData: Boolean(placeholderReason),
            placeholderReason: placeholderReason || undefined,
          };
        })
      );
      res.json({ success: true, users });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Promouvoir / révoquer un administrateur (tous les administrateurs partagent un accès complet identique)
  app.patch('/api/admin/users/:id/role', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const targetId = String(req.params.id || '').trim();
      const requestedRole = String(req.body?.role || '').trim().toLowerCase();
      if (!targetId) {
        return res.status(400).json({ success: false, error: 'Identifiant utilisateur manquant.' });
      }
      if (!['super_admin', 'customer'].includes(requestedRole)) {
        return res.status(400).json({
          success: false,
          error: 'Rôle invalide. Utilisez super_admin (accès complet) ou customer (membre).',
        });
      }

      const targetUser = db.getUserById(targetId) || db.getUserByEmail(String(req.body?.email || ''));
      const targetEmail = String(targetUser?.email || req.body?.email || '').trim().toLowerCase();
      if (requestedRole === 'customer' && isAdminEmail(targetEmail)) {
        return res.status(403).json({
          success: false,
          error: 'Impossible de retirer les droits administrateur d’un compte fondateur protégé.',
        });
      }
      if (
        requestedRole === 'customer' &&
        targetEmail &&
        targetEmail === String(adminSession.user.email || '').toLowerCase()
      ) {
        return res.status(403).json({
          success: false,
          error: 'Vous ne pouvez pas révoquer vos propres droits administrateur.',
        });
      }

      const updatedLocal = db.updateUserRole(
        targetUser?.id || targetId,
        requestedRole as 'super_admin' | 'customer'
      );

      const sb = getServerSupabaseAdminClient();
      if (sb) {
        try {
          if (targetUser?.id) {
            await sb.from('users').update({ role: requestedRole }).eq('id', targetUser.id);
          } else if (targetEmail) {
            await sb.from('users').update({ role: requestedRole }).ilike('email', targetEmail);
          }
          if (targetEmail) {
            const { data: listed } = await sb.auth.admin.listUsers({ perPage: 500 });
            const matched = listed?.users?.find(
              (au) => String(au.email || '').trim().toLowerCase() === targetEmail
            );
            if (matched?.id) {
              await sb.auth.admin.updateUserById(matched.id, {
                user_metadata: { ...(matched.user_metadata || {}), role: requestedRole },
              });
            }
          }
        } catch {
          // non-blocking mirror
        }
      }

      db.recordActivityLog({
        type: 'role_updated',
        target: targetEmail || targetId,
        actor: String(adminSession.user.email || 'admin'),
        summary:
          requestedRole === 'super_admin'
            ? `Accès administrateur complet accordé à ${targetEmail || targetId}`
            : `Accès administrateur retiré pour ${targetEmail || targetId}`,
        metadata: { userId: targetId, role: requestedRole },
      });

      return res.json({
        success: true,
        user: updatedLocal || { id: targetId, email: targetEmail, role: requestedRole },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Audit des modifications tarifaires (billets & Black Card)
  app.get('/api/admin/price-audit', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const localLogs = db
        .getActivityLogs()
        .filter((l) => l.type === 'price_changed')
        .slice(0, 100);
      const sb = getServerSupabaseAdminClient();
      let supaLogs: any[] = [];
      if (sb) {
        try {
          const { data } = await sb
            .from('price_change_audit_logs')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(100);
          if (Array.isArray(data)) supaLogs = data;
        } catch {
          // table optional in preview
        }
      }
      return res.json({ success: true, logs: supaLogs.length > 0 ? supaLogs : localLogs, localLogs });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Prévisualisation d'assainissement utilisateurs (e-mails invalides, données fictives, comptes non vérifiés)
  app.post('/api/admin/users/sanitize/preview', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const options = {
        checkInvalidEmail: req.body?.checkInvalidEmail !== false,
        checkPlaceholderData: req.body?.checkPlaceholderData !== false,
        checkUnverified: req.body?.checkUnverified !== false,
        checkMx: req.body?.checkMx !== false,
      };
      const report = await previewUserSanitization(options);
      res.json({ success: true, ...report });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || 'Échec de l’analyse d’assainissement.' });
    }
  });

  // Administration : Exécution de l'assainissement utilisateurs (local + Supabase Auth + public.users)
  app.post('/api/admin/users/sanitize', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const options = {
        checkInvalidEmail: req.body?.checkInvalidEmail !== false,
        checkPlaceholderData: req.body?.checkPlaceholderData !== false,
        checkUnverified: req.body?.checkUnverified !== false,
        checkMx: req.body?.checkMx !== false,
      };
      const result = await executeUserSanitization(adminSession.user.email || 'Administrateur', options);
      res.json({
        success: true,
        ...result,
        message:
          result.deletedCount > 0
            ? `Assainissement terminé : ${result.deletedCount} compte(s) invalide(s) ou fictif(s) supprimé(s).`
            : 'Base utilisateurs saine : aucun compte invalide ou fictif détecté.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message || 'Échec de l’assainissement.' });
    }
  });

  // Administration : Purge automatique de tous les utilisateurs ayant une adresse e-mail invalide (format, jetable, faute ou domaine sans MX)
  app.post('/api/admin/users/purge-invalid', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const deletedUsers: Array<{ id: string; email: string; reason: string }> = [];
      const localUsers = db.getAllUsers();

      for (const u of localUsers) {
        if (isAdminEmail(u.email)) continue;
        const check = await validateRealEmail(u.email || '', { checkMx: true });
        if (!check.valid) {
          const del = db.deleteUser(u.id);
          if (del.success) {
            ecosystemService.deleteMemberByEmail(u.email || '');
            deletedUsers.push({
              id: u.id,
              email: u.email || '',
              reason: check.error || 'Adresse e-mail invalide',
            });
          }
        }
      }

      // Nettoyer également les profils membres orphelins dont l'e-mail est invalide
      for (const memberEmail of ecosystemService.getMemberEmails()) {
        if (isAdminEmail(memberEmail)) continue;
        const check = await validateRealEmail(memberEmail, { checkMx: true });
        if (!check.valid) {
          ecosystemService.deleteMemberByEmail(memberEmail);
          if (!deletedUsers.some((d) => d.email.toLowerCase() === memberEmail.toLowerCase())) {
            deletedUsers.push({
              id: `profile:${memberEmail}`,
              email: memberEmail,
              reason: check.error || 'Adresse e-mail invalide',
            });
          }
        }
      }

      // Si Supabase serviceKey est configuré, supprimer aussi les comptes à e-mail invalide dans Supabase
      const { url, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        try {
          const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data: authList } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
          for (const au of authList?.users || []) {
            if (isAdminEmail(au.email)) continue;
            const check = await validateRealEmail(au.email || '', { checkMx: true });
            if (!check.valid) {
              try {
                await adminClient.auth.admin.deleteUser(au.id);
              } catch {
                // ignore individual Supabase Auth delete failure
              }
              try {
                await adminClient.from('users').delete().eq('id', au.id);
              } catch {
                // ignore individual Supabase profile delete failure
              }
              if (!deletedUsers.some((d) => d.email.toLowerCase() === (au.email || '').toLowerCase())) {
                deletedUsers.push({
                  id: au.id,
                  email: au.email || '',
                  reason: check.error || 'Adresse e-mail invalide',
                });
              }
            }
          }
        } catch {
          // non-blocking
        }
      }

      if (deletedUsers.length > 0) {
        db.recordActivityLog({
          type: 'users_purged_invalid',
          target: `${deletedUsers.length} compte(s) invalide(s)`,
          actor: adminSession.user.email || 'Administrateur',
          summary: `Purge de ${deletedUsers.length} compte(s) à e-mail invalide (${deletedUsers.slice(0, 3).map((d) => d.email).join(', ')}${deletedUsers.length > 3 ? '…' : ''})`,
          metadata: {
            deletedCount: deletedUsers.length,
          },
        });
      }

      res.json({
        success: true,
        deletedCount: deletedUsers.length,
        deletedUsers,
        message:
          deletedUsers.length > 0
            ? `${deletedUsers.length} utilisateur(s) avec e-mail invalide supprimé(s).`
            : 'Aucun utilisateur avec e-mail invalide détecté.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Suppression manuelle d'un compte utilisateur
  app.delete('/api/admin/users/:id', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const { id } = req.params;
      const targetUser = db.getAllUsers().find((u) => u.id === id || u.email === id.toLowerCase());
      const result = db.deleteUser(id);
      const emailToRemove = result.deletedEmail || targetUser?.email || (id.includes('@') ? id.toLowerCase() : '');
      const supaDeleted = await deleteUserFromSupabase(emailToRemove || id);
      if (!result.success && !supaDeleted) {
        return res.status(400).json(result);
      }
      if (emailToRemove) {
        ecosystemService.deleteMemberByEmail(emailToRemove);
      }
      db.recordActivityLog({
        type: 'user_deleted',
        target: emailToRemove || id,
        actor: adminSession.user.email || 'Administrateur',
        summary: `Suppression manuelle du compte ${targetUser?.username ? `@${targetUser.username} (${emailToRemove})` : emailToRemove || id}`,
        metadata: {
          deletedUserId: id,
          deletedEmail: emailToRemove || undefined,
        },
      });
      res.json({ success: true, message: 'Utilisateur supprimé (local et Supabase).' });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Purge de tous les autres utilisateurs (hors administrateur principal)
  app.delete('/api/admin/users', async (req: Request, res: Response) => {
    const adminSession = await requireMemberAdmin(req, res, ['super_admin']);
    if (!adminSession) return;
    try {
      const purged = db.deleteAllNonAdminUsers();
      const adminEmails = db
        .getAllUsers()
        .filter((u) => isAdminEmail(u.email) || isAdminRole(u.role))
        .map((u) => u.email.toLowerCase());
      const adminEmailSet = new Set(adminEmails);
      ecosystemService.purgeNonAdminMembers(adminEmails);

      // Si Supabase serviceKey est configuré, supprimer aussi les comptes non-admin dans Supabase
      const { url, serviceKey } = getSupabaseServerConfig();
      if (url && serviceKey) {
        try {
          const adminClient = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data: authList } = await adminClient.auth.admin.listUsers({ page: 1, perPage: 1000 });
          for (const au of authList?.users || []) {
            const auEmail = String(au.email || '').trim().toLowerCase();
            if (!isAdminEmail(auEmail) && !adminEmailSet.has(auEmail)) {
              try {
                await adminClient.auth.admin.deleteUser(au.id);
              } catch {
                // ignore individual Supabase Auth delete failure
              }
              try {
                await adminClient.from('users').delete().eq('id', au.id);
              } catch {
                // ignore individual Supabase profile delete failure
              }
            }
          }
        } catch {
          // non-blocking
        }
      }

      if (purged.deletedCount > 0) {
        db.recordActivityLog({
          type: 'users_purged',
          target: `${purged.deletedCount} compte(s)`,
          actor: adminSession.user.email || 'Administrateur',
          summary: `Suppression groupée de ${purged.deletedCount} compte(s) non-administrateur(s)`,
          metadata: {
            deletedCount: purged.deletedCount,
          },
        });
      }

      res.json({
        success: true,
        deletedCount: purged.deletedCount,
        message: `${purged.deletedCount} autre(s) utilisateur(s) supprimé(s).`,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Administration : Journal d'activité critique en lecture seule (inscriptions, achats billets, suppressions)
  app.get('/api/admin/activity-logs', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
    try {
      const type = typeof req.query.type === 'string' ? req.query.type : 'all';
      const limit = Number(req.query.limit || 200);
      const logs = db.getActivityLogs({ type, limit });
      res.json({ success: true, readOnly: true, logs });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 5. Checkout & Ticketing Orders
  app.post('/api/orders/checkout', (req: Request, res: Response) => {
    try {
      const {
        customerId,
        customerName,
        customerEmail,
        customerPhone,
        eventId,
        categoryId,
        quantity,
        items,
        paymentProvider,
        eventSnapshot,
        flashSaleId,
        couponCode,
      } = req.body;
      if (!customerEmail || !eventId || (!categoryId && (!Array.isArray(items) || items.length === 0))) {
        return res.status(400).json({ success: false, error: 'Données de commande incomplètes.' });
      }

      let flashSalePricing:
        | {
            flashSaleId: string;
            flashSaleTitle: string;
            categoryId: string;
            promotionalUnitPrice: number;
            originalUnitPrice: number;
          }
        | undefined;

      const rawItemsForPricing =
        Array.isArray(items) && items.length > 0
          ? items.filter((i: any) => i && i.categoryId && Number(i.quantity) > 0)
          : [{ categoryId: String(categoryId), quantity: Number(quantity || 1) }];

      if (flashSaleId && String(flashSaleId).trim()) {
        const targetEvent = db.getEvent(String(eventId)) || eventSnapshot;

        const resolvedFlash = ecosystemService.resolveFlashSaleForOrder({
          flashSaleId: String(flashSaleId).trim(),
          eventId: String(eventId),
          items: rawItemsForPricing.map((i: any) => ({
            categoryId: String(i.categoryId),
            quantity: Math.max(1, Math.round(Number(i.quantity || 1))),
          })),
          categories: Array.isArray(targetEvent?.categories) ? targetEvent.categories : [],
          userEmail: String(customerEmail),
          userId: customerId ? String(customerId) : undefined,
        });

        flashSalePricing = {
          flashSaleId: resolvedFlash.flashSaleId,
          flashSaleTitle: resolvedFlash.flashSaleTitle,
          categoryId: resolvedFlash.categoryId,
          promotionalUnitPrice: resolvedFlash.promotionalUnitPrice,
          originalUnitPrice: resolvedFlash.originalUnitPrice,
        };
      }

      // Validation serveur stricte du coupon fidélité (ne fait jamais confiance au total frontend)
      let couponPricing:
        | {
            couponId: string;
            couponCode: string;
            discountAmount: number;
          }
        | undefined;
      const cleanCouponCode = typeof couponCode === 'string' ? couponCode.trim().toUpperCase() : '';
      let serverSubtotalFcfa = 0;
      const officialEvent = db.getEvent(String(eventId));
      if (officialEvent) {
        for (const item of rawItemsForPricing) {
          const cat = officialEvent.categories.find((c) => c.id === String(item.categoryId));
          if (!cat) continue;
          const isFlashLine =
            Boolean(flashSalePricing) && flashSalePricing!.categoryId === cat.id;
          const unit = isFlashLine
            ? Math.max(0, Math.round(flashSalePricing!.promotionalUnitPrice))
            : cat.price;
          serverSubtotalFcfa += unit * Math.max(1, Math.round(Number(item.quantity || 1)));
        }
      }

      if (cleanCouponCode) {
        const couponCheck = rewardsAutomationService.validateCouponForCheckout({
          code: cleanCouponCode,
          memberEmail: String(customerEmail),
          eventId: String(eventId),
          categoryIds: rawItemsForPricing.map((i: any) => String(i.categoryId)),
          subtotalFcfa: serverSubtotalFcfa,
          hasFlashSale: Boolean(flashSalePricing),
        });
        if (!couponCheck.valid || !couponCheck.coupon) {
          return res.status(400).json({
            success: false,
            error: couponCheck.error || 'Coupon fidélité invalide.',
          });
        }
        couponPricing = {
          couponId: couponCheck.coupon.id,
          couponCode: couponCheck.coupon.code,
          discountAmount: couponCheck.discountAmount,
        };
      }

      const result = db.createPendingOrder({
        customerId: customerId || 'guest',
        customerName: customerName || 'Invité',
        customerEmail,
        customerPhone,
        eventId,
        categoryId: categoryId || items?.[0]?.categoryId,
        quantity: Number(quantity || 1),
        paymentProvider: paymentProvider || 'jekopay',
        items,
        eventSnapshot,
        flashSalePricing,
        couponPricing,
      });

      if (!result.success) {
        return res.status(400).json(result);
      }

      // Réservation atomique du coupon pendant le paiement en attente
      if (result.order && cleanCouponCode && couponPricing) {
        try {
          rewardsAutomationService.reserveCouponForOrder({
            code: cleanCouponCode,
            memberEmail: String(customerEmail),
            orderId: result.order.id,
            eventId: String(eventId),
            categoryIds: rawItemsForPricing.map((i: any) => String(i.categoryId)),
            subtotalFcfa: serverSubtotalFcfa,
            hasFlashSale: Boolean(flashSalePricing),
          });
        } catch (reserveErr: any) {
          return res.status(409).json({
            success: false,
            error: reserveErr?.message || 'Ce coupon vient d’être réservé ou n’est plus disponible.',
          });
        }
      }

      if (result.order) {
        void syncOrderAndTicketsToSupabase(result.order, []);
      }

      res.json(result);
    } catch (error: any) {
      res.status(400).json({ success: false, error: error.message });
    }
  });

  // ============================================================================
  // JEKOPAY PAYMENT GATEWAY ARCHITECTURE (Mobile Money CI & Cartes — api.jeko.africa)
  // ============================================================================
  const resolvePublicBaseUrl = (req: Request): string => {
    const configured = (process.env.APP_PUBLIC_URL || '').trim().replace(/\/+$/, '');
    if (configured) return configured;
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    return `${proto}://${host}`;
  };

  const fulfillJekoPayTransaction = (reference: string, providerTxId?: string) => {
    const tx = jekopayService.getTransaction(reference);
    if (!tx) return null;

    if (tx.kind === 'ticket_order') {
      const confirmed = db.confirmPaymentAndIssueTickets(tx.orderId, providerTxId || tx.reference);
      if (confirmed?.success && confirmed.order) {
        const issuedTickets = confirmed.tickets || confirmed.order.tickets || [];
        void syncOrderAndTicketsToSupabase(confirmed.order, issuedTickets);
        try {
          if (confirmed.order.flashSaleId) {
            ecosystemService.recordFlashSaleOrderCompletion({
              flashSaleId: confirmed.order.flashSaleId,
              userEmail: confirmed.order.customerEmail,
              userName: confirmed.order.customerName,
              quantity: Number(confirmed.order.quantity || 1),
              orderReference: confirmed.order.reference,
            });
          }
          // Consommation définitive du coupon fidélité réservé sur cette commande
          rewardsAutomationService.consumeReservedCouponForOrder(confirmed.order.id);
          ecosystemService.onOrderCompleted({
            customerEmail: confirmed.order.customerEmail,
            customerName: confirmed.order.customerName,
            orderId: confirmed.order.id,
            categoryName: confirmed.order.categoryName,
            quantity: Number(confirmed.order.quantity || 1),
            eventTitle: confirmed.order.eventTitle,
          });
        } catch (loyaltyErr) {
          console.warn('[LOYALTY ORDER HOOK WARN]', loyaltyErr);
        }

        const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
        const emailDb = sbUrl && sbServiceKey
          ? createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } })
          : null;
        const matchedEvent = db.getEvent(confirmed.order.eventId);

        void (async () => {
          await sendTicketConfirmationEmail({
            to: confirmed.order!.customerEmail,
            customerName: confirmed.order!.customerName,
            orderReference: confirmed.order!.reference,
            eventTitle: confirmed.order!.eventTitle,
            eventDate: confirmed.order!.eventDate,
            eventTime: matchedEvent?.time || issuedTickets[0]?.eventTime,
            eventVenue: confirmed.order!.eventVenue,
            eventDescription: matchedEvent?.description,
            eventImage: matchedEvent?.officialPoster || matchedEvent?.bannerImage,
            categoryName: confirmed.order!.categoryName,
            totalAmount: Number(confirmed.order!.totalAmount || 0),
            currency: confirmed.order!.currency || 'FCFA',
            tickets: issuedTickets.map((t: any) => ({
              serialNumber: t.serialNumber,
              holderName: t.holderName,
            })),
            db: emailDb,
          });

          await sendTicketDeliveryEmail({
            to: confirmed.order!.customerEmail,
            customerName: confirmed.order!.customerName,
            orderReference: confirmed.order!.reference,
            eventTitle: confirmed.order!.eventTitle,
            eventDate: confirmed.order!.eventDate,
            eventTime: matchedEvent?.time || issuedTickets[0]?.eventTime,
            eventVenue: confirmed.order!.eventVenue,
            categoryName: confirmed.order!.categoryName,
            artistName: matchedEvent?.artist,
            categoryPrice: Number(confirmed.order!.unitPrice || 0),
            tickets: issuedTickets.map((t: any) => ({
              serialNumber: t.serialNumber,
              holderName: t.holderName,
              token: t.token,
            })),
            db: emailDb,
          });
        })().catch((emailErr) => {
          console.error('[TICKET REAL EMAIL DELIVERY ERROR]', emailErr);
        });
      }
      return confirmed;
    }

    if (tx.kind === 'membership_card') {
      const meta = (tx.metadata || {}) as Record<string, any>;
      const existingCard = membershipService.getCardByEmail(tx.customerEmail);
      if (existingCard) {
        return { success: true, card: existingCard };
      }

      const issued = membershipService.issueMembershipCard({
        userId: String(meta.userId || `usr_${crypto.randomBytes(6).toString('hex')}`),
        planId: String(meta.planId || membershipService.getPlans()[0]?.id || 'plan_founders_annual'),
        cardholderName: tx.customerName,
        cardholderEmail: tx.customerEmail,
        customerPhone: tx.customerPhone,
        paymentMethod: tx.channel,
        paymentReference: providerTxId || tx.reference,
        shippingAddress: meta.shippingAddress,
      });

      try {
        ecosystemService.onBlackCardActivated({
          email: issued.card.cardholderEmail,
          name: issued.card.cardholderName,
          userId: issued.card.userId,
          cardNumber: issued.card.cardNumber,
        });
      } catch (loyaltyErr) {
        console.warn('[LOYALTY CARD HOOK WARN]', loyaltyErr);
      }

      void sendBlackCardActivationEmail({
        to: issued.card.cardholderEmail,
        cardholderName: issued.card.cardholderName,
        cardNumber: issued.card.cardNumber,
        expiresAt: issued.card.expiresAt,
        orderReference: providerTxId || tx.reference,
      });

      return { success: true, card: issued.card, physicalOrder: issued.physicalOrder };
    }

    if (tx.kind === 'tv_pass') {
      const sub = lumareelTvService.activateSubscriptionFromPayment(
        tx.reference,
        providerTxId || tx.reference
      );
      if (sub) {
        return { success: true, subscription: sub };
      }
    }

    return null;
  };

  // Public JekoPay readiness & supported channels (zero secrets exposed)
  app.get('/api/payments/jekopay/config', (_req: Request, res: Response) => {
    res.json({ success: true, ...jekopayService.getPublicConfig() });
  });

  // Admin-only launch readiness summary (booleans only, zero secrets exposed)
  app.get('/api/payments/readiness', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const cfg = jekopayService.getPublicConfig();
    return res.json({
      success: true,
      readiness: {
        supabasePublicConfigured: Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY),
        supabaseServiceKeyConfigured: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY),
        jekopayTransactionStoreConfigured: Boolean((process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) && (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY)),
        jekopayConfigured: cfg.configured,
        jekopayApiKeyIdConfigured: Boolean(process.env.JEKOPAY_API_KEY_ID),
        jekopayWebhookSecretConfigured: jekopayService.hasWebhookSecret(),
        jekopayStoreIdConfigured: jekopayService.hasStoreId(),
        jekopayEnvironment: cfg.environment,
        resendConfigured: isResendConfigured(),
        resendFrom: getResendFromAddress(),
        adminApiKeyConfigured: Boolean(process.env.ADMIN_API_KEY),
        publicUrl: resolvePublicBaseUrl(req),
      },
    });
  });

  // Admin-only Resend test email endpoint
  app.post('/api/email/test', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const to = String(req.body?.to || '').trim().toLowerCase();
    const result = await sendResendEmail({
      to,
      subject: 'Test Resend réussi — LUMAREEL CO.',
      html: '<div style="background:#050505;color:#fff;padding:24px;font-family:sans-serif;"><h2 style="color:#d4af37;">LUMAREEL CO.</h2><p>Votre intégration Resend est active et prête à envoyer les billets et confirmations LUMAREEL Black Card.</p></div>',
      text: 'LUMAREEL CO. — Votre intégration Resend est active et prête pour la production.',
      type: 'system_test',
    });
    return res.status(result.sent ? 200 : 400).json({ success: result.sent, ...result });
  });

  // Initiate JekoPay payment (server-authoritative amount lookup)
  app.post('/api/payments/jekopay/initiate', async (req: Request, res: Response) => {
    try {
      const {
        kind = 'ticket_order',
        orderId,
        planId,
        channel = 'wave',
        customerName,
        customerEmail,
        customerPhone,
        shippingAddress,
        userId,
      } = req.body || {};

      const validChannels: JekoPayChannel[] = ['wave', 'orange_money', 'mtn_momo', 'moov_money', 'djamo', 'card'];
      const safeChannel: JekoPayChannel = validChannels.includes(channel) ? channel : 'wave';
      const baseUrl = resolvePublicBaseUrl(req);

      let amount = 0;
      let reference = '';
      let description = '';
      let resolvedOrderId = '';
      let resolvedName = String(customerName || '').trim();
      let resolvedEmail = String(customerEmail || '').trim().toLowerCase();
      let resolvedPhone = String(customerPhone || '').trim();
      let metadata: Record<string, unknown> | undefined;

      if (kind === 'ticket_order') {
        if (!orderId) {
          return res.status(400).json({ success: false, error: 'Identifiant de commande requis.' });
        }
        const order = db.getOrderByIdOrRef(String(orderId));
        if (!order) {
          return res.status(404).json({ success: false, error: 'Commande introuvable.' });
        }
        amount = order.totalAmount;
        reference = `JEKO-${order.reference}`;
        description = `LUMAREEL — ${order.eventTitle} (${order.quantity} billet${order.quantity > 1 ? 's' : ''})`;
        resolvedOrderId = order.id;
        resolvedName = resolvedName || order.customerName;
        resolvedEmail = resolvedEmail || order.customerEmail;
        resolvedPhone = resolvedPhone || order.customerPhone || '';
      } else if (kind === 'membership_card') {
        if (!resolvedName || !resolvedEmail) {
          return res.status(400).json({ success: false, error: 'Nom complet et e-mail requis.' });
        }
        const activePlans = membershipService.getPlans();
        const plan = planId ? membershipService.getPlanById(String(planId)) : activePlans[0];
        if (!plan) {
          return res.status(404).json({ success: false, error: 'Formule LUMAREEL Black Card introuvable.' });
        }
        const liveCmsBlackCard = ecosystemService.getPublicCms().blackCard;
        amount =
          Number.isFinite(Number(liveCmsBlackCard?.priceAmount)) && Number(liveCmsBlackCard.priceAmount) > 0
            ? Number(liveCmsBlackCard.priceAmount)
            : plan.price;
        resolvedOrderId = `mb_${crypto.randomBytes(6).toString('hex')}`;
        reference = `JEKO-CARD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        description = `LUMAREEL Black Card — ${plan.name}`;
        metadata = {
          planId: plan.id,
          userId: userId || `usr_${crypto.randomBytes(6).toString('hex')}`,
          shippingAddress,
        };
      } else if (kind === 'tv_pass') {
        if (!resolvedEmail) {
          return res.status(400).json({
            success: false,
            error: 'Veuillez vous connecter avec votre adresse e-mail pour souscrire au LUMAREEL TV Pass.',
          });
        }
        const activeTvPlans = lumareelTvService.getActivePlans();
        const tvPlan = planId ? lumareelTvService.getPlanById(String(planId)) : activeTvPlans[0];
        if (!tvPlan || tvPlan.status !== 'active') {
          return res.status(404).json({
            success: false,
            error: 'Formule LUMAREEL TV Pass introuvable ou inactive.',
          });
        }
        amount = tvPlan.price;
        resolvedOrderId = `tvord_${crypto.randomBytes(6).toString('hex')}`;
        reference = `JEKO-TV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        description = `${tvPlan.name} (${tvPlan.durationDays} jours)`;
        lumareelTvService.createPendingSubscription({
          userId: userId ? String(userId) : undefined,
          userEmail: resolvedEmail,
          userName: resolvedName || resolvedEmail.split('@')[0],
          planId: tvPlan.id,
          paymentReference: reference,
        });
        metadata = {
          planId: tvPlan.id,
          userId: userId ? String(userId) : undefined,
        };
      } else {
        return res.status(400).json({ success: false, error: 'Type de transaction invalide.' });
      }

      const tx = await jekopayService.initiatePayment({
        kind,
        orderId: resolvedOrderId,
        reference,
        amount,
        description,
        channel: safeChannel,
        customerName: resolvedName || 'Client LUMAREEL',
        customerEmail: resolvedEmail,
        customerPhone: resolvedPhone,
        notifyUrl: `${baseUrl}/api/payments/jekopay/webhook`,
        returnUrl: `${baseUrl}/?payment_status=success&ref=${encodeURIComponent(reference)}`,
        cancelUrl: `${baseUrl}/?payment_status=cancelled&ref=${encodeURIComponent(reference)}`,
        metadata,
      });

      return res.json({
        success: true,
        transaction: {
          id: tx.id,
          reference: tx.reference,
          providerTransactionId: tx.providerTransactionId,
          status: tx.status,
          amount: tx.amount,
          currency: tx.currency,
          channel: tx.channel,
          paymentUrl: tx.paymentUrl,
          mode: tx.mode,
          environment: tx.environment,
        },
      });
    } catch (error: any) {
      console.error('[JEKOPAY INITIATE ERROR]', error);
      return res.status(502).json({
        success: false,
        error: error.message || 'Impossible d’initialiser le paiement JekoPay.',
      });
    }
  });

  // Verify JekoPay transaction status & fulfill order if confirmed
  app.get('/api/payments/jekopay/verify/:reference', async (req: Request, res: Response) => {
    try {
      const tx = await jekopayService.verifyTransactionStatus(req.params.reference);
      if (!tx) {
        return res.status(404).json({ success: false, error: 'Transaction JekoPay introuvable.' });
      }

      let fulfillment: any = null;
      if (tx.status === 'SUCCESS') {
        fulfillment = fulfillJekoPayTransaction(tx.reference, tx.providerTransactionId || tx.reference);
      } else if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(String(tx.status))) {
        if (tx.kind === 'ticket_order' && tx.orderId) {
          rewardsAutomationService.releaseReservedCouponForOrder(
            tx.orderId,
            `Paiement JekoPay ${tx.status} (${tx.reference})`
          );
        }
      }

      return res.json({
        success: true,
        transaction: {
          id: tx.id,
          reference: tx.reference,
          status: tx.status,
          amount: tx.amount,
          currency: tx.currency,
          channel: tx.channel,
          mode: tx.mode,
          paidAt: tx.paidAt,
        },
        fulfillment,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Mode réel strict : aucune validation simulée / prévisualisation autorisée
  app.post('/api/payments/jekopay/confirm-preview', (_req: Request, res: Response) => {
    return res.status(403).json({
      success: false,
      error: 'Mode réel strict actif : la validation des billets passe uniquement par le paiement réel JekoPay et son webhook signé.',
    });
  });

  // Authentic JekoPay Webhook (/api/payments/jekopay/webhook) with timing-safe HMAC-SHA256 verification (Jeko-Signature) & idempotent fulfillment
  app.post('/api/payments/jekopay/webhook', async (req: Request, res: Response) => {
    try {
      const signature = String(
        req.headers['jeko-signature'] ||
          req.headers['x-jeko-signature'] ||
          req.headers['x-webhook-signature'] ||
          ''
      );
      const rawBody = (req as any).rawBody || JSON.stringify(req.body || {});

      if (!jekopayService.verifyWebhookSignature(rawBody, signature)) {
        return res.status(401).json({ success: false, error: 'Signature webhook JekoPay invalide.' });
      }

      const payload = req.body || {};
      const reference = String(
        payload.reference || payload.merchantReference || payload.data?.reference || ''
      ).trim();
      const providerTxId = String(
        payload.transaction?.id || payload.id || payload.transactionId || ''
      ).trim() || undefined;
      const rawStatus =
        payload.status ??
        payload.transaction?.status ??
        payload.data?.status ??
        req.headers['jeko-event'];
      const normalizedStatus = jekopayService.normalizeStatus(rawStatus);

      if (!reference && !providerTxId) {
        return res.status(400).json({ success: false, error: 'Référence manquante dans la notification.' });
      }

      const lookupKey = reference || providerTxId || '';
      const updated = await jekopayService.updateTransactionStatus(lookupKey, normalizedStatus, providerTxId);
      if (updated && normalizedStatus === 'SUCCESS') {
        fulfillJekoPayTransaction(updated.reference, providerTxId || updated.reference);
      } else if (
        updated &&
        updated.kind === 'ticket_order' &&
        updated.orderId &&
        ['FAILED', 'CANCELLED', 'EXPIRED'].includes(String(normalizedStatus))
      ) {
        rewardsAutomationService.releaseReservedCouponForOrder(
          updated.orderId,
          `Webhook JekoPay ${normalizedStatus} (${updated.reference})`
        );
      }

      return res.status(200).json({ received: true, status: normalizedStatus });
    } catch (error: any) {
      console.error('[JEKOPAY WEBHOOK ERROR]', error);
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // ============================================================================
  // LUMAREEL TV — PLANS, CENTRALIZED ENTITLEMENTS & ADMIN MANAGEMENT
  // ============================================================================

  app.get('/api/tv/plans', (_req: Request, res: Response) => {
    try {
      const plans = lumareelTvService.getActivePlans();
      const cardEligibility = lumareelTvService.getCardEligibilityConfig();
      const paymentConfig = jekopayService.getPublicConfig();
      return res.json({
        success: true,
        plans,
        cardEligibility,
        paymentReady: paymentConfig.configured,
        paymentProvider: paymentConfig.provider,
        paymentEnvironment: paymentConfig.environment,
        channels: paymentConfig.channels,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/tv/entitlement', async (req: Request, res: Response) => {
    try {
      let verifiedEmail: string | null = null;
      const bearer = String(req.headers.authorization || '');
      const token = bearer.startsWith('Bearer ') ? bearer.slice(7) : '';
      const sbUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
      const sbKey =
        process.env.VITE_SUPABASE_ANON_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY;

      let isTokenVerified = false;
      if (token && sbUrl && sbKey) {
        const client = createClient(sbUrl, sbKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data, error } = await client.auth.getUser(token);
        if (!error && data.user?.email) {
          verifiedEmail = data.user.email;
          isTokenVerified = true;
        }
      }

      const allowLocalFallback = process.env.NODE_ENV !== 'production' || !(sbUrl && sbKey);
      if (!verifiedEmail && allowLocalFallback && typeof req.query.email === 'string' && req.query.email.trim()) {
        verifiedEmail = req.query.email.trim().toLowerCase();
      }

      const entitlement = lumareelTvService.evaluateUserEntitlement(verifiedEmail);
      const backstageRewardCheck = rewardsAutomationService.hasActiveBackstageEntitlement(verifiedEmail);
      const hasBackstageSurprise = verifiedEmail
        ? surpriseEngineService.hasActiveBackstageSurprise(verifiedEmail)
        : false;
      if (!entitlement.hasAccess && backstageRewardCheck.hasAccess && backstageRewardCheck.entitlement) {
        entitlement.hasAccess = true;
        entitlement.source = 'tv_pass';
        entitlement.maxTier = 'tv_pass';
        (entitlement as any).rewardEntitlement = {
          id: backstageRewardCheck.entitlement.id,
          code: backstageRewardCheck.entitlement.code,
          title: backstageRewardCheck.entitlement.title,
          expiresAt: backstageRewardCheck.entitlement.expiresAt,
        };
      } else if (!entitlement.hasAccess && hasBackstageSurprise) {
        entitlement.hasAccess = true;
        entitlement.source = 'tv_pass';
        entitlement.maxTier = 'tv_pass';
        (entitlement as any).surpriseEntitlement = {
          kind: 'backstage_access',
          label: 'Accès Backstage débloqué par une surprise LUMARÉEL',
        };
      }
      if (!isTokenVerified && entitlement.cardAccess.cardNumber) {
        entitlement.cardAccess.cardNumber = `****-${entitlement.cardAccess.cardNumber.slice(-4)}`;
      }
      return res.json({
        success: true,
        entitlement,
        paymentReady: jekopayService.isConfigured(),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/tv/overview', async (req: Request, res: Response) => {
    if (!(await requireMemberAdmin(req, res, ['super_admin']))) return;
    try {
      return res.json({
        success: true,
        plans: lumareelTvService.getAllPlans(),
        subscriptions: lumareelTvService.getAllSubscriptions(),
        cardEligibility: lumareelTvService.getCardEligibilityConfig(),
        membershipPlans: membershipService.getPlans(),
        paymentReady: jekopayService.isConfigured(),
        paymentEnvironment: jekopayService.getPublicConfig().environment,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/tv/plans', async (req: Request, res: Response) => {
    if (!(await requireMemberAdmin(req, res, ['super_admin']))) return;
    try {
      const body = req.body || {};
      if (!body.name || typeof body.name !== 'string') {
        return res.status(400).json({ success: false, error: 'Le nom de la formule est requis.' });
      }
      const plan = lumareelTvService.upsertPlan({
        id: body.id ? String(body.id) : undefined,
        name: String(body.name),
        nameEn: body.nameEn ? String(body.nameEn) : undefined,
        description: body.description ? String(body.description) : '',
        descriptionEn: body.descriptionEn ? String(body.descriptionEn) : undefined,
        price: Number(body.price) || 0,
        currency: body.currency ? String(body.currency) : 'FCFA',
        durationDays: Number(body.durationDays) || 30,
        billingCycleLabel: body.billingCycleLabel ? String(body.billingCycleLabel) : undefined,
        billingCycleLabelEn: body.billingCycleLabelEn ? String(body.billingCycleLabelEn) : undefined,
        autoRenew: Boolean(body.autoRenew),
        renewalPolicy: body.renewalPolicy ? String(body.renewalPolicy) : undefined,
        conditions: body.conditions ? String(body.conditions) : undefined,
        status: ['active', 'inactive', 'archived'].includes(body.status) ? body.status : 'active',
      });
      return res.json({ success: true, plan, plans: lumareelTvService.getAllPlans() });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.put('/api/admin/tv/card-eligibility', async (req: Request, res: Response) => {
    if (!(await requireMemberAdmin(req, res, ['super_admin']))) return;
    try {
      const body = req.body || {};
      const updated = lumareelTvService.updateCardEligibilityConfig({
        cardAccessEnabled:
          body.cardAccessEnabled !== undefined ? Boolean(body.cardAccessEnabled) : undefined,
        blackCardIncludesVipTier:
          body.blackCardIncludesVipTier !== undefined
            ? Boolean(body.blackCardIncludesVipTier)
            : undefined,
        enabledPlanIds: Array.isArray(body.enabledPlanIds) ? body.enabledPlanIds : undefined,
      });
      return res.json({ success: true, cardEligibility: updated });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/tv/subscriptions/grant', async (req: Request, res: Response) => {
    if (!(await requireMemberAdmin(req, res, ['super_admin']))) return;
    try {
      const { userEmail, userName, planId, durationDays } = req.body || {};
      if (!userEmail || typeof userEmail !== 'string') {
        return res.status(400).json({ success: false, error: 'Adresse e-mail requise.' });
      }
      const subscription = lumareelTvService.adminGrantSubscription({
        userEmail,
        userName: String(userName || userEmail.split('@')[0]),
        planId: String(planId || ''),
        durationDays: durationDays ? Number(durationDays) : undefined,
      });
      return res.json({
        success: true,
        subscription,
        subscriptions: lumareelTvService.getAllSubscriptions(),
      });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.patch('/api/admin/tv/subscriptions/:id/status', async (req: Request, res: Response) => {
    if (!(await requireMemberAdmin(req, res, ['super_admin']))) return;
    try {
      const { status, reason } = req.body || {};
      const allowed = ['active', 'expired', 'revoked', 'cancelled', 'pending_payment'];
      if (!allowed.includes(String(status))) {
        return res.status(400).json({ success: false, error: 'Statut d’abonnement invalide.' });
      }
      const updated = lumareelTvService.updateSubscriptionStatus(
        req.params.id,
        status,
        reason ? String(reason) : undefined
      );
      if (!updated) {
        return res.status(404).json({ success: false, error: 'Abonnement introuvable.' });
      }
      return res.json({
        success: true,
        subscription: updated,
        subscriptions: lumareelTvService.getAllSubscriptions(),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Real Server-Side Ticket Transfer (revokes old QR token, issues fresh ticket to recipient, sends real Resend emails)
  app.post('/api/tickets/transfer', async (req: Request, res: Response) => {
    try {
      const { ticketId, senderEmail, recipientName, recipientEmail, recipientIdentifier, recipientPhone } = req.body || {};
      const cleanRecipientIdentifier = String(recipientIdentifier || recipientEmail || '').trim().toLowerCase().replace(/^@/, '');
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      const usernameRegex = /^(?=.{3,20}$)[a-z0-9](?:[a-z0-9._]*[a-z0-9_])?$/;
      const isRecipientEmail = emailRegex.test(cleanRecipientIdentifier);
      const isRecipientUsername =
        usernameRegex.test(cleanRecipientIdentifier) &&
        !cleanRecipientIdentifier.includes('..') &&
        !['admin', 'administrator', 'lumareel', 'support', 'help', 'security', 'official', 'staff', 'moderator', 'root', 'system', 'null', 'undefined'].includes(cleanRecipientIdentifier);

      if (!ticketId || !recipientName || (!isRecipientEmail && !isRecipientUsername)) {
        return res.status(400).json({
          success: false,
          error: 'Billet, nom et e-mail ou nom d’utilisateur valide du destinataire requis.',
        });
      }

      const { url: sbUrl, anonKey: sbAnonKey, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      const sbAdmin = sbUrl && sbServiceKey
        ? createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } })
        : null;

      // Resolve authenticated email from Supabase Bearer token when present
      let resolvedSenderEmail = String(senderEmail || '').trim().toLowerCase();
      const bearer = String(req.headers.authorization || '');
      const token = bearer.startsWith('Bearer ') ? bearer.slice(7) : '';
      if (token && sbUrl && (sbAnonKey || sbServiceKey)) {
        try {
          const client = createClient(sbUrl, sbAnonKey || sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data } = await client.auth.getUser(token);
          if (data?.user?.email) {
            resolvedSenderEmail = data.user.email.trim().toLowerCase();
          }
        } catch {
          // fallback handled below
        }
      }

      // Real mode Supabase atomic transfer
      if (sbAdmin) {
        if (!resolvedSenderEmail) {
          return res.status(401).json({
            success: false,
            error: 'Session utilisateur authentifiée requise pour transférer un billet.',
          });
        }

        const { data: ticket } = await sbAdmin
          .from('tickets')
          .select('*')
          .eq('id', String(ticketId))
          .maybeSingle();

        if (ticket) {
          if (String(ticket.holder_email || '').trim().toLowerCase() !== resolvedSenderEmail) {
            return res.status(403).json({ success: false, error: 'Ce billet ne vous appartient pas.' });
          }
          if (ticket.status !== 'valid') {
            return res.status(400).json({ success: false, error: 'Ce billet a déjà été utilisé ou transféré.' });
          }

          let cleanRecipientEmail = cleanRecipientIdentifier;
          if (isRecipientUsername) {
            const { data: recipientUser, error: recipientLookupError } = await sbAdmin
              .from('users')
              .select('id,email,username')
              .eq('username', cleanRecipientIdentifier)
              .maybeSingle();
            if (recipientLookupError) throw recipientLookupError;
            if (!recipientUser?.email) {
              return res.status(404).json({ success: false, error: 'Aucun compte LUMAREEL ne correspond à ce nom d’utilisateur.' });
            }
            cleanRecipientEmail = String(recipientUser.email).trim().toLowerCase();
          }

          if (cleanRecipientEmail === resolvedSenderEmail) {
            return res.status(400).json({ success: false, error: 'Vous ne pouvez pas transférer un billet vers votre propre compte.' });
          }

          if (!(await isDeliverableEmailAddress(cleanRecipientEmail))) {
            return res.status(400).json({
              success: false,
              error: 'Adresse e-mail invalide ou domaine sans serveur de réception vérifiable.',
            });
          }

          const cleanRecipientName = String(recipientName).trim();
          const newTicketId = `tkt_${crypto.randomBytes(6).toString('hex')}`;
          const newToken = `LMR-TKT-${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
          const newSerial = `${ticket.serial_number}-TRF-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

          const { data: transferResult, error: transferErr } = await sbAdmin.rpc('transfer_lumareel_ticket', {
            p_ticket_id: String(ticket.id),
            p_sender_email: resolvedSenderEmail,
            p_recipient_name: cleanRecipientName,
            p_recipient_email: cleanRecipientEmail,
            p_new_ticket_id: newTicketId,
            p_new_token: newToken,
            p_new_serial: newSerial,
          });

          if (transferErr || !transferResult?.ticket) {
            const conflict = /déjà|appartient|introuvable|état/i.test(String(transferErr?.message || ''));
            return res.status(conflict ? 409 : 500).json({
              success: false,
              error: transferErr?.message || 'Impossible de finaliser le transfert du billet.',
            });
          }

          const createdTicket = transferResult.ticket;
          const revokedTicketId = transferResult.revokedTicketId || ticket.id;

          // Synchroniser la révocation si le billet existait en cache local
          const localTicket = db.getTicketByToken(String(revokedTicketId));
          if (localTicket) {
            localTicket.status = 'cancelled';
          }

          let recipientEmailResult: any = null;
          try {
            recipientEmailResult = await sendTicketTransferEmail({
              to: cleanRecipientEmail,
              recipientName: cleanRecipientName,
              senderName: ticket.holder_name || resolvedSenderEmail,
              eventTitle: ticket.event_title,
              eventDate: ticket.event_date,
              eventVenue: ticket.event_venue,
              categoryName: ticket.category_name,
              serialNumber: newSerial,
              ticketToken: newToken,
              db: sbAdmin,
            });
          } catch (emailErr: any) {
            console.error('[ticket-transfer] recipient email failed:', emailErr?.message || emailErr);
          }

          if (resolvedSenderEmail && resolvedSenderEmail !== cleanRecipientEmail) {
            try {
              await sendTicketTransferSenderNoticeEmail({
                to: resolvedSenderEmail,
                senderName: ticket.holder_name || resolvedSenderEmail,
                recipientName: cleanRecipientName,
                recipientEmail: cleanRecipientEmail,
                eventTitle: ticket.event_title,
                serialNumber: ticket.serial_number,
                db: sbAdmin,
              });
            } catch (emailErr: any) {
              console.error('[ticket-transfer] sender notice failed:', emailErr?.message || emailErr);
            }
          }

          return res.json({
            success: true,
            emailSent: Boolean(recipientEmailResult?.sent),
            emailWarning: recipientEmailResult?.sent
              ? undefined
              : (recipientEmailResult?.reason || 'Le transfert est effectué, mais l’e-mail du destinataire n’a pas été envoyé.'),
            transferToken: newToken,
            revokedTicketId,
            ticket: {
              id: createdTicket.id,
              serialNumber: createdTicket.serial_number,
              token: createdTicket.token,
              holderName: createdTicket.holder_name,
              holderEmail: createdTicket.holder_email,
              status: createdTicket.status,
            },
          });
        }
      }

      if (!isRecipientEmail) {
        return res.status(400).json({
          success: false,
          error: 'Veuillez saisir une adresse e-mail valide pour le destinataire.',
        });
      }

      if (!(await isDeliverableEmailAddress(cleanRecipientIdentifier))) {
        return res.status(400).json({
          success: false,
          error: 'Adresse e-mail invalide ou domaine sans serveur de réception vérifiable.',
        });
      }

      const result = db.transferTicket({
        ticketId: String(ticketId),
        senderEmail: resolvedSenderEmail,
        recipientName: String(recipientName),
        recipientEmail: cleanRecipientIdentifier,
        recipientPhone: recipientPhone ? String(recipientPhone) : undefined,
      });

      if (!result.success) {
        return res.status(400).json(result);
      }

      let recipientEmailResult: any = null;
      if (result.newTicket) {
        recipientEmailResult = await sendTicketTransferEmail({
          to: cleanRecipientIdentifier,
          recipientName: String(recipientName),
          senderName: resolvedSenderEmail || 'Un membre LUMAREEL',
          eventTitle: result.newTicket.eventTitle,
          eventDate: result.newTicket.eventDate,
          eventVenue: result.newTicket.eventVenue,
          categoryName: result.newTicket.categoryName,
          serialNumber: result.newTicket.serialNumber,
          ticketToken: result.newTicket.token,
          db: sbAdmin,
        });
        if (resolvedSenderEmail && resolvedSenderEmail !== cleanRecipientIdentifier) {
          await sendTicketTransferSenderNoticeEmail({
            to: resolvedSenderEmail,
            senderName: resolvedSenderEmail,
            recipientName: String(recipientName),
            recipientEmail: cleanRecipientIdentifier,
            eventTitle: result.newTicket.eventTitle,
            serialNumber: result.newTicket.serialNumber,
            db: sbAdmin,
          });
        }
      }

      return res.json({
        success: true,
        emailSent: Boolean(recipientEmailResult?.sent),
        emailWarning: recipientEmailResult?.sent ? undefined : recipientEmailResult?.reason,
        transferToken: result.transferToken,
        ticket: result.newTicket,
        revokedTicketId: result.revokedTicketId,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Échec du transfert.' });
    }
  });

  // Real resend of an active transferred ticket email via Resend
  app.post('/api/tickets/resend-transfer', async (req: Request, res: Response) => {
    try {
      const ticketId = String(req.body?.ticketId || '').trim();
      if (!ticketId) {
        return res.status(400).json({ success: false, error: 'Identifiant de billet requis.' });
      }
      const { url: sbUrl, anonKey: sbAnonKey, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      if (!sbUrl || !sbServiceKey) {
        return res.status(503).json({ success: false, error: 'Base Supabase serveur indisponible.' });
      }
      const bearer = String(req.headers.authorization || '');
      const token = bearer.startsWith('Bearer ') ? bearer.slice(7) : '';
      let callerEmail = '';
      if (token) {
        const pub = createClient(sbUrl, sbAnonKey || sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data } = await pub.auth.getUser(token);
        callerEmail = String(data?.user?.email || '').trim().toLowerCase();
      }
      if (!callerEmail) {
        return res.status(401).json({ success: false, error: 'Authentification requise.' });
      }
      const sbAdmin = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data: ticket, error } = await sbAdmin.from('tickets').select('*').eq('id', ticketId).maybeSingle();
      if (error) throw error;
      if (!ticket || ticket.status !== 'valid' || !String(ticket.serial_number || '').includes('-TRF-')) {
        return res.status(409).json({ success: false, error: 'Seul un billet transféré actif peut recevoir un nouvel e-mail.' });
      }
      const { data: parentOrder } = await sbAdmin.from('orders').select('customer_email').eq('id', ticket.order_id).maybeSingle();
      const isAllowed =
        String(ticket.holder_email || '').trim().toLowerCase() === callerEmail ||
        String(parentOrder?.customer_email || '').trim().toLowerCase() === callerEmail;
      if (!isAllowed) {
        return res.status(403).json({ success: false, error: 'Accès non autorisé à ce billet.' });
      }
      const result = await sendTicketTransferEmail({
        to: ticket.holder_email,
        recipientName: ticket.holder_name || ticket.holder_email,
        senderName: 'LUMAREEL CO.',
        eventTitle: ticket.event_title,
        eventDate: ticket.event_date,
        eventVenue: ticket.event_venue,
        categoryName: ticket.category_name,
        serialNumber: ticket.serial_number,
        ticketToken: ticket.token,
        db: sbAdmin,
      });
      return res.status(result.sent ? 200 : 502).json({
        success: result.sent,
        emailSent: result.sent,
        error: result.sent ? undefined : (result.reason || 'Le renvoi du billet a échoué.'),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Impossible de renvoyer le billet.' });
    }
  });

  // Real Resend Inbound Email Webhook (/api/webhooks/resend)
  app.post('/api/webhooks/resend', async (req: Request, res: Response) => {
    try {
      const secret = (process.env.RESEND_WEBHOOK_SECRET || '').trim();
      const svixId = String(req.headers['svix-id'] || '');
      const svixTimestamp = String(req.headers['svix-timestamp'] || '');
      const svixSignatures = String(req.headers['svix-signature'] || '');
      const rawBody = (req as any).rawBody || JSON.stringify(req.body || {});

      if (!secret || !svixId || !svixTimestamp || !svixSignatures) {
        return res.status(401).json({ success: false, error: 'Signature Resend invalide.' });
      }
      const tsNum = Number(svixTimestamp);
      if (!Number.isFinite(tsNum) || Math.abs(Date.now() / 1000 - tsNum) > 300) {
        return res.status(401).json({ success: false, error: 'Horodatage Resend expiré.' });
      }
      const encodedSecret = secret.startsWith('whsec_') ? secret.slice(6) : secret;
      const key = Buffer.from(encodedSecret, 'base64');
      const expected = crypto.createHmac('sha256', key).update(`${svixId}.${svixTimestamp}.${rawBody}`, 'utf8').digest();
      const verified = svixSignatures.split(' ').some((entry) => {
        const [version, value] = entry.split(',', 2);
        if (version !== 'v1' || !value) return false;
        try {
          const buf = Buffer.from(value, 'base64');
          return buf.length === expected.length && crypto.timingSafeEqual(expected, buf);
        } catch {
          return false;
        }
      });
      if (!verified) {
        return res.status(401).json({ success: false, error: 'Signature Resend invalide.' });
      }

      const event = req.body || {};
      if (event?.type !== 'email.received') {
        return res.status(200).json({ received: true, ignored: true, type: event?.type || 'unknown' });
      }

      const emailId = String(event?.data?.email_id || '').trim();
      const apiKey = (process.env.RESEND_API_KEY || '').trim();
      const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      if (!emailId || !apiKey || !sbUrl || !sbServiceKey) {
        return res.status(503).json({ success: false, error: 'Service de réception Resend/Supabase non configuré.' });
      }

      const response = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
        headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
      });
      const responseText = await response.text();
      let received: any = {};
      try { received = responseText ? JSON.parse(responseText) : {}; } catch { received = {}; }
      if (!response.ok) {
        return res.status(502).json({ success: false, error: 'Impossible de récupérer le message reçu auprès de Resend.' });
      }

      const message = received?.data || received;
      const metadata = event.data || {};
      const toStrArray = (v: unknown) =>
        (Array.isArray(v) ? v : v ? [v] : []).map((item) => normalizeLumareelBrand(String(item))).filter(Boolean);

      const sbAdmin = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { error } = await sbAdmin.from('inbound_emails').upsert({
        provider_event_id: svixId,
        provider_email_id: emailId,
        sender: normalizeLumareelBrand(String(message?.from || metadata?.from || '')),
        recipients: toStrArray(message?.to || metadata?.to),
        cc: toStrArray(message?.cc || metadata?.cc),
        bcc: toStrArray(message?.bcc || metadata?.bcc),
        subject: normalizeLumareelBrand(String(message?.subject || metadata?.subject || '')),
        text_body: typeof message?.text === 'string' ? normalizeLumareelBrand(message.text) : null,
        html_body: typeof message?.html === 'string' ? normalizeLumareelBrand(message.html) : null,
        message_id: message?.message_id || metadata?.message_id || null,
        attachments: Array.isArray(message?.attachments) ? message.attachments : (Array.isArray(metadata?.attachments) ? metadata.attachments : []),
        raw_metadata: metadata,
        received_at: message?.created_at || event?.created_at || new Date().toISOString(),
      }, { onConflict: 'provider_event_id', ignoreDuplicates: true });

      if (error) {
        return res.status(500).json({ success: false, error: 'Enregistrement du message entrant impossible.' });
      }
      return res.status(200).json({ received: true, stored: true });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Erreur lors du traitement du message entrant.' });
    }
  });

  // Real Admin Inbound Emails Reader (/api/admin/inbound-emails)
  app.get('/api/admin/inbound-emails', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
    if (!sbUrl || !sbServiceKey) {
      return res.status(503).json({ success: false, error: 'Connexion serveur à Supabase indisponible.' });
    }
    try {
      const sbAdmin = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const requestedId = typeof req.query.id === 'string' ? req.query.id.trim() : '';
      const sanitizeRow = (item: Record<string, any>) => ({
        ...item,
        ...(typeof item.sender === 'string' ? { sender: normalizeLumareelBrand(item.sender) } : {}),
        ...(typeof item.subject === 'string' ? { subject: normalizeLumareelBrand(item.subject) } : {}),
        ...(typeof item.text_body === 'string' ? { text_body: normalizeLumareelBrand(item.text_body) } : {}),
        ...(typeof item.html_body === 'string' ? { html_body: normalizeLumareelBrand(item.html_body) } : {}),
        ...(Array.isArray(item.recipients) ? { recipients: item.recipients.map((v: any) => normalizeLumareelBrand(String(v))) } : {}),
      });

      if (requestedId) {
        const { data, error } = await sbAdmin
          .from('inbound_emails')
          .select('id,sender,recipients,cc,bcc,subject,text_body,html_body,attachments,message_id,received_at')
          .eq('id', requestedId)
          .maybeSingle();
        if (error) throw error;
        if (!data) return res.status(404).json({ success: false, error: 'Message introuvable.' });
        return res.json({ success: true, email: sanitizeRow(data) });
      }

      const { data, error } = await sbAdmin
        .from('inbound_emails')
        .select('id,sender,recipients,subject,received_at')
        .order('received_at', { ascending: false })
        .limit(100);
      if (error) throw error;
      return res.json({ success: true, emails: (data || []).map((row: any) => sanitizeRow(row)) });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Impossible de charger la boîte de réception.' });
    }
  });

  // Customer Space (Real Supabase + strict transfer ownership filtering)
  app.get('/api/customer/orders', async (req: Request, res: Response) => {
    try {
      const { url: sbUrl, anonKey: sbAnonKey, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      const bearer = String(req.headers.authorization || '');
      const token = bearer.startsWith('Bearer ') ? bearer.slice(7) : '';

      let authUserId = '';
      let authEmail = String(req.query.email || '').trim().toLowerCase();

      if (token && sbUrl && (sbAnonKey || sbServiceKey)) {
        try {
          const client = createClient(sbUrl, sbAnonKey || sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
          const { data } = await client.auth.getUser(token);
          if (data?.user?.email) {
            authUserId = String(data.user.id || '');
            authEmail = data.user.email.trim().toLowerCase();
          }
        } catch {
          // fallback below
        }
      }

      if (!authEmail) {
        return res.status(401).json({ success: false, error: 'Authentification requise pour afficher vos billets.', orders: [] });
      }

      if (sbUrl && sbServiceKey && authUserId) {
        const sbAdmin = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: ordersData } = await sbAdmin
          .from('orders')
          .select('*')
          .eq('customer_id', authUserId)
          .eq('payment_status', 'completed')
          .order('created_at', { ascending: false });

        const safeOrders = ordersData || [];
        const orderIds = safeOrders.map((o: any) => o.id);
        const { data: ticketsData } = orderIds.length
          ? await sbAdmin.from('tickets').select('*').in('order_id', orderIds)
          : { data: [] as any[] };

        const ownedTicketsData = (ticketsData || []).filter((ticket: any) => {
          const holderEmail = String(ticket.holder_email || '').trim().toLowerCase();
          return !holderEmail || holderEmail === authEmail;
        });

        const { data: heldTicketsData } = await sbAdmin
          .from('tickets')
          .select('*')
          .eq('holder_email', authEmail)
          .in('status', ['valid', 'used']);

        const orders = safeOrders.map((row: any) => ({
          id: row.id,
          reference: row.reference,
          customerId: row.customer_id,
          customerName: row.customer_name,
          customerEmail: row.customer_email,
          customerPhone: row.customer_phone,
          eventId: row.event_id,
          eventTitle: row.event_title,
          eventDate: row.event_date,
          eventVenue: row.event_venue,
          categoryId: row.category_id,
          categoryName: row.category_name,
          quantity: row.quantity,
          unitPrice: Number(row.unit_price),
          totalAmount: Number(row.total_amount),
          currency: row.currency || 'FCFA',
          paymentStatus: row.payment_status,
          paymentProvider: row.payment_provider,
          paymentRef: row.payment_ref,
          createdAt: row.created_at,
          paidAt: row.paid_at,
          tickets: ownedTicketsData
            .filter((ticket: any) => ticket.order_id === row.id)
            .map((ticket: any) => ({
              id: ticket.id,
              orderId: ticket.order_id,
              orderRef: ticket.order_ref,
              eventId: ticket.event_id,
              eventTitle: ticket.event_title,
              eventDate: ticket.event_date,
              eventTime: ticket.event_time,
              eventVenue: ticket.event_venue,
              categoryId: ticket.category_id,
              categoryName: ticket.category_name,
              serialNumber: ticket.serial_number,
              token: ticket.token,
              holderName: ticket.holder_name,
              holderEmail: ticket.holder_email,
              status: ticket.status,
              issuedAt: ticket.issued_at,
            })),
        }));

        const ownedTicketIds = new Set(ownedTicketsData.map((ticket: any) => ticket.id));
        const incomingTransferOrders = (heldTicketsData || [])
          .filter((ticket: any) => !ownedTicketIds.has(ticket.id))
          .map((ticket: any) => ({
            id: `transfer_${ticket.id}`,
            reference: ticket.order_ref || ticket.serial_number,
            customerId: authUserId,
            customerName: ticket.holder_name || authEmail,
            customerEmail: authEmail,
            customerPhone: '',
            eventId: ticket.event_id,
            eventTitle: ticket.event_title,
            eventDate: ticket.event_date,
            eventVenue: ticket.event_venue,
            categoryId: ticket.category_id,
            categoryName: ticket.category_name,
            quantity: 1,
            unitPrice: 0,
            totalAmount: 0,
            currency: 'FCFA',
            paymentStatus: 'completed',
            paymentProvider: 'transfer',
            paymentRef: ticket.order_ref || ticket.serial_number,
            createdAt: ticket.issued_at,
            paidAt: ticket.issued_at,
            tickets: [{
              id: ticket.id,
              orderId: ticket.order_id,
              orderRef: ticket.order_ref,
              eventId: ticket.event_id,
              eventTitle: ticket.event_title,
              eventDate: ticket.event_date,
              eventTime: ticket.event_time,
              eventVenue: ticket.event_venue,
              categoryId: ticket.category_id,
              categoryName: ticket.category_name,
              serialNumber: ticket.serial_number,
              token: ticket.token,
              holderName: ticket.holder_name,
              holderEmail: ticket.holder_email,
              status: ticket.status,
              issuedAt: ticket.issued_at,
            }],
          }));

        return res.json({ success: true, orders: [...incomingTransferOrders, ...orders] });
      }

      const orders = db.getOrdersForCustomer(authEmail).map((ord) => ({
        ...ord,
        tickets: (ord.tickets || []).filter((t) => {
          const holderEmail = String(t.holderEmail || '').trim().toLowerCase();
          return !holderEmail || holderEmail === authEmail;
        }),
      }));
      res.json({ success: true, orders });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Ticket detail and QR code generation
  app.get('/api/customer/tickets/:ticketId', async (req: Request, res: Response) => {
    try {
      const ticket = db.getTicketByToken(req.params.ticketId);
      if (!ticket) {
        return res.status(404).json({ success: false, error: 'Billet introuvable.' });
      }
      const qrDataUrl = await QRCode.toDataURL(ticket.token, {
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' },
        width: 320,
      });

      res.json({ success: true, ticket, qrDataUrl });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Printable e-ticket HTML view
  app.get('/api/customer/tickets/:ticketId/print', async (req: Request, res: Response) => {
    try {
      const ticket = db.getTicketByToken(req.params.ticketId);
      if (!ticket) {
        return res.status(404).send('Billet non trouvé');
      }
      const qrDataUrl = await QRCode.toDataURL(ticket.token, {
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' },
        width: 300,
      });

      const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <title>Billet Électronique — LUMAREEL CO. — ${ticket.serialNumber}</title>
  <style>
    body { font-family: 'Helvetica Neue', Arial, sans-serif; background: #ffffff; color: #111; margin: 0; padding: 40px; }
    .ticket-card { max-width: 650px; margin: 0 auto; border: 2px solid #111; padding: 32px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111; padding-bottom: 20px; margin-bottom: 24px; }
    .brand { font-size: 20px; font-weight: 800; letter-spacing: 4px; text-transform: uppercase; }
    .serial { font-family: monospace; font-size: 13px; color: #666; }
    .title { font-size: 28px; font-weight: 900; letter-spacing: -0.5px; margin: 0 0 8px 0; }
    .subtitle { font-size: 14px; text-transform: uppercase; letter-spacing: 2px; color: #555; margin-bottom: 20px; }
    .details { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; margin-bottom: 28px; border-bottom: 1px solid #eee; padding-bottom: 20px; }
    .item-label { font-size: 10px; text-transform: uppercase; letter-spacing: 2px; color: #888; margin-bottom: 4px; }
    .item-val { font-size: 15px; font-weight: 700; color: #111; }
    .qr-zone { display: flex; align-items: center; justify-content: space-between; gap: 24px; background: #fafafa; border: 1px dashed #ccc; padding: 20px; }
    .qr-zone img { width: 140px; height: 140px; }
    .qr-text { font-size: 11px; color: #666; line-height: 1.5; }
    .footer { text-align: center; margin-top: 32px; font-size: 11px; letter-spacing: 1px; color: #888; }
    @media print {
      body { padding: 0; }
      .ticket-card { border: 2px solid #000; box-shadow: none; }
    }
  </style>
</head>
<body onload="window.print()">
  <div class="ticket-card">
    <div class="header">
      <div>
        <div class="brand">LUMAREEL CO.</div>
        <div style="font-size: 10px; letter-spacing: 2px; color: #888; margin-top: 4px;">PRODUCTION &amp; BILLETTERIE OFFICIELLE</div>
      </div>
      <div class="serial">${ticket.serialNumber}</div>
    </div>
    
    <h1 class="title">${ticket.eventTitle}</h1>
    <div class="subtitle">BILLET ACCÈS OFFICIEL</div>

    <div class="details">
      <div>
        <div class="item-label">DATE &amp; HORAIRE</div>
        <div class="item-val">${ticket.eventDate} · ${ticket.eventTime}</div>
      </div>
      <div>
        <div class="item-label">LIEU &amp; SALLE</div>
        <div class="item-val">${ticket.eventVenue}</div>
      </div>
      <div>
        <div class="item-label">CATÉGORIE</div>
        <div class="item-val">${ticket.categoryName}</div>
      </div>
      <div>
        <div class="item-label">TITULAIRE</div>
        <div class="item-val">${ticket.holderName}</div>
      </div>
    </div>

    <div class="qr-zone">
      <div>
        <div class="item-label">JETON DE CONTRÔLE SÉCURISÉ</div>
        <div style="font-family: monospace; font-size: 12px; margin-bottom: 8px;">${ticket.token}</div>
        <div class="qr-text">
          Présentez ce QR code à l'entrée de l'événement.<br>
          Chaque billet est individuel, unique et non duplicable.<br>
          Le contrôle à l'accès invalide immédiatement toute réutilisation.
        </div>
      </div>
      <img src="${qrDataUrl}" alt="QR code d'accès">
    </div>

    <div class="footer">
      LUMAREEL CO. · ORDRE RÉFÉRENCE : ${ticket.orderRef} · EMIS LE : ${new Date(ticket.issuedAt).toLocaleDateString('fr-FR')}
    </div>
  </div>
</body>
</html>`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (error: any) {
      res.status(500).send('Erreur lors de la génération du billet');
    }
  });

  // --- Route pour les lots de billets physiques (Correction de l'erreur 405) ---
  app.post('/api/tickets/print-batch', (req: Request, res: Response) => {
    try {
      const { eventId, categoryId, quantity } = req.body || {};
      if (!eventId || !categoryId) {
        return res.status(400).json({ success: false, error: 'Concert et catégorie requis.' });
      }
      const result = db.createPrintBatch({ eventId, categoryId, quantity: Number(quantity) });
      if (!result.success) {
        return res.status(400).json(result);
      }
      res.status(201).json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Scanner bearer is a short-lived event-scoped magic token; never trust operatorId from client.
  const requireGateScanner = (req: Request, res: Response, eventId?: string) => {
    const scannerToken = String(req.body?.scannerToken || req.headers['x-lumareel-scanner-token'] || '').trim();
    if (!scannerToken) { res.status(401).json({valid:false,authorized:false,status:'ACCESS_DENIED',error:'Session scanner requise.'}); return false; }
    const verified = db.verifyScannerToken(scannerToken, eventId);
    if (!verified?.valid) { res.status(403).json({valid:false,authorized:false,status:'ACCESS_DENIED',error:'Jeton scanner invalide, expiré ou hors événement.'}); return false; }
    return true;
  };

  // 6. Dedicated Gate Access Control Controller (POST /api/verify-ticket)
  app.post('/api/verify-ticket', (req: Request, res: Response) => {
    try {
      if (!requireGateScanner(req,res,String(req.body.eventId || req.body.targetEventId || ''))) return;
      const ticketIdOrToken = (req.body.ticketId || req.body.token || req.body.id || req.body.qrData || '').toString().trim();
      if (!ticketIdOrToken) {
        return res.status(400).json({ valid: false, error: 'ID ou jeton du billet requis.' });
      }

      // Recherche dans la base de données
      let ticket = db.getTicketByToken(ticketIdOrToken);
      if (!ticket) {
        // Recherche étendue par token, ID ou numéro de série
        const allOrders = db.getAllOrders();
        for (const order of allOrders) {
          const match = order.tickets?.find(t => 
            t.id === ticketIdOrToken ||
            t.token === ticketIdOrToken ||
            t.token.toUpperCase() === ticketIdOrToken.toUpperCase() ||
            t.serialNumber.toUpperCase() === ticketIdOrToken.toUpperCase()
          );
          if (match) {
            ticket = match;
            break;
          }
        }
      }

      // 1. Si le billet n'existe pas ou signature invalide -> 404 Not Found
      if (!ticket) {
        return res.status(404).json({
          valid: false,
          error: 'Billet introuvable ou signature invalide',
          message: 'Le billet scanné ne figure pas dans le registre cryptographique LUMAREEL.',
        });
      }

      // 2. Si le billet existe mais est déjà scanné -> 403 Forbidden (Billet déjà utilisé)
      if (ticket.status === 'used' || (ticket as any).isUsed) {
        return res.status(403).json({
          valid: false,
          error: 'Billet déjà utilisé',
          message: 'Ce billet a déjà été validé à l’entrée. Risque de contrefaçon ou de double utilisation.',
          holderName: ticket.holderName,
          categoryName: ticket.categoryName,
          eventTitle: ticket.eventTitle,
          serialNumber: ticket.serialNumber,
          scannedAt: (ticket as any).scannedAt || ticket.checkedInAt || new Date().toISOString(),
          ticket: {
            id: ticket.id,
            holderName: ticket.holderName,
            categoryName: ticket.categoryName,
            eventTitle: ticket.eventTitle,
            serialNumber: ticket.serialNumber,
            scannedAt: (ticket as any).scannedAt || ticket.checkedInAt || new Date().toISOString(),
          },
        });
      }

      // 3. Si le billet est valide -> Mets à jour son statut à "scanné/utilisé", ajoute l'horodatage du scan, et retourne 200 OK
      const scanTimestamp = new Date().toISOString();
      ticket.status = 'used';
      (ticket as any).isUsed = true;
      (ticket as any).scannedAt = scanTimestamp;
      ticket.checkedInAt = scanTimestamp;
      ticket.checkedInBy = req.body.gateAgentId || 'Vigile LUMAREEL CO.';
      db.persistTickets(); // Sauvegarde du scan

      return res.status(200).json({
        valid: true,
        message: 'ACCÈS AUTORISÉ',
        scannedAt: scanTimestamp,
        holderName: ticket.holderName,
        categoryName: ticket.categoryName,
        ticket: {
          id: ticket.id,
          holderName: ticket.holderName,
          categoryName: ticket.categoryName,
          eventTitle: ticket.eventTitle,
          eventVenue: ticket.eventVenue,
          eventDate: ticket.eventDate,
          eventTime: ticket.eventTime,
          serialNumber: ticket.serialNumber,
          scannedAt: scanTimestamp,
          status: 'used',
        },
      });
    } catch (error: any) {
      return res.status(500).json({ valid: false, error: error.message });
    }
  });

  // Legacy & Alternate Gate Scanner Endpoints
  const handleScannerVerification = (req: Request, res: Response) => {
    try {
      const tokenOrSerial = req.body.tokenOrSerial || req.body.token;
      const targetEventId = req.body.targetEventId || req.body.eventId;
      const gateAgentId = req.body.gateAgentId || req.body.gateAgentName || 'Agent de Contrôle';

      if (!tokenOrSerial) {
        return res.status(400).json({ success: false, error: 'Token ou numéro de série requis.' });
      }

      const result = db.verifyAndCheckInTicket({
        tokenOrSerial,
        targetEventId,
        gateAgentId,
      });

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  app.post('/api/scanner/verify', (_req: Request, res: Response) => res.status(401).json({success:false,error:'Endpoint historique désactivé. Utilisez le scanner sécurisé avec jeton événementiel.'}));
  app.post('/api/tickets/verify-and-burn', (_req: Request, res: Response) => res.status(401).json({success:false,error:'Endpoint historique désactivé. Utilisez le scanner sécurisé avec jeton événementiel.'}));

  // --- MAGIC LINK GATE SCANNER ACCESS (Tokens URL) ---
  app.post('/api/events/:id/scanner-token', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const eventId = req.params.id;
      const event = db.getEvent(eventId);
      if (!event) {
        return res.status(404).json({ success: false, error: 'Concert introuvable.' });
      }

      const createdBy = req.body.createdBy || 'Direction LUMAREEL CO.';
      const durationHours = Number(req.body.durationHours) || 24;
      const scannerToken = db.createScannerToken(event.id, createdBy, durationHours);

      if (!scannerToken) {
        return res.status(500).json({ success: false, error: 'Échec de génération du token.' });
      }

      const host = req.get('host') || 'localhost:3000';
      const protocol = req.protocol === 'https' || req.get('x-forwarded-proto') === 'https' ? 'https' : 'http';
      const fullUrl = `${protocol}://${host}/?page=gate_scanner&eventId=${event.id}&token=${scannerToken.token}`;

      res.status(201).json({
        success: true,
        token: scannerToken.token,
        scannerToken,
        fullUrl,
        eventId: event.id,
        eventTitle: event.title,
        artistName: event.artist,
        expiresAt: scannerToken.expiresAt,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/verify-scanner-token', (req: Request, res: Response) => {
    try {
      const token = (req.query.token as string || '').trim();
      const eventId = (req.query.eventId as string || '').trim() || undefined;

      if (!token) {
        return res.status(401).json({ valid: false, error: 'Token d’accès manquant ou absent de l’URL.' });
      }

      const result = db.verifyScannerToken(token, eventId);
      if (!result.valid) {
        return res.status(403).json(result);
      }

      res.json({
        valid: true,
        token: result.token,
        event: result.event ? {
          id: result.event.id,
          title: result.event.title,
          artist: result.event.artist,
          venue: result.event.venue,
          date: result.event.date,
          time: result.event.time,
        } : undefined,
        expiresAt: result.token?.expiresAt,
      });
    } catch (error: any) {
      res.status(500).json({ valid: false, error: error.message });
    }
  });

  app.get('/api/events/:id/scanner-tokens', (req: Request, res: Response) => {
    try {
      const tokens = db.getScannerTokensForEvent(req.params.id);
      res.json({ success: true, tokens });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // ============================================================================
  // LUMAREEL CARD — SYSTÈME DE MEMBERSHIP & CONTRÔLE D'ACCÈS HYBRIDE
  // ============================================================================

  // 1. Éditions et Formules
  app.get('/api/membership/editions', (_req: Request, res: Response) => {
    try {
      const editions = membershipService.getEditions();
      const activeEdition = membershipService.getActiveFoundersEdition();
      const plans = activeEdition ? membershipService.getPlans(activeEdition.id) : [];
      res.json({ success: true, editions, activeEdition, plans });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/plans', (req: Request, res: Response) => {
    try {
      const editionId = req.query.editionId as string;
      const plans = membershipService.getPlans(editionId);
      res.json({ success: true, plans });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/benefits', (_req: Request, res: Response) => {
    try {
      const benefits = membershipService.getAllBenefits();
      res.json({ success: true, benefits });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put('/api/membership/plans/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const updates: Record<string, any> = { ...(req.body || {}) };
      const existingPlan = membershipService.getPlans().find((p) => p.id === req.params.id);
      const actorEmail = String(admin.user.email || 'admin@lumareel.com').toLowerCase();

      if (updates.price !== undefined) {
        const check = validateRegulatedPrice(updates.price);
        if (!check.valid) {
          return res.status(400).json({ success: false, error: check.error });
        }
        updates.price = check.normalizedPrice;

        if (existingPlan && Math.round(existingPlan.price) !== updates.price) {
          const authorized = updates.priceChangeAuthorized === true;
          const reason = String(updates.priceChangeReason || '').trim();
          if (!authorized || !isValidPriceChangeReason(reason)) {
            return res.status(409).json({
              success: false,
              code: 'PRICE_CHANGE_LOCKED',
              error:
                'Tarif Black Card verrouillé : déverrouillez le prix et renseignez un motif explicite (min. 5 caractères) pour confirmer.',
            });
          }
          db.recordActivityLog({
            type: 'price_changed',
            target: existingPlan.name || 'LUMARÉEL Black Card',
            actor: actorEmail,
            summary: `Tarif Black Card modifié (${existingPlan.price.toLocaleString('fr-FR')} → ${updates.price.toLocaleString('fr-FR')} ${updates.currency || existingPlan.currency || 'FCFA'}) — ${reason}`,
            metadata: {
              entityType: 'membership_plan',
              entityId: existingPlan.id,
              previousPrice: existingPlan.price,
              nextPrice: updates.price,
              reason,
            },
          });
          const sb = getServerSupabaseAdminClient();
          if (sb) {
            try {
              await sb.from('price_change_audit_logs').insert({
                entity_type: 'membership_plan',
                entity_id: existingPlan.id,
                entity_label: existingPlan.name || 'LUMARÉEL Black Card',
                previous_price: existingPlan.price,
                next_price: updates.price,
                currency: String(updates.currency || existingPlan.currency || 'FCFA'),
                reason,
                actor_email: actorEmail,
              });
            } catch {
              // non-blocking
            }
          }
        }
      }

      delete updates.priceChangeAuthorized;
      delete updates.priceChangeReason;

      const plan = membershipService.updatePlan(req.params.id, updates);
      if (updates.price !== undefined || updates.currency !== undefined) {
        ecosystemService.updateBlackCardCms(actorEmail, {
          ...(updates.price !== undefined ? { priceAmount: plan.price } : {}),
          ...(updates.currency !== undefined ? { currency: String(updates.currency).trim() || 'FCFA' } : {}),
        });
      }
      res.json({ success: true, plan });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // Helper serveur : résoudre la Black Card ACTIVE et non expirée d'un membre authentifié
  // (Supabase prioritaire si configuré, sinon stockage local membershipService).
  const resolveActiveBlackCardForMember = async (member: { id?: string; email?: string | null }) => {
    const cleanEmail = String(member.email || '').trim().toLowerCase();
    if (!cleanEmail) return null;

    const sb = getServerSupabaseAdminClient();
    if (sb) {
      try {
        let { data: cardRow } = await sb
          .from('membership_cards')
          .select('*')
          .ilike('cardholder_email', cleanEmail)
          .eq('card_status', 'active')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!cardRow && member.id) {
          const { data: byUserId } = await sb
            .from('membership_cards')
            .select('*')
            .eq('user_id', member.id)
            .eq('card_status', 'active')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle();
          cardRow = byUserId || null;
        }

        if (cardRow) {
          const expiresMs = cardRow.expires_at ? Date.parse(String(cardRow.expires_at)) : NaN;
          if (!Number.isNaN(expiresMs) && expiresMs <= Date.now()) {
            return null;
          }
          const [{ data: membershipOrder }, { data: activeChip }] = await Promise.all([
            cardRow.membership_order_id
              ? sb.from('membership_orders').select('metadata').eq('id', cardRow.membership_order_id).maybeSingle()
              : Promise.resolve({ data: null }),
            sb
              .from('membership_chip_credentials')
              .select('id, chip_reference, chip_type, enrolled_at')
              .eq('card_id', cardRow.id)
              .eq('credential_status', 'active')
              .order('enrolled_at', { ascending: false })
              .limit(1)
              .maybeSingle(),
          ]);

          return {
            id: cardRow.id,
            userId: cardRow.user_id,
            planId: cardRow.plan_id,
            editionId: cardRow.edition_id,
            membershipOrderId: cardRow.membership_order_id,
            cardNumber: cardRow.card_number,
            cardSequence: Number(cardRow.card_sequence || 0),
            cardholderName: cardRow.cardholder_name,
            cardholderEmail: cardRow.cardholder_email,
            cardStatus: cardRow.card_status,
            issuedAt: cardRow.issued_at,
            validFrom: cardRow.valid_from,
            expiresAt: cardRow.expires_at,
            physicalCardStatus: cardRow.physical_card_status || 'not_requested',
            physicalCardTrackingNumber: cardRow.physical_card_tracking_number || undefined,
            chipUid: activeChip?.chip_reference || cardRow.chip_uid || undefined,
            chipCredentialId: activeChip?.id || undefined,
            chipType: activeChip?.chip_type || cardRow.chip_type || undefined,
            chipEncodedAt: activeChip?.enrolled_at || cardRow.chip_encoded_at || undefined,
            shippingAddress: (membershipOrder?.metadata as any)?.shippingAddress || undefined,
            createdAt: cardRow.created_at,
            updatedAt: cardRow.updated_at,
          } as any;
        }
        return null;
      } catch (err) {
        console.warn('[BLACK CARD RESOLVE SUPABASE WARN]', err);
      }
    }

    const byId = member.id ? membershipService.getActiveCardByUserId(member.id) : undefined;
    return byId || membershipService.getActiveCardByEmail(cleanEmail) || null;
  };

  // 2. Commande directe désactivée : l'accès à la LUMAREEL Black Card exige un abonnement payé et confirmé via JekoPay
  app.post('/api/membership/order', async (_req: Request, res: Response) => {
    return res.status(403).json({
      success: false,
      error: 'Un abonnement payé et confirmé via notre prestataire de paiement JekoPay est requis pour activer une LUMAREEL Black Card.',
    });
  });

  // 3. Espace Membre : Récupérer Ma Carte Active (session authentifiée obligatoire)
  app.get('/api/membership/my-card', async (req: Request, res: Response) => {
    try {
      const member = await resolveVerifiedMember(req);
      if (!member?.email) {
        return res.json({ success: true, hasCard: false, card: null });
      }

      const card = await resolveActiveBlackCardForMember(member);
      if (!card || card.cardStatus !== 'active') {
        return res.json({ success: true, hasCard: false, card: null });
      }

      const benefits = membershipService.getBenefitsForCard(card.id);
      const qrDataUrl = card.qrToken
        ? await QRCode.toDataURL(card.qrToken, { margin: 1, color: { dark: '#000000', light: '#ffffff' }, width: 400 })
        : null;
      const customerOrders = db.getOrdersForCustomer(card.cardholderEmail);
      const concertTickets = customerOrders
        .filter((o) => o.paymentStatus === 'completed' && o.tickets)
        .flatMap((o) => o.tickets || []);
      const physicalOrder = membershipService.getPhysicalOrders().find((po) => po.cardId === card.id);

      return res.json({
        success: true,
        hasCard: true,
        card,
        qrDataUrl,
        benefits,
        concertTickets,
        physicalOrder,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: 'Impossible de charger la carte membre.' });
    }
  });

  // 4. Vérification Publique Sécurisée (Route /card/verify/:token)
  app.get('/api/card/verify/:token', (req: Request, res: Response) => {
    try {
      const clientIp = (req.headers['x-forwarded-for'] as string) || req.ip || req.socket.remoteAddress || 'unknown';
      const result = membershipService.verifyCardPublicly(req.params.token, clientIp);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ valid: false, outcome: 'SYSTEM_UNAVAILABLE', error: error.message });
    }
  });

  // 5. Contrôle d'Accès Événementiel (Scan Carte / Entrée / VIP / Coupe-File)
  app.post('/api/membership/check-access', (req: Request, res: Response) => {
    try {
      if (!requireGateScanner(req,res,String(req.body.eventId || ''))) return;
      const cardIdentifier = req.body.cardIdentifier || req.body.identifier;
      const {
        eventId,
        accessPointType = 'main_entrance',
        operatorId = 'Agent Vigile',
        scanMethod = 'qr_code',
        hasConcertTicket,
        ticketId,
      } = req.body;

      if (!cardIdentifier) {
        return res.status(400).json({
          authorized: false,
          error: 'Identifiant de carte ou token QR requis.',
        });
      }

      const result = membershipService.checkEventAccess({
        cardIdentifier,
        eventId: eventId || 'all_events',
        accessPointType,
        operatorId,
        scanMethod,
        hasConcertTicket: Boolean(hasConcertTicket),
        ticketId,
      });

      const httpStatus = result.authorized ? 200 : 403;
      res.status(httpStatus).json(result);
    } catch (error: any) {
      res.status(500).json({ authorized: false, error: error.message });
    }
  });

  // 6. Consommation Atomique d'Avantage Membre
  app.post('/api/membership/redeem-benefit', async (req: Request, res: Response) => {
    try {
      const session=await requireMemberSession(req,res);if(!session)return;
      const {cardId,benefitId,eventId}=req.body;
      if(!cardId||!benefitId)return res.status(400).json({success:false,error:'ID carte et avantage requis.'});
      const owned =
        membershipService.getActiveCardByUserId(session.user.id) ||
        membershipService.getActiveCardByEmail(session.user.email || '');
      if (!owned || owned.id !== String(cardId)) {
        return res.status(403).json({
          success: false,
          error: 'Un abonnement LUMAREEL Black Card actif appartenant à ce compte est requis.',
        });
      }
      const result=membershipService.redeemBenefit({cardId,benefitId,eventId,redeemedBy:session.user.id});
      if(!result.success)return res.status(400).json(result);
      return res.json(result);
    }catch(error:any){return res.status(500).json({success:false,error:'Impossible de consommer cet avantage.'});}
  });

  // Helper interne NFC (empreinte déterministe SHA-256 compatible ^[A-Za-z0-9_-]{16,160}$)
  const hashNfcChipCode = (rawInput: string) => {
    const trimmed = String(rawInput || '').trim().slice(0, 200);
    if (!trimmed) return { chipReference: '', maskedPreview: '' };
    if (/^nfc_[a-f0-9]{48}$/i.test(trimmed)) {
      return {
        chipReference: trimmed.toLowerCase(),
        maskedPreview: `${trimmed.slice(0, 8)}…${trimmed.slice(-4)}`,
      };
    }
    const canonical = trimmed.replace(/[\s:-]+/g, '').toUpperCase();
    const digest = crypto.createHash('sha256').update(`lumareel_nfc_v1:${canonical}`).digest('hex').slice(0, 48);
    const masked = trimmed.length > 6 ? `${trimmed.slice(0, 3)}•••${trimmed.slice(-3)}` : `•••${trimmed.slice(-2)}`;
    return { chipReference: `nfc_${digest}`, maskedPreview: masked };
  };

  const getServerSupabaseAdminClient = () => {
    const { url, serviceKey } = getSupabaseServerConfig();
    if (!url || !serviceKey) return null;
    return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  };

  // 7. Administration : Vue d'Ensemble & Gestion Centralisée Membership (Supabase prioritaire + repli local)
  app.get('/api/membership/admin/overview', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
    try {
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const [editionRes, cardsRes, ordersRes, credsRes, redemptionsRes, usersRes, stockRes, eventsRes] = await Promise.all([
          sb.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle(),
          sb.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_orders').select('id,user_id,order_reference,amount,currency,payment_provider,provider_transaction_id,payment_status,paid_at,created_at,metadata').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_chip_credentials').select('id,card_id,chip_reference,chip_type,credential_status,enrolled_at,revoked_at,created_at').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_redemptions').select('*').order('created_at', { ascending: false }).limit(20),
          sb.from('users').select('id,email,name,phone,role,created_at').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_physical_card_stock').select('*').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_events').select('*').order('created_at', { ascending: false }).limit(30),
        ]);
        const cards = cardsRes.data || [];
        const orders = ordersRes.data || [];
        const credentials = credsRes.data || [];
        const activeCredByCardId = new Map<string, any>();
        for (const cred of credentials) {
          if (cred.credential_status === 'active' && !activeCredByCardId.has(String(cred.card_id))) {
            activeCredByCardId.set(String(cred.card_id), cred);
          }
        }
        const mappedCards = cards.map((row: any) => {
          const cred = activeCredByCardId.get(String(row.id));
          return {
            id: row.id,
            userId: row.user_id,
            planId: row.plan_id,
            editionId: row.edition_id,
            membershipOrderId: row.membership_order_id,
            cardNumber: row.card_number,
            cardSequence: Number(row.card_sequence || 0),
            cardholderName: row.cardholder_name,
            cardholderEmail: row.cardholder_email,
            cardStatus: row.card_status,
            issuedAt: row.issued_at,
            validFrom: row.valid_from,
            expiresAt: row.expires_at,
            physicalCardStatus: row.physical_card_status || 'not_requested',
            physicalCardTrackingNumber: row.physical_card_tracking_number || '',
            chipUid: cred?.chip_reference || row.chip_uid || '',
            chipCredentialId: cred?.id || null,
            chipType: cred?.chip_type || row.chip_type || '',
            chipEncodedAt: cred?.enrolled_at || row.chip_encoded_at || null,
            chipLockStatus: cred?.credential_status || null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          };
        });

        const usersById = new Map<string, any>();
        const usersByEmail = new Map<string, any>();
        for (const u of usersRes.data || []) {
          const email = String(u.email || '').trim().toLowerCase();
          const normalized = {
            id: String(u.id),
            email,
            name: u.name || (email ? email.split('@')[0] : 'Membre'),
            phone: u.phone || '',
            role: u.role || 'customer',
            createdAt: u.created_at || null,
          };
          usersById.set(normalized.id, normalized);
          if (email) usersByEmail.set(email, normalized);
        }
        try {
          const { data: authList } = await sb.auth.admin.listUsers({ page: 1, perPage: 500 });
          for (const au of authList?.users || []) {
            const email = String(au.email || '').trim().toLowerCase();
            if (!email) continue;
            if (!usersById.has(String(au.id)) && !usersByEmail.has(email)) {
              const meta = (au.user_metadata || {}) as Record<string, any>;
              const normalized = {
                id: String(au.id),
                email,
                name: meta.name || meta.full_name || email.split('@')[0],
                phone: meta.phone || au.phone || '',
                role: 'customer',
                createdAt: au.created_at || null,
              };
              usersById.set(normalized.id, normalized);
              usersByEmail.set(email, normalized);
            }
          }
        } catch {
          // ignore auth list errors
        }

        const registeredUsers = Array.from(usersById.values()).map((u) => {
          const card = mappedCards.find(
            (c: any) =>
              (c.userId && String(c.userId) === u.id) ||
              (u.email && String(c.cardholderEmail || '').trim().toLowerCase() === u.email)
          );
          return {
            ...u,
            hasCard: Boolean(card),
            cardId: card?.id || null,
            cardNumber: card?.cardNumber || null,
          };
        });

        const completed = orders.filter((o: any) => o.payment_status === 'completed');
        const pending = orders.filter((o: any) => o.payment_status === 'pending');
        const mappedOrders = orders.map((o: any) => {
          const meta = (o.metadata || {}) as Record<string, any>;
          const profile = o.user_id ? usersById.get(String(o.user_id)) : null;
          const resolvedEmail = String(meta.customerEmail || profile?.email || '').trim();
          const resolvedName = String(meta.customerName || profile?.name || '').trim();
          const orderEmail = resolvedEmail.toLowerCase();
          const linkedCard =
            mappedCards.find((c: any) => c.membershipOrderId && String(c.membershipOrderId) === String(o.id)) ||
            (o.user_id ? mappedCards.find((c: any) => c.userId && String(c.userId) === String(o.user_id)) : null) ||
            (orderEmail ? mappedCards.find((c: any) => String(c.cardholderEmail || '').trim().toLowerCase() === orderEmail) : null);
          return {
            id: o.id,
            userId: o.user_id || null,
            orderReference: o.order_reference,
            amount: Number(o.amount || 0),
            currency: o.currency || 'XOF',
            paymentProvider: o.payment_provider || '',
            providerTransactionId: o.provider_transaction_id || '',
            paymentStatus: o.payment_status,
            paidAt: o.paid_at,
            createdAt: o.created_at,
            customerName: resolvedName,
            customerEmail: resolvedEmail,
            customerPhone: meta.customerPhone || profile?.phone || '',
            shippingAddress: meta.shippingAddress || null,
            linkedCardId: linkedCard?.id || null,
            linkedCardNumber: linkedCard?.cardNumber || null,
            linkedCardStatus: linkedCard?.cardStatus || null,
            linkedChipUid: linkedCard?.chipUid || '',
          };
        });

        const physicalStock = (stockRes.data || []).map((row: any) => ({
          id: row.id,
          manufacturerSerial: row.manufacturer_serial,
          batchReference: row.batch_reference || '',
          chipType: row.chip_type || 'NFC_UID',
          chipReference: row.chip_reference || '',
          stockStatus: row.stock_status || 'received',
          membershipCardId: row.membership_card_id || null,
          notes: row.notes || '',
          receivedAt: row.received_at || row.created_at,
          updatedAt: row.updated_at || row.created_at,
        }));

        const recentEvents = (eventsRes.data || []).map((ev: any) => ({
          id: ev.id,
          eventType: ev.event_type,
          cardId: ev.card_id || null,
          actorId: ev.actor_id || '',
          payload: ev.payload || {},
          createdAt: ev.created_at,
        }));

        const quota = Number(editionRes.data?.quota || 100);
        return res.json({
          success: true,
          activeEdition: editionRes.data ? {
            id: editionRes.data.id,
            name: editionRes.data.name,
            editionCode: editionRes.data.edition_code,
            description: editionRes.data.description || '',
            quota,
            allocatedCount: Math.max(Number(editionRes.data.allocated_count || 0), cards.length),
            status: editionRes.data.status,
          } : null,
          cards: mappedCards,
          registeredUsers,
          physicalStock,
          recentEvents,
          nfcCredentials: credentials.map((c: any) => ({
            id: c.id,
            cardId: c.card_id,
            chipReference: c.chip_reference,
            chipType: c.chip_type,
            credentialStatus: c.credential_status,
            enrolledAt: c.enrolled_at,
            revokedAt: c.revoked_at,
            createdAt: c.created_at,
          })),
          recentRedemptions: (redemptionsRes.data || []).map((r: any) => ({
            id: r.id,
            benefitName: r.benefit_name || r.benefit_id || 'Avantage',
            cardNumber: r.card_number || '',
            cardholderName: r.cardholder_name || '',
            redemptionReference: r.redemption_reference || '',
            redeemedAt: r.redeemed_at || r.created_at,
          })),
          recentOrders: mappedOrders,
          stats: {
            allocated: cards.length,
            quota,
            remainingQuota: Math.max(0, quota - cards.length),
            activeCards: cards.filter((x: any) => x.card_status === 'active').length,
            suspendedCards: cards.filter((x: any) => x.card_status === 'suspended').length,
            revokedCards: cards.filter((x: any) => x.card_status === 'revoked').length,
            totalRevenue: completed.reduce((sum: number, x: any) => sum + Number(x.amount || 0), 0),
            completedOrders: completed.length,
            pendingOrders: pending.length,
            paidWithoutCard: mappedOrders.filter((o: any) => o.paymentStatus === 'completed' && !o.linkedCardId).length,
            linkedNfcCards: mappedCards.filter((c: any) => Boolean(c.chipUid)).length,
            physicalStockCount: physicalStock.length,
          },
        });
      }

      const stats = membershipService.getAdminOverview();
      const activeEdition = membershipService.getActiveFoundersEdition();
      const cards = membershipService.getAllCards();
      const recentScans = membershipService.getScanLogs({ limit: 15 });
      const workshop = membershipService.getWorkshopOverview();
      const localUsers = db.getAllUsers().map((u) => {
        const card = cards.find(
          (c) =>
            (c.userId && c.userId === u.id) ||
            String(c.cardholderEmail || '').trim().toLowerCase() === String(u.email || '').trim().toLowerCase()
        );
        return {
          id: u.id,
          email: u.email,
          name: u.name,
          phone: u.phone || '',
          role: u.role,
          createdAt: u.createdAt || null,
          hasCard: Boolean(card),
          cardId: card?.id || null,
          cardNumber: card?.cardNumber || null,
        };
      });
      const localStock = membershipService.getChipInventory().map((item: any) => ({
        id: item.id,
        manufacturerSerial: item.batchNumber ? `${item.batchNumber}-${String(item.chipUid || '').slice(-6)}` : String(item.chipUid || item.id).slice(0, 18),
        batchReference: item.batchNumber || '',
        chipType: item.chipType || 'USB_HID_RFID',
        chipReference: item.chipUid || '',
        stockStatus: item.status === 'encoded' ? 'ready' : item.status === 'revoked' ? 'blocked' : 'received',
        membershipCardId: item.assignedCardId || null,
        notes: '',
        receivedAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
      }));
      const localEvents = membershipService.getChipEncodingLogs().slice(0, 30).map((ev: any) => ({
        id: ev.id,
        eventType: ev.eventType || 'chip_event',
        cardId: ev.cardId || null,
        actorId: ev.actorId || 'admin',
        payload: ev.metadata || {},
        createdAt: ev.createdAt || new Date().toISOString(),
      }));
      res.json({
        success: true,
        stats: {
          ...stats,
          linkedNfcCards: cards.filter((c) => Boolean(c.chipUid)).length,
          pendingOrders: 0,
          paidWithoutCard: 0,
          physicalStockCount: localStock.length,
        },
        activeEdition,
        cards,
        registeredUsers: localUsers,
        physicalStock: localStock,
        recentEvents: localEvents,
        recentOrders: [],
        recentRedemptions: [],
        nfcCredentials: cards
          .filter((c) => Boolean(c.chipUid))
          .map((c) => ({
            id: `local_${c.id}`,
            cardId: c.id,
            chipReference: c.chipUid,
            chipType: c.chipType || 'USB_HID_RFID',
            credentialStatus: 'active',
            enrolledAt: c.chipEncodedAt || c.updatedAt,
          })),
        recentScans,
        workshop,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/admin/cards', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin', 'box_office']);
      if (!session) return;
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const [cardsRes, credsRes] = await Promise.all([
          sb.from('membership_cards').select('*').order('created_at', { ascending: false }).limit(500),
          sb.from('membership_chip_credentials').select('id,card_id,chip_reference,chip_type,credential_status,enrolled_at').eq('credential_status', 'active').limit(500),
        ]);
        if (cardsRes.error) throw cardsRes.error;
        const activeCredByCardId = new Map<string, any>();
        for (const cred of credsRes.data || []) activeCredByCardId.set(String(cred.card_id), cred);
        let mapped = (cardsRes.data || []).map((row: any) => {
          const cred = activeCredByCardId.get(String(row.id));
          return {
            id: row.id, userId: row.user_id, planId: row.plan_id, editionId: row.edition_id,
            membershipOrderId: row.membership_order_id, cardNumber: row.card_number,
            cardSequence: Number(row.card_sequence || 0), cardholderName: row.cardholder_name,
            cardholderEmail: row.cardholder_email, cardStatus: row.card_status,
            issuedAt: row.issued_at, validFrom: row.valid_from, expiresAt: row.expires_at,
            physicalCardStatus: row.physical_card_status || 'not_requested',
            physicalCardTrackingNumber: row.physical_card_tracking_number || '',
            chipUid: cred?.chip_reference || '', chipCredentialId: cred?.id || null,
            chipType: cred?.chip_type || '', chipEncodedAt: cred?.enrolled_at || null,
            createdAt: row.created_at, updatedAt: row.updated_at,
          };
        });
        const { status, q } = req.query;
        if (status && status !== 'all') mapped = mapped.filter((card: any) => card.cardStatus === status);
        if (q && typeof q === 'string') {
          const query = q.toLowerCase();
          mapped = mapped.filter((card: any) =>
            card.cardNumber.toLowerCase().includes(query) ||
            card.cardholderName.toLowerCase().includes(query) ||
            card.cardholderEmail.toLowerCase().includes(query)
          );
        }
        return res.json({ success: true, cards: mapped });
      }
      let cards = membershipService.getAllCards();
      const { status, q } = req.query;
      if (status && status !== 'all') cards = cards.filter((card) => card.cardStatus === status);
      if (q && typeof q === 'string') {
        const query = q.toLowerCase();
        cards = cards.filter((card) => card.cardNumber.toLowerCase().includes(query) || card.cardholderName.toLowerCase().includes(query) || card.cardholderEmail.toLowerCase().includes(query));
      }
      return res.json({ success: true, cards });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: 'Liste des cartes indisponible.' });
    }
  });

  app.post('/api/membership/admin/orders/:id/issue-card', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const sb = getServerSupabaseAdminClient();
      if (!sb) return res.status(503).json({ success: false, error: 'Base Supabase requise pour émettre une carte depuis une commande.' });
      const orderId = String(req.params.id || '').trim();
      const confirmPayment = Boolean(req.body?.confirmPayment || req.body?.forceConfirmPaid);
      const { data: orderRow } = await sb.from('membership_orders').select('*').eq('id', orderId).maybeSingle();
      if (!orderRow) return res.status(404).json({ success: false, error: 'Commande introuvable.' });
      if (orderRow.payment_status !== 'completed' && !confirmPayment) {
        return res.status(400).json({ success: false, error: 'Commande encore en attente de paiement.' });
      }
      const meta = (orderRow.metadata || {}) as Record<string, any>;
      const customerEmail = String(req.body?.customerEmail || meta.customerEmail || '').trim().toLowerCase();
      const customerName = String(req.body?.customerName || meta.customerName || 'MEMBRE LUMAREEL').trim().toUpperCase();
      if (!customerEmail) return res.status(400).json({ success: false, error: 'E-mail du membre manquant.' });
      const { data: existingCard } = await sb.from('membership_cards').select('*').or(`membership_order_id.eq.${orderRow.id},cardholder_email.ilike.${customerEmail}`).limit(1).maybeSingle();
      if (existingCard) return res.json({ success: true, alreadyIssued: true, card: existingCard });
      const { data: edition } = await sb.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle();
      const { data: plan } = edition ? await sb.from('membership_plans').select('*').eq('edition_id', edition.id).eq('status', 'active').limit(1).maybeSingle() : { data: null };
      if (!edition || !plan) return res.status(400).json({ success: false, error: 'Édition ou formule Black Card active introuvable.' });
      const { data: latestCard } = await sb.from('membership_cards').select('card_sequence').eq('edition_id', edition.id).order('card_sequence', { ascending: false }).limit(1).maybeSingle();
      const nextSeq = Number(latestCard?.card_sequence || 0) + 1;
      const cardNumber = `LMR-BC-${String(nextSeq).padStart(4, '0')}`;
      const now = new Date();
      const expires = new Date(now);
      expires.setMonth(expires.getMonth() + Number(plan.duration_months || 36));
      let resolvedUserId = orderRow.user_id;
      if (!resolvedUserId) {
        const { data: u } = await sb.from('users').select('id').ilike('email', customerEmail).maybeSingle();
        resolvedUserId = u?.id || crypto.randomUUID();
      }
      if (orderRow.payment_status !== 'completed') {
        await sb.from('membership_orders').update({ payment_status: 'completed', paid_at: now.toISOString(), user_id: resolvedUserId }).eq('id', orderRow.id);
      }
      const { data: createdCard, error: insertErr } = await sb.from('membership_cards').insert({
        user_id: resolvedUserId, plan_id: plan.id, edition_id: edition.id, membership_order_id: orderRow.id,
        card_number: cardNumber, card_sequence: nextSeq, cardholder_name: customerName, cardholder_email: customerEmail,
        card_status: 'active', issued_at: now.toISOString(), valid_from: now.toISOString(), expires_at: expires.toISOString(),
        physical_card_status: 'in_production',
      }).select('*').single();
      if (insertErr) throw insertErr;
      await sb.from('membership_editions').update({ allocated_count: Math.min(Number(edition.quota || 100), nextSeq) }).eq('id', edition.id);
      return res.status(201).json({ success: true, card: createdCard });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Attribution de carte impossible.' });
    }
  });

  app.post('/api/membership/admin/nfc/lookup', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const rawCode = String(req.body?.rawUid || req.body?.rawCode || req.body?.chipUid || req.body?.chipReference || '').trim();
      if (!rawCode) return res.status(400).json({ success: false, error: 'Code ou UID de carte requis.' });
      const { chipReference, maskedPreview } = hashNfcChipCode(rawCode);
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const { data: credRows } = await sb
          .from('membership_chip_credentials')
          .select('*')
          .or(`chip_reference.eq.${chipReference},chip_reference.eq.${rawCode}`)
          .order('created_at', { ascending: false })
          .limit(5);
        const activeCred = (credRows || []).find((c: any) => c.credential_status === 'active') || (credRows || [])[0] || null;
        if (activeCred) {
          const { data: cardRow } = await sb.from('membership_cards').select('*').eq('id', activeCred.card_id).maybeSingle();
          return res.json({
            success: true,
            found: true,
            matchType: 'nfc_chip',
            chipReference: activeCred.chip_reference,
            maskedPreview,
            credential: {
              id: activeCred.id,
              cardId: activeCred.card_id,
              chipReference: activeCred.chip_reference,
              chipType: activeCred.chip_type,
              credentialStatus: activeCred.credential_status,
              enrolledAt: activeCred.enrolled_at,
            },
            card: cardRow ? {
              id: cardRow.id,
              cardNumber: cardRow.card_number,
              cardholderName: cardRow.cardholder_name,
              cardholderEmail: cardRow.cardholder_email,
              cardStatus: cardRow.card_status,
              chipUid: activeCred.chip_reference,
              chipType: activeCred.chip_type,
            } : null,
          });
        }
        return res.json({ success: true, found: false, chipReference, maskedPreview, credential: null, card: null });
      }
      const localCard = membershipService.getCardByChipUid(chipReference) || membershipService.getCardByChipUid(rawCode);
      return res.json({
        success: true,
        found: Boolean(localCard),
        matchType: localCard ? 'nfc_chip' : null,
        chipReference,
        maskedPreview,
        credential: localCard ? { id: `local_${localCard.id}`, cardId: localCard.id, chipReference: localCard.chipUid, chipType: localCard.chipType || 'NFC_UID', credentialStatus: 'active' } : null,
        card: localCard || null,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Recherche NFC impossible.' });
    }
  });

  app.post('/api/membership/admin/nfc/associate', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const cardId = String(req.body?.cardId || '').trim();
      const rawCode = String(req.body?.rawUid || req.body?.rawCode || req.body?.chipUid || req.body?.chipReference || '').trim();
      const requestedChipType = String(req.body?.chipType || 'USB_HID_RFID').trim().toUpperCase();
      if (!cardId || !rawCode) return res.status(400).json({ success: false, error: 'Membre et lecture USB/UID requis.' });
      const { chipReference } = hashNfcChipCode(rawCode);
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const { data: cardRow } = await sb.from('membership_cards').select('*').eq('id', cardId).maybeSingle();
        if (!cardRow) return res.status(404).json({ success: false, error: 'Carte membre introuvable.' });
        const { data: existingChip } = await sb.from('membership_chip_credentials').select('id,card_id,credential_status').eq('chip_reference', chipReference).maybeSingle();
        if (existingChip) {
          return res.status(409).json({ success: false, error: 'Cette carte physique NFC est déjà associée à un compte.' });
        }
        if (req.body?.replaceExisting) {
          await sb.from('membership_chip_credentials').update({ credential_status: 'rotated', revoked_at: new Date().toISOString() }).eq('card_id', cardId).eq('credential_status', 'active');
        }
        const nowIso = new Date().toISOString();
        let ins = await sb.from('membership_chip_credentials').insert({
          card_id: cardId, chip_reference: chipReference, chip_type: requestedChipType, credential_status: 'active', enrolled_at: nowIso,
        }).select('*').single();
        if (ins.error && ins.error.code === '23514') {
          ins = await sb.from('membership_chip_credentials').insert({
            card_id: cardId, chip_reference: chipReference, chip_type: 'MIFARE_DESFIRE_EV3', credential_status: 'active', enrolled_at: nowIso,
          }).select('*').single();
        }
        if (ins.error) throw ins.error;
        return res.status(201).json({ success: true, credential: ins.data });
      }
      const updatedCard = membershipService.encodeCardChip({ cardId, chipUid: chipReference, chipType: requestedChipType, operatorId: session.user.id });
      return res.status(201).json({ success: true, card: updatedCard });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Association NFC impossible.' });
    }
  });

  app.post('/api/membership/admin/nfc/revoke', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const credentialId = String(req.body?.credentialId || '').trim();
      const cardId = String(req.body?.cardId || '').trim();
      const reason = String(req.body?.reason || 'Dissociation administrative').trim();
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        let q = sb.from('membership_chip_credentials').update({ credential_status: 'revoked', revoked_at: new Date().toISOString() }).eq('credential_status', 'active');
        if (credentialId) q = q.eq('id', credentialId);
        else if (cardId) q = q.eq('card_id', cardId);
        else return res.status(400).json({ success: false, error: 'Identifiant requis.' });
        const { data, error } = await q.select('id');
        if (error) throw error;
        return res.json({ success: true, revokedCount: data?.length || 0 });
      }
      if (!cardId) return res.status(400).json({ success: false, error: 'Carte requise.' });
      const localReason = (['lost', 'damaged', 'stolen', 'membership_cancelled'].includes(reason)
        ? reason
        : 'membership_cancelled') as 'lost' | 'damaged' | 'stolen' | 'membership_cancelled';
      const card = membershipService.revokeCardChip({ cardId, reason: localReason, operatorId: session.user.id });
      return res.json({ success: true, card });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Révocation NFC impossible.' });
    }
  });

  app.post('/api/membership/admin/cards/issue-direct', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const userIdInput = String(req.body?.userId || '').trim();
      const emailInput = String(req.body?.email || req.body?.customerEmail || '').trim().toLowerCase();
      const nameInput = String(req.body?.name || req.body?.customerName || '').trim();
      const phoneInput = String(req.body?.phone || '').trim();
      const sb = getServerSupabaseAdminClient();

      if (sb) {
        let resolvedUserId = userIdInput || null;
        let customerEmail = emailInput;
        let customerName = nameInput;
        if (resolvedUserId && (!customerEmail || !customerName)) {
          const { data: uRow } = await sb.from('users').select('id,email,name').eq('id', resolvedUserId).maybeSingle();
          if (uRow) {
            customerEmail = customerEmail || String(uRow.email || '').trim().toLowerCase();
            customerName = customerName || String(uRow.name || '').trim();
          }
        } else if (!resolvedUserId && customerEmail) {
          const { data: uRow } = await sb.from('users').select('id,name').ilike('email', customerEmail).maybeSingle();
          if (uRow) {
            resolvedUserId = uRow.id;
            customerName = customerName || String(uRow.name || '').trim();
          }
        }
        if (!customerEmail) return res.status(400).json({ success: false, error: 'Adresse e-mail du membre requise.' });
        customerName = (customerName || customerEmail.split('@')[0]).toUpperCase();

        const { data: existingCard } = await sb.from('membership_cards').select('*').ilike('cardholder_email', customerEmail).limit(1).maybeSingle();
        if (existingCard) {
          return res.json({ success: true, alreadyExisted: true, card: { id: existingCard.id, cardNumber: existingCard.card_number, cardholderName: existingCard.cardholder_name, cardholderEmail: existingCard.cardholder_email, cardStatus: existingCard.card_status } });
        }

        const { data: edition } = await sb.from('membership_editions').select('*').eq('status', 'active').order('created_at', { ascending: true }).limit(1).maybeSingle();
        const { data: plan } = edition ? await sb.from('membership_plans').select('*').eq('edition_id', edition.id).eq('status', 'active').limit(1).maybeSingle() : { data: null };
        if (!edition || !plan) return res.status(400).json({ success: false, error: 'Édition ou formule Black Card active introuvable.' });

        const { data: latestCard } = await sb.from('membership_cards').select('card_sequence').eq('edition_id', edition.id).order('card_sequence', { ascending: false }).limit(1).maybeSingle();
        const nextSeq = Number(latestCard?.card_sequence || 0) + 1;
        const cardNumber = `LMR-BC-${String(nextSeq).padStart(4, '0')}`;
        const now = new Date();
        const expires = new Date(now);
        expires.setMonth(expires.getMonth() + Number(plan.duration_months || 36));
        const finalUserId = resolvedUserId || crypto.randomUUID();
        const orderRef = `LMR-ADM-${Date.now().toString(36).toUpperCase()}`;

        const { data: createdOrder } = await sb.from('membership_orders').insert({
          user_id: finalUserId,
          order_reference: orderRef,
          amount: Number(req.body?.amount ?? plan.price ?? 0),
          currency: plan.currency || 'XOF',
          payment_provider: 'admin_grant',
          payment_status: 'completed',
          paid_at: now.toISOString(),
          metadata: { customerName, customerEmail, customerPhone: phoneInput, issuedByAdmin: session.user.email },
        }).select('id').maybeSingle();

        const { data: createdCard, error: cardErr } = await sb.from('membership_cards').insert({
          user_id: finalUserId,
          plan_id: plan.id,
          edition_id: edition.id,
          membership_order_id: createdOrder?.id || null,
          card_number: cardNumber,
          card_sequence: nextSeq,
          cardholder_name: customerName,
          cardholder_email: customerEmail,
          card_status: 'active',
          issued_at: now.toISOString(),
          valid_from: now.toISOString(),
          expires_at: expires.toISOString(),
          physical_card_status: 'in_production',
        }).select('*').single();
        if (cardErr) throw cardErr;

        await sb.from('membership_editions').update({ allocated_count: Math.min(Number(edition.quota || 100), nextSeq) }).eq('id', edition.id);
        await sb.from('membership_events').insert({
          event_type: 'card_issued_direct',
          card_id: createdCard.id,
          actor_id: session.user.email,
          payload: { cardNumber, customerEmail, customerName },
        });
        return res.status(201).json({ success: true, alreadyExisted: false, card: { id: createdCard.id, cardNumber: createdCard.card_number, cardholderName: createdCard.cardholder_name, cardholderEmail: createdCard.cardholder_email, cardStatus: createdCard.card_status } });
      }

      const localUser = userIdInput ? db.getUserById(userIdInput) : emailInput ? db.getUserByEmail(emailInput) : undefined;
      const finalEmail = emailInput || localUser?.email || '';
      const finalName = (nameInput || localUser?.name || finalEmail.split('@')[0] || 'MEMBRE LUMAREEL').toUpperCase();
      if (!finalEmail) return res.status(400).json({ success: false, error: 'Adresse e-mail du membre requise.' });

      const existingLocal = membershipService.getCardByEmail(finalEmail);
      if (existingLocal) {
        return res.json({ success: true, alreadyExisted: true, card: existingLocal });
      }
      const plans = membershipService.getPlans();
      const defaultPlan = plans[0];
      if (!defaultPlan) return res.status(400).json({ success: false, error: 'Aucune formule Black Card active.' });
      const issued = membershipService.issueMembershipCard({
        userId: localUser?.id || userIdInput || `usr_${Date.now()}`,
        planId: defaultPlan.id,
        cardholderName: finalName,
        cardholderEmail: finalEmail,
        customerPhone: phoneInput || localUser?.phone || '',
        paymentMethod: 'admin_grant',
        paymentReference: `ADM-${Date.now()}`,
      });
      return res.status(201).json({ success: true, alreadyExisted: false, card: issued.card });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Attribution directe impossible.' });
    }
  });

  app.get('/api/membership/admin/physical-card-stock', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const { data, error } = await sb.from('membership_physical_card_stock').select('*').order('created_at', { ascending: false }).limit(500);
        if (error) throw error;
        return res.json({
          success: true,
          stock: (data || []).map((row: any) => ({
            id: row.id,
            manufacturerSerial: row.manufacturer_serial,
            batchReference: row.batch_reference || '',
            chipType: row.chip_type || 'USB_HID_RFID',
            chipReference: row.chip_reference || '',
            stockStatus: row.stock_status || 'received',
            membershipCardId: row.membership_card_id || null,
            notes: row.notes || '',
            receivedAt: row.received_at || row.created_at,
            updatedAt: row.updated_at || row.created_at,
          })),
        });
      }
      const localStock = membershipService.getChipInventory().map((item: any) => ({
        id: item.id,
        manufacturerSerial: item.batchNumber || String(item.chipUid || item.id).slice(0, 18),
        batchReference: item.batchNumber || '',
        chipType: item.chipType || 'USB_HID_RFID',
        chipReference: item.chipUid || '',
        stockStatus: item.status === 'encoded' ? 'ready' : item.status === 'revoked' ? 'blocked' : 'received',
        membershipCardId: item.assignedCardId || null,
        notes: '',
        receivedAt: item.createdAt || new Date().toISOString(),
        updatedAt: item.updatedAt || item.createdAt || new Date().toISOString(),
      }));
      return res.json({ success: true, stock: localStock });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Stock matériel indisponible.' });
    }
  });

  app.post('/api/membership/admin/physical-card-stock', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const sb = getServerSupabaseAdminClient();
      const action = String(req.body?.action || 'create').trim().toLowerCase();

      if (action === 'associate') {
        const stockId = String(req.body?.stockId || '').trim();
        const cardId = String(req.body?.membershipCardId || req.body?.cardId || '').trim();
        if (!stockId || !cardId) return res.status(400).json({ success: false, error: 'Carte physique et compte membre requis.' });
        if (sb) {
          const { data: stockRow } = await sb.from('membership_physical_card_stock').select('*').eq('id', stockId).maybeSingle();
          if (!stockRow) return res.status(404).json({ success: false, error: 'Carte stock introuvable.' });
          const nowIso = new Date().toISOString();
          const { data: updated, error: updErr } = await sb.from('membership_physical_card_stock').update({
            membership_card_id: cardId,
            stock_status: 'ready',
            updated_at: nowIso,
          }).eq('id', stockId).select('*').single();
          if (updErr) throw updErr;
          if (stockRow.chip_reference) {
            await sb.from('membership_chip_credentials').update({ credential_status: 'rotated', revoked_at: nowIso }).eq('card_id', cardId).eq('credential_status', 'active');
            let ins = await sb.from('membership_chip_credentials').insert({
              card_id: cardId,
              chip_reference: stockRow.chip_reference,
              chip_type: stockRow.chip_type || 'USB_HID_RFID',
              credential_status: 'active',
              enrolled_at: nowIso,
            });
            if (ins.error && ins.error.code === '23514') {
              await sb.from('membership_chip_credentials').insert({
                card_id: cardId,
                chip_reference: stockRow.chip_reference,
                chip_type: 'MIFARE_DESFIRE_EV3',
                credential_status: 'active',
                enrolled_at: nowIso,
              });
            }
          }
          await sb.from('membership_events').insert({
            event_type: 'physical_stock_associated',
            card_id: cardId,
            actor_id: session.user.email,
            payload: { stockId, manufacturerSerial: stockRow.manufacturer_serial },
          });
          return res.json({ success: true, item: updated });
        }
        const inv = membershipService.getChipInventory().find((x: any) => x.id === stockId);
        if (!inv) return res.status(404).json({ success: false, error: 'Carte stock introuvable.' });
        const card = membershipService.encodeCardChip({ cardId, chipUid: inv.chipUid, chipType: inv.chipType || 'USB_HID_RFID', operatorId: session.user.id });
        return res.json({ success: true, card });
      }

      const manufacturerSerial = String(req.body?.manufacturerSerial || '').trim();
      const batchReference = String(req.body?.batchReference || '').trim();
      const chipType = String(req.body?.chipType || 'USB_HID_RFID').trim().toUpperCase();
      const rawUid = String(req.body?.rawUid || req.body?.chipReference || '').trim();
      const notes = String(req.body?.notes || '').trim();
      if (!manufacturerSerial) return res.status(400).json({ success: false, error: 'Numéro de série fabricant requis.' });

      const chipReference = rawUid ? hashNfcChipCode(rawUid).chipReference : '';

      if (sb) {
        const nowIso = new Date().toISOString();
        let ins = await sb.from('membership_physical_card_stock').insert({
          manufacturer_serial: manufacturerSerial,
          batch_reference: batchReference || null,
          chip_type: chipType,
          chip_reference: chipReference || null,
          stock_status: 'received',
          notes: notes || null,
          received_at: nowIso,
          updated_at: nowIso,
        }).select('*').single();
        if (ins.error && ins.error.code === '23514') {
          ins = await sb.from('membership_physical_card_stock').insert({
            manufacturer_serial: manufacturerSerial,
            batch_reference: batchReference || null,
            chip_type: 'MIFARE_DESFIRE_EV3',
            chip_reference: chipReference || null,
            stock_status: 'received',
            notes: notes || null,
            received_at: nowIso,
            updated_at: nowIso,
          }).select('*').single();
        }
        if (ins.error) throw ins.error;
        await sb.from('membership_events').insert({
          event_type: 'physical_stock_received',
          actor_id: session.user.email,
          payload: { manufacturerSerial, batchReference, chipType },
        });
        return res.status(201).json({ success: true, item: ins.data });
      }

      const added = membershipService.addChipToInventory({
        chipUid: chipReference || manufacturerSerial,
        batchNumber: batchReference || manufacturerSerial,
        chipType,
      });
      return res.status(201).json({ success: true, item: added });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Opération stock matériel impossible.' });
    }
  });

  app.patch('/api/membership/admin/physical-card-stock', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const stockId = String(req.body?.id || req.body?.stockId || '').trim();
      const stockStatus = String(req.body?.stockStatus || '').trim().toLowerCase();
      const notes = req.body?.notes !== undefined ? String(req.body.notes).trim() : undefined;
      if (!stockId) return res.status(400).json({ success: false, error: 'Identifiant stock requis.' });
      const allowed = ['received', 'verified', 'ready', 'shipped', 'delivered', 'blocked'];
      if (stockStatus && !allowed.includes(stockStatus)) {
        return res.status(400).json({ success: false, error: 'Statut matériel invalide.' });
      }
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const patch: Record<string, any> = { updated_at: new Date().toISOString() };
        if (stockStatus) patch.stock_status = stockStatus;
        if (notes !== undefined) patch.notes = notes;
        const { data, error } = await sb.from('membership_physical_card_stock').update(patch).eq('id', stockId).select('*').single();
        if (error) throw error;
        return res.json({ success: true, item: data });
      }
      return res.json({ success: true, item: { id: stockId, stockStatus } });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Mise à jour du stock impossible.' });
    }
  });

  app.get('/api/membership/admin/cards/:id', async (req: Request,res: Response)=>{
    try{const session=await requireMemberAdmin(req,res,['super_admin','box_office']);if(!session)return;const card=membershipService.getCardById(req.params.id);if(!card)return res.status(404).json({success:false,error:'Carte introuvable.'});return res.json({success:true,card,benefits:membershipService.getBenefitsForCard(card.id)});}
    catch(error:any){return res.status(500).json({success:false,error:'Carte indisponible.'});}
  });
  app.post('/api/membership/admin/cards/:id/status',async(req:Request,res:Response)=>{
    try{
      const session=await requireMemberAdmin(req,res,['super_admin']);if(!session)return;
      const {status,reason}=req.body;
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const patch: any = { card_status: status, updated_at: new Date().toISOString() };
        if (status === 'revoked') { patch.revoked_at = new Date().toISOString(); patch.revocation_reason = String(reason || 'Décision administrative').slice(0, 500); }
        const { data, error } = await sb.from('membership_cards').update(patch).eq('id', req.params.id).select('*').single();
        if (error) throw error;
        return res.json({ success: true, card: data });
      }
      const card=membershipService.getCardById(req.params.id);if(!card)return res.status(404).json({success:false,error:'Carte introuvable.'});return res.json({success:true,card:membershipService.updateCardStatus(req.params.id,status,reason,session.user.id)});
    }
    catch(error:any){return res.status(400).json({success:false,error:'Modification du statut refusée.'});}
  });
  app.post('/api/membership/admin/cards/:id/physical-status',async(req:Request,res:Response)=>{
    try{
      const session=await requireMemberAdmin(req,res,['super_admin']);if(!session)return;
      const {physicalStatus,trackingNumber}=req.body||{};
      const allowed=['in_production','shipped','delivered'];
      if(!allowed.includes(physicalStatus))return res.status(400).json({success:false,error:'Statut physique invalide.'});
      const sb = getServerSupabaseAdminClient();
      if (sb) {
        const { data, error } = await sb.from('membership_cards').update({ physical_card_status: physicalStatus, physical_card_tracking_number: String(trackingNumber || '').trim() || null, updated_at: new Date().toISOString() }).eq('id', req.params.id).select('*').single();
        if (error) throw error;
        return res.json({ success: true, card: data });
      }
      const card=membershipService.updateCardPhysicalStatus(req.params.id,physicalStatus,trackingNumber,session.user.id);
      return res.json({success:true,card});
    }catch(error:any){return res.status(400).json({success:false,error:error?.message||'Mise à jour physique refusée.'});}
  });
  app.post('/api/membership/admin/cards/:id/rotate-token',async(req:Request,res:Response)=>{
    try{
      const session=await requireMemberSession(req,res);if(!session)return;
      const isAdminUser=session.user.role==='super_admin'||isAdminEmail(session.user.email);
      const sb = getServerSupabaseAdminClient();
      if (sb && isAdminUser) {
        const nowIso = new Date().toISOString();
        await sb.from('membership_qr_tokens').update({ revoked_at: nowIso }).eq('card_id', req.params.id).is('revoked_at', null);
        const rawToken = `LMRQR_${req.params.id.slice(0, 8)}_${crypto.randomBytes(16).toString('hex')}`;
        const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
        await sb.from('membership_qr_tokens').insert({ card_id: req.params.id, token_hash: tokenHash, token_version: 2 });
        return res.json({ success: true });
      }
      const card=isAdminUser?membershipService.getCardById(req.params.id):membershipService.getCardByUserId(session.user.id);
      if(!card||card.id!==req.params.id)return res.status(403).json({success:false,error:'Accès non autorisé à cette carte.'});
      const result=membershipService.rotateCardQrToken(req.params.id,isAdminUser?'Rotation administrative':'Rotation demandée par le titulaire',session.user.id);
      const qrDataUrl=await QRCode.toDataURL(result.newQrToken,{margin:1,color:{dark:'#000000',light:'#ffffff'},width:400});
      return res.json({success:true,card:result.card,newQrToken:result.newQrToken,qrDataUrl});
    }catch(error:any){return res.status(400).json({success:false,error:'Rotation du QR refusée.'});}
  });

  // 7b. ENCODAGE & ASSOCIATION PUCE NFC / RFID (protégé super_admin)
  app.post('/api/membership/cards/:id/encode-chip', async (req: Request, res: Response) => {
    try {
      const session = await requireMemberAdmin(req, res, ['super_admin']);
      if (!session) return;
      const { chipUid, chipType, operatorId } = req.body;
      if (!chipUid) {
        return res.status(400).json({ success: false, error: 'Identifiant UID de puce requis.' });
      }
      const updatedCard = membershipService.encodeCardChip({
        cardId: req.params.id,
        chipUid,
        chipType,
        operatorId: operatorId || session.user.id,
      });
      return res.json({ success: true, card: updatedCard, message: `Puce NFC (${chipUid}) associée avec succès.` });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  // 7c. VÉRIFICATION D'ACCÈS PAR PASSAGE DE PUCE NFC / RFID
  app.get('/api/membership/verify-chip/:chipUid', (req: Request, res: Response) => {
    try {
      const card = membershipService.getCardByChipUid(req.params.chipUid);
      if (!card) {
        return res.json({
          valid: false,
          outcome: 'NOT_FOUND',
          message: 'Puce non reconnue ou non associée à un compte membre.',
        });
      }
      const isExpired = new Date(card.expiresAt).getTime() < Date.now();
      const valid = card.cardStatus === 'active' && !isExpired;
      return res.json({
        valid,
        outcome: valid ? 'VALID' : isExpired ? 'EXPIRED' : card.cardStatus.toUpperCase(),
        card: {
          cardNumber: card.cardNumber,
          cardholderName: card.cardholderName,
          cardholderEmail: card.cardholderEmail,
          status: card.cardStatus,
          validFrom: card.validFrom,
          expiresAt: card.expiresAt,
          chipUid: card.chipUid,
          chipType: card.chipType,
          chipLockStatus: card.chipLockStatus,
        },
      });
    } catch (e: any) {
      return res.status(500).json({ valid: false, error: e.message });
    }
  });

  // 7d. HISTORIQUE & JOURNAL D'AUDIT DES ASSOCIATIONS PUCE-COMPTE
  app.get('/api/membership/admin/chip-logs', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const logs = membershipService.getChipEncodingLogs();
      return res.json({ success: true, logs });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // 7e. GESTION DU STOCK DE PUCES PHYSIQUES NXP MIFARE DESFIRE EV3
  app.get('/api/membership/admin/inventory/chips', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const chips = membershipService.getChipInventory();
      return res.json({ success: true, chips });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  app.post('/api/membership/admin/inventory/chips', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
      const { chipUid, batchNumber, chipType, notes } = req.body;
      if (!chipUid) return res.status(400).json({ success: false, error: 'UID de puce manquant.' });
      const item = membershipService.addChipToInventory({ chipUid, batchNumber, chipType, notes });
      return res.json({ success: true, item });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  app.post('/api/membership/admin/inventory/chips/batch-import', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
      const { items } = req.body;
      if (!Array.isArray(items)) return res.status(400).json({ success: false, error: 'Tableau de puces manquant.' });
      const result = membershipService.batchImportChips(items);
      return res.json({ success: true, ...result });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // 7f. OPPOSITION & REMPLACEMENT DE CARTE (CYCLE DE VIE)
  app.post('/api/membership/admin/cards/:id/revoke-chip', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const { reason, notes } = req.body;
      const card = membershipService.revokeCardChip({
        cardId: req.params.id,
        reason: reason || 'lost',
        notes,
        operatorId: 'Administration Club Privé LUMAREEL',
      });
      return res.json({ success: true, card, message: 'Carte mise en opposition avec succès.' });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  app.post('/api/membership/admin/cards/:id/replace-chip', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const { newChipUid, reason } = req.body;
      if (!newChipUid) return res.status(400).json({ success: false, error: 'Nouvel UID de puce manquant.' });
      const result = membershipService.replaceCardChip({
        cardId: req.params.id,
        newChipUid,
        reason: reason || 'Remplacement de carte',
        operatorId: 'Atelier Encodage LUMAREEL',
      });
      return res.json({ success: true, ...result, message: 'Nouvelle puce associée et scellée avec succès.' });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  // 7g. GESTION DU PORTEFEUILLE CLUB PRIVÉ (WALLET CASHLESS)
  app.get('/api/membership/cards/:id/wallet', async (req: Request, res: Response) => {
    try {
      const data = membershipService.getWalletBalance(req.params.id);
      return res.json({ success: true, ...data });
    } catch (e: any) {
      return res.status(404).json({ success: false, error: e.message });
    }
  });

  app.post('/api/membership/admin/cards/:id/wallet/recharge', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const { amount, paymentMethod, location } = req.body;
      if (!amount || amount <= 0) return res.status(400).json({ success: false, error: 'Montant invalide.' });
      const result = membershipService.rechargeWallet({
        cardId: req.params.id,
        amount: Number(amount),
        paymentMethod: paymentMethod || 'Carte Bancaire / Espèces',
        location: location || 'Caisse Conciergerie Club Privé',
        operatorName: 'Conciergerie LUMAREEL',
      });
      return res.json({ success: true, ...result, message: 'Portefeuille rechargé avec succès.' });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  // 7h. TERMINAL POINT DE VENTE CLUB (POS SANS CONTACT PAR PUCE)
  app.post('/api/membership/pos/charge', async (req: Request, res: Response) => {
    try {
      const { chipUid, cardId, amount, location, terminalId } = req.body;
      if (!amount || amount <= 0) return res.status(400).json({ success: false, error: 'Montant invalide.' });
      if (!chipUid && !cardId) return res.status(400).json({ success: false, error: 'Puce ou carte non spécifiée.' });
      const result = membershipService.chargeWallet({
        chipUid,
        cardId,
        amount: Number(amount),
        location: location || 'Bar Privé VIP Lounge',
        terminalId: terminalId || 'TPE-BAR-VIP-01',
        operatorName: 'Service Bar / Restauration Club',
      });
      return res.json({ ...result, message: 'Paiement sans contact validé.' });
    } catch (e: any) {
      return res.status(400).json({ success: false, error: e.message });
    }
  });

  app.get('/api/membership/cards/:id/wallet-transactions', async (req: Request, res: Response) => {
    try {
      const transactions = membershipService.getWalletTransactions(req.params.id);
      return res.json({ success: true, transactions });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  app.get('/api/membership/admin/wallet-transactions', async (req: Request, res: Response) => {
    try {
      if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
      const transactions = membershipService.getWalletTransactions();
      return res.json({ success: true, transactions });
    } catch (e: any) {
      return res.status(500).json({ success: false, error: e.message });
    }
  });

  // 8. ATELIER D'IMPRESSION & ENCODAGE PHYSIQUE (LUMAREEL WORKSHOP)
  app.get('/api/membership/workshop/overview', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const overview = membershipService.getWorkshopOverview();
      res.json({ success: true, overview });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/workshop/orders', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const status = req.query.status as any;
      const orders = membershipService.getPhysicalOrders(status);
      res.json({ success: true, orders });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/orders/:id/status', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const { status, operator, note } = req.body;
      const updated = membershipService.updatePhysicalOrderStatus(req.params.id, status, operator, note);
      res.json({ success: true, order: updated });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/workshop/inventory', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const inventory = membershipService.getInventory();
      res.json({ success: true, inventory });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put('/api/membership/workshop/inventory/:id', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const updated = membershipService.updateInventoryItem(req.params.id, req.body);
      res.json({ success: true, item: updated });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/workshop/jobs', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const jobs = membershipService.getPrintJobs();
      res.json({ success: true, jobs });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/print', async (req: Request, res: Response) => {
    const admin=await requireMemberAdmin(req,res,['super_admin']);if(!admin)return;
    try {
      const { cardId, operatorId, printerModel, printerType, duplex } = req.body;
      if (!cardId) {
        return res.status(400).json({ success: false, error: 'cardId requis.' });
      }
      const job = membershipService.createPrintJob(cardId, operatorId, {
        printerModel,
        printerType,
        duplex,
      });
      const execution = membershipService.executePrintJob(job.id);
      res.status(201).json({ success: true, ...execution });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/print-batch', async (req: Request, res: Response) => {
    const admin=await requireMemberAdmin(req,res,['super_admin']);if(!admin)return;
    try {
      const { cardIds, operatorId } = req.body;
      if (!Array.isArray(cardIds) || cardIds.length === 0) {
        return res.status(400).json({ success: false, error: 'Liste cardIds requise.' });
      }
      const result = membershipService.createBatchPrintJob(cardIds, operatorId);
      res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/reprint', async (req: Request, res: Response) => {
    const admin=await requireMemberAdmin(req,res,['super_admin']);if(!admin)return;
    try {
      const { cardId, reason, operatorId, rotateQr, notes } = req.body;
      if (!cardId || !reason) {
        return res.status(400).json({
          success: false,
          error: 'cardId et motif de réimpression (reason) obligatoires.',
        });
      }
      const result = membershipService.reprintCard({
        cardId,
        reason,
        operatorId: operatorId || 'Opérateur Atelier',
        rotateQr: Boolean(rotateQr),
        notes,
      });
      res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/quality-check', async (req: Request, res: Response) => {
    const admin=await requireMemberAdmin(req,res,['super_admin']);if(!admin)return;
    try {
      const {
        cardId,
        scannedQrToken,
        visualCheckPassed,
        centeringPassed,
        contrastPassed,
        noScratchesPassed,
        operatorId,
        operatorNotes,
      } = req.body;

      if (!cardId || !scannedQrToken) {
        return res.status(400).json({
          success: false,
          error: 'cardId et scannedQrToken (scan physique du QR) requis.',
        });
      }

      const result = membershipService.performQualityCheck({
        cardId,
        scannedQrToken,
        visualCheckPassed: Boolean(visualCheckPassed),
        centeringPassed: Boolean(centeringPassed),
        contrastPassed: Boolean(contrastPassed),
        noScratchesPassed: Boolean(noScratchesPassed),
        operatorId: operatorId || 'Contrôleur Qualité',
        operatorNotes,
      });

      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/workshop/toggle-simulator', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const { enabled } = req.body;
      membershipService.printerSimulatorMode = Boolean(enabled);
      res.json({
        success: true,
        simulatorModeActive: membershipService.printerSimulatorMode,
        message: membershipService.printerSimulatorMode
          ? 'Mode simulateur atelier activé.'
          : 'Mode pilote physique machine activé.',
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 9. Scanners 2D & Journaux d'Audit
  app.get('/api/membership/admin/readers', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const readers = membershipService.getReaders();
      res.json({ success: true, readers });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/admin/readers', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const reader = membershipService.registerReader(req.body);
      res.status(201).json({ success: true, reader });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/admin/readers/:id/status', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const { status } = req.body;
      const reader = membershipService.updateReaderStatus(req.params.id, status);
      res.json({ success: true, reader });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/membership/admin/scan-logs', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const limit = Number(req.query.limit) || 100;
      const suspiciousOnly = req.query.suspiciousOnly === 'true';
      const logs = membershipService.getScanLogs({ limit, suspiciousOnly });
      res.json({ success: true, logs });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // =========================================================================
  // LUMAREEL WALLET UNIFIÉ & INVITATIONS PRIVÉES
  // =========================================================================

  app.get('/api/wallet/overview', async (req: Request, res: Response) => {
    try {
      const session=await requireMemberSession(req,res);if(!session)return;
      const email=(session.user.email||'').toLowerCase().trim();
      const user=db.getUserByEmail(email);
      const userOrders=db.getOrdersForCustomer(email);
      const overview = membershipService.getWalletOverview({ email, userName: user?.name, userOrders });
      const activeCard = await resolveActiveBlackCardForMember({ id: session.user.id, email });
      overview.card = activeCard || null;

      // Generate base64 QR code for membership card if active
      if (overview.card?.qrToken) {
        overview.qrDataUrl = await QRCode.toDataURL(overview.card.qrToken, {
          margin: 1,
          color: { dark: '#000000', light: '#ffffff' },
          width: 480,
        });
      } else {
        overview.qrDataUrl = undefined;
      }

      res.json({ success: true, overview });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/wallet/invitations', async (req: Request, res: Response) => {
    try {
      const session=await requireMemberSession(req,res);if(!session)return;
      const email=(session.user.email||'').toLowerCase().trim();
      const invitations=membershipService.getInvitations(email);
      res.json({success:true,invitations});
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/wallet/invitations/:id/respond', async (req: Request, res: Response) => {
    try {
      const session=await requireMemberSession(req,res);if(!session)return;
      const invitation=membershipService.getInvitationById(req.params.id);
      const email=(session.user.email||'').toLowerCase().trim();
      if(!invitation||(invitation.recipientEmail&&invitation.recipientEmail.toLowerCase().trim()!==email))return res.status(403).json({success:false,error:'Invitation non attribuée à ce compte.'});
      const { response } = req.body;
      if (!response || !['accepted', 'declined'].includes(response)) {
        return res.status(400).json({ success: false, error: 'Réponse valide requise (accepted ou declined).' });
      }
      const result = membershipService.respondToInvitation(req.params.id, response);
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/membership/admin/invitations', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const invitation = membershipService.createInvitation(req.body);
      res.status(201).json({ success: true, invitation });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // LUMAREEL ACCESS CONTROL : UNIFIED PORTAL SCANNER (Tickets, Membership & Invitations)
  app.post('/api/access/scan', (req: Request, res: Response) => {
    try {
      if (!requireGateScanner(req,res,String(req.body.eventId || ''))) return;
      const { rawToken, eventId, zone, operatorId } = req.body;
      if (!rawToken) {
        return res.status(400).json({
          status: 'SYSTEM_UNAVAILABLE',
          targetType: 'unknown',
          message: 'Jeton ou QR scanné obligatoire.',
          scannedAt: new Date().toISOString(),
          operatorId: operatorId || 'Agent Contrôle',
        });
      }

      const allOrders = db.getAllOrders();
      const result = membershipService.unifiedScan({
        rawToken,
        eventId,
        zone,
        operatorId,
        allOrders,
      });

      // Présence confirmée à l'événement -> attribution automatique et idempotente de 75 Gift Points
      if (result.status === 'ACCESS_GRANTED' && result.targetType === 'ticket') {
        try {
          let matchedTicketId = result.reference || rawToken;
          const matchedOrder = allOrders.find((o) => {
            if (!Array.isArray(o.tickets)) return false;
            const found = o.tickets.find(
              (t: any) =>
                (result.reference && (t.id === result.reference || t.ticketNumber === result.reference || t.code === result.reference)) ||
                t.qrToken === rawToken ||
                t.qrCode === rawToken
            );
            if (found) {
              matchedTicketId = String((found as any).id || (found as any).ticketNumber || (found as any).code || result.reference || rawToken);
              return true;
            }
            return false;
          });
          const attendeeEmail = matchedOrder?.customerEmail;
          if (attendeeEmail) {
            ecosystemService.onTicketCheckedIn({
              ticketId: matchedTicketId,
              email: attendeeEmail,
              eventTitle: matchedOrder?.eventTitle || result.eventTitle,
              actorEmail: operatorId || 'gate_agent',
            });
          }
        } catch {
          // non-blocking
        }
      }

      res.json(result);
    } catch (error: any) {
      res.status(500).json({
        status: 'SYSTEM_UNAVAILABLE',
        targetType: 'unknown',
        message: error.message,
        scannedAt: new Date().toISOString(),
        operatorId: req.body.operatorId || 'Agent Contrôle',
      });
    }
  });

  // 7. Administration

  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const stats = db.getAdminStats();
      res.json({ success: true, stats });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/orders', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin','box_office']))return;
    try {
      const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      if (sbUrl && sbServiceKey) {
        const sb = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: ordersData, error } = await sb.from('orders').select('*').order('created_at', { ascending: false }).limit(1000);
        if (!error && ordersData) {
          const ids = ordersData.map((o: any) => o.id);
          const { data: ticketsData } = ids.length ? await sb.from('tickets').select('*').in('order_id', ids) : { data: [] as any[] };
          const mapped = ordersData.map((o: any) => ({
            id: o.id,
            reference: o.reference,
            customerId: o.customer_id,
            customerName: o.customer_name,
            customerEmail: o.contact_email || o.customer_email,
            customerPhone: o.customer_phone,
            eventId: o.event_id,
            eventTitle: o.event_title,
            eventDate: o.event_date,
            eventVenue: o.event_venue,
            categoryId: o.category_id,
            categoryName: o.category_name,
            quantity: Number(o.quantity || 1),
            unitPrice: Number(o.unit_price || 0),
            totalAmount: Number(o.total_amount || 0),
            currency: o.currency || 'FCFA',
            paymentStatus: o.payment_status,
            paymentProvider: o.payment_provider,
            paymentRef: o.payment_ref,
            createdAt: o.created_at,
            paidAt: o.paid_at,
            tickets: (ticketsData || [])
              .filter((t: any) => t.order_id === o.id)
              .map((t: any) => ({
                id: t.id,
                orderId: t.order_id,
                orderRef: t.order_ref,
                eventId: t.event_id,
                eventTitle: t.event_title,
                eventDate: t.event_date,
                eventTime: t.event_time,
                eventVenue: t.event_venue,
                categoryId: t.category_id,
                categoryName: t.category_name,
                serialNumber: t.serial_number,
                token: t.token,
                holderName: t.holder_name,
                holderEmail: t.holder_email,
                status: t.status,
                issuedAt: t.issued_at,
              })),
          }));
          return res.json({ success: true, orders: mapped });
        }
      }
      const orders = db.getAllOrders();
      res.json({ success: true, orders });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/orders', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin', 'box_office'])) return;
    try {
      const orderId = String(req.body?.orderId || '').trim();
      if (!orderId) {
        return res.status(400).json({ success: false, error: 'Identifiant de commande requis.' });
      }

      const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      const sb = sbUrl && sbServiceKey
        ? createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } })
        : null;

      let order: any = db.getAllOrders().find((o: any) => o.id === orderId) || null;
      let orderTickets: any[] = order?.tickets || [];

      if (!order && sb) {
        const { data: ordRow } = await sb.from('orders').select('*').eq('id', orderId).maybeSingle();
        if (ordRow) {
          const { data: tktRows } = await sb.from('tickets').select('*').eq('order_id', orderId);
          order = {
            id: ordRow.id,
            reference: ordRow.reference,
            customerName: ordRow.customer_name,
            customerEmail: ordRow.contact_email || ordRow.customer_email,
            eventId: ordRow.event_id,
            eventTitle: ordRow.event_title,
            eventDate: ordRow.event_date,
            eventVenue: ordRow.event_venue,
            categoryName: ordRow.category_name,
            totalAmount: Number(ordRow.total_amount || 0),
            currency: ordRow.currency || 'FCFA',
            paymentStatus: ordRow.payment_status,
          };
          orderTickets = (tktRows || []).map((t: any) => ({
            id: t.id,
            serialNumber: t.serial_number,
            token: t.token,
            holderName: t.holder_name,
            holderEmail: t.holder_email,
            categoryName: t.category_name,
            eventTime: t.event_time,
          }));
        }
      }

      if (!order) {
        return res.status(404).json({ success: false, error: 'Commande introuvable.' });
      }
      if (!order.customerEmail || !isDeliverableEmailAddress(order.customerEmail)) {
        return res.status(400).json({ success: false, error: 'Adresse e-mail client invalide ou absente.' });
      }

      const matchedEvent = db.getEvent(order.eventId);
      await sendTicketConfirmationEmail({
        to: order.customerEmail,
        customerName: order.customerName || 'Client LUMAREEL',
        orderReference: order.reference,
        eventTitle: order.eventTitle,
        eventDate: order.eventDate,
        eventTime: matchedEvent?.time || orderTickets[0]?.eventTime,
        eventVenue: order.eventVenue,
        eventDescription: matchedEvent?.description,
        eventImage: matchedEvent?.officialPoster || matchedEvent?.bannerImage,
        categoryName: order.categoryName,
        totalAmount: Number(order.totalAmount || 0),
        currency: order.currency || 'FCFA',
        tickets: orderTickets.map((t: any) => ({
          serialNumber: t.serialNumber,
          holderName: t.holderName,
        })),
        db: sb,
      });

      const delivery = await sendTicketDeliveryEmail({
        to: order.customerEmail,
        customerName: order.customerName || 'Client LUMAREEL',
        orderReference: order.reference,
        eventTitle: order.eventTitle,
        eventDate: order.eventDate,
        eventTime: matchedEvent?.time || orderTickets[0]?.eventTime,
        eventVenue: order.eventVenue,
        categoryName: order.categoryName,
        artistName: matchedEvent?.artist,
        categoryPrice: Number(order.unitPrice || 0),
        tickets: orderTickets.map((t: any) => ({
          serialNumber: String(t.serialNumber || ''),
          holderName: String(t.holderName || order.customerName || 'Client LUMAREEL'),
          token: String(t.token || t.serialNumber || ''),
        })),
        db: sb,
      });

      if (!delivery.sent && isResendConfigured()) {
        return res.status(502).json({
          success: false,
          error: delivery.reason || 'Échec de l’envoi des billets par e-mail.',
        });
      }

      return res.json({
        success: true,
        deliveredTo: order.customerEmail,
        deliveredAt: new Date().toISOString(),
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Erreur lors de l’envoi des billets.' });
    }
  });

  app.delete('/api/admin/orders', async (req: Request, res: Response) => {
    if (!await requireMemberAdmin(req, res, ['super_admin'])) return;
    try {
      const orderId = String(req.body?.orderId || req.query?.orderId || '').trim();
      const modeRaw = String(req.body?.mode || req.query?.mode || (orderId ? 'single' : 'test')).trim().toLowerCase();
      const mode: 'test' | 'all' | 'single' | 'pending' | 'failed_pending' =
        modeRaw === 'all'
          ? 'all'
          : modeRaw === 'failed_pending' || modeRaw === 'failed'
          ? 'failed_pending'
          : modeRaw === 'pending'
          ? 'pending'
          : modeRaw === 'single'
          ? 'single'
          : 'test';

      let deletedOrders = 0;
      let deletedTickets = 0;

      const FAILED_OR_PENDING_STATUSES = new Set(['pending', 'failed', 'cancelled', 'expired']);
      const { url: sbUrl, serviceKey: sbServiceKey } = getSupabaseServerConfig();
      if (sbUrl && sbServiceKey) {
        const sb = createClient(sbUrl, sbServiceKey, { auth: { persistSession: false, autoRefreshToken: false } });
        const { data: allOrders } = await sb.from('orders').select('*').limit(1000);
        const isTestOrder = (o: any) => {
          const hay = `${o.reference || ''} ${o.customer_name || ''} ${o.customer_email || ''} ${o.contact_email || ''} ${o.payment_provider || ''} ${o.payment_ref || ''}`.toLowerCase();
          return (
            o.payment_status === 'pending' ||
            Number(o.total_amount || 0) <= 0 ||
            /\b(test|demo|démo|fake|tesla|preview|sim|exemple|example|sandbox)\b/.test(hay) ||
            String(o.customer_email || '').toLowerCase().endsWith('@membres.lumareel.co')
          );
        };
        const targetOrders = (allOrders || []).filter((o: any) => {
          if (orderId) return o.id === orderId || o.reference === orderId;
          if (mode === 'all') return true;
          if (mode === 'pending') return o.payment_status === 'pending';
          if (mode === 'failed_pending') {
            return FAILED_OR_PENDING_STATUSES.has(String(o.payment_status || '').toLowerCase());
          }
          return isTestOrder(o);
        });
        const targetIds = targetOrders.map((o: any) => o.id);
        if (targetIds.length > 0) {
          const { data: delTkt } = await sb.from('tickets').delete().in('order_id', targetIds).select('id');
          deletedTickets += (delTkt || []).length;
          try {
            await sb.from('ticket_inventory_reservations').delete().in('order_id', targetIds);
          } catch {}
          await sb.from('ticket_delivery_log').delete().in('order_id', targetIds);
          await sb.from('orders').delete().in('id', targetIds);
          deletedOrders += targetIds.length;
        }
        if (mode === 'test' || mode === 'all') {
          const { data: allTickets } = await sb.from('tickets').select('id, serial_number, holder_name, holder_email, order_ref').limit(1000);
          const orphanIds = (allTickets || [])
            .filter((t: any) => {
              if (mode === 'all') return true;
              const hay = `${t.serial_number || ''} ${t.holder_name || ''} ${t.holder_email || ''} ${t.order_ref || ''}`.toLowerCase();
              return /\b(test|demo|démo|fake|tesla|preview|sim|exemple|example|sandbox)\b/.test(hay) ||
                String(t.holder_email || '').toLowerCase().endsWith('@membres.lumareel.co');
            })
            .map((t: any) => t.id);
          if (orphanIds.length > 0) {
            const { data: delOrphans } = await sb.from('tickets').delete().in('id', orphanIds).select('id');
            deletedTickets += (delOrphans || []).length;
          }
        }
      }

      const localResult = db.deleteOrders({
        orderId: orderId || undefined,
        mode:
          mode === 'all'
            ? 'all'
            : mode === 'failed_pending'
            ? 'failed_pending'
            : mode === 'pending'
            ? 'pending'
            : 'test',
      });
      if (deletedOrders === 0 && deletedTickets === 0) {
        deletedOrders = localResult.deletedOrders;
        deletedTickets = localResult.deletedTickets;
      }

      return res.json({
        success: true,
        deletedOrders,
        deletedTickets,
        message:
          deletedOrders > 0 || deletedTickets > 0
            ? `${deletedOrders} transaction(s) et ${deletedTickets} billet(s) supprimé(s).`
            : mode === 'failed_pending'
            ? 'Aucune transaction échouée ou en attente à supprimer.'
            : mode === 'pending'
            ? 'Aucune commande en attente à supprimer.'
            : 'Aucun billet ou commande de test détecté.',
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Impossible de supprimer les commandes.' });
    }
  });

  app.get('/api/admin/emails', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const emails = db.getEmails();
      res.json({ success: true, emails });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  const sanitizeBrandText = (value: string) =>
    String(value || '')
      .replace(/LUMAR[ÉÈÊË]EL/g, 'LUMAREEL')
      .replace(/Lumar[éèêë]el/g, 'Lumareel')
      .replace(/lumar[éèêë]el/g, 'lumareel');

  // Paramètres publics non sensibles pour synchronisation temps réel Administration -> App Publique
  app.get('/api/settings/public', (_req: Request, res: Response) => {
    try {
      const settings = db.getSettings();
      res.json({
        success: true,
        settings: {
          platformName: sanitizeBrandText(settings.platformName || 'LUMAREEL'),
          tagline: sanitizeBrandText(settings.tagline || 'CO.'),
          logoMonogram: settings.logoMonogram || 'LR',
          logoUrl: settings.logoUrl || '',
          currency: settings.currency || 'FCFA',
          infoline: settings.infoline || '+225 01 53 508 210',
          githubRepoUrl: settings.githubRepoUrl || '',
          socialLinks: settings.socialLinks || {},
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/settings', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const settings = db.getSettings();
      res.json({
        success: true,
        settings: {
          ...settings,
          platformName: sanitizeBrandText(settings.platformName || 'LUMAREEL'),
          tagline: sanitizeBrandText(settings.tagline || 'CO.'),
        },
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.put('/api/admin/settings', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const payload = { ...(req.body || {}) };
      if (typeof payload.platformName === 'string') {
        payload.platformName = sanitizeBrandText(payload.platformName);
      }
      if (typeof payload.tagline === 'string') {
        payload.tagline = sanitizeBrandText(payload.tagline);
      }
      const updated = db.updateSettings(payload);
      await syncSettingsToSupabase(updated);
      res.json({ success: true, settings: updated });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/supabase-config', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const { supabaseUrl, supabaseAnonKey } = req.body;
      if (!supabaseUrl || !supabaseAnonKey) {
        return res.status(400).json({ success: false, error: 'URL et clé anon Supabase requises.' });
      }

      const updated = db.updateSettings({
        supabaseUrl: supabaseUrl.trim(),
        supabaseAnonKey: supabaseAnonKey.trim(),
      });

      process.env.VITE_SUPABASE_URL = supabaseUrl.trim();
      process.env.VITE_SUPABASE_ANON_KEY = supabaseAnonKey.trim();

      try {
        const envPath = path.resolve(process.cwd(), '.env');
        let currentEnv = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : '';
        
        if (currentEnv.includes('VITE_SUPABASE_URL=')) {
          currentEnv = currentEnv.replace(/VITE_SUPABASE_URL=.*/g, `VITE_SUPABASE_URL="${supabaseUrl.trim()}"`);
        } else {
          currentEnv += `\nVITE_SUPABASE_URL="${supabaseUrl.trim()}"\n`;
        }

        if (currentEnv.includes('VITE_SUPABASE_ANON_KEY=')) {
          currentEnv = currentEnv.replace(/VITE_SUPABASE_ANON_KEY=.*/g, `VITE_SUPABASE_ANON_KEY="${supabaseAnonKey.trim()}"`);
        } else {
          currentEnv += `\nVITE_SUPABASE_ANON_KEY="${supabaseAnonKey.trim()}"\n`;
        }

        fs.writeFileSync(envPath, currentEnv, 'utf-8');
      } catch (errEnv) {
        console.warn('Could not write to .env:', errEnv);
      }

      res.json({ success: true, settings: updated, message: 'Configuration Supabase enregistrée avec succès.' });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error.message });
    }
  });

  // 13. Synchronisation et Push Git / GitHub Automatisé
  app.post('/api/admin/git-sync', async (req: Request, res: Response) => {
    if(!await requireMemberAdmin(req,res,['super_admin']))return;
    try {
      const { remoteUrl, token, commitMessage } = req.body;
      const { execSync } = await import('child_process');

      // Configuration environnement Git
      execSync('git config --global --add safe.directory /app/applet', { encoding: 'utf-8' });
      execSync('git config user.name "Dylan B. (LUMAREEL CO.)"', { encoding: 'utf-8' });
      execSync('git config user.email "bienaodylan428@gmail.com"', { encoding: 'utf-8' });

      // Stage des fichiers modifiés
      execSync('git add .', { encoding: 'utf-8' });

      let commitOutput = '';
      try {
        const msg = (commitMessage || 'Mise à jour LUMAREEL CO. : billetterie officielle et assets').replace(/"/g, '\\"');
        commitOutput = execSync(`git commit -m "${msg}"`, { encoding: 'utf-8' });
      } catch (commitErr: any) {
        commitOutput = commitErr.stdout || 'Arbre de travail déjà à jour.';
      }

      let pushOutput = '';
      if (remoteUrl) {
        let authUrl = remoteUrl.trim();
        if (token && authUrl.startsWith('https://')) {
          authUrl = authUrl.replace('https://', `https://${token.trim()}@`);
        }
        try {
          execSync(`git remote set-url origin "${authUrl}"`, { encoding: 'utf-8' });
        } catch {
          execSync(`git remote add origin "${authUrl}"`, { encoding: 'utf-8' });
        }
        pushOutput = execSync('git push -u origin HEAD:main --force', { encoding: 'utf-8' });
      }

      res.json({
        success: true,
        message: remoteUrl
          ? 'Modifications poussées avec succès sur GitHub ! Vercel lance le redéploiement.'
          : 'Fichiers enregistrés et commités localement avec succès.',
        stdout: `${commitOutput}\n${pushOutput}`.trim(),
      });
    } catch (error: any) {
      console.error('[git-sync error]', error);
      res.status(500).json({
        success: false,
        error: error.message || 'Erreur lors de la synchronisation Git.',
        stderr: error.stderr || error.stdout || '',
      });
    }
  });

  // ============================================================================
  // LUMAREEL UNIFIED ECOSYSTEM ROUTES (CMS, MEDIA LIBRARY, SOUVENIRS, LOYALTY,
  // REFERRALS, MEMBER HUB, NOTIFICATIONS & AUDIT LOG)
  // ============================================================================
  const resolveVerifiedMember = async (req: Request): Promise<{ id?: string; email: string; name?: string } | null> => {
    const bearer = String(req.headers.authorization || '');
    const bearerToken = bearer.startsWith('Bearer ') ? bearer.slice(7).trim() : '';
    const cookieToken = !bearerToken ? parseCookies(req)[SESSION_COOKIE_NAME] || '' : '';
    const token = bearerToken || cookieToken;
    const usedCookie = !bearerToken && Boolean(cookieToken);
    if (!token) return null;

    if (usedCookie && req.method !== 'GET' && req.method !== 'HEAD' && !verifyCsrfForCookieMutation(req)) {
      return null;
    }

    // 1. Signed LUMAREEL local session token
    const localPayload = verifyLocalAuthToken(token);
    if (localPayload) {
      const localUser = db.getUserByEmail(localPayload.email) || db.getUserById(localPayload.sub);
      return {
        id: localUser?.id || localPayload.sub,
        email: (localUser?.email || localPayload.email).toLowerCase(),
        name: localUser?.name || localPayload.name || localPayload.username || localPayload.email.split('@')[0],
      };
    }

    // 2. Supabase JWT verification
    const { url, anonKey } = getSupabaseServerConfig();
    if (url && anonKey) {
      try {
        const client = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
          global: { headers: { Authorization: `Bearer ${token}` } },
        });
        const { data, error } = await client.auth.getUser(token);
        if (!error && data?.user?.email) {
          return {
            id: data.user.id,
            email: data.user.email.toLowerCase(),
            name:
              (data.user.user_metadata?.display_name as string) ||
              (data.user.user_metadata?.full_name as string) ||
              (data.user.user_metadata?.name as string) ||
              data.user.email.split('@')[0],
          };
        }
      } catch {
        return null;
      }
    }

    return null;
  };

  // Helpers pour synchroniser le profil membre avec Supabase (public.users + auth.users metadata)
  const getAdminSupabaseForMember = () => {
    const { url, serviceKey } = getSupabaseServerConfig();
    if (!url || !serviceKey) return null;
    return createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  };

  const resolveSupabaseUserId = async (
    adminClient: any,
    member: { id?: string; email: string }
  ): Promise<string | null> => {
    const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (member.id && uuidRe.test(member.id)) return member.id;
    try {
      const { data } = await adminClient
        .from('users')
        .select('id')
        .eq('email', member.email.toLowerCase())
        .maybeSingle();
      if (data?.id && uuidRe.test(String(data.id))) return String(data.id);
    } catch {
      // ignore
    }
    return null;
  };

  const syncProfileFromSupabase = async (member: { id?: string; email: string; name?: string }) => {
    const baseProfile = ecosystemService.ensureMemberProfile({
      email: member.email,
      userId: member.id,
      name: member.name,
    });
    const adminClient = getAdminSupabaseForMember();
    if (!adminClient) return baseProfile;

    try {
      const { data: row } = await adminClient
        .from('users')
        .select('*')
        .eq('email', member.email.toLowerCase())
        .maybeSingle();

      let meta: Record<string, any> = {};
      const supaId = (row?.id as string | undefined) || (await resolveSupabaseUserId(adminClient, member));
      if (supaId) {
        try {
          const { data: authRes } = await adminClient.auth.admin.getUserById(supaId);
          meta = (authRes?.user?.user_metadata as Record<string, any>) || {};
        } catch {
          // ignore
        }
      }

      const hydratedDisplayName =
        String(row?.display_name || meta.display_name || row?.name || meta.name || baseProfile.displayName || baseProfile.name || '').trim() ||
        member.email.split('@')[0];

      return ecosystemService.updateMemberProfile(member.email, {
        userId: supaId || member.id,
        displayName: hydratedDisplayName,
        name: hydratedDisplayName,
        firstName: typeof row?.first_name === 'string' ? row.first_name : typeof meta.first_name === 'string' ? meta.first_name : baseProfile.firstName,
        lastName: typeof row?.last_name === 'string' ? row.last_name : typeof meta.last_name === 'string' ? meta.last_name : baseProfile.lastName,
        bio: typeof row?.bio === 'string' ? row.bio : typeof meta.bio === 'string' ? meta.bio : baseProfile.bio,
        phone: typeof row?.phone === 'string' ? row.phone : typeof meta.phone === 'string' ? meta.phone : baseProfile.phone,
        city: typeof row?.city === 'string' ? row.city : typeof meta.city === 'string' ? meta.city : baseProfile.city,
        birthDate: row?.birth_date !== undefined ? row.birth_date : meta.birth_date !== undefined ? meta.birth_date : baseProfile.birthDate,
        avatarUrl:
          (typeof row?.avatar_url === 'string' && row.avatar_url.trim())
            ? row.avatar_url.trim()
            : (typeof meta.avatar_url === 'string' && meta.avatar_url.trim())
              ? meta.avatar_url.trim()
              : (baseProfile.avatarUrl || null),
        avatarPath:
          (typeof row?.avatar_path === 'string' && row.avatar_path.trim())
            ? row.avatar_path.trim()
            : (typeof meta.avatar_path === 'string' && meta.avatar_path.trim())
              ? meta.avatar_path.trim()
              : (baseProfile.avatarPath || null),
        notificationPreferences:
          (row?.notification_preferences && typeof row.notification_preferences === 'object'
            ? row.notification_preferences
            : meta.notification_preferences && typeof meta.notification_preferences === 'object'
              ? meta.notification_preferences
              : undefined),
        privacyPreferences:
          (row?.privacy_preferences && typeof row.privacy_preferences === 'object'
            ? row.privacy_preferences
            : meta.privacy_preferences && typeof meta.privacy_preferences === 'object'
              ? meta.privacy_preferences
              : undefined),
        deletionRequestedAt:
          row?.deletion_requested_at !== undefined
            ? row.deletion_requested_at
            : meta.deletion_requested_at !== undefined
              ? meta.deletion_requested_at
              : baseProfile.deletionRequestedAt,
      });
    } catch (err) {
      console.warn('[member/profile] Supabase read fallback:', (err as Error)?.message);
      return baseProfile;
    }
  };

  const persistProfileToSupabase = async (
    member: { id?: string; email: string },
    profile: ReturnType<typeof ecosystemService.ensureMemberProfile>
  ) => {
    const adminClient = getAdminSupabaseForMember();
    if (!adminClient) return;
    const email = member.email.toLowerCase();
    const supaId = await resolveSupabaseUserId(adminClient, member);
    const nowIso = new Date().toISOString();

    const fullUpdate: Record<string, any> = {
      name: profile.displayName || profile.name,
      display_name: profile.displayName || profile.name,
      first_name: profile.firstName || null,
      last_name: profile.lastName || null,
      bio: profile.bio || null,
      phone: profile.phone || null,
      birth_date: profile.birthDate || null,
      city: profile.city || null,
      avatar_url: profile.avatarUrl || null,
      avatar_path: profile.avatarPath || null,
      notification_preferences: profile.notificationPreferences,
      privacy_preferences: profile.privacyPreferences,
      deletion_requested_at: profile.deletionRequestedAt || null,
      updated_at: nowIso,
    };

    try {
      const target = supaId
        ? adminClient.from('users').update(fullUpdate).eq('id', supaId)
        : adminClient.from('users').update(fullUpdate).eq('email', email);
      const { error } = await target;
      if (error) {
        // Fallback 1 : conserver au moins name + avatar_url même si d'autres colonnes manquent
        const avatarFallbackUpdate = {
          name: profile.displayName || profile.name,
          avatar_url: profile.avatarUrl || null,
          updated_at: nowIso,
        };
        const retryAvatar = supaId
          ? adminClient.from('users').update(avatarFallbackUpdate).eq('id', supaId)
          : adminClient.from('users').update(avatarFallbackUpdate).eq('email', email);
        const { error: avatarFallbackErr } = await retryAvatar;
        if (avatarFallbackErr) {
          const baseUpdate = { name: profile.displayName || profile.name, updated_at: nowIso };
          const retry = supaId
            ? adminClient.from('users').update(baseUpdate).eq('id', supaId)
            : adminClient.from('users').update(baseUpdate).eq('email', email);
          await retry;
        }
      }
    } catch (err) {
      console.warn('[member/profile] public.users update warning:', (err as Error)?.message);
    }

    if (supaId) {
      try {
        const { data: existingAuth } = await adminClient.auth.admin.getUserById(supaId);
        const existingMeta = (existingAuth?.user?.user_metadata as Record<string, any>) || {};
        await adminClient.auth.admin.updateUserById(supaId, {
          user_metadata: {
            ...existingMeta,
            name: profile.displayName || profile.name,
            display_name: profile.displayName || profile.name,
            first_name: profile.firstName || '',
            last_name: profile.lastName || '',
            bio: profile.bio || '',
            phone: profile.phone || '',
            birth_date: profile.birthDate || null,
            city: profile.city || '',
            avatar_url: profile.avatarUrl || null,
            avatar_path: profile.avatarPath || null,
            notification_preferences: profile.notificationPreferences,
            privacy_preferences: profile.privacyPreferences,
            deletion_requested_at: profile.deletionRequestedAt || null,
          },
        });
      } catch (err) {
        console.warn('[member/profile] auth metadata update warning:', (err as Error)?.message);
      }
    }
  };

  // Lit le solde réel et autoritaire depuis Supabase (Points Ledger) quand il existe
  const resolveAuthoritativeMemberLoyalty = async (
    member: { id?: string; email: string }
  ): Promise<{ balance: number; earned: number; used: number; fromSupabase: boolean } | null> => {
    const adminClient = getAdminSupabaseForMember();
    if (!adminClient) return null;
    const supaId = await resolveSupabaseUserId(adminClient, member);
    if (!supaId) return null;
    try {
      const { data: txRows } = await adminClient
        .from('club_point_transactions')
        .select('points, status')
        .eq('user_id', supaId);
      if (Array.isArray(txRows) && txRows.length > 0) {
        let supaEarned = 0;
        let supaUsed = 0;
        for (const row of txRows) {
          const st = String((row as any).status || 'confirmed').toLowerCase();
          if (st !== 'confirmed' && st !== 'validated') continue;
          const pts = Number((row as any).points || 0);
          if (pts > 0) supaEarned += pts;
          else supaUsed += Math.abs(pts);
        }
        return {
          balance: Math.max(0, supaEarned - supaUsed),
          earned: supaEarned,
          used: supaUsed,
          fromSupabase: true,
        };
      }
      const { data: balRow } = await adminClient
        .from('club_points_balances')
        .select('available_balance, available_points, total_credited, total_debited, lifetime_earned, lifetime_spent')
        .eq('user_id', supaId)
        .maybeSingle();
      if (balRow) {
        const bal = Number((balRow as any).available_balance ?? (balRow as any).available_points ?? 0);
        const earned = Number((balRow as any).total_credited ?? (balRow as any).lifetime_earned ?? 0);
        const used = Number((balRow as any).total_debited ?? (balRow as any).lifetime_spent ?? 0);
        return {
          balance: Math.max(0, bal),
          earned: Math.max(0, earned),
          used: Math.max(0, used),
          fromSupabase: true,
        };
      }
    } catch {
      // non-blocking
    }
    return null;
  };

  // --- PUBLIC CMS ---
  app.get('/api/cms/public', (_req: Request, res: Response) => {
    return res.json({ success: true, ...ecosystemService.getPublicCms() });
  });

  app.put('/api/admin/cms/homepage', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const homepage = ecosystemService.updateHomepageCms(admin.user.email || 'admin@lumareel.com', req.body || {});
      return res.json({ success: true, homepage });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.put('/api/admin/cms/black-card', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const payload: Record<string, any> = { ...(req.body || {}) };
      const currentCms = ecosystemService.getPublicCms().blackCard;
      const actorEmail = String(admin.user.email || 'admin@lumareel.com').toLowerCase();

      // Never allow CMS text/image saves to silently mutate live Black Card pricing
      let priceAuthorizedAndChanged = false;
      if (payload.priceAmount !== undefined) {
        const check = validateRegulatedPrice(payload.priceAmount);
        if (!check.valid) {
          return res.status(400).json({ success: false, error: check.error });
        }
        if (Math.round(currentCms.priceAmount) !== check.normalizedPrice) {
          const authorized = payload.priceChangeAuthorized === true;
          const reason = String(payload.priceChangeReason || '').trim();
          if (!authorized || !isValidPriceChangeReason(reason)) {
            // Preserve current authoritative price when editing CMS texts/images without explicit price unlock
            payload.priceAmount = currentCms.priceAmount;
          } else {
            payload.priceAmount = check.normalizedPrice;
            priceAuthorizedAndChanged = true;
            db.recordActivityLog({
              type: 'price_changed',
              target: 'LUMARÉEL Black Card (CMS)',
              actor: actorEmail,
              summary: `Tarif Black Card modifié (${currentCms.priceAmount.toLocaleString('fr-FR')} → ${check.normalizedPrice.toLocaleString('fr-FR')} FCFA) — ${reason}`,
              metadata: {
                entityType: 'black_card_cms',
                entityId: 'black_card',
                previousPrice: currentCms.priceAmount,
                nextPrice: check.normalizedPrice,
                reason,
              },
            });
          }
        } else {
          payload.priceAmount = check.normalizedPrice;
        }
      }

      delete payload.priceChangeAuthorized;
      delete payload.priceChangeReason;

      const blackCard = ecosystemService.updateBlackCardCms(actorEmail, payload);
      if (priceAuthorizedAndChanged) {
        const activePlans = membershipService.getPlans();
        for (const p of activePlans) {
          membershipService.updatePlan(p.id, {
            price: blackCard.priceAmount,
            currency: blackCard.currency || 'FCFA',
          });
        }
      }
      return res.json({ success: true, blackCard });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  // --- CENTRALIZED MEDIA LIBRARY ---
  app.get('/api/admin/media', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const usedUrls = new Set<string>();
      db.getAllEvents().forEach((ev) => {
        if (ev.officialPoster) usedUrls.add(ev.officialPoster);
        if (ev.artistPortrait) usedUrls.add(ev.artistPortrait);
        if (ev.bannerImage) usedUrls.add(ev.bannerImage);
      });
      const items = ecosystemService.listMedia(usedUrls);
      return res.json({ success: true, items });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/media/upload', upload.single('file'), async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      if (!req.file) {
        return res.status(400).json({ success: false, error: 'Aucun fichier reçu.' });
      }
      const allowedFolders = ['general', 'concerts', 'black_card', 'souvenirs', 'homepage', 'rewards'] as const;
      const rawFolder = String(req.body?.folder || 'general');
      const folder = (allowedFolders as readonly string[]).includes(rawFolder)
        ? (rawFolder as (typeof allowedFolders)[number])
        : 'general';
      const tags = String(req.body?.tags || '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .slice(0, 12);
      const isVideo = (req.file.mimetype || '').startsWith('video/');
      const item = ecosystemService.registerMedia(admin.user.email || 'admin@lumareel.com', {
        title: String(req.body?.title || req.file.originalname || 'Média LUMAREEL').trim().slice(0, 120),
        altText: String(req.body?.altText || req.body?.title || '').trim().slice(0, 200),
        fileUrl: `/uploads/${req.file.filename}`,
        mimeType: req.file.mimetype || 'image/jpeg',
        mediaType: isVideo ? 'video' : 'image',
        sizeBytes: req.file.size || 0,
        folder,
        tags,
      });
      return res.status(201).json({ success: true, item });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/media/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const removed = ecosystemService.deleteMedia(admin.user.email || 'admin@lumareel.com', req.params.id);
      if (!removed) {
        return res.status(404).json({ success: false, error: 'Média introuvable.' });
      }
      // Confined safe disk removal only for files inside public/uploads
      if (removed.fileUrl.startsWith('/uploads/')) {
        const filename = path.basename(removed.fileUrl);
        const resolvedPath = path.resolve(uploadsDir, filename);
        if (resolvedPath.startsWith(uploadsDir + path.sep) && fs.existsSync(resolvedPath)) {
          try {
            fs.unlinkSync(resolvedPath);
          } catch {
            // ignore unlink errors
          }
        }
      }
      return res.json({ success: true, removed });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  // Helper: Sign Supabase club-media storage paths cleanly (passthrough for http/https/local '/')
  const signClubMediaPaths = async (
    adminClient: ReturnType<typeof getAdminSupabaseForMember>,
    rawPaths: Array<string | null | undefined>
  ): Promise<Record<string, string>> => {
    const result: Record<string, string> = {};
    const toSign: string[] = [];
    for (const raw of rawPaths) {
      if (!raw || typeof raw !== 'string') continue;
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (
        trimmed.startsWith('http://') ||
        trimmed.startsWith('https://') ||
        trimmed.startsWith('/') ||
        trimmed.startsWith('data:')
      ) {
        result[trimmed] = trimmed;
      } else {
        toSign.push(trimmed);
      }
    }
    const unique = Array.from(new Set(toSign));
    if (!adminClient || unique.length === 0) return result;
    try {
      const { data, error } = await adminClient.storage
        .from('club-media')
        .createSignedUrls(unique, 3600);
      if (!error && Array.isArray(data)) {
        for (const entry of data) {
          if (entry.path && entry.signedUrl) {
            result[entry.path] = entry.signedUrl;
          }
        }
      }
    } catch {
      // non-blocking fallback
    }
    return result;
  };

  const normalizeSlugKey = (value: string): string =>
    String(value || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item';

  // Helper: Non-blocking publication notification broadcast (NEVER fails content publishing)
  const dispatchOptionalBroadcastNotification = async (params: {
    actorEmail: string;
    sectionKey: 'challenge' | 'surprise' | 'flash_sale' | 'backstage' | 'souvenirs';
    enabled?: boolean;
    customTitle?: string;
    customMessage?: string;
    linkPage?: string;
    linkParams?: Record<string, string>;
    dedupKey: string;
    preferenceKey?:
      | 'newEvents'
      | 'favoriteArtistsAndEvents'
      | 'flashSales'
      | 'promotionsAndOffers'
      | 'lumareelNews'
      | 'clubAndBenefits';
  }): Promise<{ sentCount: number; skipped?: boolean }> => {
    try {
      if (!params.enabled) return { sentCount: 0, skipped: true };
      const settings = ecosystemService.getNotificationBroadcastSettings();
      const setting = settings.find((s) => s.sectionKey === params.sectionKey);
      if (setting && !setting.enabled) {
        return { sentCount: 0, skipped: true };
      }

      const title =
        String(params.customTitle || '').trim() ||
        setting?.defaultTitle ||
        'Nouveauté LUMAREEL';
      const body =
        String(params.customMessage || '').trim() ||
        setting?.defaultMessage ||
        'Un nouveau contenu est disponible sur LUMAREEL.';
      const linkPage = String(params.linkPage || setting?.targetPage || 'home').trim();
      const notifType =
        params.sectionKey === 'souvenirs'
          ? 'souvenir'
          : params.sectionKey === 'backstage'
            ? 'backstage'
            : params.sectionKey === 'surprise'
              ? 'surprise'
              : params.sectionKey === 'flash_sale'
                ? 'flash_sale'
                : 'challenge';

      // Collect additional known member emails from Supabase so every real member receives the in-app notification
      const extraEmails: string[] = [];
      const supaUsersByEmail = new Map<string, string>();
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const { data: usersRows } = await adminClient
            .from('users')
            .select('id, email')
            .limit(1000);
          for (const row of usersRows || []) {
            const em = String((row as any).email || '').trim().toLowerCase();
            if (em && em.includes('@')) {
              extraEmails.push(em);
              if ((row as any).id) supaUsersByEmail.set(em, String((row as any).id));
            }
          }
        } catch {
          // non-blocking
        }
      }

      const result = ecosystemService.broadcastNotification({
        actorEmail: params.actorEmail,
        type: notifType,
        title,
        body,
        linkPage,
        linkParams: params.linkParams,
        dedupKey: params.dedupKey,
        preferenceKey: params.preferenceKey,
        extraEmails,
      });

      // Mirror into Supabase member_notifications (idempotent via dedup_key)
      if (adminClient && result.recipients.length > 0) {
        try {
          const rows = result.recipients.map((email) => ({
            user_id: supaUsersByEmail.get(email) || null,
            user_email: email,
            type: notifType,
            title,
            body,
            link_page: linkPage,
            link_params: params.linkParams || {},
            dedup_key: params.dedupKey,
            is_read: false,
          }));
          await adminClient
            .from('member_notifications')
            .upsert(rows, { onConflict: 'user_email,dedup_key', ignoreDuplicates: true });
        } catch {
          // non-blocking if migration not applied yet
        }
      }

      return { sentCount: result.sentCount };
    } catch (err) {
      console.warn('[Notification Broadcast] Non-blocking dispatch error:', err);
      return { sentCount: 0, skipped: true };
    }
  };

  // --- BACKSTAGE PUBLIC & ADMIN GALLERY API (EXCLUSIVELY VIDEOS + ASSOCIATED PHOTO GALLERIES) ---
  app.get('/api/backstage/videos', async (_req: Request, res: Response) => {
    try {
      const adminClient = getAdminSupabaseForMember();
      const videos: Array<Record<string, any>> = [];
      const rawPathsToSign: Array<string | null | undefined> = [];
      const supaGalleryMap = new Map<string, Array<Record<string, any>>>();

      if (adminClient) {
        try {
          const { data: rows } = await adminClient
            .from('club_backstage_media')
            .select('*')
            .eq('media_type', 'video')
            .eq('status', 'published')
            .order('sort_order', { ascending: true })
            .order('published_at', { ascending: false, nullsFirst: false })
            .order('created_at', { ascending: false });

          const videoRows = Array.isArray(rows) ? rows : [];
          const videoIds = videoRows.map((r: any) => String(r.id));

          if (videoIds.length > 0) {
            try {
              const { data: gRows } = await adminClient
                .from('club_backstage_gallery_photos')
                .select('*')
                .in('video_id', videoIds)
                .order('sort_order', { ascending: true })
                .order('created_at', { ascending: true });
              for (const g of gRows || []) {
                const vid = String((g as any).video_id);
                if (!supaGalleryMap.has(vid)) supaGalleryMap.set(vid, []);
                supaGalleryMap.get(vid)!.push(g as any);
                rawPathsToSign.push((g as any).storage_path, (g as any).photo_url);
              }
            } catch {
              // fallback to local gallery store if table not yet migrated
            }
          }

          for (const row of videoRows) {
            rawPathsToSign.push(row.storage_path, row.thumbnail_path, row.gallery_cover_path);
            videos.push(row);
          }
        } catch {
          // non-blocking
        }
      }

      // Also collect local gallery paths
      const allLocalGalleries = ecosystemService.getAllBackstageGalleries();
      for (const vid of Object.keys(allLocalGalleries)) {
        for (const p of allLocalGalleries[vid] || []) {
          rawPathsToSign.push(p.storagePath, p.photoUrl);
        }
      }

      const signedMap = await signClubMediaPaths(adminClient, rawPathsToSign);
      const resolveSigned = (val?: string | null) => {
        if (!val) return '';
        const clean = String(val).trim();
        return signedMap[clean] || (clean.startsWith('http') || clean.startsWith('/') ? clean : '');
      };

      const formatted = videos.map((row: any) => {
        const vid = String(row.id);
        const supaPhotos = supaGalleryMap.get(vid) || [];
        const localPhotos = allLocalGalleries[vid] || [];
        const mergedPhotos =
          supaPhotos.length > 0
            ? supaPhotos.map((p: any, idx: number) => ({
                id: String(p.id),
                videoId: vid,
                photoUrl: resolveSigned(p.storage_path || p.photo_url),
                storagePath: p.storage_path || null,
                caption: String(p.caption || ''),
                sortOrder: Number(p.sort_order ?? idx),
                isCover: Boolean(p.is_cover),
              }))
            : localPhotos.map((p, idx) => ({
                id: p.id,
                videoId: vid,
                photoUrl: resolveSigned(p.storagePath || p.photoUrl),
                storagePath: p.storagePath || null,
                caption: p.caption || '',
                sortOrder: Number(p.sortOrder ?? idx),
                isCover: Boolean(p.isCover),
              }));

        const validPhotos = mergedPhotos.filter((p) => Boolean(p.photoUrl));
        const thumbnailUrl =
          resolveSigned(row.thumbnail_path) ||
          resolveSigned(row.gallery_cover_path) ||
          validPhotos.find((p) => p.isCover)?.photoUrl ||
          validPhotos[0]?.photoUrl ||
          '';

        return {
          id: vid,
          title: String(row.title || 'Vidéo Backstage'),
          description: String(row.description || ''),
          artistName: String(row.artist_name || ''),
          duration: String(row.duration || ''),
          videoUrl: resolveSigned(row.storage_path) || String(row.external_url || '').trim(),
          externalUrl: String(row.external_url || '').trim(),
          thumbnailUrl,
          visibility: String(row.visibility || 'public'),
          sortOrder: Number(row.sort_order ?? 0),
          publishedAt: row.published_at || row.created_at,
          createdAt: row.created_at,
          gallery: validPhotos,
        };
      });

      return res.json({ success: true, videos: formatted });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/backstage/videos/:id', async (req: Request, res: Response) => {
    try {
      const videoId = String(req.params.id || '').trim();
      if (!videoId) return res.status(404).json({ success: false, error: 'Vidéo introuvable.' });

      const adminClient = getAdminSupabaseForMember();
      let row: any = null;
      let supaPhotos: any[] = [];

      if (adminClient) {
        try {
          const { data } = await adminClient
            .from('club_backstage_media')
            .select('*')
            .eq('id', videoId)
            .eq('media_type', 'video')
            .eq('status', 'published')
            .maybeSingle();
          row = data;
          if (row) {
            const { data: gRows } = await adminClient
              .from('club_backstage_gallery_photos')
              .select('*')
              .eq('video_id', videoId)
              .order('sort_order', { ascending: true })
              .order('created_at', { ascending: true });
            supaPhotos = Array.isArray(gRows) ? gRows : [];
          }
        } catch {
          // ignore
        }
      }

      if (!row) {
        return res.status(404).json({ success: false, error: 'Vidéo Backstage introuvable.' });
      }

      const localPhotos = ecosystemService.getBackstageGallery(videoId);
      const rawPaths = [
        row.storage_path,
        row.thumbnail_path,
        row.gallery_cover_path,
        ...supaPhotos.flatMap((p: any) => [p.storage_path, p.photo_url]),
        ...localPhotos.flatMap((p) => [p.storagePath, p.photoUrl]),
      ];
      const signedMap = await signClubMediaPaths(adminClient, rawPaths);
      const resolveSigned = (val?: string | null) => {
        if (!val) return '';
        const clean = String(val).trim();
        return signedMap[clean] || (clean.startsWith('http') || clean.startsWith('/') ? clean : '');
      };

      const gallery = (
        supaPhotos.length > 0
          ? supaPhotos.map((p: any, idx: number) => ({
              id: String(p.id),
              videoId,
              photoUrl: resolveSigned(p.storage_path || p.photo_url),
              storagePath: p.storage_path || null,
              caption: String(p.caption || ''),
              sortOrder: Number(p.sort_order ?? idx),
              isCover: Boolean(p.is_cover),
            }))
          : localPhotos.map((p, idx) => ({
              id: p.id,
              videoId,
              photoUrl: resolveSigned(p.storagePath || p.photoUrl),
              storagePath: p.storagePath || null,
              caption: p.caption || '',
              sortOrder: Number(p.sortOrder ?? idx),
              isCover: Boolean(p.isCover),
            }))
      ).filter((p) => Boolean(p.photoUrl));

      return res.json({
        success: true,
        video: {
          id: String(row.id),
          title: String(row.title || 'Vidéo Backstage'),
          description: String(row.description || ''),
          artistName: String(row.artist_name || ''),
          duration: String(row.duration || ''),
          videoUrl: resolveSigned(row.storage_path) || String(row.external_url || '').trim(),
          externalUrl: String(row.external_url || '').trim(),
          thumbnailUrl:
            resolveSigned(row.thumbnail_path) ||
            resolveSigned(row.gallery_cover_path) ||
            gallery.find((p) => p.isCover)?.photoUrl ||
            gallery[0]?.photoUrl ||
            '',
          visibility: String(row.visibility || 'public'),
          sortOrder: Number(row.sort_order ?? 0),
          publishedAt: row.published_at || row.created_at,
          createdAt: row.created_at,
          gallery,
        },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/backstage/videos/:id/gallery', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const videoId = String(req.params.id || '').trim();
    const adminClient = getAdminSupabaseForMember();
    let supaPhotos: any[] = [];
    if (adminClient) {
      try {
        const { data } = await adminClient
          .from('club_backstage_gallery_photos')
          .select('*')
          .eq('video_id', videoId)
          .order('sort_order', { ascending: true });
        if (Array.isArray(data)) supaPhotos = data;
      } catch {
        // non-blocking
      }
    }
    const localPhotos = ecosystemService.getBackstageGallery(videoId);
    const merged =
      supaPhotos.length > 0
        ? supaPhotos.map((p: any, idx: number) => ({
            id: String(p.id),
            videoId,
            photoUrl: String(p.photo_url || ''),
            storagePath: p.storage_path || null,
            caption: String(p.caption || ''),
            sortOrder: Number(p.sort_order ?? idx),
            isCover: Boolean(p.is_cover),
          }))
        : localPhotos;
    const signedMap = await signClubMediaPaths(
      adminClient,
      merged.flatMap((p) => [p.storagePath, p.photoUrl])
    );
    const photos = merged.map((p) => ({
      ...p,
      resolvedUrl:
        (p.storagePath && signedMap[p.storagePath]) ||
        signedMap[p.photoUrl] ||
        p.photoUrl,
    }));
    return res.json({ success: true, photos });
  });

  app.post('/api/admin/backstage/videos/:id/gallery', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const videoId = String(req.params.id || '').trim();
      const rawPhotos = Array.isArray(req.body?.photos) ? req.body.photos : [];
      const saved = ecosystemService.saveBackstageGallery(
        admin.user.email || 'admin@lumareel.com',
        videoId,
        rawPhotos
      );

      // Sync non-destructively to Supabase club_backstage_gallery_photos (never deletes storage files!)
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          await adminClient
            .from('club_backstage_gallery_photos')
            .delete()
            .eq('video_id', videoId);
          if (saved.length > 0) {
            await adminClient.from('club_backstage_gallery_photos').insert(
              saved.map((p, idx) => ({
                video_id: videoId,
                storage_path: p.storagePath || null,
                photo_url: p.photoUrl || null,
                caption: p.caption || '',
                sort_order: idx,
                is_cover: Boolean(p.isCover),
              }))
            );
          }
          const coverPhoto = saved.find((p) => p.isCover);
          if (coverPhoto) {
            await adminClient
              .from('club_backstage_media')
              .update({ gallery_cover_path: coverPhoto.storagePath || coverPhoto.photoUrl || null })
              .eq('id', videoId);
          }
        } catch {
          // non-blocking if migration pending
        }
      }

      return res.json({ success: true, photos: saved });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/club/notify-publication', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const sectionKey =
      req.body?.sectionKey === 'souvenirs'
        ? 'souvenirs'
        : req.body?.sectionKey === 'backstage'
          ? 'backstage'
          : null;
    if (!sectionKey) {
      return res.status(400).json({ success: false, error: 'Section de notification invalide.' });
    }
    const entityId = String(req.body?.entityId || Date.now()).trim();
    const result = await dispatchOptionalBroadcastNotification({
      actorEmail: admin.user.email || 'admin@lumareel.com',
      sectionKey,
      enabled: true,
      customTitle: req.body?.title,
      customMessage: req.body?.message,
      linkPage: req.body?.linkPage || (sectionKey === 'backstage' ? 'backstage' : 'memories'),
      linkParams:
        req.body?.linkParams && typeof req.body.linkParams === 'object'
          ? req.body.linkParams
          : sectionKey === 'backstage'
            ? { videoId: entityId }
            : { tab: 'concerts', entityId },
      dedupKey: `${sectionKey}_pub:${entityId}`,
      preferenceKey: 'clubAndBenefits',
    });
    return res.json({ success: true, ...result });
  });

  // --- SOUVENIRS RELATIONAL FEED (ARTISTES / CONCERTS / LIEUX) ---
  app.get('/api/souvenirs/feed', async (req: Request, res: Response) => {
    try {
      const member = await resolveVerifiedMember(req);
      const localFeed = ecosystemService.getPublicSouvenirsFeed(member?.email);
      const adminClient = getAdminSupabaseForMember();

      let supaAlbums: any[] = [];
      let supaMedia: any[] = [];
      let supaArtists: any[] = [];
      let supaVenues: any[] = [];
      let supaAlbumArtists: any[] = [];
      let supaEvents: any[] = [];

      if (adminClient) {
        try {
          const [albumsRes, mediaRes, eventsRes] = await Promise.all([
            adminClient
              .from('club_moment_albums')
              .select('*')
              .eq('status', 'published')
              .order('event_date', { ascending: false, nullsFirst: false })
              .order('created_at', { ascending: false }),
            adminClient
              .from('club_moment_media')
              .select('*')
              .order('sort_order', { ascending: true })
              .order('created_at', { ascending: true }),
            adminClient.from('events').select('id, title, artist, date, venue, city, country, cover_image'),
          ]);
          supaAlbums = Array.isArray(albumsRes.data) ? albumsRes.data : [];
          supaMedia = Array.isArray(mediaRes.data) ? mediaRes.data : [];
          supaEvents = Array.isArray(eventsRes.data) ? eventsRes.data : [];
        } catch {
          // non-blocking
        }

        try {
          const [artistsRes, venuesRes, linksRes] = await Promise.all([
            adminClient
              .from('souvenir_artists')
              .select('*')
              .eq('status', 'published')
              .order('name', { ascending: true }),
            adminClient
              .from('souvenir_venues')
              .select('*')
              .eq('status', 'published')
              .order('name', { ascending: true }),
            adminClient.from('souvenir_album_artists').select('*'),
          ]);
          supaArtists = Array.isArray(artistsRes.data) ? artistsRes.data : [];
          supaVenues = Array.isArray(venuesRes.data) ? venuesRes.data : [];
          supaAlbumArtists = Array.isArray(linksRes.data) ? linksRes.data : [];
        } catch {
          // tables may not be migrated yet — local fallback handles gracefully
        }
      }

      // Sign all Supabase club-media paths in a single batch
      const rawPaths: Array<string | null | undefined> = [
        ...supaAlbums.map((a) => a.cover_path),
        ...supaMedia.flatMap((m) => [m.storage_path, m.thumbnail_path]),
        ...supaArtists.flatMap((a) => [a.cover_storage_path, a.cover_url]),
        ...supaVenues.flatMap((v) => [v.cover_storage_path, v.cover_url]),
        ...ecosystemService.getSouvenirArtists(false).flatMap((a) => [a.coverStoragePath, a.coverUrl]),
        ...ecosystemService.getSouvenirVenues(false).flatMap((v) => [v.coverStoragePath, v.coverUrl]),
      ];
      const signedMap = await signClubMediaPaths(adminClient, rawPaths);
      const resolveSigned = (val?: string | null) => {
        if (!val) return '';
        const clean = String(val).trim();
        return signedMap[clean] || (clean.startsWith('http') || clean.startsWith('/') ? clean : '');
      };

      const eventsById = new Map<string, any>();
      for (const ev of supaEvents) eventsById.set(String(ev.id), ev);

      // 1. Build unified Venues map (deduplicated by normalized slug)
      const venuesMap = new Map<
        string,
        {
          id: string;
          slug: string;
          name: string;
          city: string;
          country: string;
          address: string;
          coverUrl: string;
          description: string;
          concertIds: string[];
          photoIds: string[];
        }
      >();

      const upsertVenue = (input: {
        id?: string;
        name: string;
        city?: string;
        country?: string;
        address?: string;
        coverUrl?: string;
        description?: string;
      }) => {
        const rawName = String(input.name || '').trim();
        if (!rawName) return null;
        // Split "Palais de la Culture · Abidjan" cleanly when derived from legacy photo strings
        const parts = rawName.split('·').map((s) => s.trim());
        const cleanName = parts[0] || rawName;
        const derivedCity = parts[1] || '';
        const slug = normalizeSlugKey(cleanName);
        const existing = venuesMap.get(slug);
        if (existing) {
          if (!existing.coverUrl && input.coverUrl) existing.coverUrl = input.coverUrl;
          if (!existing.city && (input.city || derivedCity)) existing.city = input.city || derivedCity;
          if (!existing.country && input.country) existing.country = input.country;
          if (!existing.description && input.description) existing.description = input.description;
          return existing;
        }
        const created = {
          id: input.id || `ven-${slug}`,
          slug,
          name: cleanName,
          city: String(input.city || derivedCity || '').trim(),
          country: String(input.country || '').trim(),
          address: String(input.address || '').trim(),
          coverUrl: String(input.coverUrl || '').trim(),
          description: String(input.description || '').trim(),
          concertIds: [] as string[],
          photoIds: [] as string[],
        };
        venuesMap.set(slug, created);
        return created;
      };

      for (const v of supaVenues) {
        upsertVenue({
          id: String(v.id),
          name: v.name,
          city: v.city,
          country: v.country,
          address: v.address,
          coverUrl: resolveSigned(v.cover_storage_path || v.cover_url),
          description: v.description,
        });
      }
      for (const v of ecosystemService.getSouvenirVenues(false)) {
        upsertVenue({
          id: v.id,
          name: v.name,
          city: v.city,
          country: v.country,
          address: v.address,
          coverUrl: resolveSigned(v.coverStoragePath || v.coverUrl),
          description: v.description,
        });
      }

      // 2. Build unified Artists map (deduplicated by normalized slug)
      const artistsMap = new Map<
        string,
        {
          id: string;
          slug: string;
          name: string;
          coverUrl: string;
          bio: string;
          concertIds: string[];
          photoIds: string[];
        }
      >();

      const upsertArtist = (input: {
        id?: string;
        name: string;
        coverUrl?: string;
        bio?: string;
      }) => {
        const cleanName = String(input.name || '').trim();
        if (!cleanName) return null;
        const slug = normalizeSlugKey(cleanName);
        const existing = artistsMap.get(slug);
        if (existing) {
          if (!existing.coverUrl && input.coverUrl) existing.coverUrl = input.coverUrl;
          if (!existing.bio && input.bio) existing.bio = input.bio;
          return existing;
        }
        const created = {
          id: input.id || `art-${slug}`,
          slug,
          name: cleanName,
          coverUrl: String(input.coverUrl || '').trim(),
          bio: String(input.bio || '').trim(),
          concertIds: [] as string[],
          photoIds: [] as string[],
        };
        artistsMap.set(slug, created);
        return created;
      };

      for (const a of supaArtists) {
        upsertArtist({
          id: String(a.id),
          name: a.name,
          coverUrl: resolveSigned(a.cover_storage_path || a.cover_url),
          bio: a.bio,
        });
      }
      for (const a of ecosystemService.getSouvenirArtists(false)) {
        upsertArtist({
          id: a.id,
          name: a.name,
          coverUrl: resolveSigned(a.coverStoragePath || a.coverUrl),
          bio: a.bio,
        });
      }

      // 3. Build unified Concerts & Photos list (Supabase published albums + local published souvenirs)
      const unifiedPhotos: Array<{
        id: string;
        photoKey: string;
        photoUrl: string;
        title: string;
        caption: string;
        concertId: string;
        concertTitle: string;
        concertDate: string;
        venueSlug: string;
        venueName: string;
        artistSlugs: string[];
        artistNames: string[];
        downloadable: boolean;
        createdAt: string;
      }> = [];

      const concertsMap = new Map<
        string,
        {
          id: string;
          slug: string;
          title: string;
          description: string;
          date: string;
          coverUrl: string;
          venueSlug: string;
          venueName: string;
          location: string;
          artistSlugs: string[];
          artistNames: string[];
          photoIds: string[];
          publishedAt: string;
        }
      >();

      const supaArtistsById = new Map<string, any>();
      for (const a of supaArtists) supaArtistsById.set(String(a.id), a);
      const supaVenuesById = new Map<string, any>();
      for (const v of supaVenues) supaVenuesById.set(String(v.id), v);

      const mediaByAlbum = new Map<string, any[]>();
      for (const m of supaMedia) {
        const aid = String(m.album_id);
        if (!mediaByAlbum.has(aid)) mediaByAlbum.set(aid, []);
        mediaByAlbum.get(aid)!.push(m);
      }

      for (const album of supaAlbums) {
        const albumId = String(album.id);
        const linkedEvent = album.event_id ? eventsById.get(String(album.event_id)) : null;
        const linkedVenueRow = album.venue_id ? supaVenuesById.get(String(album.venue_id)) : null;
        const rawVenueName =
          linkedVenueRow?.name || album.venue_name || linkedEvent?.venue || '';
        const rawCity = linkedVenueRow?.city || album.location || linkedEvent?.city || '';
        const albumCover =
          resolveSigned(album.cover_path) ||
          resolveSigned(linkedEvent?.cover_image) ||
          '';

        const venueRec = rawVenueName
          ? upsertVenue({
              id: linkedVenueRow?.id ? String(linkedVenueRow.id) : undefined,
              name: rawVenueName,
              city: rawCity,
              coverUrl: albumCover,
            })
          : null;

        // Collect all artists linked via M:N join table, artist_names array, or artist_name string
        const artistNameList: string[] = [];
        const joinLinks = supaAlbumArtists.filter((l: any) => String(l.album_id) === albumId);
        for (const l of joinLinks) {
          const found = supaArtistsById.get(String(l.artist_id));
          if (found?.name) artistNameList.push(String(found.name));
        }
        if (Array.isArray(album.artist_names)) {
          for (const n of album.artist_names) {
            if (typeof n === 'string' && n.trim()) artistNameList.push(n.trim());
          }
        }
        if (album.artist_name && typeof album.artist_name === 'string') {
          for (const part of album.artist_name.split(/,|&|\//)) {
            if (part.trim()) artistNameList.push(part.trim());
          }
        }
        if (artistNameList.length === 0 && linkedEvent?.artist) {
          artistNameList.push(String(linkedEvent.artist));
        }

        const uniqueArtists: Array<{ slug: string; name: string }> = [];
        const seenArtistSlugs = new Set<string>();
        for (const name of artistNameList) {
          const rec = upsertArtist({ name, coverUrl: albumCover });
          if (rec && !seenArtistSlugs.has(rec.slug)) {
            seenArtistSlugs.add(rec.slug);
            uniqueArtists.push({ slug: rec.slug, name: rec.name });
          }
        }

        const albumPhotos = (mediaByAlbum.get(albumId) || [])
          .filter((m) => m.media_type !== 'video')
          .map((m) => ({
            id: String(m.id),
            photoKey: String(m.id),
            photoUrl: resolveSigned(m.storage_path || m.thumbnail_path),
            title: String(m.caption || album.title || 'Souvenir LUMAREEL'),
            caption: String(m.caption || ''),
            concertId: albumId,
            concertTitle: String(album.title || 'Concert LUMAREEL'),
            concertDate: String(album.event_date || linkedEvent?.date || ''),
            venueSlug: venueRec?.slug || '',
            venueName: venueRec?.name || '',
            artistSlugs: uniqueArtists.map((a) => a.slug),
            artistNames: uniqueArtists.map((a) => a.name),
            downloadable: m.downloadable !== false,
            createdAt: String(m.created_at || album.created_at),
          }))
          .filter((p) => Boolean(p.photoUrl));

        const finalCover = albumCover || albumPhotos[0]?.photoUrl || '';
        if (venueRec && !venueRec.coverUrl && finalCover) venueRec.coverUrl = finalCover;
        for (const a of uniqueArtists) {
          const rec = artistsMap.get(a.slug);
          if (rec && !rec.coverUrl && finalCover) rec.coverUrl = finalCover;
        }

        const concert = {
          id: albumId,
          slug: normalizeSlugKey(`${album.title}-${albumId.slice(0, 6)}`),
          title: String(album.title || 'Concert LUMAREEL'),
          description: String(album.description || ''),
          date: String(album.event_date || linkedEvent?.date || ''),
          coverUrl: finalCover,
          venueSlug: venueRec?.slug || '',
          venueName: venueRec?.name || '',
          location: rawCity || venueRec?.city || '',
          artistSlugs: uniqueArtists.map((a) => a.slug),
          artistNames: uniqueArtists.map((a) => a.name),
          photoIds: albumPhotos.map((p) => p.id),
          publishedAt: String(album.published_at || album.created_at),
        };
        concertsMap.set(albumId, concert);

        if (venueRec) {
          if (!venueRec.concertIds.includes(albumId)) venueRec.concertIds.push(albumId);
          for (const p of albumPhotos) {
            if (!venueRec.photoIds.includes(p.id)) venueRec.photoIds.push(p.id);
          }
        }
        for (const a of uniqueArtists) {
          const rec = artistsMap.get(a.slug);
          if (rec) {
            if (!rec.concertIds.includes(albumId)) rec.concertIds.push(albumId);
            for (const p of albumPhotos) {
              if (!rec.photoIds.includes(p.id)) rec.photoIds.push(p.id);
            }
          }
        }
        unifiedPhotos.push(...albumPhotos);
      }

      // Include local published souvenir photos when no Supabase albums exist (or for local albums not in Supabase)
      for (const photo of localFeed.photos) {
        const concertId = String(photo.albumId || photo.eventId || 'alb-local');
        if (concertsMap.has(concertId) && unifiedPhotos.some((p) => p.photoUrl === photo.photoUrl)) {
          continue;
        }
        const venueRec = photo.eventVenue
          ? upsertVenue({ name: photo.eventVenue, coverUrl: photo.photoUrl })
          : null;
        const artistRec = photo.artist
          ? upsertArtist({ name: photo.artist, coverUrl: photo.photoUrl })
          : null;

        let concert = concertsMap.get(concertId);
        if (!concert) {
          concert = {
            id: concertId,
            slug: normalizeSlugKey(photo.eventTitle || concertId),
            title: photo.eventTitle || 'Concert LUMAREEL',
            description: '',
            date: photo.eventDate || '',
            coverUrl: photo.photoUrl,
            venueSlug: venueRec?.slug || '',
            venueName: venueRec?.name || '',
            location: venueRec?.city || '',
            artistSlugs: artistRec ? [artistRec.slug] : [],
            artistNames: artistRec ? [artistRec.name] : [],
            photoIds: [],
            publishedAt: photo.createdAt,
          };
          concertsMap.set(concertId, concert);
        } else {
          if (artistRec && !concert.artistSlugs.includes(artistRec.slug)) {
            concert.artistSlugs.push(artistRec.slug);
            concert.artistNames.push(artistRec.name);
          }
          if (!concert.coverUrl && photo.photoUrl) concert.coverUrl = photo.photoUrl;
        }

        const unifiedPhoto = {
          id: photo.id,
          photoKey: photo.photoKey,
          photoUrl: photo.photoUrl,
          title: photo.title,
          caption: photo.caption,
          concertId,
          concertTitle: concert.title,
          concertDate: concert.date,
          venueSlug: venueRec?.slug || '',
          venueName: venueRec?.name || '',
          artistSlugs: artistRec ? [artistRec.slug] : [],
          artistNames: artistRec ? [artistRec.name] : [],
          downloadable: photo.downloadable,
          createdAt: photo.createdAt,
        };
        unifiedPhotos.push(unifiedPhoto);
        concert.photoIds.push(unifiedPhoto.id);

        if (venueRec) {
          if (!venueRec.concertIds.includes(concertId)) venueRec.concertIds.push(concertId);
          if (!venueRec.photoIds.includes(unifiedPhoto.id)) venueRec.photoIds.push(unifiedPhoto.id);
        }
        if (artistRec) {
          if (!artistRec.concertIds.includes(concertId)) artistRec.concertIds.push(concertId);
          if (!artistRec.photoIds.includes(unifiedPhoto.id)) artistRec.photoIds.push(unifiedPhoto.id);
        }
      }

      const artists = Array.from(artistsMap.values())
        .map((a) => ({
          ...a,
          concertCount: a.concertIds.length,
          photoCount: a.photoIds.length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

      const concerts = Array.from(concertsMap.values())
        .map((c) => ({
          ...c,
          photoCount: c.photoIds.length,
        }))
        .sort((a, b) => (b.date || b.publishedAt).localeCompare(a.date || a.publishedAt));

      const venues = Array.from(venuesMap.values())
        .map((v) => ({
          ...v,
          concertCount: v.concertIds.length,
          photoCount: v.photoIds.length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'));

      return res.json({
        success: true,
        artists,
        concerts,
        venues,
        photos: unifiedPhotos,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/souvenirs/entities', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const adminClient = getAdminSupabaseForMember();
    let artists = ecosystemService.getSouvenirArtists(true);
    let venues = ecosystemService.getSouvenirVenues(true);

    if (adminClient) {
      try {
        const [aRes, vRes] = await Promise.all([
          adminClient.from('souvenir_artists').select('*').order('name', { ascending: true }),
          adminClient.from('souvenir_venues').select('*').order('name', { ascending: true }),
        ]);
        if (Array.isArray(aRes.data) && aRes.data.length > 0) {
          const map = new Map(artists.map((a) => [a.slug, a]));
          for (const row of aRes.data) {
            map.set(String(row.slug), {
              id: String(row.id),
              slug: String(row.slug),
              name: String(row.name),
              coverUrl: String(row.cover_url || ''),
              coverStoragePath: row.cover_storage_path || null,
              bio: String(row.bio || ''),
              status: (row.status as any) || 'published',
              createdAt: String(row.created_at),
              updatedAt: String(row.updated_at || row.created_at),
            });
          }
          artists = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        }
        if (Array.isArray(vRes.data) && vRes.data.length > 0) {
          const map = new Map(venues.map((v) => [v.slug, v]));
          for (const row of vRes.data) {
            map.set(String(row.slug), {
              id: String(row.id),
              slug: String(row.slug),
              name: String(row.name),
              city: String(row.city || ''),
              country: String(row.country || ''),
              address: String(row.address || ''),
              coverUrl: String(row.cover_url || ''),
              coverStoragePath: row.cover_storage_path || null,
              description: String(row.description || ''),
              status: (row.status as any) || 'published',
              createdAt: String(row.created_at),
              updatedAt: String(row.updated_at || row.created_at),
            });
          }
          venues = Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
        }
      } catch {
        // non-blocking
      }
    }

    const signedMap = await signClubMediaPaths(adminClient, [
      ...artists.flatMap((a) => [a.coverStoragePath, a.coverUrl]),
      ...venues.flatMap((v) => [v.coverStoragePath, v.coverUrl]),
    ]);

    return res.json({
      success: true,
      artists: artists.map((a) => ({
        ...a,
        resolvedCoverUrl:
          (a.coverStoragePath && signedMap[a.coverStoragePath]) ||
          signedMap[a.coverUrl] ||
          a.coverUrl,
      })),
      venues: venues.map((v) => ({
        ...v,
        resolvedCoverUrl:
          (v.coverStoragePath && signedMap[v.coverStoragePath]) ||
          signedMap[v.coverUrl] ||
          v.coverUrl,
      })),
    });
  });

  app.post('/api/admin/souvenirs/artists', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const artist = ecosystemService.adminSaveSouvenirArtist(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          await adminClient.from('souvenir_artists').upsert(
            {
              slug: artist.slug,
              name: artist.name,
              cover_url: artist.coverUrl || null,
              cover_storage_path: artist.coverStoragePath || null,
              bio: artist.bio || '',
              status: artist.status,
              updated_at: artist.updatedAt,
            },
            { onConflict: 'slug' }
          );
        } catch {
          // non-blocking
        }
      }
      return res.status(201).json({ success: true, artist });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/souvenirs/artists/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteSouvenirArtist(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    const adminClient = getAdminSupabaseForMember();
    if (adminClient) {
      try {
        await adminClient.from('souvenir_artists').delete().eq('id', req.params.id);
      } catch {
        // non-blocking
      }
    }
    return res.json({ success: true, deleted });
  });

  app.post('/api/admin/souvenirs/venues', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const venue = ecosystemService.adminSaveSouvenirVenue(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          await adminClient.from('souvenir_venues').upsert(
            {
              slug: venue.slug,
              name: venue.name,
              city: venue.city || '',
              country: venue.country || '',
              address: venue.address || '',
              cover_url: venue.coverUrl || null,
              cover_storage_path: venue.coverStoragePath || null,
              description: venue.description || '',
              status: venue.status,
              updated_at: venue.updatedAt,
            },
            { onConflict: 'slug' }
          );
        } catch {
          // non-blocking
        }
      }
      return res.status(201).json({ success: true, venue });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/souvenirs/venues/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteSouvenirVenue(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    const adminClient = getAdminSupabaseForMember();
    if (adminClient) {
      try {
        await adminClient.from('souvenir_venues').delete().eq('id', req.params.id);
      } catch {
        // non-blocking
      }
    }
    return res.json({ success: true, deleted });
  });

  app.post('/api/member/collections', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Connectez-vous pour enregistrer un souvenir.' });
    }
    try {
      const collection = ecosystemService.createMemberCollection({
        email: member.email,
        userId: member.id,
        title: req.body?.title,
        description: req.body?.description,
        initialPhotoKey: req.body?.initialPhotoKey,
      });
      return res.status(201).json({ success: true, collection });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.post('/api/member/collections/:id/toggle', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Connectez-vous pour enregistrer un souvenir.' });
    }
    try {
      const photoKey = String(req.body?.photoKey || '').trim();
      if (!photoKey) return res.status(400).json({ success: false, error: 'Photo requise.' });
      const result = ecosystemService.togglePhotoInMemberCollection({
        email: member.email,
        collectionId: req.params.id,
        photoKey,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/member/collections/:id', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    const deleted = ecosystemService.deleteMemberCollection(member.email, req.params.id);
    return res.json({ success: true, deleted });
  });

  app.post('/api/admin/souvenirs/photos', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const photo = ecosystemService.adminAddSouvenirPhoto(admin.user.email || 'admin@lumareel.com', req.body || {});
      return res.status(201).json({ success: true, photo });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/souvenirs/photos/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteSouvenirPhoto(admin.user.email || 'admin@lumareel.com', req.params.id);
    return res.json({ success: true, deleted });
  });

  app.post('/api/admin/souvenirs/collections', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const collection = ecosystemService.adminSaveEditorialCollection(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      return res.status(201).json({ success: true, collection });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/souvenirs/collections/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteEditorialCollection(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    return res.json({ success: true, deleted });
  });

  // --- MEMBER LOYALTY, GIFT POINTS, REFERRALS, CHALLENGES, SURPRISES & FLASH SALES ---
  app.get(['/api/member/loyalty', '/api/loyalty/me'], async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const dashboard = ecosystemService.getMemberLoyaltyDashboard({
        email: member.email,
        userId: member.id,
        name: member.name,
      });

      let balance = dashboard.balance;
      let earned = dashboard.earned;
      let spent = dashboard.spent;
      let referralCode = dashboard.profile.referralCode;
      let challenges = [...dashboard.challenges];
      let surprises = [...dashboard.surprises];
      let flashSales = [...dashboard.flashSales];
      let referrals = [...dashboard.referrals];

      // Synchronisation autoritaire avec Supabase (AUCUN Math.max inflationniste : le Points Ledger complet fait foi)
      const authoritativeLoyalty = await resolveAuthoritativeMemberLoyalty(member);
      if (authoritativeLoyalty?.fromSupabase) {
        balance = authoritativeLoyalty.balance;
        earned = authoritativeLoyalty.earned;
        spent = authoritativeLoyalty.used;
      }

      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        const supaId = await resolveSupabaseUserId(adminClient, member);
        if (supaId) {

          try {
            const { data: clubProfile } = await adminClient
              .from('club_member_profiles')
              .select('referral_code')
              .eq('user_id', supaId)
              .maybeSingle();
            if (clubProfile?.referral_code) {
              referralCode = String(clubProfile.referral_code);
            }
          } catch {
            // ignore
          }

          try {
            const { data: supaRefs } = await adminClient
              .from('club_referrals')
              .select('id, referred_user_id, referral_code, status, reward_points, created_at, validated_at')
              .eq('referrer_user_id', supaId)
              .order('created_at', { ascending: false });
            if (Array.isArray(supaRefs) && supaRefs.length > 0) {
              const existingIds = new Set(referrals.map((r) => r.id));
              for (const row of supaRefs) {
                if (existingIds.has(row.id)) continue;
                let refereeName = 'Membre LUMAREEL';
                let refereeEmail = '';
                try {
                  const { data: uRow } = await adminClient
                    .from('users')
                    .select('display_name, name, email')
                    .eq('id', row.referred_user_id)
                    .maybeSingle();
                  if (uRow) {
                    refereeName = String(uRow.display_name || uRow.name || uRow.email?.split('@')[0] || 'Membre LUMAREEL');
                    refereeEmail = String(uRow.email || '');
                  }
                } catch {
                  // ignore
                }
                referrals.push({
                  id: String(row.id),
                  referrerKey: member.email.toLowerCase(),
                  referrerEmail: member.email.toLowerCase(),
                  referrerName: dashboard.profile.displayName || dashboard.profile.name,
                  refereeKey: refereeEmail.toLowerCase() || String(row.referred_user_id),
                  refereeEmail,
                  refereeName,
                  referralCode: String(row.referral_code || referralCode),
                  status: (['pending', 'verifying', 'validated', 'rejected'].includes(row.status)
                    ? row.status
                    : 'pending') as any,
                  rewardPoints: Number(row.reward_points || dashboard.referralRulePoints || 500),
                  refereeBonusPoints: 0,
                  createdAt: row.created_at || new Date().toISOString(),
                  validatedAt: row.validated_at || undefined,
                });
              }
            }
          } catch {
            // ignore
          }
        }

        // Hydrate Supabase challenges & offers (surprises / flash) if present
        const nowMs = Date.now();
        try {
          const { data: supaChallenges } = await adminClient
            .from('loyalty_challenges')
            .select('*')
            .in('status', ['active', 'ended'])
            .order('created_at', { ascending: false });
          if (Array.isArray(supaChallenges) && supaChallenges.length > 0) {
            let completionsMap = new Map<string, { status: string; validated_at?: string | null }>();
            if (supaId) {
              const { data: compRows } = await adminClient
                .from('loyalty_challenge_completions')
                .select('challenge_id, status, validated_at')
                .eq('user_id', supaId);
              if (Array.isArray(compRows)) {
                completionsMap = new Map(
                  compRows.map((c: any) => [String(c.challenge_id), { status: c.status, validated_at: c.validated_at }])
                );
              }
            }
            const knownTitles = new Set(challenges.map((c) => c.title.toLowerCase()));
            for (const row of supaChallenges) {
              if (knownTitles.has(String(row.title || '').toLowerCase())) continue;
              const isExpired = Boolean(row.ends_at && new Date(row.ends_at).getTime() < nowMs);
              const comp = completionsMap.get(String(row.id));
              challenges.push({
                id: String(row.id),
                title: String(row.title || ''),
                description: String(row.description || ''),
                conditions: String(row.conditions || ''),
                points: Number(row.points || 0),
                challengeType: (row.challenge_type as any) || 'task',
                quizQuestions: Array.isArray(row.quiz_questions) ? row.quiz_questions : undefined,
                passingScore: typeof row.passing_score === 'number' ? row.passing_score : undefined,
                ruleKey: row.rule_key || null,
                validationMode: row.validation_mode === 'automatic' ? 'automatic' : 'admin',
                status: row.status === 'active' && isExpired ? 'ended' : row.status,
                startsAt: row.starts_at || null,
                endsAt: row.ends_at || null,
                createdAt: row.created_at || new Date().toISOString(),
                updatedAt: row.updated_at || new Date().toISOString(),
                userValidationStatus: (comp?.status as any) || null,
                userScore: null,
                validatedAt: comp?.validated_at || null,
              });
            }
          }
        } catch {
          // ignore if migration not yet applied remotely
        }

        try {
          const { data: supaOffers } = await adminClient
            .from('club_offers')
            .select('*')
            .eq('status', 'published')
            .order('created_at', { ascending: false });
          if (Array.isArray(supaOffers) && supaOffers.length > 0) {
            const knownSurpriseTitles = new Set(surprises.map((s) => s.title.toLowerCase()));
            const knownFlashTitles = new Set(flashSales.map((f) => f.title.toLowerCase()));
            for (const row of supaOffers) {
              if (row.ends_at && new Date(row.ends_at).getTime() < nowMs) continue;
              if (row.offer_type === 'surprise') {
                if (knownSurpriseTitles.has(String(row.title || '').toLowerCase())) continue;
                surprises.push({
                  id: String(row.id),
                  title: String(row.title || ''),
                  description: String(row.description || ''),
                  natureLabel: String(row.benefit_label || ''),
                  coverUrl: String(row.cover_url || row.cover_path || ''),
                  teaserCoverUrl: '',
                  rewardTitle: String(row.title || ''),
                  rewardSubtitle: String(row.description || ''),
                  revealStyle: 'spotlight_veil',
                  claimedCount: 0,
                  availabilityLabel: String(row.availability_label || ''),
                  conditions: String(row.conditions || ''),
                  requiresSecretCode: false,
                  unlocked: true,
                  unlockedAt: null,
                  startsAt: row.starts_at || null,
                  endsAt: row.ends_at || null,
                  status: 'published',
                  createdAt: row.created_at || new Date().toISOString(),
                  updatedAt: row.updated_at || new Date().toISOString(),
                });
              } else if (row.offer_type === 'flash') {
                if (knownFlashTitles.has(String(row.title || '').toLowerCase())) continue;
                const upcoming = Boolean(row.starts_at && new Date(row.starts_at).getTime() > nowMs);
                flashSales.push({
                  id: String(row.id),
                  title: String(row.title || ''),
                  description: String(row.description || ''),
                  coverUrl: String(row.cover_url || row.cover_path || ''),
                  priceLabel: String(row.benefit_label || ''),
                  priceAmount: row.price_amount !== null && row.price_amount !== undefined ? Number(row.price_amount) : null,
                  originalPrice: null,
                  promotionalPrice: row.price_amount !== null && row.price_amount !== undefined ? Number(row.price_amount) : null,
                  currency: String(row.currency || 'FCFA'),
                  availabilityLabel: String(row.availability_label || ''),
                  conditions: String(row.conditions || ''),
                  actionLabel: String(row.action_label || ''),
                  actionUrl: String(row.action_url || ''),
                  eventId: row.event_id || null,
                  stockLimit: null,
                  claimedCount: 0,
                  remainingStock: null,
                  maxPerUser: 1,
                  userClaimed: false,
                  userClaimedCount: 0,
                  userClaimCode: null,
                  isFeatured: false,
                  startsAt: row.starts_at || null,
                  endsAt: row.ends_at || null,
                  status: 'published',
                  createdAt: row.created_at || new Date().toISOString(),
                  updatedAt: row.updated_at || new Date().toISOString(),
                  isUpcoming: upcoming,
                });
              }
            }
          }
        } catch {
          // ignore
        }
      }

      const localBreakdown = ecosystemService.computeBalanceBreakdown(member.email);
      const cancelled = authoritativeLoyalty?.fromSupabase
        ? Math.max(0, earned - spent - balance)
        : localBreakdown.cancelled;
      const memberSurprises = surpriseEngineService.getMemberSurprises(member.email);

      return res.json({
        success: true,
        profile: { ...dashboard.profile, referralCode },
        balance,
        earned,
        spent,
        cancelled,
        transactions: dashboard.transactions,
        rewards: dashboard.rewards,
        redemptions: dashboard.redemptions,
        flashClaims: dashboard.flashClaims,
        referralRulePoints: dashboard.referralRulePoints,
        referralStats: dashboard.referralStats,
        referrals,
        referredBy: dashboard.referredBy,
        challenges,
        surprises,
        memberSurprises,
        flashSales,
        rules: dashboard.rules,
        policy: dashboard.policy,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message || 'Erreur serveur' });
    }
  });

  app.post('/api/member/loyalty/quiz', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const challengeId = String(req.body?.challengeId || '').trim();
      const answers =
        req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {};
      if (!challengeId) {
        return res.status(400).json({ success: false, error: 'Quiz invalide.' });
      }
      const result = ecosystemService.submitMemberQuiz({
        email: member.email,
        userId: member.id,
        name: member.name,
        challengeId,
        answers,
      });

      // Synchroniser les points gagnés dans Supabase si configuré
      const adminClient = getAdminSupabaseForMember();
      if (adminClient && result.points_awarded > 0 && !result.already_attempted) {
        const supaId = await resolveSupabaseUserId(adminClient, member);
        if (supaId) {
          try {
            await adminClient.from('club_point_transactions').insert({
              user_id: supaId,
              points: result.points_awarded,
              reason: `Quiz réussi (${challengeId})`,
              source: 'challenge',
              reference_id: `quiz:${challengeId}:${supaId}`,
              transaction_type: 'earn',
              status: 'confirmed',
            });
          } catch {
            // non-blocking
          }
        }
      }

      return res.json(result);
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message || 'Impossible de valider ce quiz.' });
    }
  });

  app.post('/api/member/loyalty/surprises/unlock', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const code = String(req.body?.code || '').trim();
      const surpriseId = req.body?.surpriseId ? String(req.body.surpriseId).trim() : undefined;
      const result = ecosystemService.unlockMemberSurprise({
        email: member.email,
        userId: member.id,
        name: member.name,
        code,
        surpriseId,
      });
      return res.json(result);
    } catch (error: any) {
      return res.status(400).json({
        success: false,
        error: error.message || 'Code secret incorrect.',
      });
    }
  });

  app.post('/api/member/loyalty/flash-sales/:id/claim', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const result = ecosystemService.claimMemberFlashSale({
        email: member.email,
        userId: member.id,
        name: member.name,
        flashSaleId: req.params.id,
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      return res.json(result);
    } catch (error: any) {
      return res.status(400).json({
        success: false,
        error: error.message || 'Impossible de réserver ce Flash Reward.',
      });
    }
  });

  // Échange atomique d'une récompense du catalogue LUMARÉEL REWARDS (débit sécurisé dans le Points Ledger)
  app.post('/api/member/loyalty/redeem', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const rewardId = String(req.body?.rewardId || '').trim();
      const idempotencyKey =
        typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey.trim() : undefined;
      if (!rewardId) {
        return res.status(400).json({ success: false, error: 'Récompense non spécifiée.' });
      }
      const result = ecosystemService.redeemReward({
        email: member.email,
        userId: member.id,
        rewardId,
        idempotencyKey,
      });
      return res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({
        success: false,
        error: error.message || 'Impossible de débloquer cette récompense.',
      });
    }
  });

  // Portefeuille avantages, droits (entitlements) et coupons strictement limité au membre connecté
  app.get('/api/member/rewards-wallet', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const requestedEmail = typeof req.query.email === 'string' ? req.query.email : undefined;
      const wallet = rewardsAutomationService.getMemberRewardsWallet(member.email, requestedEmail);
      return res.json({ success: true, ...wallet });
    } catch (error: any) {
      const isForbidden = String(error?.message || '').toLowerCase().includes('accès refusé');
      return res.status(isForbidden ? 403 : 400).json({
        success: false,
        error: error?.message || 'Impossible de charger votre portefeuille avantages.',
      });
    }
  });

  // Validation temps réel d'un coupon fidélité dans le tunnel billetterie (calcul serveur uniquement)
  app.post('/api/member/coupons/validate', async (req: Request, res: Response) => {
    try {
      const member = await resolveVerifiedMember(req);
      const email = member?.email || String(req.body?.email || '').trim().toLowerCase();
      if (!email) {
        return res.status(401).json({ success: false, error: 'Connectez-vous pour appliquer un coupon fidélité.' });
      }
      const code = String(req.body?.code || '').trim().toUpperCase();
      const eventId = String(req.body?.eventId || '').trim();
      const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
      const hasFlashSale = Boolean(req.body?.hasFlashSale);
      const officialEvent = db.getEvent(eventId);
      if (!officialEvent) {
        return res.status(404).json({ success: false, error: 'Événement introuvable côté serveur.' });
      }
      let subtotalFcfa = 0;
      const categoryIds: string[] = [];
      for (const item of rawItems) {
        const cat = officialEvent.categories.find((c) => c.id === String(item.categoryId));
        const qty = Math.max(0, Math.round(Number(item.quantity || 0)));
        if (cat && qty > 0) {
          categoryIds.push(cat.id);
          subtotalFcfa += cat.price * qty;
        }
      }
      const check = rewardsAutomationService.validateCouponForCheckout({
        code,
        memberEmail: email,
        eventId,
        categoryIds,
        subtotalFcfa,
        hasFlashSale,
      });
      if (!check.valid || !check.coupon) {
        return res.status(400).json({
          success: false,
          valid: false,
          error: check.error || 'Coupon non applicable.',
        });
      }
      return res.json({
        success: true,
        valid: true,
        coupon: {
          id: check.coupon.id,
          code: check.coupon.code,
          title: check.coupon.title,
          discountType: check.coupon.discountType,
          discountValue: check.coupon.discountValue,
          maxDiscountFcfa: check.coupon.maxDiscountFcfa,
          allowStacking: check.coupon.allowStacking,
          expiresAt: check.coupon.expiresAt,
        },
        subtotalFcfa,
        discountAmount: check.discountAmount,
        finalTotal: check.finalTotal,
      });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur de validation coupon.' });
    }
  });

  app.post('/api/member/referrals/apply', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise pour enregistrer un parrainage.' });
    }
    try {
      const code = String(req.body?.code || '').trim();
      const result = ecosystemService.applyReferralCode({
        refereeEmail: member.email,
        refereeName: member.name,
        refereeUserId: member.id,
        referralCode: code,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.get('/api/member/profile', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const profile = await syncProfileFromSupabase(member);
      const localLoyalty = ecosystemService.computeBalance(member.email);
      const authoritativeLoyalty = await resolveAuthoritativeMemberLoyalty(member);
      const loyalty = authoritativeLoyalty?.fromSupabase
        ? {
            balance: authoritativeLoyalty.balance,
            earned: authoritativeLoyalty.earned,
            used: authoritativeLoyalty.used,
          }
        : localLoyalty;
      const card = await resolveActiveBlackCardForMember(member);
      const notifications = ecosystemService.getNotifications(member.email);
      const souvenirs = ecosystemService.getPublicSouvenirsFeed(member.email);
      return res.json({
        success: true,
        profile,
        loyalty,
        card,
        notifications,
        personalCollections: souvenirs.personalCollections,
        photosIndex: souvenirs.photos,
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.patch('/api/member/profile', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const rawDisplayName =
        typeof req.body?.displayName === 'string'
          ? req.body.displayName.trim()
          : typeof req.body?.name === 'string'
            ? req.body.name.trim()
            : undefined;

      if (rawDisplayName !== undefined) {
        if (rawDisplayName.length < 2 || rawDisplayName.length > 60) {
          return res.status(400).json({
            success: false,
            error: 'Le nom affiché doit contenir entre 2 et 60 caractères.',
          });
        }
        if (/[<>]/.test(rawDisplayName)) {
          return res.status(400).json({
            success: false,
            error: 'Le nom affiché contient des caractères non autorisés.',
          });
        }
      }

      const rawBirthDate = req.body?.birthDate;
      if (rawBirthDate !== undefined && rawBirthDate !== null && String(rawBirthDate).trim() !== '') {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(rawBirthDate).trim())) {
          return res.status(400).json({
            success: false,
            error: 'Format de date de naissance invalide (AAAA-MM-JJ).',
          });
        }
      }

      const rawBio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : undefined;
      if (rawBio !== undefined && rawBio.length > 200) {
        return res.status(400).json({
          success: false,
          error: 'La biographie ne doit pas dépasser 200 caractères.',
        });
      }

      const profile = ecosystemService.updateMemberProfile(member.email, {
        userId: member.id,
        displayName: rawDisplayName,
        name: rawDisplayName,
        firstName: typeof req.body?.firstName === 'string' ? req.body.firstName : undefined,
        lastName: typeof req.body?.lastName === 'string' ? req.body.lastName : undefined,
        bio: rawBio,
        phone: typeof req.body?.phone === 'string' ? req.body.phone : undefined,
        birthDate: rawBirthDate !== undefined ? (rawBirthDate ? String(rawBirthDate).trim() : null) : undefined,
        city: typeof req.body?.city === 'string' ? req.body.city : undefined,
      });

      await persistProfileToSupabase(member, profile);
      db.updateUserDisplayProfile(member.email, {
        name: profile.displayName || profile.name,
        displayName: profile.displayName || profile.name,
        avatarUrl: profile.avatarUrl ?? null,
      });

      // Profil complété à 100 % -> attribution idempotente unique (25 Gift Points)
      let profileCompletionReward = null;
      try {
        profileCompletionReward = ecosystemService.onProfileCompleted({
          email: member.email,
          userId: member.id,
        });
        if (profileCompletionReward?.created) {
          const adminClient = getAdminSupabaseForMember();
          if (adminClient) {
            const supaId = await resolveSupabaseUserId(adminClient, member);
            if (supaId) {
              try {
                await adminClient.from('club_point_transactions').insert({
                  user_id: supaId,
                  points: profileCompletionReward.transaction.points,
                  reason: 'Profil membre complété à 100 %',
                  source: 'profile_completed',
                  transaction_type: 'credit',
                  action_type: 'profile_completed',
                  reference_id: member.email.toLowerCase(),
                  idempotency_key: `profile_completed:${member.email.toLowerCase()}`,
                  description: 'Profil membre complété à 100 %',
                  status: 'confirmed',
                });
              } catch {
                // idempotent / non-blocking
              }
            }
          }
        }
      } catch {
        // non-blocking
      }

      return res.json({
        success: true,
        profile,
        ...(profileCompletionReward?.created
          ? { pointsAwarded: profileCompletionReward.transaction.points, balance: profileCompletionReward.balance }
          : {}),
      });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message || 'Impossible de mettre à jour votre profil.' });
    }
  });

  // Upload sécurisé de la photo de profil vers Supabase Storage (avatars/{user_id}/...)
  app.post('/api/member/avatar', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const dataUrl = String(req.body?.imageDataUrl || '').trim();
      const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
      if (!match) {
        return res.status(400).json({
          success: false,
          error: 'Format d’image non pris en charge. Utilisez JPG, PNG ou WebP.',
        });
      }
      const mimeType = match[1];
      const buffer = Buffer.from(match[2], 'base64');
      const MAX_AVATAR_BYTES = 3 * 1024 * 1024;
      if (buffer.length === 0 || buffer.length > MAX_AVATAR_BYTES) {
        return res.status(400).json({
          success: false,
          error: 'La photo dépasse la taille maximale autorisée (3 Mo).',
        });
      }

      // Validation stricte des signatures magiques d'image
      const isJpeg = buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
      const isPng =
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47;
      const isWebp =
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP';

      if (
        (mimeType === 'image/jpeg' && !isJpeg) ||
        (mimeType === 'image/png' && !isPng) ||
        (mimeType === 'image/webp' && !isWebp)
      ) {
        return res.status(400).json({
          success: false,
          error: 'Le contenu du fichier ne correspond pas à une image valide.',
        });
      }

      const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
      const existingProfile = await syncProfileFromSupabase(member);
      const adminClient = getAdminSupabaseForMember();
      const supaId = adminClient
        ? (await resolveSupabaseUserId(adminClient, member)) || member.id
        : member.id;

      let publicAvatarUrl: string | null = null;
      let objectPath: string | null = null;

      if (adminClient && supaId) {
        const safeFolderId = String(supaId).replace(/[^a-zA-Z0-9_-]/g, '');
        const candidatePath = `${safeFolderId}/profile-${Date.now()}.${ext}`;

        // S'assure que le bucket avatars existe
        try {
          const { data: buckets } = await adminClient.storage.listBuckets();
          if (!Array.isArray(buckets) || !buckets.some((b) => b.id === 'avatars')) {
            await adminClient.storage.createBucket('avatars', {
              public: true,
              fileSizeLimit: 5 * 1024 * 1024,
              allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
            });
          }
        } catch {
          // Bucket déjà existant ou géré par migration
        }

        const { error: uploadError } = await adminClient.storage.from('avatars').upload(candidatePath, buffer, {
          contentType: mimeType,
          cacheControl: '3600',
          upsert: true,
        });

        if (!uploadError) {
          objectPath = candidatePath;
          // Supprime l'ancienne photo de profil de l'utilisateur si présente
          if (existingProfile.avatarPath && existingProfile.avatarPath.startsWith(`${safeFolderId}/`)) {
            try {
              await adminClient.storage.from('avatars').remove([existingProfile.avatarPath]);
            } catch {
              // Nettoyage best-effort
            }
          }
          const { data: publicUrlData } = adminClient.storage.from('avatars').getPublicUrl(candidatePath);
          publicAvatarUrl = publicUrlData?.publicUrl || null;
        } else {
          console.warn('[member/avatar] Supabase storage upload fallback:', uploadError.message);
        }
      }

      // Fallback fiable si le bucket Storage est indisponible : stocke l'image compressée 512x512 en data URL sécurisée
      if (!publicAvatarUrl) {
        if (buffer.length > 350 * 1024) {
          return res.status(502).json({
            success: false,
            error: 'Impossible d’enregistrer la photo sur le stockage cloud. Essayez une image plus légère.',
          });
        }
        publicAvatarUrl = dataUrl;
        objectPath = null;
      }

      const updatedProfile = ecosystemService.updateMemberProfile(member.email, {
        userId: supaId || member.id,
        avatarUrl: publicAvatarUrl,
        avatarPath: objectPath,
      });

      await persistProfileToSupabase({ id: supaId || member.id, email: member.email }, updatedProfile);
      db.updateUserDisplayProfile(member.email, { avatarUrl: publicAvatarUrl });

      return res.json({
        success: true,
        avatarUrl: publicAvatarUrl,
        avatarPath: objectPath,
        profile: updatedProfile,
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Erreur lors de la mise à jour de la photo de profil.',
      });
    }
  });

  app.delete('/api/member/avatar', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const existingProfile = await syncProfileFromSupabase(member);
      const adminClient = getAdminSupabaseForMember();
      const supaId = adminClient ? (await resolveSupabaseUserId(adminClient, member)) || member.id : member.id;
      const safeFolderId = String(supaId || '').replace(/[^a-zA-Z0-9_-]/g, '');

      if (adminClient && existingProfile.avatarPath && safeFolderId && existingProfile.avatarPath.startsWith(`${safeFolderId}/`)) {
        try {
          await adminClient.storage.from('avatars').remove([existingProfile.avatarPath]);
        } catch {
          // Nettoyage best-effort
        }
      }

      const updatedProfile = ecosystemService.updateMemberProfile(member.email, {
        userId: supaId,
        avatarUrl: null,
        avatarPath: null,
      });

      await persistProfileToSupabase({ id: supaId, email: member.email }, updatedProfile);
      db.updateUserDisplayProfile(member.email, { avatarUrl: null });

      return res.json({ success: true, profile: updatedProfile });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Impossible de supprimer votre photo de profil.',
      });
    }
  });

  app.patch('/api/member/preferences', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const notifBody = req.body?.notificationPreferences;
      const privBody = req.body?.privacyPreferences;

      const sanitizedNotifications =
        notifBody && typeof notifBody === 'object'
          ? {
              ordersAndTickets: true as const,
              ...(typeof notifBody.newEvents === 'boolean' ? { newEvents: notifBody.newEvents } : {}),
              ...(typeof notifBody.favoriteArtistsAndEvents === 'boolean'
                ? { favoriteArtistsAndEvents: notifBody.favoriteArtistsAndEvents }
                : {}),
              ...(typeof notifBody.flashSales === 'boolean' ? { flashSales: notifBody.flashSales } : {}),
              ...(typeof notifBody.promotionsAndOffers === 'boolean'
                ? { promotionsAndOffers: notifBody.promotionsAndOffers }
                : {}),
              ...(typeof notifBody.lumareelNews === 'boolean' ? { lumareelNews: notifBody.lumareelNews } : {}),
              ...(typeof notifBody.clubAndBenefits === 'boolean' ? { clubAndBenefits: notifBody.clubAndBenefits } : {}),
            }
          : undefined;

      const sanitizedPrivacy =
        privBody && typeof privBody === 'object'
          ? {
              ...(typeof privBody.showDisplayNameInClub === 'boolean'
                ? { showDisplayNameInClub: privBody.showDisplayNameInClub }
                : {}),
              ...(typeof privBody.personalizedRecommendations === 'boolean'
                ? { personalizedRecommendations: privBody.personalizedRecommendations }
                : {}),
              ...(typeof privBody.allowOrganizerEventUpdates === 'boolean'
                ? { allowOrganizerEventUpdates: privBody.allowOrganizerEventUpdates }
                : {}),
            }
          : undefined;

      const profile = ecosystemService.updateMemberProfile(member.email, {
        userId: member.id,
        notificationPreferences: sanitizedNotifications,
        privacyPreferences: sanitizedPrivacy,
      });

      await persistProfileToSupabase(member, profile);

      return res.json({
        success: true,
        profile,
        notificationPreferences: profile.notificationPreferences,
        privacyPreferences: profile.privacyPreferences,
      });
    } catch (error: any) {
      return res.status(400).json({
        success: false,
        error: error?.message || 'Impossible d’enregistrer vos préférences.',
      });
    }
  });

  app.post('/api/member/security/password', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const currentPassword = String(req.body?.currentPassword || '');
      const newPassword = String(req.body?.newPassword || '');
      if (!currentPassword || !newPassword) {
        return res.status(400).json({
          success: false,
          error: 'Veuillez renseigner votre mot de passe actuel et votre nouveau mot de passe.',
        });
      }
      if (
        newPassword.length < 8 ||
        !/[a-z]/.test(newPassword) ||
        !/[A-Z]/.test(newPassword) ||
        !/[0-9]/.test(newPassword) ||
        !/[^A-Za-z0-9\s]/.test(newPassword)
      ) {
        return res.status(400).json({
          success: false,
          error:
            'Le nouveau mot de passe doit contenir au moins 8 caractères, avec une majuscule, une minuscule, un chiffre et un caractère spécial.',
        });
      }

      const { url, anonKey, serviceKey } = getSupabaseServerConfig();
      if (url && anonKey && serviceKey) {
        const verifyClient = createClient(url, anonKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const { error: signInErr } = await verifyClient.auth.signInWithPassword({
          email: member.email,
          password: currentPassword,
        });
        if (signInErr) {
          return res.status(400).json({
            success: false,
            error: 'Le mot de passe actuel est incorrect.',
          });
        }
        const adminClient = createClient(url, serviceKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const supaId = await resolveSupabaseUserId(adminClient, member);
        if (!supaId) {
          return res.status(404).json({
            success: false,
            error: 'Compte d’authentification introuvable.',
          });
        }
        const { error: updateErr } = await adminClient.auth.admin.updateUserById(supaId, {
          password: newPassword,
        });
        if (updateErr) {
          return res.status(400).json({
            success: false,
            error: updateErr.message || 'Impossible de modifier votre mot de passe.',
          });
        }
      } else {
        const verified = db.authenticateUser(member.email, currentPassword);
        if (!verified) {
          return res.status(400).json({
            success: false,
            error: 'Le mot de passe actuel est incorrect.',
          });
        }
      }

      return res.json({
        success: true,
        message: 'Votre mot de passe a été modifié avec succès.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Impossible de mettre à jour votre mot de passe.',
      });
    }
  });

  app.get('/api/member/support-requests', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const localRequests = ecosystemService.listSupportRequests(member.email);
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const { data, error } = await adminClient
            .from('member_support_requests')
            .select('*')
            .eq('user_email', member.email.toLowerCase())
            .order('created_at', { ascending: false })
            .limit(50);
          if (!error && Array.isArray(data) && data.length > 0) {
            const mapped = data.map((row: any) => ({
              id: String(row.id),
              userId: row.user_id ? String(row.user_id) : undefined,
              userEmail: String(row.user_email),
              userName: String(row.user_name || member.name || 'Membre LUMAREEL'),
              category: row.category,
              subject: String(row.subject),
              orderReference: row.order_reference ? String(row.order_reference) : undefined,
              message: String(row.message),
              status: row.status || 'received',
              createdAt: String(row.created_at),
              updatedAt: String(row.updated_at || row.created_at),
            }));
            return res.json({ success: true, requests: mapped });
          }
        } catch {
          // Table non migrée : bascule sur le stockage local persisté
        }
      }
      return res.json({ success: true, requests: localRequests });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/member/support-requests', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const allowedCategories = new Set([
        'ticket_issue',
        'payment_issue',
        'order',
        'account',
        'lumareel_card',
        'gift_points',
        'other',
      ]);
      const category = String(req.body?.category || '').trim();
      const subject = String(req.body?.subject || '').trim();
      const message = String(req.body?.message || '').trim();
      const orderReference = req.body?.orderReference ? String(req.body.orderReference).trim().slice(0, 60) : undefined;

      if (!allowedCategories.has(category)) {
        return res.status(400).json({ success: false, error: 'Catégorie de demande invalide.' });
      }
      if (subject.length < 3 || subject.length > 140) {
        return res.status(400).json({ success: false, error: 'L’objet doit contenir entre 3 et 140 caractères.' });
      }
      if (message.length < 10 || message.length > 3000) {
        return res.status(400).json({ success: false, error: 'Votre message doit contenir au moins 10 caractères.' });
      }

      const profile = ecosystemService.ensureMemberProfile({ email: member.email, userId: member.id });
      const userName = profile.displayName || profile.name || member.name || member.email.split('@')[0];

      let createdId: string | undefined;
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const supaId = await resolveSupabaseUserId(adminClient, member);
          const { data: inserted, error: insertErr } = await adminClient
            .from('member_support_requests')
            .insert({
              user_id: supaId,
              user_email: member.email.toLowerCase(),
              user_name: userName,
              category,
              subject,
              order_reference: orderReference || null,
              message,
              status: 'received',
            })
            .select('id')
            .single();
          if (!insertErr && inserted?.id) {
            createdId = String(inserted.id);
          }
        } catch {
          // Table non migrée : enregistrement garanti ci-dessous + envoi e-mail
        }
      }

      const record = ecosystemService.createSupportRequest({
        id: createdId,
        userId: member.id,
        userEmail: member.email,
        userName,
        category: category as any,
        subject,
        orderReference,
        message,
      });

      // Envoi réel de la demande à l'équipe support via Resend si configuré
      if (isResendConfigured()) {
        const escapeHtml = (value: string) =>
          value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        const supportInbox = process.env.SUPPORT_EMAIL || 'support@lumareel.co';
        void sendResendEmail({
          to: supportInbox,
          subject: `[Support LUMAREEL · ${category}] ${subject}`,
          html: `
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; color: #111; max-width: 600px; margin: 0 auto; padding: 24px;">
              <p style="font-size: 11px; letter-spacing: 0.16em; text-transform: uppercase; color: #666;">LUMAREEL CO. · SUPPORT MEMBRE</p>
              <h2 style="margin: 8px 0 16px;">${escapeHtml(subject)}</h2>
              <p style="font-size: 13px; color: #444;">
                <strong>Membre :</strong> ${escapeHtml(userName)} (${escapeHtml(member.email)})<br/>
                <strong>Catégorie :</strong> ${escapeHtml(category)}<br/>
                ${orderReference ? `<strong>Référence commande :</strong> ${escapeHtml(orderReference)}<br/>` : ''}
                <strong>Référence demande :</strong> ${escapeHtml(record.id)}
              </p>
              <div style="margin-top: 16px; padding: 16px; background: #f6f6f6; border-radius: 6px; font-size: 14px; line-height: 1.6; white-space: pre-wrap;">${escapeHtml(message)}</div>
            </div>
          `,
          text: `Support LUMAREEL CO.\nMembre: ${userName} (${member.email})\nCatégorie: ${category}\n${orderReference ? `Commande: ${orderReference}\n` : ''}Demande: ${record.id}\n\n${message}`,
          type: 'support_request',
          orderRef: orderReference || record.id,
        }).catch((err) => {
          console.warn('[support-request] Resend dispatch warning:', err?.message);
        });
      }

      return res.json({
        success: true,
        request: record,
        message: 'Votre demande a bien été transmise à l’équipe support LUMAREEL CO.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Impossible de transmettre votre demande pour le moment.',
      });
    }
  });

  app.post('/api/member/deletion-request', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const confirmation = String(req.body?.confirmation || '').trim().toUpperCase();
      const reason = String(req.body?.reason || '').trim().slice(0, 500);
      if (confirmation !== 'SUPPRIMER' && confirmation !== 'DELETE') {
        return res.status(400).json({
          success: false,
          error: 'Veuillez saisir SUPPRIMER pour confirmer votre demande.',
        });
      }

      const nowIso = new Date().toISOString();
      const profile = ecosystemService.updateMemberProfile(member.email, {
        userId: member.id,
        deletionRequestedAt: nowIso,
      });
      await persistProfileToSupabase(member, profile);

      ecosystemService.createSupportRequest({
        userId: member.id,
        userEmail: member.email,
        userName: profile.displayName || profile.name || member.email.split('@')[0],
        category: 'account',
        subject: 'Demande de suppression de compte LUMAREEL',
        message:
          reason ||
          'L’utilisateur a confirmé sa demande de suppression de compte depuis les paramètres. Les données liées aux commandes et obligations légales sont conservées conformément à la réglementation.',
      });

      if (isResendConfigured()) {
        const escapeHtml = (value: string) =>
          value
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
        const supportInbox = process.env.SUPPORT_EMAIL || 'support@lumareel.co';
        void sendResendEmail({
          to: supportInbox,
          subject: `[Suppression de compte] ${member.email}`,
          text: `Demande de suppression de compte enregistrée le ${nowIso}\nEmail: ${member.email}\nNom affiché: ${profile.displayName || profile.name}\nMotif: ${reason || 'Non précisé'}\nNote: Conserver les justificatifs comptables et commandes conformément aux obligations légales.`,
          html: `<p>Demande de suppression de compte enregistrée le ${escapeHtml(nowIso)} pour <strong>${escapeHtml(member.email)}</strong>.</p><p>Motif : ${escapeHtml(reason || 'Non précisé')}</p>`,
          type: 'account_deletion_request',
        }).catch(() => {});
      }

      return res.json({
        success: true,
        deletionRequestedAt: nowIso,
        message:
          'Votre demande de suppression de compte a été enregistrée. Les données liées aux commandes sont conservées conformément aux obligations légales.',
      });
    } catch (error: any) {
      return res.status(500).json({
        success: false,
        error: error?.message || 'Impossible d’enregistrer votre demande de suppression.',
      });
    }
  });

  app.get('/api/member/notifications', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    const localList = ecosystemService.getNotifications(member.email);
    const mergedByKey = new Map<string, any>();
    for (const item of localList) {
      mergedByKey.set(item.dedupKey || item.id, item);
    }

    const adminClient = getAdminSupabaseForMember();
    if (adminClient) {
      try {
        const { data } = await adminClient
          .from('member_notifications')
          .select('*')
          .eq('user_email', member.email.toLowerCase())
          .order('created_at', { ascending: false })
          .limit(60);
        for (const row of data || []) {
          const key = (row as any).dedup_key || String((row as any).id);
          if (!mergedByKey.has(key)) {
            mergedByKey.set(key, {
              id: String((row as any).id),
              userKey: member.email.toLowerCase(),
              userEmail: member.email.toLowerCase(),
              type: (row as any).type || 'system',
              title: String((row as any).title || ''),
              body: String((row as any).body || ''),
              linkPage: (row as any).link_page || undefined,
              linkParams:
                (row as any).link_params && typeof (row as any).link_params === 'object'
                  ? (row as any).link_params
                  : undefined,
              dedupKey: (row as any).dedup_key || undefined,
              isRead: Boolean((row as any).is_read),
              createdAt: String((row as any).created_at),
            });
          }
        }
      } catch {
        // non-blocking if migration pending
      }
    }

    const notifications = Array.from(mergedByKey.values())
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 60);

    return res.json({
      success: true,
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  });

  app.post('/api/member/notifications/read', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    const notificationId = req.body?.notificationId ? String(req.body.notificationId) : undefined;
    const updated = ecosystemService.markNotificationRead(member.email, notificationId);

    const adminClient = getAdminSupabaseForMember();
    if (adminClient) {
      try {
        let query = adminClient
          .from('member_notifications')
          .update({ is_read: true, read_at: new Date().toISOString() })
          .eq('user_email', member.email.toLowerCase())
          .eq('is_read', false);
        if (notificationId && !notificationId.startsWith('ntf_')) {
          query = query.eq('id', notificationId);
        }
        await query;
      } catch {
        // non-blocking
      }
    }
    return res.json({ success: true, updated });
  });

  // --- MEMBER REAL NOVELTY BADGES & SECTION READ TRACKING ---
  app.get('/api/member/novelty-badges', async (req: Request, res: Response) => {
    try {
      const member = await resolveVerifiedMember(req);
      const reads = member ? ecosystemService.getSectionReads(member.email) : {};
      const adminClient = getAdminSupabaseForMember();

      if (member && adminClient) {
        try {
          const { data } = await adminClient
            .from('member_section_reads')
            .select('section_key, last_seen_at')
            .eq('user_email', member.email.toLowerCase());
          for (const r of data || []) {
            const k = String((r as any).section_key);
            const ts = String((r as any).last_seen_at);
            if (!reads[k] || new Date(ts).getTime() > new Date(reads[k]).getTime()) {
              reads[k] = ts;
            }
          }
        } catch {
          // non-blocking
        }
      }

      const isNewerThan = (itemDate: string | null | undefined, sectionKey: string) => {
        if (!itemDate) return false;
        const itemMs = new Date(itemDate).getTime();
        if (!Number.isFinite(itemMs)) return false;
        const lastSeen = reads[sectionKey];
        if (!lastSeen) {
          // If user has never visited the section, count items published within the last 30 days
          return Date.now() - itemMs <= 30 * 24 * 60 * 60 * 1000;
        }
        return itemMs > new Date(lastSeen).getTime();
      };

      const nowMs = Date.now();
      const adminOverview = ecosystemService.getAdminLoyaltyOverview();

      const challengesCount = (adminOverview.challenges || []).filter(
        (c) =>
          c.status === 'active' &&
          (!c.endsAt || new Date(c.endsAt).getTime() >= nowMs) &&
          isNewerThan(c.updatedAt || c.createdAt, 'challenges')
      ).length;

      const surprisesCount = (adminOverview.surprises || []).filter(
        (s) =>
          s.status === 'published' &&
          (!s.endsAt || new Date(s.endsAt).getTime() >= nowMs) &&
          isNewerThan(s.updatedAt || s.createdAt, 'surprises')
      ).length;

      const flashSalesCount = (adminOverview.flashSales || []).filter(
        (f) =>
          f.status === 'published' &&
          (!f.endsAt || new Date(f.endsAt).getTime() >= nowMs) &&
          isNewerThan(f.updatedAt || f.createdAt, 'flash_sales')
      ).length;

      let backstageCount = 0;
      let souvenirsCount = 0;

      if (adminClient) {
        try {
          const [bsRes, albRes] = await Promise.all([
            adminClient
              .from('club_backstage_media')
              .select('id, published_at, created_at')
              .eq('media_type', 'video')
              .eq('status', 'published'),
            adminClient
              .from('club_moment_albums')
              .select('id, published_at, created_at')
              .eq('status', 'published'),
          ]);
          backstageCount = (bsRes.data || []).filter((r: any) =>
            isNewerThan(r.published_at || r.created_at, 'backstage')
          ).length;
          souvenirsCount = (albRes.data || []).filter((r: any) =>
            isNewerThan(r.published_at || r.created_at, 'souvenirs')
          ).length;
        } catch {
          // non-blocking
        }
      }

      const unreadNotifications = member
        ? ecosystemService.getNotifications(member.email).filter((n) => !n.isRead).length
        : 0;

      return res.json({
        success: true,
        badges: {
          challenges: challengesCount,
          surprises: surprisesCount,
          flash_sales: flashSalesCount,
          backstage: backstageCount,
          souvenirs: souvenirsCount,
          unreadNotifications,
        },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/member/section-seen', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    const sectionKey = String(req.body?.sectionKey || '').trim().toLowerCase();
    const allowed = ['challenges', 'surprises', 'flash_sales', 'backstage', 'souvenirs'];
    if (!allowed.includes(sectionKey)) {
      return res.status(400).json({ success: false, error: 'Section inconnue.' });
    }
    if (!member) {
      return res.json({ success: true, seenAt: new Date().toISOString() });
    }
    const seenAt = ecosystemService.markSectionSeen(member.email, sectionKey);
    const adminClient = getAdminSupabaseForMember();
    if (adminClient) {
      try {
        await adminClient.from('member_section_reads').upsert(
          {
            user_email: member.email.toLowerCase(),
            section_key: sectionKey,
            last_seen_at: seenAt,
          },
          { onConflict: 'user_email,section_key' }
        );
      } catch {
        // non-blocking
      }
    }
    return res.json({ success: true, seenAt });
  });

  // --- ADMIN GIFT POINTS & PARRAINAGE (DÉFIS, PARRAINAGE, SURPRISES, VENTES FLASH, ATTRIBUTION MANUELLE, NOTIFICATIONS) ---
  app.get('/api/admin/loyalty/overview', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    return res.json({
      success: true,
      ...ecosystemService.getAdminLoyaltyOverview(),
      notificationSettings: ecosystemService.getNotificationBroadcastSettings(),
    });
  });

  app.get('/api/admin/loyalty/members/search', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const q = String(req.query.q || '').trim().toLowerCase();
      const localResults = ecosystemService.adminSearchMembers(q);
      const merged = new Map<string, any>();
      for (const m of localResults) {
        merged.set(m.email.toLowerCase(), m);
      }

      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          let queryBuilder = adminClient
            .from('users')
            .select('id, email, name, display_name, first_name, last_name, avatar_url')
            .limit(80);
          if (q) {
            queryBuilder = queryBuilder.or(
              `email.ilike.%${q}%,name.ilike.%${q}%,display_name.ilike.%${q}%`
            );
          }
          const { data: supaUsers } = await queryBuilder;
          const supaIds = (supaUsers || []).map((u: any) => u.id).filter(Boolean);
          const supaBalanceMap = new Map<string, { balance: number; earned: number }>();

          if (supaIds.length > 0) {
            try {
              const { data: txRows } = await adminClient
                .from('club_point_transactions')
                .select('user_id, points, status')
                .in('user_id', supaIds);
              for (const tx of txRows || []) {
                const st = String((tx as any).status || 'confirmed').toLowerCase();
                if (st !== 'confirmed' && st !== 'validated') continue;
                const uid = String((tx as any).user_id);
                const pts = Number((tx as any).points || 0);
                const cur = supaBalanceMap.get(uid) || { balance: 0, earned: 0 };
                cur.balance += pts;
                if (pts > 0) cur.earned += pts;
                supaBalanceMap.set(uid, cur);
              }
            } catch {
              // non-blocking
            }
          }

          for (const u of supaUsers || []) {
            const email = String((u as any).email || '').trim().toLowerCase();
            if (!email) continue;
            const localBal = ecosystemService.computeBalance(email);
            const supaEntry = supaBalanceMap.get(String((u as any).id));
            const existing = merged.get(email);
            merged.set(email, {
              userId: String((u as any).id),
              email,
              name:
                String(
                  (u as any).display_name ||
                    (u as any).name ||
                    existing?.name ||
                    email.split('@')[0]
                ).trim(),
              firstName: String((u as any).first_name || existing?.firstName || ''),
              lastName: String((u as any).last_name || existing?.lastName || ''),
              avatarUrl: (u as any).avatar_url || existing?.avatarUrl || null,
              referralCode: existing?.referralCode || '',
              balance: supaEntry ? Math.max(0, supaEntry.balance) : localBal.balance,
              earned: supaEntry ? Math.max(0, supaEntry.earned) : localBal.earned,
            });
          }
        } catch {
          // non-blocking
        }
      }

      const members = Array.from(merged.values())
        .filter((m) => {
          if (!q) return true;
          return (
            m.email.toLowerCase().includes(q) ||
            m.name.toLowerCase().includes(q) ||
            String(m.userId || '').toLowerCase().includes(q)
          );
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'fr'))
        .slice(0, 30);

      return res.json({ success: true, members });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/loyalty/award-manual', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const recipientEmail = String(req.body?.recipientEmail || '').trim().toLowerCase();
      const recipientName = String(req.body?.recipientName || '').trim();
      const recipientUserId = req.body?.recipientUserId
        ? String(req.body.recipientUserId).trim()
        : undefined;
      const points = Math.round(Number(req.body?.points));
      const reason = String(req.body?.reason || '').trim();
      const idempotencyKey = String(req.body?.idempotencyKey || '').trim();
      const notify = req.body?.notify !== false;

      if (!recipientEmail || !recipientEmail.includes('@')) {
        return res.status(400).json({ success: false, error: 'Destinataire valide requis.' });
      }
      if (!Number.isFinite(points) || points <= 0 || points > 1000000) {
        return res.status(400).json({
          success: false,
          error: 'Le nombre de Gift Points doit être un nombre entier positif.',
        });
      }

      const result = ecosystemService.adminAwardManualGiftPoints({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        recipientEmail,
        recipientName: recipientName || undefined,
        recipientUserId,
        points,
        reason: reason || undefined,
        idempotencyKey: idempotencyKey || undefined,
        notify,
      });

      // Mirror transaction + notification to Supabase (non-blocking, preserves existing balance)
      const adminClient = getAdminSupabaseForMember();
      if (adminClient && result.created) {
        try {
          const supaId =
            recipientUserId || (await resolveSupabaseUserId(adminClient, { email: recipientEmail }));
          if (supaId) {
            await adminClient.from('club_point_transactions').insert({
              user_id: supaId,
              points,
              reason: result.transaction.reason,
              source: 'admin_manual',
              reference_id: result.transaction.idempotencyKey,
              transaction_type: 'bonus',
              status: 'confirmed',
            });
          }
          if (result.notification) {
            await adminClient
              .from('member_notifications')
              .upsert(
                {
                  user_id: supaId || null,
                  user_email: recipientEmail,
                  type: 'points',
                  title: result.notification.title,
                  body: result.notification.body,
                  link_page: 'rewards',
                  link_params: {},
                  dedup_key: result.notification.dedupKey || result.notification.id,
                  is_read: false,
                  metadata: result.notification.metadata || {},
                },
                { onConflict: 'user_email,dedup_key', ignoreDuplicates: true }
              );
          }
        } catch {
          // non-blocking mirror
        }
      }

      return res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.get('/api/admin/loyalty/notification-settings', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    return res.json({
      success: true,
      settings: ecosystemService.getNotificationBroadcastSettings(),
      pushConfigured: false,
    });
  });

  app.put('/api/admin/loyalty/notification-settings/:sectionKey', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const updated = ecosystemService.updateNotificationBroadcastSetting(
        admin.user.email || 'admin@lumareel.com',
        req.params.sectionKey as any,
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          await adminClient.from('notification_broadcast_settings').upsert(
            {
              section_key: updated.sectionKey,
              enabled: updated.enabled,
              default_title: updated.defaultTitle,
              default_message: updated.defaultMessage,
              target_page: updated.targetPage,
              updated_at: updated.updatedAt,
            },
            { onConflict: 'section_key' }
          );
        } catch {
          // non-blocking
        }
      }
      return res.json({ success: true, setting: updated });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.post('/api/admin/loyalty/rules', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const rule = ecosystemService.adminCreateLoyaltyRule(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      return res.status(201).json({ success: true, rule });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.put('/api/admin/loyalty/rules/:key', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const rule = ecosystemService.adminUpdateLoyaltyRule(
        admin.user.email || 'admin@lumareel.com',
        req.params.key as any,
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        void adminClient
          .from('loyalty_rules')
          .update({
            label: rule.label,
            points: rule.points,
            max_per_user: rule.maxPerUser,
            daily_limit: rule.dailyLimit ?? null,
            conditions: rule.conditions ?? null,
            starts_at: rule.startsAt ?? null,
            ends_at: rule.endsAt ?? null,
            is_active: rule.isActive,
            description: rule.description,
            updated_at: rule.updatedAt,
          })
          .eq('key', rule.key);
      }
      return res.json({ success: true, rule });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  // CATALOGUE REWARDS (Admin CRUD + statut + soft delete)
  app.get('/api/admin/loyalty/rewards', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const overview = ecosystemService.getAdminLoyaltyOverview();
    return res.json({ success: true, rewards: overview.rewards, redemptions: overview.redemptions });
  });

  app.post('/api/admin/loyalty/rewards', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const reward = ecosystemService.adminSaveLoyaltyReward(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      return res.status(201).json({ success: true, reward });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.put('/api/admin/loyalty/rewards/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const reward = ecosystemService.adminSaveLoyaltyReward(admin.user.email || 'admin@lumareel.com', {
        ...(req.body || {}),
        id: req.params.id,
      });
      return res.json({ success: true, reward });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.patch('/api/admin/loyalty/rewards/:id/status', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const status = String(req.body?.status || '').trim() as 'draft' | 'published' | 'paused';
      if (!['draft', 'published', 'paused'].includes(status)) {
        return res.status(400).json({ success: false, error: 'Statut invalide (draft, published ou paused).' });
      }
      const reward = ecosystemService.adminToggleRewardStatus(
        admin.user.email || 'admin@lumareel.com',
        req.params.id,
        status
      );
      return res.json({ success: true, reward });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/loyalty/rewards/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminSoftDeleteReward(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    if (!deleted) {
      return res.status(404).json({ success: false, error: 'Récompense introuvable.' });
    }
    return res.json({ success: true });
  });

  // GESTION DES MEMBRES (Historique complet Ledger, récompenses, parrainages)
  app.get('/api/admin/loyalty/members/:email/history', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const targetEmail = decodeURIComponent(String(req.params.email || '')).trim().toLowerCase();
    if (!targetEmail) {
      return res.status(400).json({ success: false, error: 'E-mail membre requis.' });
    }
    const history = ecosystemService.adminGetMemberLoyaltyHistory(targetEmail);
    return res.json({ success: true, ...history });
  });

  // AJUSTEMENT MANUEL / RÉGULARISATION (Motif obligatoire & écriture traçable)
  app.post('/api/admin/loyalty/adjust', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const result = ecosystemService.adminAdjustPoints({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        targetEmail: String(req.body?.targetEmail || req.body?.email || ''),
        points: Number(req.body?.points),
        reason: String(req.body?.reason || ''),
        transactionType: req.body?.transactionType === 'reversal' ? 'reversal' : 'adjustment',
        idempotencyKey: typeof req.body?.idempotencyKey === 'string' ? req.body.idempotencyKey : undefined,
      });
      return res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  // RÉCONCILIATION DES SOLDES POINTS LEDGER
  app.post('/api/admin/loyalty/reconcile', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const actorEmail = admin.user.email || 'admin@lumareel.com';
    const targetEmail = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const report = targetEmail
      ? ecosystemService.reconcileBalance(targetEmail, actorEmail)
      : ecosystemService.reconcileAllBalances(actorEmail);
    return res.json({ success: true, report });
  });

  // POLITIQUE POINTS (Expiration, conversion, transfert, annulation sur remboursement)
  app.put('/api/admin/loyalty/policy', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const policy = ecosystemService.adminUpdateLoyaltyPolicy(
      admin.user.email || 'admin@lumareel.com',
      req.body || {}
    );
    return res.json({ success: true, policy });
  });

  // REMBOURSEMENT COMMANDE -> ÉCRITURE INVERSE AUTOMATIQUE TRAÇABLE
  app.post('/api/admin/orders/:id/refund', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const reversal = ecosystemService.onOrderRefunded({
        orderId: req.params.id,
        reason: String(req.body?.reason || `Remboursement commande ${req.params.id}`),
        actorEmail: admin.user.email || 'admin@lumareel.com',
      });
      return res.json({ success: true, reversal });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  // DÉFIS (Admin CRUD + Validation membre sécurisée côté serveur)
  app.post('/api/admin/loyalty/challenges', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const challenge = ecosystemService.adminSaveChallenge(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const payload = {
            title: challenge.title,
            description: challenge.description,
            conditions: challenge.conditions,
            points: challenge.points,
            rule_key: challenge.ruleKey || null,
            validation_mode: challenge.validationMode,
            status: challenge.status,
            starts_at: challenge.startsAt || null,
            ends_at: challenge.endsAt || null,
            updated_at: challenge.updatedAt,
          };
          const { data: existingRow } = await adminClient
            .from('loyalty_challenges')
            .select('id')
            .eq('title', challenge.title)
            .maybeSingle();
          if (existingRow?.id) {
            await adminClient.from('loyalty_challenges').update(payload).eq('id', existingRow.id);
          } else {
            await adminClient.from('loyalty_challenges').insert(payload);
          }
        } catch {
          // non-blocking if migration not yet applied remotely
        }
      }

      let notificationResult: { sentCount: number; skipped?: boolean } = { sentCount: 0, skipped: true };
      if (challenge.status === 'active' && req.body?.notifyMembers === true) {
        notificationResult = await dispatchOptionalBroadcastNotification({
          actorEmail: admin.user.email || 'admin@lumareel.com',
          sectionKey: 'challenge',
          enabled: true,
          customTitle: req.body?.notifyTitle || `Nouveau défi · ${challenge.title}`,
          customMessage:
            req.body?.notifyMessage ||
            `Gagnez +${challenge.points.toLocaleString('fr-FR')} Gift Points en relevant ce défi LUMAREEL.`,
          linkPage: 'rewards',
          linkParams: { section: 'challenges' },
          dedupKey: `challenge_pub:${challenge.id}`,
          preferenceKey: 'clubAndBenefits',
        });
      }

      return res.status(201).json({ success: true, challenge, notification: notificationResult });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/loyalty/challenges/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteChallenge(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    return res.json({ success: true, deleted });
  });

  app.post('/api/admin/loyalty/challenges/:id/validate', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const memberEmail = String(req.body?.memberEmail || '').trim().toLowerCase();
      const memberName = String(req.body?.memberName || '').trim();
      const result = ecosystemService.adminValidateChallengeForMember({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        challengeId: req.params.id,
        memberEmail,
        memberName: memberName || undefined,
      });

      const adminClient = getAdminSupabaseForMember();
      if (adminClient && result.awarded) {
        const supaId = await resolveSupabaseUserId(adminClient, { email: memberEmail });
        if (supaId) {
          try {
            await adminClient.from('club_point_transactions').insert({
              user_id: supaId,
              points: result.validation.pointsAwarded,
              reason: `Défi validé (${req.params.id})`,
              source: 'challenge',
              reference_id: `${req.params.id}:${supaId}`,
              transaction_type: 'earn',
              status: 'confirmed',
            });
          } catch {
            // idempotent unique constraint or migration pending
          }
        }
      }

      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  // SURPRISES (Admin CRUD + synchronisation Supabase club_offers)
  app.post('/api/admin/loyalty/surprises', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const surprise = ecosystemService.adminSaveSurprise(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const payload = {
            offer_type: 'surprise',
            title: surprise.title,
            description: surprise.description,
            cover_url: surprise.coverUrl || null,
            benefit_label: surprise.natureLabel || null,
            availability_label: surprise.availabilityLabel || '',
            conditions: surprise.conditions || null,
            starts_at: surprise.startsAt || null,
            ends_at: surprise.endsAt || null,
            status: surprise.status,
            updated_at: surprise.updatedAt,
          };
          const { data: existingRow } = await adminClient
            .from('club_offers')
            .select('id')
            .eq('offer_type', 'surprise')
            .eq('title', surprise.title)
            .maybeSingle();
          if (existingRow?.id) {
            await adminClient.from('club_offers').update(payload).eq('id', existingRow.id);
          } else {
            await adminClient.from('club_offers').insert(payload);
          }
        } catch {
          // non-blocking if columns not migrated yet
        }
      }

      let notificationResult: { sentCount: number; skipped?: boolean } = { sentCount: 0, skipped: true };
      if (surprise.status === 'published' && req.body?.notifyMembers === true) {
        notificationResult = await dispatchOptionalBroadcastNotification({
          actorEmail: admin.user.email || 'admin@lumareel.com',
          sectionKey: 'surprise',
          enabled: true,
          customTitle: req.body?.notifyTitle || `Nouvelle surprise · ${surprise.title}`,
          customMessage:
            req.body?.notifyMessage ||
            surprise.description ||
            'Une nouvelle surprise vous attend dans Gift Points & Parrainage.',
          linkPage: 'rewards',
          linkParams: { section: 'surprises' },
          dedupKey: `surprise_pub:${surprise.id}`,
          preferenceKey: 'clubAndBenefits',
        });
      }

      return res.status(201).json({ success: true, surprise, notification: notificationResult });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/loyalty/surprises/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteSurprise(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    return res.json({ success: true, deleted });
  });

  // VENTES FLASH (Admin CRUD + synchronisation Supabase club_offers)
  app.post('/api/admin/loyalty/flash-sales', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const flashSale = ecosystemService.adminSaveFlashSale(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      const adminClient = getAdminSupabaseForMember();
      if (adminClient) {
        try {
          const payload = {
            offer_type: 'flash',
            title: flashSale.title,
            description: flashSale.description,
            cover_url: flashSale.coverUrl || null,
            benefit_label: flashSale.priceLabel || null,
            price_amount: flashSale.priceAmount,
            currency: flashSale.currency || 'FCFA',
            availability_label: flashSale.availabilityLabel || '',
            conditions: flashSale.conditions || null,
            action_label: flashSale.actionLabel || null,
            action_url: flashSale.actionUrl || null,
            event_id: flashSale.eventId || null,
            starts_at: flashSale.startsAt || null,
            ends_at: flashSale.endsAt || null,
            status: flashSale.status,
            updated_at: flashSale.updatedAt,
          };
          const { data: existingRow } = await adminClient
            .from('club_offers')
            .select('id')
            .eq('offer_type', 'flash')
            .eq('title', flashSale.title)
            .maybeSingle();
          if (existingRow?.id) {
            await adminClient.from('club_offers').update(payload).eq('id', existingRow.id);
          } else {
            await adminClient.from('club_offers').insert(payload);
          }
        } catch {
          // non-blocking
        }
      }

      let notificationResult: { sentCount: number; skipped?: boolean } = { sentCount: 0, skipped: true };
      if (flashSale.status === 'published' && req.body?.notifyMembers === true) {
        notificationResult = await dispatchOptionalBroadcastNotification({
          actorEmail: admin.user.email || 'admin@lumareel.com',
          sectionKey: 'flash_sale',
          enabled: true,
          customTitle: req.body?.notifyTitle || `Vente flash · ${flashSale.title}`,
          customMessage:
            req.body?.notifyMessage ||
            flashSale.description ||
            'Une nouvelle vente flash LUMAREEL est disponible pour une durée limitée.',
          linkPage: 'rewards',
          linkParams: { section: 'flash_sales' },
          dedupKey: `flash_sale_pub:${flashSale.id}`,
          preferenceKey: 'flashSales',
        });
      }

      return res.status(201).json({ success: true, flashSale, notification: notificationResult });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error.message });
    }
  });

  app.delete('/api/admin/loyalty/flash-sales/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const deleted = ecosystemService.adminDeleteFlashSale(
      admin.user.email || 'admin@lumareel.com',
      req.params.id
    );
    return res.json({ success: true, deleted });
  });

  app.post('/api/admin/loyalty/referrals/:id/reject', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const referral = ecosystemService.adminRejectReferral(
      admin.user.email || 'admin@lumareel.com',
      req.params.id,
      req.body?.reason
    );
    if (!referral) return res.status(404).json({ success: false, error: 'Parrainage en attente introuvable.' });
    return res.json({ success: true, referral });
  });

  app.post('/api/admin/loyalty/referrals/:id/status', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const nextStatus = req.body?.status;
    if (!['pending', 'verifying', 'rejected'].includes(nextStatus)) {
      return res.status(400).json({ success: false, error: 'Statut de parrainage non autorisé.' });
    }
    const referral = ecosystemService.adminUpdateReferralStatus(
      admin.user.email || 'admin@lumareel.com',
      req.params.id,
      nextStatus,
      req.body?.reason
    );
    if (!referral) {
      return res.status(404).json({ success: false, error: 'Parrainage modifiable introuvable.' });
    }
    return res.json({ success: true, referral });
  });

  // --- ADMIN REWARDS AUTOMATION, ZERO-RESET, BUDGETS, APPROVALS & ENTITLEMENTS ---
  app.get('/api/admin/rewards-automation/overview', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    return res.json({
      success: true,
      ...rewardsAutomationService.getAdminOverview(),
    });
  });

  app.post('/api/admin/rewards-automation/zero-reset', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const batchKey =
        String(req.body?.batchKey || '').trim() || `clean_slate_${new Date().toISOString().slice(0, 10)}`;
      const reason = String(req.body?.reason || '').trim() || 'Remise à zéro initiale propre — LUMARÉEL Rewards';
      const result = rewardsAutomationService.executeGlobalZeroReset({
        batchKey,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        reason,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur lors de la remise à zéro.' });
    }
  });

  app.post('/api/admin/rewards-automation/budgets', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const budget = rewardsAutomationService.saveEventBudget(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      return res.json({ success: true, budget });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’enregistrer ce budget.' });
    }
  });

  app.post('/api/admin/rewards-automation/rules', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const rule = rewardsAutomationService.saveAutomationRule(
        admin.user.email || 'admin@lumareel.com',
        req.body || {}
      );
      return res.json({ success: true, rule });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’enregistrer cette règle.' });
    }
  });

  app.post('/api/admin/rewards-automation/run', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const result = rewardsAutomationService.runAutomationEngine({
        triggeredBy: admin.user.email || 'admin@lumareel.com',
        runType: 'manual_scan',
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur lors de l’analyse automatisée.' });
    }
  });

  app.post('/api/admin/rewards-automation/campaigns', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const result = rewardsAutomationService.createCampaignAndSubmitForApproval({
        ...(req.body || {}),
        actorEmail: admin.user.email || 'admin@lumareel.com',
      });
      return res.status(201).json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de préparer cette campagne.' });
    }
  });

  app.post('/api/admin/rewards-automation/approvals/:id/decide', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const decision = req.body?.decision;
      if (!['approve', 'reject', 'modify', 'request_verification'].includes(decision)) {
        return res.status(400).json({ success: false, error: 'Décision invalide.' });
      }
      const result = rewardsAutomationService.decideApprovalRequest({
        approvalId: req.params.id,
        decision,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
        modifications: req.body?.modifications,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de traiter cette décision.' });
    }
  });

  app.post('/api/admin/rewards-automation/legacy-vouchers/:id/decide', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const decision = req.body?.decision;
      if (!['approve', 'cancel'].includes(decision)) {
        return res.status(400).json({ success: false, error: 'Décision invalide (approve ou cancel).' });
      }
      const redemption = ecosystemService.decideLegacyRedemption({
        redemptionId: req.params.id,
        decision,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        note: req.body?.note,
      });
      return res.json({ success: true, redemption });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur sur le bon hérité.' });
    }
  });

  app.patch('/api/admin/rewards-automation/entitlements/:id/fulfillment', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const entitlement = rewardsAutomationService.updatePhysicalGiftFulfillment({
        entitlementId: req.params.id,
        nextStatus: req.body?.status,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
      });
      return res.json({ success: true, entitlement });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de mettre à jour la remise.' });
    }
  });

  // Contrôle terrain LUMARÉEL ACCESS (gate_agent + super_admin uniquement pour vérification / remise physique)
  app.post('/api/access/entitlements/verify', async (req: Request, res: Response) => {
    const staff = await requireMemberAdmin(req, res, ['super_admin', 'gate_agent']);
    if (!staff) return;
    try {
      const result = rewardsAutomationService.verifyAndConsumeEntitlementAtGate({
        codeOrId: String(req.body?.code || req.body?.id || '').trim(),
        actorEmail: staff.user.email || 'agent@lumareel.com',
        actorRole: staff.user.role,
        consume: Boolean(req.body?.consume),
        note: typeof req.body?.note === 'string' ? req.body.note : undefined,
      });
      return res.status(result.valid ? 200 : 400).json({ success: result.valid, ...result });
    } catch (error: any) {
      return res.status(403).json({ success: false, error: error?.message || 'Accès refusé.' });
    }
  });

  // --- LUMARÉEL SURPRISE ENGINE : MEMBER ROUTES ---
  app.get('/api/member/surprises', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const surprises = surpriseEngineService.getMemberSurprises(member.email);
      return res.json({
        success: true,
        surprises,
        summary: {
          total: surprises.length,
          unrevealed: surprises.filter((s) => s.isMystery && !s.mysteryRevealed && s.status === 'assigned').length,
          available: surprises.filter((s) => ['assigned', 'revealed', 'reserved', 'partially_used'].includes(s.status)).length,
          redeemed: surprises.filter((s) => s.status === 'redeemed').length,
          expired: surprises.filter((s) => s.status === 'expired').length,
        },
      });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Impossible de charger vos surprises.' });
    }
  });

  app.post('/api/member/surprises/:id/reveal', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const entitlement = surpriseEngineService.revealMemberSurprise({
        entitlementId: req.params.id,
        memberEmail: member.email,
      });
      return res.json({ success: true, surprise: entitlement });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de révéler cette surprise.' });
    }
  });

  app.post('/api/member/surprises/:id/redeem', async (req: Request, res: Response) => {
    const member = await resolveVerifiedMember(req);
    if (!member) {
      return res.status(401).json({ success: false, error: 'Authentification requise.' });
    }
    try {
      const result = surpriseEngineService.redeemSurprise({
        entitlementId: req.params.id,
        actorEmail: member.email,
        actorRole: 'member',
        channel: 'member_space',
        note: typeof req.body?.note === 'string' ? req.body.note : 'Activée depuis l’espace membre',
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’utiliser cette surprise.' });
    }
  });

  // --- LUMARÉEL SURPRISE ENGINE : ACCESS CONTROL (GATE AGENT + SUPER ADMIN) ---
  app.get('/api/access/surprises/verify/:code', async (req: Request, res: Response) => {
    const staff = await requireMemberAdmin(req, res, ['super_admin', 'gate_agent']);
    if (!staff) return;
    try {
      const result = surpriseEngineService.verifySurpriseByCode({
        code: req.params.code,
        actorRole: staff.user.role,
      });
      return res.status(result.valid ? 200 : 404).json({ success: result.valid, ...result });
    } catch (error: any) {
      return res.status(403).json({ success: false, error: error?.message || 'Accès refusé.' });
    }
  });

  app.post('/api/access/surprises/:id/fulfill', async (req: Request, res: Response) => {
    const staff = await requireMemberAdmin(req, res, ['super_admin', 'gate_agent']);
    if (!staff) return;
    try {
      if (req.body?.physicalStatus) {
        const entitlement = surpriseEngineService.updatePhysicalFulfillment({
          entitlementId: req.params.id,
          nextStatus: req.body.physicalStatus,
          actorEmail: staff.user.email || 'agent@lumareel.com',
          actorRole: staff.user.role,
          note: req.body?.note,
        });
        return res.json({ success: true, entitlement });
      }
      const result = surpriseEngineService.redeemSurprise({
        entitlementId: req.params.id,
        actorEmail: staff.user.email || 'agent@lumareel.com',
        actorRole: staff.user.role,
        channel: 'gate_access',
        note: typeof req.body?.note === 'string' ? req.body.note : 'Validée au contrôle ACCESS',
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur lors de la validation terrain.' });
    }
  });

  // --- LUMARÉEL SURPRISE ENGINE : ADMIN ROUTES (SUPER_ADMIN UNIQUEMENT) ---
  app.get('/api/admin/surprises/overview', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      return res.json({ success: true, ...surpriseEngineService.getAdminOverview() });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Erreur chargement Surprise Engine.' });
    }
  });

  app.post('/api/admin/surprises/catalog', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const item = surpriseEngineService.createCatalogItem({
        ...req.body,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, item });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de créer cette surprise.' });
    }
  });

  app.patch('/api/admin/surprises/catalog/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const item = surpriseEngineService.updateCatalogItem({
        id: req.params.id,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        patch: req.body || {},
      });
      return res.json({ success: true, item });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de mettre à jour la surprise.' });
    }
  });

  app.patch('/api/admin/surprises/budget', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const budget = surpriseEngineService.updateBudgetConfig({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        globalMonthlyBudgetFcfa: req.body?.globalMonthlyBudgetFcfa,
        eventBudgetsFcfa: req.body?.eventBudgetsFcfa,
      });
      return res.json({ success: true, budget });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Budget invalide.' });
    }
  });

  app.post('/api/admin/surprises/rules', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const rule = surpriseEngineService.createRule({
        ...req.body,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, rule });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de créer la règle.' });
    }
  });

  app.patch('/api/admin/surprises/rules/:id', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const rule = surpriseEngineService.toggleRule({
        id: req.params.id,
        isActive: Boolean(req.body?.isActive),
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, rule });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de modifier la règle.' });
    }
  });

  app.post('/api/admin/surprises/run-automatic', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const result = surpriseEngineService.runAutomaticDetection({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur lors de la détection automatique.' });
    }
  });

  app.post('/api/admin/surprises/campaigns/targeted', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const campaign = surpriseEngineService.createTargetedCampaign({
        ...req.body,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, campaign });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de créer la campagne ciblée.' });
    }
  });

  app.post('/api/admin/surprises/campaigns/random', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const campaign = surpriseEngineService.createRandomDrawCampaign({
        ...req.body,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, campaign });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’exécuter le tirage aléatoire.' });
    }
  });

  app.post('/api/admin/surprises/campaigns/:id/verify-legal', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const campaign = surpriseEngineService.verifyRandomDrawLegality({
        campaignId: req.params.id,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
      });
      return res.json({ success: true, campaign });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Erreur vérification légale.' });
    }
  });

  app.post('/api/admin/surprises/campaigns/:id/decide', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const result = surpriseEngineService.decideCampaign({
        campaignId: req.params.id,
        decision: req.body?.decision,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’enregistrer cette décision.' });
    }
  });

  app.post('/api/admin/surprises/assign-manual', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const issued = surpriseEngineService.assignManualSurprise({
        ...req.body,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
      });
      return res.json({ success: true, entitlements: issued });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’attribuer la surprise manuellement.' });
    }
  });

  app.patch('/api/admin/surprises/entitlements/:id/fulfill', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const entitlement = surpriseEngineService.updatePhysicalFulfillment({
        entitlementId: req.params.id,
        nextStatus: req.body?.status,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
      });
      return res.json({ success: true, entitlement });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de mettre à jour le suivi physique.' });
    }
  });

  // --- GIFT POINTS & ACCOUNT RECONCILIATION : ADMIN ROUTES (SUPER_ADMIN UNIQUEMENT) ---
  app.get('/api/admin/reconciliation/overview', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      return res.json({ success: true, ...reconciliationService.getOverview() });
    } catch (error: any) {
      return res.status(500).json({ success: false, error: error?.message || 'Erreur chargement réconciliation.' });
    }
  });

  app.post('/api/admin/reconciliation/audit', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const adminClient = getAdminSupabaseForMember();
      const run = await reconciliationService.runReadOnlyAudit({
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        supabaseAdmin: adminClient as any,
        targetEmails: Array.isArray(req.body?.targetEmails) ? req.body.targetEmails : undefined,
      });
      return res.json({ success: true, run });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible de lancer l’audit en lecture seule.' });
    }
  });

  app.post('/api/admin/reconciliation/:runId/items/:itemId/decide', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const item = reconciliationService.decideReconciliationItem({
        runId: req.params.runId,
        itemId: req.params.itemId,
        decision: req.body?.decision,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        note: req.body?.note,
        overrideDelta: typeof req.body?.overrideDelta === 'number' ? req.body.overrideDelta : undefined,
      });
      return res.json({ success: true, item });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’enregistrer la décision.' });
    }
  });

  app.post('/api/admin/reconciliation/:runId/apply', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    try {
      const adminClient = getAdminSupabaseForMember();
      const result = await reconciliationService.applyApprovedRegularizations({
        runId: req.params.runId,
        actorEmail: admin.user.email || 'admin@lumareel.com',
        actorRole: admin.user.role,
        supabaseAdmin: adminClient as any,
      });
      return res.json({ success: true, ...result });
    } catch (error: any) {
      return res.status(400).json({ success: false, error: error?.message || 'Impossible d’appliquer les régularisations.' });
    }
  });

  app.get('/api/admin/audit-logs', async (req: Request, res: Response) => {
    const admin = await requireMemberAdmin(req, res, ['super_admin']);
    if (!admin) return;
    const logs = ecosystemService.getAuditLogs(Number(req.query.limit || 100));
    return res.json({ success: true, logs });
  });

  // OAuth callback bridge (Supabase Google & Apple Sign-In — works in both iframe popups and full-page redirects)
  app.get(['/auth/callback', '/auth/callback/'], (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Connexion — LUMAREEL</title>
  <style>
    body { margin: 0; background: #000; color: #fff; font-family: -apple-system, BlinkMacSystemFont, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; text-align: center; padding: 24px; }
    .box { max-width: 340px; }
    .title { font-size: 16px; font-weight: 700; margin-bottom: 8px; }
    .sub { font-size: 12px; color: #9a9a9a; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="box">
    <div class="title">LUMAREEL</div>
    <div class="sub" id="status">Finalisation de la connexion en cours…</div>
  </div>
  <script>
    (function () {
      try {
        var searchParams = new URLSearchParams(window.location.search || '');
        var hashParams = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
        var payload = {
          type: 'LUMAREEL_SUPABASE_OAUTH_CALLBACK',
          code: searchParams.get('code') || '',
          accessToken: hashParams.get('access_token') || '',
          refreshToken: hashParams.get('refresh_token') || '',
          error: searchParams.get('error') || hashParams.get('error') || '',
          errorDescription: searchParams.get('error_description') || hashParams.get('error_description') || ''
        };
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, window.location.origin);
          setTimeout(function () { window.close(); }, 150);
          return;
        }
        var target = '/' + (window.location.search || '') + (window.location.hash || '');
        window.location.replace(target);
      } catch (err) {
        var el = document.getElementById('status');
        if (el) el.textContent = 'Vous pouvez fermer cette fenêtre et revenir à LUMAREEL.';
      }
    })();
  </script>
</body>
</html>`);
  });

  // Délégation directe vers /api/access.ts (LUMARÉEL ACCESS)
  app.all(['/api/access', '/api/access/*'], async (req: Request, res: Response) => {
    try {
      const { default: accessHandler } = await import('./api/access.js');
      const subPath = req.path.replace(/^\/api\/access\/?/, '');
      if (subPath) {
        (req.query as any).resource = subPath;
      }
      return await accessHandler(req as any, res as any);
    } catch (err: any) {
      console.error('[server] /api/access handler error:', err?.message || err);
      return res.status(500).json({ success: false, error: 'Erreur interne LUMARÉEL ACCESS.' });
    }
  });

  // Catch-all pour toutes les routes /api inconnues -> Erreur 404 JSON
  app.use('/api', (_req: Request, res: Response) => {
    return res.status(404).json({ success: false, error: 'Erreur 404' });
  });

  // Gestionnaire d'erreurs global Express -> Erreur 404
  app.use((err: any, req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    console.error('[LUMAREEL Server Error -> 404]', err?.message || err);
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ success: false, error: 'Erreur 404' });
    }
    return res.status(404).send('Erreur 404');
  });

  // Mount Vite or static build
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });

    // When HMR/WebSockets are disabled in middleware mode, Vite 8 still injects /@vite/client
    // which attempts to open a WebSocket connection and throws "WebSocket closed without opened."
    // Serve a lightweight no-WebSocket shim that preserves updateStyle/removeStyle/createHotContext.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    decline: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const search = url.slice(pathname.length).replace(/#.*$/, '');
  const hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
  return pathname + (search ? search + '&' : '?') + queryToInject + hash;
}

export class ErrorOverlay {
  constructor() {}
}
`.trim());
    });

    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[LUMAREEL CO.] Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
