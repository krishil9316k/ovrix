// Trend radar: runs every 6 hours. Searches the web (Google Search grounding) for what is rising right now
// in Krishil's lanes, scores each trend for fit, and keeps a rolling 45-day history so the planner can see
// what is hot today, this week and this month.
// Output: studio/data/radar.json  { updated, scans:[{at, trends:[{key,title,lane,why,angle,heat,fit,source}]}] }
// Run: GEMINI_API_KEY=... node content/radar.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND, parseJSON } from './brain.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA = path.join(HERE, '..', 'studio', 'data');
const MODEL = process.env.CONTENT_MODEL || 'gemini-flash-latest';
const KEEP_DAYS = 45;
export const LANES = ['AI tools', 'AI news', 'Creators & YouTube', 'Small business & shops', 'Automation & agents', 'India tech', 'Festivals & events'];

export const slug = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
export async function readJSON(file, fallback) { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; } }

async function search(prompt) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  for (let k = 0; k < 4; k++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.4 } }),
    });
    if (r.ok) {
      const j = await r.json();
      const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      const sources = (j.candidates?.[0]?.groundingMetadata?.groundingChunks || []).map((c) => ({ title: c.web?.title || '', uri: c.web?.uri || '' })).filter((x) => x.uri);
      return { text, sources };
    }
    if (![429, 500, 503].includes(r.status)) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
    await new Promise((res) => setTimeout(res, 5000 * (k + 1)));
  }
  throw new Error('Gemini busy');
}

/** Rolls the history up into today / this week / this month, ranked by heat x fit x how often it came back. */
export function rollup(scans, now = Date.now()) {
  const win = { today: 1, week: 7, month: 30 }, out = {};
  for (const [name, days] of Object.entries(win)) {
    const m = new Map();
    for (const s of scans) {
      if (now - Date.parse(s.at) > days * 864e5) continue;
      for (const t of s.trends) {
        const e = m.get(t.key) || { ...t, seen: 0, score: 0, first: s.at, last: s.at };
        e.seen++; e.score += (t.heat || 5) * (t.fit || 5) / 10; e.last = s.at > e.last ? s.at : e.last; e.first = s.at < e.first ? s.at : e.first;
        if ((t.heat || 0) >= (e.heat || 0)) Object.assign(e, { title: t.title, why: t.why, angle: t.angle, heat: t.heat, fit: t.fit, source: t.source, lane: t.lane });
        m.set(t.key, e);
      }
    }
    out[name] = [...m.values()].sort((a, b) => b.score - a.score).slice(0, 15).map((e) => ({ ...e, score: Math.round(e.score * 10) / 10 }));
  }
  return out;
}

export async function scan(now = new Date()) {
  const ist = new Date(now.getTime() + 5.5 * 3600e3).toISOString().slice(0, 16).replace('T', ' ');
  const { text, sources } = await search(`${BRAND}
It is ${ist} in India. You are the trend radar. Search the web for what is rising in the last 24 to 72 hours in these lanes: ${LANES.join(', ')}.
Prefer things Indian creators and small businesses are talking about, new AI releases, tools people are trying, and any festival or big event coming up in the next 10 days.
Return 10 to 14 trends. For each: "key" (2-5 lowercase words that name the trend, same key if the same trend shows up again), "title", "lane" (one of the lanes),
"why" (one line: why it is rising, with a number or date if you found one), "angle" (one line: a reel idea that ties it to Krishil's real builds or lessons),
"heat" (1-10, how fast it is rising), "fit" (1-10, how well it fits @krishilbuilds), "source" (main URL you used).
Reply with JSON only: {"trends":[...]}`);
  const j = parseJSON(text);
  const trends = (j.trends || []).map((t) => ({
    key: slug(t.key || t.title), title: String(t.title || '').slice(0, 120), lane: LANES.includes(t.lane) ? t.lane : 'AI news',
    why: String(t.why || '').slice(0, 240), angle: String(t.angle || '').slice(0, 240),
    heat: Math.max(1, Math.min(10, +t.heat || 5)), fit: Math.max(1, Math.min(10, +t.fit || 5)),
    source: /^https?:\/\//.test(t.source || '') ? t.source : (sources[0]?.uri || ''),
  })).filter((t) => t.key && t.title);
  if (!trends.length) throw new Error('Radar found nothing this time');
  return { at: now.toISOString(), trends };
}

export async function run() {
  await fs.mkdir(DATA, { recursive: true });
  const file = path.join(DATA, 'radar.json');
  const old = await readJSON(file, { scans: [] });
  const s = await scan();
  const scans = [s, ...old.scans].filter((x) => Date.now() - Date.parse(x.at) < KEEP_DAYS * 864e5);
  const out = { updated: s.at, lanes: LANES, top: rollup(scans), scans };
  await fs.writeFile(file, JSON.stringify(out, null, 1));
  console.log(`Radar: ${s.trends.length} trends · top today: ${out.top.today[0]?.title || '-'}`);
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
