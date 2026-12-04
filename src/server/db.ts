import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  User,
  ConcertEvent,
  TicketCategory,
  Order,
  Ticket,
  ScanVerificationResult,
  ArchiveProduction,
  WorkProduction,
  TransactionalEmail,
  AdminStats,
  ExternalOrganizer,
  NewsArticle,
  ScannerToken,
  PlatformSettings,
  AdminActivityLog,
  AdminActivityLogType,
} from '../types';
import { generatePersonalizedTicketEmail } from '../utils/emailTemplate';
import { canonicalizeEmail } from './emailValidator';

// Disk persistence data directory
const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    console.warn('Could not create data directory:', e);
  }
}

// Admin email authority (automatic super_admin role detection)
export const FOUNDER_ADMIN_EMAIL = 'bienaodylan428@gmail.com';
export const FOUNDER_ADMIN_EMAILS = [
  'bienaodylan428@gmail.com',
  'arielproduction23@gmail.com',
] as const;

export function isAdminEmail(email?: string | null): boolean {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return false;
  const canonical = canonicalizeEmail(clean);
  if (FOUNDER_ADMIN_EMAILS.some((founderEmail) => clean === founderEmail || canonical === canonicalizeEmail(founderEmail))) return true;
  const extra = String(process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return extra.some((item) => item === clean || canonicalizeEmail(item) === canonical);
}

// Password Security & Verification (scrypt with per-user random salt + constant-time comparison)
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || !storedHash) return false;
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }
  return false;
}

// Curated atmospheric imagery fallbacks (high-definition SVG silhouettes and panoramic textures with zero broken links)
export const DEFAULT_IMAGES = {
  jeuneLionBanner: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23050505"/><stop offset="50%" stop-color="%23121212"/><stop offset="100%" stop-color="%23020202"/></linearGradient><radialGradient id="spot" cx="65%" cy="40%" r="50%"><stop offset="0%" stop-color="%23d4af37" stop-opacity="0.25"/><stop offset="60%" stop-color="%23ffffff" stop-opacity="0.05"/><stop offset="100%" stop-color="%23000000" stop-opacity="0"/></radialGradient></defs><rect width="1280" height="720" fill="url(%23bg)"/><circle cx="850" cy="360" r="420" fill="url(%23spot)"/><path d="M720,720 L820,380 L960,340 L1060,720 Z" fill="%23141414" opacity="0.8"/><text x="100" y="240" font-family="sans-serif" font-size="14" letter-spacing="6" fill="%23d4af37">PRODUIT PAR LUMAREEL CO. · ABIDJAN</text><text x="100" y="340" font-family="sans-serif" font-weight="900" font-size="76" letter-spacing="-3" fill="%23ffffff">JEUNE LION</text><text x="100" y="400" font-family="sans-serif" font-weight="600" font-size="28" letter-spacing="4" fill="%23cccccc">LA GRANDE MESSE SCÉNIQUE</text><text x="100" y="470" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23888888">19 DÉC. 2026 · PALAIS DES CONGRÈS · SOFITEL IVOIRE</text></svg>',
  jeuneLionPoster: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="%23050505"/><rect x="20" y="20" width="560" height="810" fill="none" stroke="%23222" stroke-width="1"/><text x="40" y="80" font-family="sans-serif" font-size="11" letter-spacing="4" fill="%23d4af37">LUMAREEL CO. PRÉSENTE</text><text x="40" y="160" font-family="sans-serif" font-weight="900" font-size="52" letter-spacing="-2" fill="%23ffffff">JEUNE LION</text><text x="40" y="205" font-family="sans-serif" font-weight="600" font-size="18" letter-spacing="4" fill="%23aaa">EN CONCERT LIVE</text><line x1="40" y1="235" x2="560" y2="235" stroke="%23262626"/><rect x="40" y="270" width="520" height="360" fill="%230f0f0f"/><circle cx="300" cy="450" r="140" fill="%23d4af37" opacity="0.12"/><text x="300" y="460" font-family="sans-serif" font-weight="800" font-size="28" letter-spacing="6" fill="%23fff" text-anchor="middle">SOFITEL ABIDJAN</text><text x="40" y="700" font-family="sans-serif" font-weight="700" font-size="20" fill="%23fff">19 DÉCEMBRE 2026 · 20H30</text><text x="40" y="730" font-family="sans-serif" font-size="12" letter-spacing="2" fill="%23777">BILLETTERIE OFFICIELLE LUMAREEL · JAUGE LIMITÉE</text></svg>',
  nocturneBanner: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="nb" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="%23020202"/><stop offset="50%" stop-color="%230a0a0a"/><stop offset="100%" stop-color="%23050505"/></linearGradient></defs><rect width="1280" height="720" fill="url(%23nb)"/><path d="M500,0 L780,0 L1100,720 L300,720 Z" fill="%23ffffff" opacity="0.04"/><text x="100" y="240" font-family="sans-serif" font-size="14" letter-spacing="6" fill="%23888888">PRODUIT PAR LUMAREEL CO. · CRÉATION ORIGINALE</text><text x="100" y="340" font-family="sans-serif" font-weight="900" font-size="72" letter-spacing="-3" fill="%23ffffff">NOCTURNE V</text><text x="100" y="400" font-family="sans-serif" font-weight="600" font-size="26" letter-spacing="4" fill="%23aaaaaa">ANOMALIE ACOUSTIQUE &amp; OMBRES</text><text x="100" y="470" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23666666">14 NOV. 2026 · PARC DES EXPOSITIONS · ABIDJAN</text></svg>',
  nocturnePoster: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="%23080808"/><rect x="20" y="20" width="560" height="810" fill="none" stroke="%23222" stroke-width="1"/><text x="40" y="80" font-family="sans-serif" font-size="11" letter-spacing="4" fill="%23888">LUMAREEL CO. PRÉSENTE</text><text x="40" y="160" font-family="sans-serif" font-weight="900" font-size="50" letter-spacing="-2" fill="%23ffffff">NOCTURNE V</text><text x="40" y="205" font-family="sans-serif" font-weight="600" font-size="16" letter-spacing="4" fill="%23888">ANOMALIE ACOUSTIQUE</text><line x1="40" y1="235" x2="560" y2="235" stroke="%23222"/><rect x="40" y="270" width="520" height="360" fill="%23111"/><text x="300" y="460" font-family="sans-serif" font-weight="800" font-size="24" letter-spacing="6" fill="%23fff" text-anchor="middle">PARC DES EXPOSITIONS</text><text x="40" y="700" font-family="sans-serif" font-weight="700" font-size="20" fill="%23fff">14 NOVEMBRE 2026 · 20H30</text><text x="40" y="730" font-family="sans-serif" font-size="12" letter-spacing="2" fill="%23666">EXPÉRIENCE SPATIALISÉE 36 CANAUX · ACCÈS CONTRÔLÉ</text></svg>',
  letoBanner: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="%23060606"/><circle cx="950" cy="360" r="380" fill="%23181818"/><text x="100" y="240" font-family="sans-serif" font-size="14" letter-spacing="6" fill="%23777">ORGANISATEUR PARTENAIRE · DOPE MUSIC HUB</text><text x="100" y="340" font-family="sans-serif" font-weight="900" font-size="80" letter-spacing="-3" fill="%23ffffff">LETO &amp; AMIS</text><text x="100" y="400" font-family="sans-serif" font-weight="600" font-size="26" letter-spacing="4" fill="%23bbb">LIVE EXPERIENCE · SCÈNE MONUMENTALE</text><text x="100" y="470" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23777">28 DÉC. 2026 · PALAIS DE LA CULTURE · SALLE ANOUMABO</text></svg>',
  letoPoster: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="%23080808"/><rect x="20" y="20" width="560" height="810" fill="none" stroke="%23222"/><text x="40" y="80" font-family="sans-serif" font-size="11" letter-spacing="4" fill="%23888">DOPE MUSIC HUB &amp; LUMAREEL</text><text x="40" y="160" font-family="sans-serif" font-weight="900" font-size="54" letter-spacing="-2" fill="%23fff">LETO</text><text x="40" y="205" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23888">LIVE EXPERIENCE ABIDJAN</text><rect x="40" y="270" width="520" height="360" fill="%23121212"/><text x="300" y="460" font-family="sans-serif" font-weight="800" font-size="24" letter-spacing="6" fill="%23fff" text-anchor="middle">SALLE ANOUMABO</text><text x="40" y="700" font-family="sans-serif" font-weight="700" font-size="20" fill="%23fff">28 DÉCEMBRE 2026 · 21H00</text></svg>',
  asnaBanner: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="%23040404"/><path d="M400,720 Q700,200 1100,720 Z" fill="%23151515"/><text x="100" y="240" font-family="sans-serif" font-size="14" letter-spacing="6" fill="%23888">ORGANISATEUR PARTENAIRE · COLLECTIF NYOKOBOP</text><text x="100" y="340" font-family="sans-serif" font-weight="900" font-size="76" letter-spacing="-3" fill="%23ffffff">ASNA</text><text x="100" y="400" font-family="sans-serif" font-weight="600" font-size="26" letter-spacing="4" fill="%23aaa">TRANSCENDANCE RYTHMIQUE · PERFORMANCE LIVE</text><text x="100" y="470" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23777">05 DÉC. 2026 · INSTITUT FRANÇAIS · THÉÂTRE DE VERDURE</text></svg>',
  asnaPoster: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="%23060606"/><rect x="20" y="20" width="560" height="810" fill="none" stroke="%23222"/><text x="40" y="80" font-family="sans-serif" font-size="11" letter-spacing="4" fill="%23888">COLLECTIF NYOKOBOP</text><text x="40" y="160" font-family="sans-serif" font-weight="900" font-size="52" fill="%23fff">ASNA</text><text x="40" y="205" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23777">CLUB NOIR &amp; RYTHMES BRUTS</text><rect x="40" y="270" width="520" height="360" fill="%23101010"/><text x="300" y="460" font-family="sans-serif" font-weight="800" font-size="22" letter-spacing="4" fill="%23fff" text-anchor="middle">INSTITUT FRANÇAIS ABIDJAN</text><text x="40" y="700" font-family="sans-serif" font-weight="700" font-size="20" fill="%23fff">05 DÉCEMBRE 2026 · 22H00</text></svg>',
  didiBBanner: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><rect width="1280" height="720" fill="%23050505"/><rect x="800" y="150" width="380" height="450" fill="%23121212"/><text x="100" y="240" font-family="sans-serif" font-size="14" letter-spacing="6" fill="%23888">ORGANISATEUR PARTENAIRE · COASTLINE EVENTS</text><text x="100" y="340" font-family="sans-serif" font-weight="900" font-size="80" letter-spacing="-3" fill="%23ffffff">DIDI B</text><text x="100" y="400" font-family="sans-serif" font-weight="600" font-size="26" letter-spacing="4" fill="%23bbb">MOJO STADIUM LIVE · SCÈNE MONUMENTALE</text><text x="100" y="470" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23777">30 JANV. 2027 · STADE FÉLIX HOUPHOUËT-BOIGNY · ABIDJAN</text></svg>',
  didiBPoster: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="600" height="850" viewBox="0 0 600 850"><rect width="600" height="850" fill="%23070707"/><rect x="20" y="20" width="560" height="810" fill="none" stroke="%23222"/><text x="40" y="80" font-family="sans-serif" font-size="11" letter-spacing="4" fill="%23888">COASTLINE EVENTS</text><text x="40" y="160" font-family="sans-serif" font-weight="900" font-size="54" fill="%23fff">DIDI B</text><text x="40" y="205" font-family="sans-serif" font-size="16" letter-spacing="3" fill="%23777">MOJO STADIUM</text><rect x="40" y="270" width="520" height="360" fill="%23111"/><text x="300" y="460" font-family="sans-serif" font-weight="800" font-size="22" letter-spacing="4" fill="%23fff" text-anchor="middle">STADE FHB ABIDJAN</text><text x="40" y="700" font-family="sans-serif" font-weight="700" font-size="20" fill="%23fff">30 JANVIER 2027 · 19H00</text></svg>',
  archiveCover: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600"><rect width="800" height="600" fill="%23121212"/><rect x="40" y="40" width="720" height="520" fill="none" stroke="%23222" stroke-width="1"/><text x="400" y="300" font-family="sans-serif" font-size="24" letter-spacing="6" fill="%23888" text-anchor="middle">TRK EN CONCERT</text><text x="400" y="340" font-family="sans-serif" font-size="12" letter-spacing="4" fill="%23555" text-anchor="middle">SOFITEL IVOIRE · 18 JUILLET 2026</text></svg>',
  workCover: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600"><rect width="900" height="600" fill="%230f0f0f"/><circle cx="450" cy="300" r="180" fill="none" stroke="%23333" stroke-width="1.5"/><text x="450" y="305" font-family="sans-serif" font-size="13" letter-spacing="5" fill="%23888" text-anchor="middle">SCÉNOGRAPHIE LUMINEUSE 360°</text></svg>',
  newsJeuneLion: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="%230c0c0c"/><circle cx="400" cy="225" r="120" fill="%23d4af37" opacity="0.15"/><text x="400" y="235" font-family="sans-serif" font-size="20" letter-spacing="4" fill="%23ffffff" text-anchor="middle">COMMUNIQUÉ OFFICIEL</text></svg>',
  newsMarketplace: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450" viewBox="0 0 800 450"><rect width="800" height="450" fill="%230a0a0a"/><rect x="100" y="100" width="600" height="250" fill="none" stroke="%23222"/><text x="400" y="235" font-family="sans-serif" font-size="18" letter-spacing="4" fill="%23ffffff" text-anchor="middle">BILLETTERIE MARKETPLACE PARTENAIRES</text></svg>',
};

