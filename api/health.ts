import type { VercelRequest, VercelResponse } from '@vercel/node';
import {
  isSupabasePublicConfigured,
  isSupabaseServiceConfigured,
  publicDb,
  serviceDb,
} from './_lib/supabase.js';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ ok: false, error: 'Méthode non autorisée.' });
  }

  const startedAt = Date.now();
  const configured = isSupabasePublicConfigured();
  const serviceConfigured = isSupabaseServiceConfigured();
  let authConnected = false;
  let dbConnected = false;
  let authLatencyMs: number | null = null;
  let dbLatencyMs: number | null = null;

  if (configured) {
    const url = String(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const key = String(
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      ''
    ).trim();

    const authStarted = Date.now();
    try {
      const response = await fetch(`${url}/auth/v1/health`, {
        method: 'GET',
        headers: { apikey: key, Accept: 'application/json' },
      });
      authConnected = response.ok;
    } catch {
      authConnected = false;
    }
    authLatencyMs = Date.now() - authStarted;

    const dbStarted = Date.now();
    try {
      const { error } = await publicDb().from('events').select('id').limit(1);
      dbConnected = !error;
    } catch {
      dbConnected = false;
    }
    dbLatencyMs = Date.now() - dbStarted;
  }

  // Verify the privileged connection without exposing keys or database contents.
  let serviceConnectionOk = false;
  if (serviceConfigured) {
    try {
      const privileged = serviceDb();
      if (privileged) {
        const { error } = await privileged.from('events').select('id').limit(1);
        serviceConnectionOk = !error;
      }
    } catch {
      serviceConnectionOk = false;
    }
  }

  return res.status(200).json({
    ok: true,
    timestamp: new Date().toISOString(),
    supabase: {
      configured,
      serviceConfigured: serviceConfigured && serviceConnectionOk,
      connected: authConnected && dbConnected,
      authConnected,
      dbConnected,
      authLatencyMs,
      dbLatencyMs,
      latencyMs: Date.now() - startedAt,
    },
  });
}
