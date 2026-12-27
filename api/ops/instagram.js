// GET/POST /api/ops/instagram   Instagram webhook for comment-to-DM (off until its secrets are set).
// GET  = Meta's verification handshake (IG_VERIFY_TOKEN).
// POST = comment events, signed with the Meta app secret (IG_APP_SECRET). A comment with a reel keyword
//        gets one private reply with the link, a short public reply, and a row in Supabase ig_leads.
import ALL from '../../content/keywords.json' with { type: 'json' };
import { createClient } from '@supabase/supabase-js';
import { loadConfig } from '../../ops/runtime.js';
import { verifyMeta, verifyChallenge, makeIgDm, supabaseLeads } from '../../ops/lib/igdm.js';

const env = (k) => String(process.env[k] || '').trim();
const { _note, ...KEYWORDS } = ALL;

export async function GET(request) {
  const c = verifyChallenge(new URL(request.url).searchParams, env('IG_VERIFY_TOKEN'));
  return c ? new Response(c, { status: 200, headers: { 'content-type': 'text/plain' } }) : new Response('forbidden', { status: 403 });
}

export async function POST(request) {
  const secret = env('IG_APP_SECRET'), id = env('IG_USER_ID'), token = env('IG_ACCESS_TOKEN');
  if (!secret || !id || !token) return new Response('instagram webhook not configured', { status: 503 });
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 500_000) return new Response('payload too large', { status: 413 });
  if (!verifyMeta(raw, request.headers.get('x-hub-signature-256'), secret)) return new Response('bad signature', { status: 400 });
  let payload; try { payload = JSON.parse(raw.toString('utf8')); } catch { return new Response('bad json', { status: 400 }); }
  const cfg = loadConfig();
  const db = cfg.supabaseUrl && cfg.supabaseServiceKey
    ? supabaseLeads(createClient(cfg.supabaseUrl, cfg.supabaseServiceKey, { auth: { persistSession: false, autoRefreshToken: false } }))
    : null;
  if (!db) return new Response('lead store not configured', { status: 503 });   // without dedupe we could DM someone twice
  const results = await makeIgDm({ igUserId: id, token, host: env('IG_GRAPH_HOST') || 'graph.instagram.com', keywords: KEYWORDS, db }).handle(payload);
  const failed = results.filter((r) => r.status === 'error');
  if (failed.length) console.error('igdm errors', JSON.stringify(failed).slice(0, 500));
  return new Response('ok', { status: 200 });    // always 200 for a verified event, so Meta does not retry and double-send
}
