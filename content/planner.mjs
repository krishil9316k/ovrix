// Planner: keeps a rolling 7-day content calendar for @krishilbuilds from the radar.
// Mixes trend reels, build-in-public reels and old videos from the library, never repeats a topic
// from the last 3 weeks, and keeps days Krishil has locked by hand.
// Output: studio/data/calendar.json  { updated, days:[{date, kind:'trend'|'build'|'library', topic, angle, hook, why, locked?}] }
// Run: GEMINI_API_KEY=... node content/planner.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BRAND, parseJSON } from './brain.mjs';
import { DATA, readJSON } from './radar.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.CONTENT_MODEL || 'gemini-flash-latest';
const istDate = (d = 0) => new Date(Date.now() + 5.5 * 3600e3 + d * 864e5).toISOString().slice(0, 10);
const DOW = (iso) => new Date(iso + 'T12:00:00Z').getUTCDay(); // 0 Sun .. 6 Sat

/** Which kind each weekday gets: library on Tue/Thu/Sat, a build-in-public reel on Sun, trends on the rest. */
export const kindFor = (iso, hasLibrary) => ([2, 4, 6].includes(DOW(iso)) && hasLibrary ? 'library' : DOW(iso) === 0 ? 'build' : 'trend');

async function recentTopics() {
  const q = path.join(HERE, 'queue'), out = [];
  for (const d of (await fs.readdir(q).catch(() => [])).sort().slice(-21)) {
    const s = await readJSON(path.join(q, d, 'script.json'), null);
    if (s) out.push(s.topic?.title || s.about || s.title || '');
  }
  return out.filter(Boolean);
}

async function ask(prompt) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: 0.6 } }),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return parseJSON((j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(''));
}

export async function run({ hasLibrary = !!process.env.SUPABASE_URL } = {}) {
  await fs.mkdir(DATA, { recursive: true });
  const radar = await readJSON(path.join(DATA, 'radar.json'), null);
  const file = path.join(DATA, 'calendar.json');
  const old = await readJSON(file, { days: [] });
  const dates = Array.from({ length: 7 }, (_, i) => istDate(i));
  const locked = new Map(old.days.filter((d) => d.locked && dates.includes(d.date)).map((d) => [d.date, d]));
  const need = dates.filter((d) => !locked.has(d)).map((date) => ({ date, kind: kindFor(date, hasLibrary) }));
  const recent = await recentTopics();
  let planned = [];
  if (need.some((n) => n.kind !== 'library')) {
    const j = await ask(`${BRAND}
You are the content planner for @krishilbuilds. Plan these days: ${JSON.stringify(need.filter((n) => n.kind !== 'library'))}.
"trend" days: pick from the radar, hottest first, one topic per day. "build" days: a build-in-public story from his real builds (Kathaa, Kaapo, Ovrix agents, God View, shop autopilot, Ruby).
Radar today: ${JSON.stringify((radar?.top?.today || []).slice(0, 10).map(({ title, why, angle, heat, fit }) => ({ title, why, angle, heat, fit })))}
Radar this week: ${JSON.stringify((radar?.top?.week || []).slice(0, 10).map(({ title, angle, seen }) => ({ title, angle, seen })))}
Radar this month: ${JSON.stringify((radar?.top?.month || []).slice(0, 8).map(({ title, seen }) => ({ title, seen })))}
Do not repeat these recent topics: ${recent.join(' | ') || 'none'}.
Reply with JSON only: {"days":[{"date":"YYYY-MM-DD","kind":"trend"|"build","topic":"max 8 words","angle":"one line","hook":"max 8 words","why":"one line: why this day"}]}`);
    planned = (j.days || []).filter((d) => need.some((n) => n.date === d.date));
  }
  const days = dates.map((date) => locked.get(date)
    || planned.find((d) => d.date === date)
    || (kindFor(date, hasLibrary) === 'library' ? { date, kind: 'library', topic: 'An old video from your library', angle: 'The Library agent picks the oldest one you have not posted', hook: '', why: 'Library day' } : { date, kind: 'trend', topic: '', angle: '', hook: '', why: 'The writer will pick the hottest trend on the day' }));
  const out = { updated: new Date().toISOString(), days };
  await fs.writeFile(file, JSON.stringify(out, null, 1));
  console.log('Calendar:', days.map((d) => `${d.date.slice(5)} ${d.kind}: ${d.topic}`).join(' | '));
  return out;
}

/** Today's plan, if any. */
export async function today() {
  const c = await readJSON(path.join(DATA, 'calendar.json'), { days: [] });
  return c.days.find((d) => d.date === istDate(0)) || null;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