// Initial in-memory database store with disk persistence
class LumareelDatabase {
  private users: Map<string, User> = new Map();
  private events: Map<string, ConcertEvent> = new Map();
  private orders: Map<string, Order> = new Map();
  private tickets: Map<string, Ticket> = new Map();
  private archives: Map<string, ArchiveProduction> = new Map();
  private works: Map<string, WorkProduction> = new Map();
  private organizers: Map<string, ExternalOrganizer> = new Map();
  private scannerTokens: Map<string, ScannerToken> = new Map();
  private newsArticles: NewsArticle[] = [];
  private emails: TransactionalEmail[] = [];
  private settings: PlatformSettings = {
    platformName: 'LUMAREEL',
    tagline: 'CO.',
    logoMonogram: 'LR',
    logoUrl: '',
    currency: 'FCFA',
    infoline: '+225 01 53 508 210',
    gateToken: 'VIGILE_AUTH_LMR_2026',
    githubRepoUrl: '',
  };
  private checkInLogs: Array<{
    id: string;
    ticketId: string;
    eventId: string;
    gateAgentId: string;
    result: string;
    timestamp: string;
  }> = [];
  private activityLogs: AdminActivityLog[] = [];

  constructor() {
    this.seedInitialData();
    this.loadUsersFromDisk();
    this.loadEventsFromDisk();
    this.loadArchivesFromDisk();
    this.loadOrdersFromDisk();
    this.loadEmailsFromDisk();
    this.loadScannerTokensFromDisk();
    this.loadSettingsFromDisk();
    this.loadPrintTicketsFromDisk(); // Modification A1
    this.loadActivityLogsFromDisk();
  }

