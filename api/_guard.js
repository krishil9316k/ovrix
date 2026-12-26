import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../ops/runtime.js';

// Protects the paid AI endpoints (Gemini costs money per call):
//  1. only pages on our own site may call them (Origin / Referer check)
//  2. per-visitor limit and a daily cap for the whole site, counted in Supabase (rl_hit)
// If the limiter itself is unavailable we refuse ("fail closed"), so a broken setup can never
// turn into an unlimited bill.

const OWN_HOSTS = () =>
  String(process.env.SITE_HOSTS || 'ovrix.in,www.ovrix.in,ovrix-kappo.vercel.app')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean);

let sb;
const db = () => {
  if (sb) return sb;
  const cfg = loadConfig(); const url = cfg.supabaseUrl, key = cfg.supabaseServiceKey;
  if (!url || !key) return null;
  sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return sb;
};

export function hostOf(v) {
  try { return new URL(v).host.toLowerCase(); } catch { return ''; }
}

export function sameSite(req, hosts = OWN_HOSTS()) {
  const h = req.headers || {};
  const self = String(h.host || '').toLowerCase();
  const from = hostOf(h.origin || '') || hostOf(h.referer || '');
  if (!from) return false;
  if (from === self) return true;
  if (hosts.includes(from)) return true;
  // Vercel preview deployments of this same project
  return /^ovrix[a-z0-9-]*\.vercel\.app$/.test(from) && /\.vercel\.app$/.test(self);
}

export function clientIp(req) {
  const h = req.headers || {};
  const ip = String(h['x-real-ip'] || String(h['x-forwarded-for'] || '').split(',')[0] || '').trim();
  return ip || 'unknown';
}

const hash = (s) => crypto.createHash('sha256').update(String(s) + (loadConfig().opsSecret || 'ovrix')).digest('hex').slice(0, 32);

/**
 * guard(req, res, { bucket, perIp, windowSec, perDay }) -> true if the request may continue.
 * On false it has already sent the response.
 */
export async function guard(req, res, { bucket, perIp, windowSec, perDay }, deps = {}) {
  if (!sameSite(req, deps.hosts)) { res.status(403).json({ error: 'forbidden' }); return false; }
  const client = deps.db || db();
  if (!client) { res.status(503).json({ error: 'limiter not configured' }); return false; }
  try {
    const day = new Date().toISOString().slice(0, 10);
    const [a, b] = await Promise.all([
      client.rpc('rl_hit', { p_key: `${bucket}:ip:${hash(clientIp(req))}`, p_max: perIp, p_window_sec: windowSec }),
      client.rpc('rl_hit', { p_key: `${bucket}:day:${day}`, p_max: perDay, p_window_sec: 86400 }),
    ]);
    if (a.error || b.error) throw new Error((a.error || b.error).message);
    if (a.data !== true) { res.setHeader?.('Retry-After', String(windowSec)); res.status(429).json({ error: 'Too many requests. Please wait a few minutes.' }); return false; }
    if (b.data !== true) { res.status(429).json({ error: 'Daily limit reached. Please try again tomorrow.' }); return false; }
    return true;
  } catch (e) {
    console.error('[guard]', e?.message);
    res.status(503).json({ error: 'busy, try again shortly' });
    return false;
  }
}

export const LIMITS = {
  ai:         { bucket: 'ai', perIp: 40,  windowSec: 600, perDay: 1500 },
  transcribe: { bucket: 'tr', perIp: 120, windowSec: 600, perDay: 3000 },
  // scene art costs real money per picture: keep both caps tight
  image:      { bucket: 'img', perIp: 80, windowSec: 3600, perDay: 800 },
  tts:        { bucket: 'tts', perIp: 200, windowSec: 3600, perDay: 2000 },
};