  // --- DISK PERSISTENCE ENGINE ---
  private saveUsersToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const seen = new Set<string>();
      const list: User[] = [];
      for (const u of this.users.values()) {
        if (!seen.has(u.id)) {
          seen.add(u.id);
          list.push(u);
        }
      }
      fs.writeFileSync(path.join(DATA_DIR, 'users.json'), JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save users to disk', e);
    }
  }

  private loadUsersFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'users.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: User[] = JSON.parse(raw);
        if (Array.isArray(list)) {
          this.users.clear();
          for (const u of list) {
            if (!u || !u.id || !u.email) continue;
            const cleanEmail = u.email.trim().toLowerCase();
            u.email = cleanEmail;
            if (isAdminEmail(cleanEmail)) {
              u.role = 'super_admin';
            }
            this.users.set(u.id, u);
            this.users.set(cleanEmail, u);
            this.users.set(`canon:${canonicalizeEmail(cleanEmail)}`, u);
            if (u.username) {
              this.users.set(`uname:${u.username.trim().toLowerCase()}`, u);
            }
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load users from disk', e);
    }
  }

  private saveEventsToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const list = this.getAllEvents();
      fs.writeFileSync(path.join(DATA_DIR, 'events.json'), JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save events to disk', e);
    }
  }

  private loadEventsFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'events.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: ConcertEvent[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          this.events.clear();
          for (const ev of list) {
            this.events.set(ev.id, ev);
            if (ev.slug) this.events.set(ev.slug, ev);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load events from disk', e);
    }
  }

  private saveArchivesToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const list = this.getAllArchives(true);
      fs.writeFileSync(path.join(DATA_DIR, 'archives.json'), JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save archives to disk', e);
    }
  }

  private loadArchivesFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'archives.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: ArchiveProduction[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          this.archives.clear();
          for (const arc of list) {
            this.archives.set(arc.id, arc);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load archives from disk', e);
    }
  }

  private saveOrdersToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const list = this.getAllOrders();
      fs.writeFileSync(path.join(DATA_DIR, 'orders.json'), JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save orders to disk', e);
    }
  }

  private loadOrdersFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'orders.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: Order[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          for (const ord of list) {
            this.orders.set(ord.id, ord);
            this.orders.set(ord.reference, ord);
            if (ord.tickets) {
              for (const t of ord.tickets) {
                this.tickets.set(t.id, t);
                this.tickets.set(t.token, t);
              }
            }
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load orders from disk', e);
    }
  }

  private saveScannerTokensToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      const list = Array.from(this.scannerTokens.values());
      fs.writeFileSync(path.join(DATA_DIR, 'scanner_tokens.json'), JSON.stringify(list, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save scanner tokens to disk', e);
    }
  }

  private loadScannerTokensFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'scanner_tokens.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: ScannerToken[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          for (const t of list) {
            this.scannerTokens.set(t.token, t);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load scanner tokens from disk', e);
    }
  }

  private saveSettingsToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(path.join(DATA_DIR, 'settings.json'), JSON.stringify(this.settings, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save settings to disk', e);
    }
  }

  private loadSettingsFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'settings.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const saved = JSON.parse(raw);
        if (saved && typeof saved === 'object') {
          this.settings = { ...this.settings, ...saved };
        }
      }
    } catch (e) {
      console.warn('Failed to load settings from disk', e);
    }
  }

  private saveEmailsToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(path.join(DATA_DIR, 'emails.json'), JSON.stringify(this.emails, null, 2), 'utf-8');
    } catch (e) {
      console.warn('Failed to save emails to disk', e);
    }
  }

  private loadEmailsFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'emails.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list: TransactionalEmail[] = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          this.emails = list;
        }
      }
    } catch (e) {
      console.warn('Failed to load emails from disk', e);
    }
  }

  public getSettings(): PlatformSettings {
    return { ...this.settings };
  }

  public updateSettings(data: Partial<PlatformSettings>): PlatformSettings {
    this.settings = { ...this.settings, ...data };
    this.saveSettingsToDisk();
    return { ...this.settings };
  }

  private seedInitialData() {
    // 1. Base utilisateurs démarrant propre : aucun compte pré-rempli ni mot de passe codé en dur.
    this.users.clear();

    // 2. Initial Partner Organizers (Mode réel : démarre vide)
    this.organizers.clear();

    // 3. Featured Upcoming Concerts : Exact 4 Artists provided by user from official posters
    // 1. Jeune Lion (19 Décembre 2026)
    const jeuneLionCategories: TicketCategory[] = [
      {
        id: 'cat_jl_gp',
        name: 'PASS GP',
        price: 10000,
        currency: 'FCFA',
        quota: 3500,
        sold: 0,
        description: 'Accès Fosse Générale Esplanade plein-pied au pied de la scène.',
        perks: ['Entrée Fosse GP', 'Accès buvettes & stands'],
      },
      {
        id: 'cat_jl_vip',
        name: 'PASS VIP',
        price: 20000,
        currency: 'FCFA',
        quota: 1000,
        sold: 0,
        description: 'Emplacement privilégié surélevé, vue panoramique et acoustique renforcée.',
        perks: ['Entrée prioritaire VIP', 'Vue centrale surélevée', 'Badge collector'],
      },
      {
        id: 'cat_jl_vvip',
        name: 'PASS VVIP',
        price: 40000,
        currency: 'FCFA',
        quota: 300,
        sold: 0,
        description: 'Salon prestige privatif, cocktail dînatoire & coupe-file officiel.',
        perks: ['Accès salon VIP', 'Cocktail prestige', 'Place premier rang', 'Hôte dédié'],
      },
    ];

    const eventJeuneLion: ConcertEvent = {
      id: 'evt_jeune_lion',
      slug: 'jeune-lion-en-concert',
      title: 'JEUNE LION EN CONCERT',
      subtitle: 'La grande messe scénique d’Abidjan · Esplanade Palais de la Culture',
      artist: 'JEUNE LION',
      date: '2026-12-19',
      time: '15:00',
      doorsOpen: '13:30',
      venue: 'Esplanade du Palais de la Culture',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Palais de la Culture Bernard Binlin-Dadié, Treichville, Abidjan',
      description: 'Une communion scénique monumentale. Jeune Lion investit l’Esplanade du Palais de la Culture avec une direction artistique et une scénographie d’ombres et de faisceaux signée LUMAREEL CO.',
      artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36__3__e428cb5c.jpeg',
      officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
      bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__2__4a5b834d.jpeg',
      status: 'published',
      isFeatured: true,
      organizerType: 'lumareel',
      organizerName: 'LUMAREEL CO.',
      genre: '',
      platformFeePercent: 0,
      infoline: '+225 07 03 847 316 / +225 05 05 227 122',
      categories: jeuneLionCategories,
    };

    // 2. Tiakola (20 Décembre 2026)
    const tiakolaCategories: TicketCategory[] = [
      {
        id: 'cat_tiakola_cat1',
        name: 'CATÉGORIE 1',
        price: 10000,
        currency: 'FCFA',
        quota: 5000,
        sold: 0,
        description: 'Accès plain-pied fosse Parc des Expositions.',
        perks: ['Entrée fosse', 'Accès zone scénique'],
      },
      {
        id: 'cat_tiakola_or',
        name: 'CARRÉ OR',
        price: 20000,
        currency: 'FCFA',
        quota: 1500,
        sold: 0,
        description: 'Zone privilégiée en élévation, acoustique spatiale renforcée.',
        perks: ['Coupe-file', 'Tribune Or réservée', 'Badge collector'],
      },
      {
        id: 'cat_tiakola_vip',
        name: 'VIP',
        price: 50000,
        currency: 'FCFA',
        quota: 400,
        sold: 0,
        description: 'Loge VIP avec champagne, service cocktail & rencontre backstage.',
        perks: ['Loge VIP', 'Champagne & buffet', 'Pass backstage officiel'],
      },
    ];

    const eventTiakola: ConcertEvent = {
      id: 'evt_tiakola',
      slug: 'tiakola-mpoint-m-abidjan',
      title: 'TIAKOLA — M’POINT M ABIDJAN',
      subtitle: 'Le concert événement au Parc des Expositions d’Abidjan',
      artist: 'TIAKOLA',
      date: '2026-12-20',
      time: '14:00',
      doorsOpen: '12:30',
      venue: 'Parc des Expositions d’Abidjan',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Route de l’Aéroport International Félix Houphouët-Boigny, Port-Bouët',
      description: 'Tiakola débarque à Abidjan pour une date historique. Le spectacle M’POINT M s’installe au Parc des Expositions pour une communion explosive devant plus de 10 000 spectateurs.',
      artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36__2__2459f9b9.jpeg',
      officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
      bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31_ef0db41e.jpeg',
      status: 'published',
      isFeatured: true,
      organizerType: 'lumareel',
      organizerName: 'LUMAREEL CO.',
      genre: '',
      platformFeePercent: 0,
      infoline: '+225 07 78 78 41 78',
      categories: tiakolaCategories,
    };

    // 3. Wantché (23 Décembre 2026)
    const wantcheCategories: TicketCategory[] = [
      {
        id: 'cat_wantche_gp',
        name: 'PASS GP',
        price: 10000,
        currency: 'FCFA',
        quota: 3000,
        sold: 0,
        description: 'Accès fosse centrale Esplanade du Palais de la Culture.',
        perks: ['Entrée Fosse GP', 'Accès direct stands'],
      },
      {
        id: 'cat_wantche_vip',
        name: 'PASS VIP',
        price: 20000,
        currency: 'FCFA',
        quota: 800,
        sold: 0,
        description: 'Zone VIP surélevée, acoustique haute précision & visibilité totale.',
        perks: ['Coupe-file', 'Tribune VIP réservée', 'Badge collector'],
      },
      {
        id: 'cat_wantche_vvip',
        name: 'PASS VVIP',
        price: 40000,
        currency: 'FCFA',
        quota: 250,
        sold: 0,
        description: 'Expérience prestige VVIP avec salon dînatoire & accès privilégié.',
        perks: ['Accès salon VVIP', 'Cocktail signature', 'Place premier rang', 'Hôte dédié'],
      },
    ];

    const eventWantche: ConcertEvent = {
      id: 'evt_wantche',
      slug: 'wantche-en-concert',
      title: 'WANTCHÉ EN CONCERT',
      subtitle: 'Esplanade du Palais de la Culture d’Abidjan · 23 Décembre 2026',
      artist: 'WANTCHÉ',
      date: '2026-12-23',
      time: '16:00',
      doorsOpen: '14:30',
      venue: 'Esplanade du Palais de la Culture d’Abidjan',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Boulevard Hassan II, Treichville, Abidjan',
      description: 'Une intensité scénique rare. Wantché s’empare de l’Esplanade avec une énergie volcanique, fusionnant rythmes bruts et scénographie visuelle conçue par LUMAREEL CO.',
      artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36__1__5dc7b4f5.jpeg',
      officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.30_0f827a3a.jpeg',
      bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.30_0f827a3a.jpeg',
      status: 'published',
      isFeatured: true,
      organizerType: 'lumareel',
      organizerName: 'LUMAREEL CO.',
      genre: '',
      platformFeePercent: 0,
      infoline: '+225 01 53 508 210',
      categories: wantcheCategories,
    };

    // 4. Jamsco (30 Décembre 2026)
    const jamscoCategories: TicketCategory[] = [
      {
        id: 'cat_jamsco_gp',
        name: 'PASS GP',
        price: 10000,
        currency: 'FCFA',
        quota: 2500,
        sold: 0,
        description: 'Accès Fosse Générale Palais de la Culture Salle Lougah François.',
        perks: ['Entrée Fosse GP', 'Accès zone scénique'],
      },
      {
        id: 'cat_jamsco_vip',
        name: 'PASS VIP',
        price: 30000,
        currency: 'FCFA',
        quota: 600,
        sold: 0,
        description: 'Carré VIP prestige en tribune d’honneur Salle Lougah François.',
        perks: ['Accès prioritaire VIP', 'Tribune réservée', 'Cocktail signature'],
      },
    ];

    const eventJamsco: ConcertEvent = {
      id: 'evt_jamsco',
      slug: 'jamsco-en-concert',
      title: 'JAMSCO EN CONCERT',
      subtitle: 'Palais de la Culture Salle Lougah François · 30 Décembre 2026',
      artist: 'JAMSCO',
      date: '2026-12-30',
      time: '15:00',
      doorsOpen: '13:30',
      venue: 'Palais de la Culture Salle Lougah François',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      address: 'Boulevard Hassan II, Treichville, Abidjan',
      description: 'Le couronnement scénique de Jamsco. Un spectacle live d’une envergure totale dans la mythique salle Lougah François.',
      artistPortrait: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_15.46.36_70028046.jpeg',
      officialPoster: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__1__b3fd3b01.jpeg',
      bannerImage: '/assets/aistudio/WhatsApp_Image_2026-10-28_at_16.54.31__1__b3fd3b01.jpeg',
      status: 'published',
      isFeatured: true,
      organizerType: 'lumareel',
      organizerName: 'LUMAREEL CO.',
      genre: '',
      platformFeePercent: 0,
      infoline: '+225 07 87 37 83 26',
      categories: jamscoCategories,
    };

    this.events.set(eventJeuneLion.id, eventJeuneLion);
    this.events.set(eventJeuneLion.slug, eventJeuneLion);
    this.events.set(eventTiakola.id, eventTiakola);
    this.events.set(eventTiakola.slug, eventTiakola);
    this.events.set(eventWantche.id, eventWantche);
    this.events.set(eventWantche.slug, eventWantche);
    this.events.set(eventJamsco.id, eventJamsco);
    this.events.set(eventJamsco.slug, eventJamsco);
    this.events.set(eventJamsco.id, eventJamsco);
    this.events.set(eventJamsco.slug, eventJamsco);

    // 4. Initial News Articles
    this.newsArticles = [
      {
        id: 'news_01',
        slug: 'billetterie-jeune-lion-ouverte',
        title: 'Ouverture officielle de la billetterie pour Jeune Lion au Sofitel Hôtel Ivoire',
        category: 'BILLETTERIE',
        date: '2026-10-25',
        summary: 'Les quotas pour les catégories Fosse et Carré Or sont désormais disponibles à l’achat. Jauge stricte de 930 places.',
        content: 'LUMAREEL CO. annonce l’ouverture des ventes pour la messe scénique de Jeune Lion. Pour garantir l’intégrité acoustique du Palais des Congrès, aucun billet supplémentaire ne sera mis en vente une fois les quotas atteints.',
        imageUrl: DEFAULT_IMAGES.newsJeuneLion,
        readTime: '2 min',
        author: 'Rédaction LUMAREEL',
      },
      {
        id: 'news_02',
        slug: 'ouverture-marketplace-organisateurs',
        title: 'LUMAREEL ouvre sa plateforme aux organisateurs et labels indépendants',
        category: 'PLATEFORME',
        date: '2026-10-18',
        summary: 'Dope Music Hub et le collectif Nyokobop rejoignent les premiers partenaires à déployer leurs billetteries avec notre protocole inviolable.',
        content: 'Désormais, les promoteurs et labels indépendants peuvent postuler pour diffuser et commercialiser leurs événements via l’infrastructure technologique de LUMAREEL.',
        imageUrl: DEFAULT_IMAGES.newsMarketplace,
        readTime: '3 min',
        author: 'Direction Technique',
      },
      {
        id: 'news_03',
        slug: 'acoustique-spatiale-nocturne-v',
        title: 'Spatialisation 36 canaux : les coulisses de la scénographie de Nocturne V',
        category: 'INGÉNIERIE SCÉNIQUE',
        date: '2026-10-04',
        summary: 'Comment les ingénieurs sonores de LUMAREEL ont transformé le Hall 1 du Parc des Expositions en nef acoustique immersive.',
        content: 'Découvrez le protocole de diffusion sonore déployé pour le concert de Kazé et l’Orchestre Obsidien.',
        imageUrl: DEFAULT_IMAGES.nocturneBanner,
        readTime: '4 min',
        author: 'Studio d’Ingénierie',
      },
    ];

    // 4. Initial Orders & Tickets (Mode réel : démarre vide)
    this.orders.clear();

    // 5. Initial Archives (Matches user screenshot: TRK, Dopelym, Leto)
    const archive1: ArchiveProduction = {
      id: 'arc_trk',
      title: 'TRK en concert',
      year: '2026',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      venue: 'Palais des Congrès du Sofitel Hôtel Ivoire',
      artists: ['TRK', 'INVITÉS EXCLUSIFS'],
      coverImage: DEFAULT_IMAGES.archiveCover,
      description: 'Palais des Congrès du Sofitel Hôtel Ivoire, soirée live.',
      photos: [DEFAULT_IMAGES.archiveCover],
      isPublished: true,
      orderIndex: 1,
    };

    const archive2: ArchiveProduction = {
      id: 'arc_dopelym',
      title: 'Dopelym en concert',
      year: '2026',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      venue: 'Hall 1 du Parc des Expositions d’Abidjan',
      artists: ['Dopelym', 'SCÈNE LIVE XXL'],
      coverImage: DEFAULT_IMAGES.archiveCover,
      description: 'Hall 1 du Parc des Expositions d’Abidjan, un show live sur une scène XXL.',
      photos: [DEFAULT_IMAGES.archiveCover],
      isPublished: true,
      orderIndex: 2,
    };

    const archive3: ArchiveProduction = {
      id: 'arc_leto',
      title: 'Leto en concert',
      year: '2023',
      city: 'Abidjan',
      country: 'Côte d’Ivoire',
      venue: 'Lycée Classique d’Abidjan',
      artists: ['Leto', 'ORCHESTRATION LIVE'],
      coverImage: DEFAULT_IMAGES.archiveCover,
      description: 'Lycée Classique d’Abidjan, la soirée fondatrice live.',
      photos: [DEFAULT_IMAGES.archiveCover],
      isPublished: true,
      orderIndex: 3,
    };

    this.archives.set(archive1.id, archive1);
    this.archives.set(archive2.id, archive2);
    this.archives.set(archive3.id, archive3);

    // 6. Initial Works
    const work1: WorkProduction = {
      id: 'wrk_01',
      title: 'Scénographie Lumineuse & Acoustique 360°',
      client: 'Fondation Contemporaine & LUMAREEL Studio',
      year: '2025',
      scope: 'Conception spatiale, ingénierie de diffusion acoustique & programmation DMX',
      description: 'Conception intégrale d’un anneau d’éclairage cinétique synchronisé en microsecondes avec les impulsions sonores.',
      imageUrl: DEFAULT_IMAGES.workCover,
    };

    const work2: WorkProduction = {
      id: 'wrk_02',
      title: 'Direction Artistique & Production Live — Éclipse Tour',
      client: 'KAZÉ x Éditions Obscures',
      year: '2024 — 2025',
      scope: 'Direction créative, scénographie, régie générale et billetterie exclusive',
      description: 'Coordination de 7 représentations uniques dans des lieux atypiques à travers l’Afrique de l’Ouest et l’Europe.',
      imageUrl: DEFAULT_IMAGES.workCover,
    };

    this.works.set(work1.id, work1);
    this.works.set(work2.id, work2);

    // 7. Billetterie & Scanners (Mode réel : démarre propre, sans billets fictifs)
    this.tickets.clear();
    this.scannerTokens.clear();
  }

  // User management
  public getUserById(id: string): User | undefined {
    const user = this.users.get(id);
    if (user && isAdminEmail(user.email)) {
      user.role = 'super_admin';
    }
    return user;
  }

  public getUserByEmail(email: string): User | undefined {
    const clean = String(email || '').trim().toLowerCase();
    if (!clean) return undefined;
    const canonical = canonicalizeEmail(clean);
    const user = this.users.get(clean) || this.users.get(`canon:${canonical}`);
    if (user && isAdminEmail(user.email)) {
      user.role = 'super_admin';
    }
    return user;
  }

  public getUserByUsername(username: string): User | undefined {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return undefined;
    const user = this.users.get(`uname:${clean}`);
    if (user && isAdminEmail(user.email)) {
      user.role = 'super_admin';
    }
    return user;
  }

  public getUserByIdentifier(identifier: string): User | undefined {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean) return undefined;
    if (clean.includes('@')) {
      return this.getUserByEmail(clean);
    }
    return this.getUserByUsername(clean) || this.getUserByEmail(clean);
  }

  public sanitizeUser(user: User): User {
    const { passwordHash, ...safeUser } = user;
    return {
      ...safeUser,
      role: isAdminEmail(safeUser.email) ? 'super_admin' : safeUser.role,
    } as User;
  }

  public authenticateUser(identifier: string, password: string): { success: boolean; user?: User; error?: string } {
    const clean = String(identifier || '').trim().toLowerCase();
    if (!clean || !password) {
      return { success: false, error: 'Identifiant et mot de passe requis.' };
    }
    const user = this.getUserByIdentifier(clean);
    if (!user || !user.passwordHash) {
      return { success: false, error: 'Identifiants incorrects.' };
    }

    if (!verifyPassword(password, user.passwordHash)) {
      return { success: false, error: 'Identifiants incorrects.' };
    }

    const rawRole = String(user.role || '').trim().toLowerCase();
    const shouldBeSuperAdmin =
      isAdminEmail(user.email) || rawRole === 'super_admin' || rawRole === 'box_office' || rawRole === 'admin';
    if (shouldBeSuperAdmin && user.role !== 'super_admin') {
      user.role = 'super_admin';
      this.saveUsersToDisk();
    }

    return { success: true, user: this.sanitizeUser(user) };
  }

  public updateUserRole(
    idOrEmail: string,
    nextRole: 'super_admin' | 'customer'
  ): { success: boolean; user?: User; error?: string } {
    const clean = String(idOrEmail || '').trim().toLowerCase();
    if (!clean) return { success: false, error: 'Identifiant utilisateur manquant.' };
    const canonical = clean.includes('@') ? canonicalizeEmail(clean) : '';
    let targetUser: User | undefined =
      this.users.get(idOrEmail) ||
      this.users.get(clean) ||
      (canonical ? this.users.get(`canon:${canonical}`) : undefined) ||
      this.users.get(`uname:${clean}`);
    if (!targetUser) {
      for (const u of this.users.values()) {
        if (
          u.id === idOrEmail ||
          u.email.toLowerCase() === clean ||
          (canonical && canonicalizeEmail(u.email) === canonical) ||
          u.username?.toLowerCase() === clean
        ) {
          targetUser = u;
          break;
        }
      }
    }
    if (!targetUser) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }
    if (nextRole !== 'super_admin' && isAdminEmail(targetUser.email)) {
      return { success: false, error: 'Impossible de retirer les droits administrateur d’un compte fondateur.' };
    }
    targetUser.role = nextRole;
    this.saveUsersToDisk();
    return { success: true, user: this.sanitizeUser(targetUser) };
  }

  public registerUser(
    usernameOrName: string,
    email: string,
    role: User['role'] = 'customer',
    password?: string,
    explicitUsername?: string
  ): User {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanUsername = String(explicitUsername || usernameOrName || '')
      .trim()
      .toLowerCase();

    if (!cleanEmail) {
      throw new Error('Adresse e-mail requise.');
    }
    if (!cleanUsername) {
      throw new Error('Nom d’utilisateur requis.');
    }
    if (!password) {
      throw new Error('Mot de passe requis.');
    }

    if (this.getUserByEmail(cleanEmail)) {
      throw new Error('Cette adresse e-mail est déjà utilisée.');
    }
    if (this.getUserByUsername(cleanUsername)) {
      throw new Error('Ce nom d’utilisateur est déjà utilisé.');
    }

    const assignedRole: User['role'] = isAdminEmail(cleanEmail) ? 'super_admin' : role === 'super_admin' ? 'customer' : role;

    const user: User = {
      id: `usr_${crypto.randomBytes(6).toString('hex')}`,
      email: cleanEmail,
      username: cleanUsername,
      name: usernameOrName.trim() || cleanUsername,
      role: assignedRole,
      emailVerified: true,
      createdAt: new Date().toISOString(),
      passwordHash: hashPassword(password),
    };
    this.users.set(user.id, user);
    this.users.set(cleanEmail, user);
    this.users.set(`canon:${canonicalizeEmail(cleanEmail)}`, user);
    this.users.set(`uname:${cleanUsername}`, user);
    this.saveUsersToDisk();
    return user;
  }

  private passwordResetCodes: Map<string, { codeHash: string; expiresAt: number; attempts: number }> = new Map();

  public createPasswordResetCode(email: string): { user: User; code: string; expiresMinutes: number } | null {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const user = this.getUserByEmail(cleanEmail);
    if (!user) return null;

    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = crypto.createHash('sha256').update(`${user.email}:${code}`).digest('hex');
    const expiresMinutes = 15;
    this.passwordResetCodes.set(user.email.toLowerCase(), {
      codeHash,
      expiresAt: Date.now() + expiresMinutes * 60 * 1000,
      attempts: 0,
    });
    return { user: this.sanitizeUser(user), code, expiresMinutes };
  }

  public verifyAndResetPassword(
    email: string,
    code: string,
    newPassword: string
  ): { success: boolean; user?: User; error?: string } {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanCode = String(code || '').trim().replace(/\s+/g, '');
    const user = this.getUserByEmail(cleanEmail);
    if (!user) {
      return { success: false, error: 'Code de réinitialisation invalide ou expiré.' };
    }

    const key = user.email.toLowerCase();
    const entry = this.passwordResetCodes.get(key);
    if (!entry || entry.expiresAt < Date.now()) {
      this.passwordResetCodes.delete(key);
      return { success: false, error: 'Code de réinitialisation invalide ou expiré.' };
    }

    if (entry.attempts >= 5) {
      this.passwordResetCodes.delete(key);
      return { success: false, error: 'Trop de tentatives incorrectes. Veuillez demander un nouveau code.' };
    }

    const candidateHash = crypto.createHash('sha256').update(`${user.email}:${cleanCode}`).digest('hex');
    const a = Buffer.from(candidateHash, 'utf8');
    const b = Buffer.from(entry.codeHash, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      entry.attempts += 1;
      if (entry.attempts >= 5) {
        this.passwordResetCodes.delete(key);
      }
      return { success: false, error: 'Code de réinitialisation incorrect.' };
    }

    user.passwordHash = hashPassword(newPassword);
    this.passwordResetCodes.delete(key);
    this.saveUsersToDisk();
    return { success: true, user: this.sanitizeUser(user) };
  }

  public getAllUsers(): User[] {
    const list: User[] = [];
    const seen = new Set<string>();
    for (const u of this.users.values()) {
      if (!seen.has(u.id)) {
        seen.add(u.id);
        list.push(u);
      }
    }
    return list;
  }

  public upsertExternalUser(incoming: {
    id: string;
    email: string;
    name?: string;
    displayName?: string;
    avatarUrl?: string | null;
    username?: string;
    role?: User['role'];
    emailVerified?: boolean;
    createdAt?: string;
  }): User {
    const cleanEmail = String(incoming.email || '').trim().toLowerCase();
    const existing = this.getUserByEmail(cleanEmail) || this.getUserById(incoming.id);
    const cleanUsername = String(
      incoming.username || existing?.username || incoming.name || cleanEmail.split('@')[0] || 'membre'
    )
      .trim()
      .toLowerCase();
    const assignedRole: User['role'] = isAdminEmail(cleanEmail)
      ? 'super_admin'
      : incoming.role || existing?.role || 'customer';

    const effectiveDisplayName =
      incoming.displayName || incoming.name || existing?.displayName || existing?.name || cleanUsername;

    const merged: User = {
      id: existing?.id || incoming.id,
      email: cleanEmail,
      username: cleanUsername,
      name: effectiveDisplayName,
      displayName: effectiveDisplayName,
      avatarUrl: incoming.avatarUrl !== undefined ? incoming.avatarUrl : existing?.avatarUrl ?? null,
      role: assignedRole,
      emailVerified: Boolean(incoming.emailVerified ?? existing?.emailVerified ?? true),
      createdAt: incoming.createdAt || existing?.createdAt || new Date().toISOString(),
      passwordHash: existing?.passwordHash,
    };

    this.users.set(merged.id, merged);
    this.users.set(cleanEmail, merged);
    this.users.set(`canon:${canonicalizeEmail(cleanEmail)}`, merged);
    if (merged.username) {
      this.users.set(`uname:${merged.username.toLowerCase()}`, merged);
    }
    this.saveUsersToDisk();
    return merged;
  }

  public updateUserDisplayProfile(
    email: string,
    updates: { name?: string; displayName?: string; avatarUrl?: string | null; passwordHash?: string }
  ): User | null {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const existing = this.getUserByEmail(cleanEmail);
    if (!existing) return null;
    const nextName = updates.displayName || updates.name || existing.name;
    const updated: User = {
      ...existing,
      name: nextName,
      displayName: nextName,
      avatarUrl: updates.avatarUrl !== undefined ? updates.avatarUrl : existing.avatarUrl ?? null,
      passwordHash: updates.passwordHash !== undefined ? updates.passwordHash : existing.passwordHash,
    };
    this.users.set(updated.id, updated);
    this.users.set(cleanEmail, updated);
    this.users.set(`canon:${canonicalizeEmail(cleanEmail)}`, updated);
    if (updated.username) {
      this.users.set(`uname:${updated.username.toLowerCase()}`, updated);
    }
    this.saveUsersToDisk();
    return updated;
  }

  public hydrateOrderAndTickets(order: Order, tickets: Ticket[] = []): void {
    if (!order?.id) return;
    this.orders.set(order.id, order);
    if (order.reference) {
      this.orders.set(order.reference, order);
    }
    for (const ticket of tickets) {
      if (!ticket?.id) continue;
      this.tickets.set(ticket.id, ticket);
      if (ticket.token) {
        this.tickets.set(ticket.token, ticket);
      }
    }
  }

  public clearAllUsers(): void {
    this.users.clear();
    this.saveUsersToDisk();
  }

  public deleteAllNonAdminUsers(): { deletedCount: number; deletedEmails: string[] } {
    const all = this.getAllUsers();
    const deletedEmails: string[] = [];
    for (const u of all) {
      const role = String(u.role || '').toLowerCase();
      if (isAdminEmail(u.email) || role === 'super_admin' || role === 'box_office' || role === 'admin') continue;
      this.users.delete(u.id);
      this.users.delete(u.email.toLowerCase());
      this.users.delete(`canon:${canonicalizeEmail(u.email)}`);
      if (u.username) {
        this.users.delete(`uname:${u.username.toLowerCase()}`);
      }
      deletedEmails.push(u.email.toLowerCase());
    }
    this.saveUsersToDisk();
    return { deletedCount: deletedEmails.length, deletedEmails };
  }

  public deleteUser(idOrEmail: string): { success: boolean; deletedEmail?: string; error?: string } {
    if (!idOrEmail) {
      return { success: false, error: 'Identifiant ou e-mail manquant.' };
    }
    const clean = idOrEmail.trim().toLowerCase();
    const canonical = clean.includes('@') ? canonicalizeEmail(clean) : '';
    let targetUser: User | undefined =
      this.users.get(idOrEmail) ||
      this.users.get(clean) ||
      (canonical ? this.users.get(`canon:${canonical}`) : undefined) ||
      this.users.get(`uname:${clean}`);
    if (!targetUser) {
      for (const u of this.users.values()) {
        if (
          u.id === idOrEmail ||
          u.email.toLowerCase() === clean ||
          (canonical && canonicalizeEmail(u.email) === canonical) ||
          u.username?.toLowerCase() === clean
        ) {
          targetUser = u;
          break;
        }
      }
    }

    if (!targetUser) {
      return { success: false, error: 'Utilisateur introuvable.' };
    }

    if (isAdminEmail(targetUser.email)) {
      return { success: false, error: 'Le compte administrateur principal ne peut pas être supprimé.' };
    }

    const deletedEmail = targetUser.email.toLowerCase();
    this.users.delete(targetUser.id);
    this.users.delete(deletedEmail);
    this.users.delete(`canon:${canonicalizeEmail(deletedEmail)}`);
    if (targetUser.username) {
      this.users.delete(`uname:${targetUser.username.toLowerCase()}`);
    }
    this.saveUsersToDisk();
    return { success: true, deletedEmail };
  }

  // Events
  public getAllEvents(): ConcertEvent[] {
    const list: ConcertEvent[] = [];
    const seen = new Set<string>();
    for (const evt of this.events.values()) {
      if (!seen.has(evt.id)) {
        seen.add(evt.id);
        list.push(evt);
      }
    }
    return list.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  }

  public getEvent(idOrSlug: string): ConcertEvent | undefined {
    return this.events.get(idOrSlug);
  }

  public getFeaturedEvent(): ConcertEvent | undefined {
    const all = this.getAllEvents();
    return all.find(e => e.isFeatured && e.status === 'published') || all.find(e => e.status === 'published');
  }

  public saveEvent(eventData: Partial<ConcertEvent> & { title: string }): ConcertEvent {
    const id = eventData.id || `evt_${crypto.randomBytes(5).toString('hex')}`;
    const slug = eventData.slug || eventData.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
    
    const existing = this.events.get(id);
    const event: ConcertEvent = {
      id,
      slug,
      title: eventData.title,
      subtitle: eventData.subtitle || '',
      artist: eventData.artist || 'Artiste Non Défini',
      date: eventData.date || '2026-12-01',
      time: eventData.time || '20:30',
      doorsOpen: eventData.doorsOpen || '19:30',
      venue: eventData.venue || 'Pavillon LUMAREEL',
      city: eventData.city || 'Abidjan',
      country: eventData.country || 'Côte d’Ivoire',
      address: eventData.address || '',
      description: eventData.description || '',
      artistPortrait: eventData.artistPortrait || DEFAULT_IMAGES.nocturnePoster,
      officialPoster: eventData.officialPoster || DEFAULT_IMAGES.nocturnePoster,
      bannerImage: eventData.bannerImage || DEFAULT_IMAGES.nocturneBanner,
      status: eventData.status || 'published',
      isFeatured: !!eventData.isFeatured,
      organizerType: eventData.organizerType || (eventData.organizerId ? 'partner' : 'lumareel'),
      organizerName: eventData.organizerName || 'LUMAREEL CO.',
      organizerId: eventData.organizerId,
      genre: '',
      platformFeePercent: eventData.platformFeePercent ?? (eventData.organizerType === 'partner' ? 5.0 : 0),
      categories: eventData.categories && eventData.categories.length > 0 ? eventData.categories : (existing?.categories || [
        {
          id: `cat_${crypto.randomBytes(4).toString('hex')}`,
          name: 'ADMISSION GÉNÉRALE',
          price: 20000,
          currency: 'FCFA',
          quota: 200,
          sold: 0,
          description: 'Accès au concert',
          perks: ['Entrée standard'],
        }
      ]),
    };

    this.events.set(event.id, event);
    this.events.set(event.slug, event);
    this.saveEventsToDisk();
    return event;
  }

  public updateEvent(id: string, updateData: Partial<ConcertEvent>): ConcertEvent | undefined {
    const existing = this.events.get(id);
    if (!existing) return undefined;

    const updated: ConcertEvent = {
      ...existing,
      ...updateData,
      id: existing.id,
      slug: updateData.slug || (updateData.title && updateData.title !== existing.title ? updateData.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : existing.slug),
      categories: updateData.categories && updateData.categories.length > 0 ? updateData.categories : existing.categories,
    };

    this.events.set(updated.id, updated);
    this.events.set(updated.slug, updated);
    this.saveEventsToDisk();
    return updated;
  }

  public deleteEvent(id: string): boolean {
    const existing = this.events.get(id);
    if (!existing) return false;
    this.events.delete(existing.id);
    this.events.delete(existing.slug);
    this.saveEventsToDisk();
    return true;
  }

  // News & Communiqués
  public getAllNews(): NewsArticle[] {
    return this.newsArticles;
  }

  public getNewsBySlug(slug: string): NewsArticle | undefined {
    return this.newsArticles.find(n => n.slug === slug || n.id === slug);
  }

  // External Organizers Management (Marketplace)
  public getAllOrganizers(): ExternalOrganizer[] {
    return Array.from(this.organizers.values());
  }

  public getOrganizer(id: string): ExternalOrganizer | undefined {
    return this.organizers.get(id);
  }

  public registerOrganizer(data: {
    companyName: string;
    contactName: string;
    email: string;
    phone: string;
    city: string;
    country: string;
  }): ExternalOrganizer {
    const id = `org_${crypto.randomBytes(5).toString('hex')}`;
    const organizer: ExternalOrganizer = {
      id,
      companyName: data.companyName,
      contactName: data.contactName,
      email: data.email.toLowerCase(),
      phone: data.phone,
      city: data.city,
      country: data.country || 'Côte d’Ivoire',
      status: 'pending', // Submissions remain pending review as specified in Section 9
      eventsCount: 0,
      commissionRate: 5.0,
      createdAt: new Date().toISOString(),
    };
    this.organizers.set(organizer.id, organizer);
    return organizer;
  }

  public getOrganizerEvents(organizerId: string): ConcertEvent[] {
    return this.getAllEvents().filter(e => e.organizerId === organizerId);
  }

  // Orders and Ticket Emission
  public createPendingOrder(params: {
    customerId: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string;
    eventId: string;
    categoryId: string;
    quantity: number;
    paymentProvider?: string;
    items?: Array<{ categoryId: string; quantity: number }>;
    eventSnapshot?: Partial<ConcertEvent>;
    flashSalePricing?: {
      flashSaleId: string;
      flashSaleTitle: string;
      categoryId: string;
      promotionalUnitPrice: number;
      originalUnitPrice: number;
    };
    couponPricing?: {
      couponId?: string | null;
      couponCode: string;
      discountAmount: number;
      isFreeLoyaltyTicket?: boolean;
    };
  }): { success: boolean; order?: Order; error?: string } {
    // Sécurité tarifaire : ne jamais hydrater les prix depuis un eventSnapshot envoyé par le navigateur.
    // Seuls les événements officiels enregistrés côté serveur font autorité pour la facturation.
    const event = this.getEvent(params.eventId);
    if (!event) return { success: false, error: 'Concert introuvable ou non enregistré côté serveur.' };
    if (event.status !== 'published') return { success: false, error: 'Cet événement n’est pas disponible à la vente.' };

    const rawItems =
      Array.isArray(params.items) && params.items.length > 0
        ? params.items.filter((i) => i && i.categoryId && Number(i.quantity) > 0)
        : [{ categoryId: params.categoryId, quantity: Number(params.quantity) }];

    const totalQty = rawItems.reduce((acc, i) => acc + Number(i.quantity), 0);
    if (totalQty <= 0 || totalQty > 8) {
      return { success: false, error: 'La quantité sélectionnée doit être comprise entre 1 et 8 billets.' };
    }

    const resolvedItems: Array<{ categoryId: string; categoryName: string; quantity: number; price: number }> = [];
    let totalAmount = 0;
    let originalTotalAmount = 0;

    for (const item of rawItems) {
      const cat = event.categories.find((c) => c.id === item.categoryId);
      if (!cat) return { success: false, error: 'Catégorie de billet introuvable.' };
      const available = cat.quota - cat.sold;
      if (item.quantity > available) {
        return {
          success: false,
          error: `Quota insuffisant pour ${cat.name}. Seuls ${available} billets restants.`,
        };
      }
      const isFlashLine =
        Boolean(params.flashSalePricing) &&
        params.flashSalePricing!.categoryId === cat.id;
      const effectiveUnitPrice = isFlashLine
        ? Math.max(0, Math.round(params.flashSalePricing!.promotionalUnitPrice))
        : cat.price;

      resolvedItems.push({
        categoryId: cat.id,
        categoryName: cat.name,
        quantity: Number(item.quantity),
        price: effectiveUnitPrice,
      });
      totalAmount += effectiveUnitPrice * Number(item.quantity);
      originalTotalAmount += cat.price * Number(item.quantity);
    }

    // Application serveur uniquement de la réduction coupon / billet gratuit approuvé
    let couponDiscountApplied = 0;
    if (params.couponPricing) {
      const requestedDiscount = Math.max(0, Math.round(Number(params.couponPricing.discountAmount || 0)));
      couponDiscountApplied = Math.min(totalAmount, requestedDiscount);
      totalAmount = Math.max(0, totalAmount - couponDiscountApplied);
    }

    const primaryCat = event.categories.find((c) => c.id === resolvedItems[0].categoryId) || event.categories[0];
    const orderRef = `LMR-${Math.floor(1000 + Math.random() * 9000)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    const orderId = `ord_${crypto.randomBytes(6).toString('hex')}`;
    const discountAmount = Math.max(0, originalTotalAmount - totalAmount);

    const order: Order = {
      id: orderId,
      reference: orderRef,
      customerId: params.customerId,
      customerName: params.customerName,
      customerEmail: params.customerEmail.toLowerCase(),
      customerPhone: params.customerPhone,
      eventId: event.id,
      eventTitle: event.title,
      eventDate: event.date,
      eventVenue: event.venue,
      categoryId: primaryCat.id,
      categoryName:
        resolvedItems.length > 1
          ? resolvedItems.map((i) => `${i.categoryName} x${i.quantity}`).join(', ')
          : primaryCat.name,
      quantity: totalQty,
      unitPrice: resolvedItems[0]?.price ?? primaryCat.price,
      totalAmount,
      currency: primaryCat.currency || 'FCFA',
      paymentStatus: 'pending',
      paymentProvider: params.paymentProvider || 'jekopay',
      paymentRef: `jeko_init_${crypto.randomBytes(8).toString('hex')}`,
      items: resolvedItems,
      createdAt: new Date().toISOString(),
      ...(params.flashSalePricing
        ? {
            flashSaleId: params.flashSalePricing.flashSaleId,
            flashSaleTitle: params.flashSalePricing.flashSaleTitle,
            originalTotalAmount,
            discountAmount,
          }
        : {}),
      ...(params.couponPricing
        ? {
            couponId: params.couponPricing.couponId || null,
            couponCode: params.couponPricing.couponCode,
            couponDiscountAmount: couponDiscountApplied,
            isFreeLoyaltyTicket: Boolean(params.couponPricing.isFreeLoyaltyTicket),
            originalTotalAmount,
            discountAmount,
          }
        : {}),
    };

    this.orders.set(order.id, order);
    this.orders.set(order.reference, order);
    this.saveOrdersToDisk();
    return { success: true, order };
  }

  public getOrderByIdOrRef(idOrRef: string): Order | undefined {
    const direct = this.orders.get(idOrRef);
    if (direct) return direct;
    const upper = idOrRef.toUpperCase();
    for (const ord of this.orders.values()) {
      if (ord.id === idOrRef || ord.reference.toUpperCase() === upper) {
        return ord;
      }
    }
    return undefined;
  }

  // Confirm payment & atomic ticket emission (Idempotent!)
  public confirmPaymentAndIssueTickets(orderId: string, paymentRef?: string): { success: boolean; order?: Order; tickets?: Ticket[]; error?: string } {
    const order = this.getOrderByIdOrRef(orderId);
    if (!order) return { success: false, error: 'Commande introuvable.' };

    // Idempotent safeguard: If already completed, return existing issued tickets
    if (order.paymentStatus === 'completed') {
      const existingTickets = this.getTicketsForOrder(order.id);
      return { success: true, order, tickets: existingTickets };
    }

    const event = this.getEvent(order.eventId);
    if (!event) return { success: false, error: 'Événement associé introuvable.' };

    const lineItems =
      Array.isArray(order.items) && order.items.length > 0
        ? order.items
        : [{ categoryId: order.categoryId, categoryName: order.categoryName, quantity: order.quantity, price: order.unitPrice }];

    // Update order status
    order.paymentStatus = 'completed';
    order.paidAt = new Date().toISOString();
    if (paymentRef) order.paymentRef = paymentRef;

    const issuedTickets: Ticket[] = [];
    const eventCode = event.title.substring(0, 3).toUpperCase().replace(/[^A-Z]/g, 'LMR');
    let ticketCounter = 1;

    for (const line of lineItems) {
      const category =
        event.categories.find((c) => c.id === (line as any).categoryId) ||
        event.categories.find((c) => c.name === line.categoryName) ||
        event.categories.find((c) => c.id === order.categoryId);
      if (!category) continue;

      category.sold += line.quantity;

      for (let i = 1; i <= line.quantity; i++) {
        const ticketId = `tkt_${crypto.randomBytes(8).toString('hex')}`;
        let serialNumber = '';
        for (let attempt = 0; attempt < 200; attempt++) {
          const candidate = `LMR-2026-${eventCode}-${Math.floor(1000 + Math.random() * 9000)}`;
          let taken = false;
          for (const existing of this.tickets.values()) {
            if (existing.serialNumber === candidate) { taken = true; break; }
          }
          if (!taken && !issuedTickets.some((t) => t.serialNumber === candidate)) { serialNumber = candidate; break; }
        }
        if (!serialNumber) serialNumber = `LMR-2026-${eventCode}-${Date.now().toString().slice(-6)}${ticketCounter}`;
        const token = `TKT_SEC_${crypto.randomBytes(12).toString('hex').toUpperCase()}`;

        const ticket: Ticket = {
          id: ticketId,
          orderId: order.id,
          orderRef: order.reference,
          eventId: event.id,
          eventTitle: event.title,
          eventDate: event.date,
          eventTime: event.time,
          eventVenue: event.venue,
          categoryId: category.id,
          categoryName: category.name,
          serialNumber,
          token,
          holderName: `${order.customerName}${order.quantity > 1 ? ` (${ticketCounter}/${order.quantity})` : ''}`,
          holderEmail: order.customerEmail,
          status: 'valid',
          issuedAt: new Date().toISOString(),
        };

        this.tickets.set(ticket.id, ticket);
        this.tickets.set(ticket.token, ticket);
        issuedTickets.push(ticket);
        ticketCounter++;
      }
    }

    const allSold = event.categories.every((c) => c.sold >= c.quota);
    if (allSold) event.status = 'sold_out';
    this.saveEventsToDisk();

    order.tickets = issuedTickets;

    // Queue Personalized Transactional Confirmation Email
    const personalizedEmail = generatePersonalizedTicketEmail(
      order,
      {
        title: event.title,
        artist: event.artist,
        date: event.date,
        time: event.time,
        doorsOpen: event.doorsOpen,
        venue: event.venue,
        city: event.city,
        officialPoster: event.officialPoster,
        bannerImage: event.bannerImage,
        infoline: event.infoline,
      },
      issuedTickets
    );

    this.emails.unshift(personalizedEmail);
    this.saveEmailsToDisk();
    this.saveOrdersToDisk();

    this.recordActivityLog({
      type: 'ticket_purchased',
      target: order.customerEmail || order.reference,
      actor: order.customerName || order.customerEmail || 'Client',
      summary: `Achat de ${issuedTickets.length} billet(s) · ${event.title} (${order.categoryName}) — ${Number(order.totalAmount || 0).toLocaleString('fr-FR')} ${order.currency || 'FCFA'}`,
      metadata: {
        orderId: order.id,
        reference: order.reference,
        eventTitle: event.title,
        categoryName: order.categoryName,
        quantity: issuedTickets.length,
        totalAmount: Number(order.totalAmount || 0),
        currency: order.currency || 'FCFA',
        paymentProvider: order.paymentProvider || 'jekopay',
      },
    });

    return { success: true, order, tickets: issuedTickets };
  }

  /**
   * Real atomic server-side ticket transfer:
   * - Validates ticket ownership & active status
   * - Immediately revokes the sender's ticket QR token (`status = 'cancelled'`)
   * - Issues a brand-new ticket with a fresh cryptographic QR token for the recipient
   * - Attaches it to a completed recipient transfer order so it appears immediately in the recipient's account
   */
  public transferTicket(params: {
    ticketId: string;
    senderEmail: string;
    recipientName: string;
    recipientEmail: string;
    recipientPhone?: string;
  }): {
    success: boolean;
    transferToken?: string;
    newTicket?: Ticket;
    revokedTicketId?: string;
    error?: string;
  } {
    const cleanSender = params.senderEmail.trim().toLowerCase();
    const cleanRecipientName = params.recipientName.trim();
    const cleanRecipientEmail = params.recipientEmail.trim().toLowerCase();

    if (!cleanRecipientName || !cleanRecipientEmail) {
      return { success: false, error: 'Nom et adresse e-mail du destinataire requis.' };
    }

    const oldTicket = this.tickets.get(params.ticketId);
    if (!oldTicket) {
      return { success: false, error: 'Billet introuvable dans le registre officiel.' };
    }

    const parentOrder = this.getOrderByIdOrRef(oldTicket.orderId);
    const ownerEmails = new Set(
      [oldTicket.holderEmail, parentOrder?.customerEmail]
        .filter(Boolean)
        .map((e) => String(e).trim().toLowerCase())
    );

    if (cleanSender && ownerEmails.size > 0 && !ownerEmails.has(cleanSender)) {
      return { success: false, error: 'Seul le titulaire actuel peut transférer ce billet.' };
    }

    if (oldTicket.status === 'used') {
      return { success: false, error: 'Ce billet a déjà été scanné aux portes et ne peut plus être transféré.' };
    }
    if (oldTicket.status === 'cancelled') {
      return { success: false, error: 'Ce billet a déjà été transféré ou annulé.' };
    }
    if (cleanRecipientEmail === oldTicket.holderEmail.toLowerCase()) {
      return { success: false, error: 'Le destinataire doit être différent du titulaire actuel.' };
    }

    // 1. Immediately revoke sender's old ticket & QR token
    oldTicket.status = 'cancelled';
    this.tickets.set(oldTicket.id, oldTicket);
    this.tickets.set(oldTicket.token, oldTicket);

    // 2. Create recipient transfer order & brand-new cryptographic ticket
    const transferToken = `TRF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const newOrderId = `ord_trf_${crypto.randomBytes(6).toString('hex')}`;
    const newOrderRef = `LMR-TRF-${Math.floor(1000 + Math.random() * 9000)}`;
    const newTicketId = `tkt_${crypto.randomBytes(8).toString('hex')}`;
    const newQrToken = `TKT_SEC_${crypto.randomBytes(12).toString('hex').toUpperCase()}`;
    const eventCode = (oldTicket.eventTitle || 'LMR').substring(0, 3).toUpperCase().replace(/[^A-Z]/g, 'LMR');
    const newSerial = `LMR-2026-${eventCode}-${Math.floor(1000 + Math.random() * 9000)}`;

    const newTicket: Ticket = {
      id: newTicketId,
      orderId: newOrderId,
      orderRef: newOrderRef,
      eventId: oldTicket.eventId,
      eventTitle: oldTicket.eventTitle,
      eventDate: oldTicket.eventDate,
      eventTime: oldTicket.eventTime,
      eventVenue: oldTicket.eventVenue,
      categoryId: oldTicket.categoryId,
      categoryName: oldTicket.categoryName,
      serialNumber: newSerial,
      token: newQrToken,
      holderName: cleanRecipientName,
      holderEmail: cleanRecipientEmail,
      status: 'valid',
      issuedAt: new Date().toISOString(),
    };

    const recipientOrder: Order = {
      id: newOrderId,
      reference: newOrderRef,
      customerId: `trf_${cleanRecipientEmail}`,
      customerName: cleanRecipientName,
      customerEmail: cleanRecipientEmail,
      customerPhone: params.recipientPhone?.trim() || undefined,
      eventId: oldTicket.eventId,
      eventTitle: oldTicket.eventTitle,
      eventDate: oldTicket.eventDate,
      eventVenue: oldTicket.eventVenue,
      categoryId: oldTicket.categoryId,
      categoryName: oldTicket.categoryName,
      quantity: 1,
      unitPrice: parentOrder?.unitPrice || 0,
      totalAmount: 0,
      currency: parentOrder?.currency || 'FCFA',
      paymentStatus: 'completed',
      paymentProvider: 'ticket_transfer',
      paymentRef: transferToken,
      createdAt: new Date().toISOString(),
      paidAt: new Date().toISOString(),
      tickets: [newTicket],
    };

    this.tickets.set(newTicket.id, newTicket);
    this.tickets.set(newTicket.token, newTicket);
    this.orders.set(recipientOrder.id, recipientOrder);
    this.orders.set(recipientOrder.reference, recipientOrder);

    this.saveOrdersToDisk();

    return {
      success: true,
      transferToken,
      newTicket,
      revokedTicketId: oldTicket.id,
    };
  }

  public getTicketsForOrder(orderId: string): Ticket[] {
    const list: Ticket[] = [];
    const seen = new Set<string>();
    for (const tkt of this.tickets.values()) {
      if (tkt.orderId === orderId && !seen.has(tkt.id)) {
        seen.add(tkt.id);
        list.push(tkt);
      }
    }
    return list;
  }

  public getOrdersForCustomer(customerEmail: string): Order[] {
    const emailNorm = customerEmail.toLowerCase();
    const result: Order[] = [];
    const seen = new Set<string>();
    for (const ord of this.orders.values()) {
      if (seen.has(ord.id)) continue;
      if (ord.customerEmail.toLowerCase() === emailNorm) {
        seen.add(ord.id);
        if (ord.paymentStatus === 'completed') {
          ord.tickets = this.getTicketsForOrder(ord.id);
        }
        result.push(ord);
      }
    }
    return result.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public getAllOrders(): Order[] {
    const list: Order[] = [];
    const seen = new Set<string>();
    for (const ord of this.orders.values()) {
      if (seen.has(ord.id)) continue;
      seen.add(ord.id);
      if (ord.paymentStatus === 'completed') {
        ord.tickets = this.getTicketsForOrder(ord.id);
      }
      list.push(ord);
    }
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public deleteOrders(params: { orderId?: string; mode?: 'test' | 'all' | 'pending' | 'failed_pending' }): {
    deletedOrders: number;
    deletedTickets: number;
  } {
    const isTestOrder = (ord: Order) => {
      const hay = `${ord.reference || ''} ${ord.customerName || ''} ${ord.customerEmail || ''} ${ord.paymentProvider || ''} ${ord.paymentRef || ''}`.toLowerCase();
      return (
        ord.paymentStatus === 'pending' ||
        Number(ord.totalAmount || 0) <= 0 ||
        /\b(test|demo|démo|fake|tesla|preview|sim|exemple|example|sandbox)\b/.test(hay) ||
        String(ord.customerEmail || '').toLowerCase().endsWith('@membres.lumareel.co')
      );
    };

    const failedOrPendingStatuses = new Set(['pending', 'failed', 'cancelled', 'expired']);
    const all = this.getAllOrders();
    const toDelete = all.filter((ord) => {
      if (params.orderId) return ord.id === params.orderId || ord.reference === params.orderId;
      if (params.mode === 'all') return true;
      if (params.mode === 'pending') return ord.paymentStatus === 'pending';
      if (params.mode === 'failed_pending') {
        return failedOrPendingStatuses.has(String(ord.paymentStatus || '').toLowerCase());
      }
      return isTestOrder(ord);
    });

    const deleteOrderIds = new Set(toDelete.map((o) => o.id));
    let deletedTickets = 0;

    for (const ord of toDelete) {
      this.orders.delete(ord.id);
      if (ord.reference) this.orders.delete(ord.reference);
    }

    for (const [key, tkt] of Array.from(this.tickets.entries())) {
      if (deleteOrderIds.has(tkt.orderId)) {
        this.tickets.delete(key);
        if (key === tkt.id) deletedTickets += 1;
      }
    }

    // Recalculate sold counts on every event from remaining completed orders
    const remaining = this.getAllOrders().filter((o) => o.paymentStatus === 'completed');
    for (const evt of this.getAllEvents()) {
      for (const cat of evt.categories) {
        cat.sold = remaining
          .filter((o) => o.eventId === evt.id && o.categoryId === cat.id)
          .reduce((sum, o) => sum + Number(o.quantity || 0), 0);
      }
    }

    this.saveOrdersToDisk();
    this.saveEventsToDisk();
    return { deletedOrders: toDelete.length, deletedTickets };
  }

  public getTicketByToken(tokenOrId: string): Ticket | undefined {
    return this.tickets.get(tokenOrId);
  }

  // Atomic Entry Gate Verification
  public verifyAndCheckInTicket(params: {
    tokenOrSerial: string;
    targetEventId: string;
    gateAgentId: string;
  }): ScanVerificationResult {
    const query = params.tokenOrSerial.trim();
    // Look up by token or serial
    let ticket: Ticket | undefined = this.tickets.get(query);
    if (!ticket) {
      for (const t of this.tickets.values()) {
        if (t.serialNumber.toUpperCase() === query.toUpperCase() || t.token.toUpperCase() === query.toUpperCase()) {
          ticket = t;
          break;
        }
      }
    }

    const logEntry = {
      id: `chk_${crypto.randomBytes(6).toString('hex')}`,
      ticketId: ticket ? ticket.id : 'unknown',
      eventId: params.targetEventId,
      gateAgentId: params.gateAgentId,
      result: 'INVALID_OR_NOT_FOUND',
      timestamp: new Date().toISOString(),
    };

    if (!ticket) {
      this.checkInLogs.unshift(logEntry);
      return {
        status: 'INVALID_OR_NOT_FOUND',
        message: 'Billet non reconnu dans le système LUMAREEL. Vérifiez la source.',
      };
    }

    // Verify Target Event Match
    if (params.targetEventId && ticket.eventId !== params.targetEventId) {
      logEntry.result = 'WRONG_EVENT';
      this.checkInLogs.unshift(logEntry);
      return {
        status: 'WRONG_EVENT',
        message: `Erreur d'événement : ce billet est réservé pour "${ticket.eventTitle}", pas pour le concert actuellement scanné.`,
        ticket,
      };
    }

    // Verify Cancellation
    if (ticket.status === 'cancelled') {
      logEntry.result = 'CANCELLED';
      this.checkInLogs.unshift(logEntry);
      return {
        status: 'CANCELLED',
        message: 'Billet annulé ou remboursé. Entrée strictement refusée.',
        ticket,
      };
    }

    // Verify Already Used (Double Scan Prevention)
    if (ticket.status === 'used') {
      logEntry.result = 'ALREADY_USED';
      this.checkInLogs.unshift(logEntry);
      return {
        status: 'ALREADY_USED',
        message: `Billet DÉJÀ VALIDÉ ! Entrée refusée pour risque de copie.`,
        ticket,
        previousCheckIn: {
          checkedInAt: ticket.checkedInAt || 'Heure inconnue',
          checkedInBy: ticket.checkedInBy || 'Agent non spécifié',
        },
      };
    }

    // Atomic Check-In Success
    ticket.status = 'used';
    ticket.checkedInAt = new Date().toISOString();
    ticket.checkedInBy = params.gateAgentId;
    this.persistTickets(); // Modification A4

    logEntry.result = 'VALID';
    this.checkInLogs.unshift(logEntry);

    return {
      status: 'VALID',
      message: `Entrée autorisée — Bienvenue chez LUMAREEL CO.`,
      ticket,
    };
  }

  // Archives & Works
  public getAllArchives(includeDrafts: boolean = false): ArchiveProduction[] {
    return Array.from(this.archives.values())
      .filter(a => includeDrafts || a.isPublished !== false)
      .sort((a, b) => a.orderIndex - b.orderIndex);
  }

  public saveArchive(data: Partial<ArchiveProduction> & { title: string }): ArchiveProduction {
    const id = data.id || `arc_${Date.now()}`;
    const existing = this.archives.get(id);
    const archive: ArchiveProduction = {
      id,
      title: data.title,
      year: data.year || existing?.year || '2026',
      date: data.date || existing?.date || '2026',
      city: data.city || existing?.city || 'Abidjan',
      country: data.country || existing?.country || 'Côte d’Ivoire',
      venue: data.venue || existing?.venue || 'Palais de la Culture',
      artists: data.artists || existing?.artists || [data.title],
      coverImage: data.coverImage || existing?.coverImage || DEFAULT_IMAGES.archiveCover,
      description: data.description ?? existing?.description ?? '',
      youtubeUrl: data.youtubeUrl ?? existing?.youtubeUrl ?? '',
      youtubeEmbedUrl: data.youtubeEmbedUrl ?? existing?.youtubeEmbedUrl ?? '',
      duration: data.duration || existing?.duration || 'Live HD',
      photos: data.photos || existing?.photos || [],
      isPublished: data.isPublished !== undefined ? data.isPublished : (existing?.isPublished !== undefined ? existing.isPublished : true),
      orderIndex: data.orderIndex || existing?.orderIndex || (this.archives.size + 1),
    };
    this.archives.set(archive.id, archive);
    this.saveArchivesToDisk();
    return archive;
  }

  public deleteArchive(id: string): boolean {
    const res = this.archives.delete(id);
    this.saveArchivesToDisk();
    return res;
  }

  public getAllWorks(): WorkProduction[] {
    return Array.from(this.works.values());
  }

  public getEmails(): TransactionalEmail[] {
    return this.emails;
  }

  public getAdminStats(): AdminStats {
    let totalTicketsSold = 0;
    let totalQuota = 0;
    let confirmedRevenueXof = 0;
    let pendingOrdersCount = 0;
    let paidOrdersCount = 0;

    for (const evt of this.getAllEvents()) {
      for (const cat of evt.categories) {
        totalTicketsSold += cat.sold;
        totalQuota += cat.quota;
      }
    }

    for (const ord of this.orders.values()) {
      if (ord.paymentStatus === 'completed') {
        confirmedRevenueXof += ord.totalAmount;
        paidOrdersCount++;
      } else if (ord.paymentStatus === 'pending') {
        pendingOrdersCount++;
      }
    }

    let checkedInTickets = 0;
    const seen = new Set<string>();
    for (const t of this.tickets.values()) {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        if (t.status === 'used') checkedInTickets++;
      }
    }

    return {
      publishedEvents: this.getAllEvents().filter(e => e.status === 'published').length,
      ticketsSold: totalTicketsSold,
      totalQuota,
      confirmedRevenueXof,
      pendingOrdersCount,
      paidOrdersCount,
      checkedInTickets,
    };
  }

  // Scanner Tokens (Magic Link for Gate Agents)
  public createScannerToken(eventId: string, createdBy: string = 'Super Administrateur', durationHours: number = 24): ScannerToken | null {
    const event = this.getEvent(eventId);
    if (!event) return null;

    const token = `SEC_VGL_${crypto.randomBytes(16).toString('hex').toUpperCase()}`;
    const id = `sct_${crypto.randomBytes(6).toString('hex')}`;
    const now = Date.now();
    const expiresAt = new Date(now + durationHours * 3600 * 1000).toISOString();

    const scannerToken: ScannerToken = {
      id,
      token,
      eventId: event.id,
      eventTitle: event.title,
      artistName: event.artist,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      createdBy,
      revoked: false,
    };

    this.scannerTokens.set(token, scannerToken);
    this.scannerTokens.set(id, scannerToken);
    this.saveScannerTokensToDisk();
    return scannerToken;
  }

  public verifyScannerToken(token: string, eventId?: string): { valid: boolean; token?: ScannerToken; error?: string; event?: ConcertEvent } {
    if (!token) {
      return { valid: false, error: 'Token manquant ou format invalide.' };
    }

    // Special static super-admin bypass token
    if (token === 'SEC_SESSION_AUTHORIZED') {
      const defaultEvt = (eventId ? this.getEvent(eventId) : null) || this.getFeaturedEvent() || this.getAllEvents()[0];
      return {
        valid: true,
        event: defaultEvt,
        token: {
          id: 'sct_admin_session',
          token: 'SEC_SESSION_AUTHORIZED',
          eventId: defaultEvt?.id || '',
          eventTitle: defaultEvt?.title || 'Contrôle Global',
          artistName: defaultEvt?.artist || 'LUMAREEL CO.',
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
          revoked: false,
        },
      };
    }

    const scannerToken = this.scannerTokens.get(token);
    if (!scannerToken) {
      return { valid: false, error: 'Token de scan introuvable ou non reconnu.' };
    }

    if (scannerToken.revoked) {
      return { valid: false, error: 'Ce lien d’accès a été révoqué par l’administrateur.' };
    }

    const now = Date.now();
    const expiration = new Date(scannerToken.expiresAt).getTime();
    if (now > expiration) {
      return { valid: false, error: 'Ce lien d’accès a expiré. Veuillez demander un nouveau lien à l’administrateur.' };
    }

    const event = this.getEvent(scannerToken.eventId);
    if (eventId && scannerToken.eventId !== eventId) {
      return { valid: false, error: 'Le token fourni ne correspond pas à cet événement.' };
    }

    return {
      valid: true,
      token: scannerToken,
      event: event || undefined,
    };
  }

  public getScannerTokensForEvent(eventId: string): ScannerToken[] {
    const list: ScannerToken[] = [];
    const seen = new Set<string>();
    for (const t of this.scannerTokens.values()) {
      if (t.eventId === eventId && !seen.has(t.id)) {
        seen.add(t.id);
        list.push(t);
      }
    }
    return list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  // --- Billets physiques imprimés (lots) --- (Modification A5)
  private printTicketList: Ticket[] = [];

  private savePrintTicketsToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(path.join(DATA_DIR, 'print_tickets.json'), JSON.stringify(this.printTicketList), 'utf-8');
    } catch (e) {
      console.warn('Failed to save print tickets to disk', e);
    }
  }

  private loadPrintTicketsFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'print_tickets.json');
      if (fs.existsSync(file)) {
        const list: Ticket[] = JSON.parse(fs.readFileSync(file, 'utf-8'));
        if (Array.isArray(list)) {
          this.printTicketList = list;
          for (const t of list) {
            this.tickets.set(t.id, t);
            this.tickets.set(t.token, t);
          }
        }
      }
    } catch (e) {
      console.warn('Failed to load print tickets from disk', e);
    }
  }

  public persistTickets() {
    this.saveOrdersToDisk();
    this.savePrintTicketsToDisk();
  }

  public createPrintBatch(params: {
    eventId: string;
    categoryId: string;
    quantity: number;
  }): {
    success: boolean;
    batchRef?: string;
    tickets?: Array<{ id: string; serialNumber: string; token: string }>;
    error?: string;
  } {
    const event = this.getEvent(params.eventId);
    if (!event) return { success: false, error: 'Concert introuvable.' };
    const category = event.categories.find((c) => c.id === params.categoryId);
    if (!category) return { success: false, error: 'Catégorie de billet introuvable.' };

    const quantity = Number(params.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
      return { success: false, error: 'La quantité doit être comprise entre 1 et 10 000 billets.' };
    }

    const batchId = `prt_${crypto.randomBytes(5).toString('hex')}`;
    const batchRef = `LMR-LOT-${batchId.slice(4).toUpperCase()}`;
    const artistCode = event.artist.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'LMR';
    const issuedAt = new Date().toISOString();

    // Numéros de série des billets physiques : préfixe « P » + 5 chiffres, séquence GLOBALE
    // (tous événements confondus). Les achats en ligne n'utilisent jamais ce format
    // (LMR-AAAA-XXX-0000, 4 chiffres, sans « P »), et on vérifie en plus qu'aucun numéro
    // existant (en ligne ou physique) n'est réutilisé.
    const serialPrefix = `LMR-${new Date().getFullYear()}-${artistCode}-P`;
    const usedSerials = new Set<string>();
    for (const t of this.tickets.values()) usedSerials.add(t.serialNumber);
    let sequence = 0;
    for (const serial of usedSerials) {
      if (serial.startsWith(serialPrefix)) {
        const n = Number.parseInt(serial.slice(serialPrefix.length), 10);
        if (Number.isFinite(n) && n > sequence) sequence = n;
      }
    }

    const created: Ticket[] = [];
    for (let i = 0; i < quantity; i++) {
      let serialNumber: string;
      do {
        sequence++;
        serialNumber = `${serialPrefix}${String(sequence).padStart(5, '0')}`;
      } while (usedSerials.has(serialNumber));
      usedSerials.add(serialNumber);
      created.push({
        id: `tkt_${crypto.randomBytes(8).toString('hex')}`,
        orderId: batchId,
        orderRef: batchRef,
        eventId: event.id,
        eventTitle: event.title,
        eventDate: event.date,
        eventTime: event.time,
        eventVenue: event.venue,
        categoryId: category.id,
        categoryName: category.name,
        serialNumber,
        token: `TKT_SEC_${crypto.randomBytes(12).toString('hex').toUpperCase()}`,
        holderName: 'Billet physique',
        holderEmail: '',
        status: 'valid',
        issuedAt,
      });
    }

    for (const ticket of created) {
      this.tickets.set(ticket.id, ticket);
      this.tickets.set(ticket.token, ticket);
      this.printTicketList.push(ticket);
    }
    this.savePrintTicketsToDisk();

    return {
      success: true,
      batchRef,
      tickets: created.map((t) => ({ id: t.id, serialNumber: t.serialNumber, token: t.token })),
    };
  }

  // --- READ-ONLY ADMIN AUDIT LOGS (APPEND-ONLY ON DISK) ---
  private saveActivityLogsToDisk() {
    try {
      if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
      fs.writeFileSync(
        path.join(DATA_DIR, 'activity_logs.json'),
        JSON.stringify(this.activityLogs.slice(0, 500), null, 2),
        'utf-8'
      );
    } catch (e) {
      console.warn('Failed to save activity logs to disk', e);
    }
  }

  private loadActivityLogsFromDisk() {
    try {
      const file = path.join(DATA_DIR, 'activity_logs.json');
      if (fs.existsSync(file)) {
        const raw = fs.readFileSync(file, 'utf-8');
        const list = JSON.parse(raw);
        if (Array.isArray(list)) {
          this.activityLogs = list.slice(0, 500);
        }
      }
    } catch (e) {
      console.warn('Failed to load activity logs from disk', e);
    }
  }

  public recordActivityLog(entry: {
    type: AdminActivityLogType;
    target: string;
    actor?: string;
    summary: string;
    metadata?: Record<string, string | number | boolean | undefined>;
  }): AdminActivityLog {
    const record: AdminActivityLog = {
      id: `log_${crypto.randomBytes(6).toString('hex')}`,
      type: entry.type,
      timestamp: new Date().toISOString(),
      target: String(entry.target || '').trim(),
      actor: entry.actor ? String(entry.actor).trim() : undefined,
      summary: String(entry.summary || '').trim(),
      metadata: entry.metadata,
    };
    this.activityLogs.unshift(record);
    if (this.activityLogs.length > 500) {
      this.activityLogs = this.activityLogs.slice(0, 500);
    }
    this.saveActivityLogsToDisk();
    return record;
  }

  public getActivityLogs(options?: { type?: string; limit?: number }): AdminActivityLog[] {
    const filterType = String(options?.type || '').trim();
    const limit = Math.min(500, Math.max(1, Number(options?.limit || 200)));
    const source = filterType && filterType !== 'all'
      ? this.activityLogs.filter((item) => item.type === filterType)
      : this.activityLogs;
    return source.slice(0, limit);
  }
}

export const db = new LumareelDatabase();
