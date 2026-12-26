// @krishilbuilds daily content team. Three agents, one Gemini key:
//   1. Trend analyst: searches the web (Google Search grounding) for what is trending today in Krishil's lanes.
//   2. Writer: turns the best topic into a 5-6 slide reel script, caption and hashtags, in Krishil's voice.
//   3. Editor: checks the draft against the brand rules and fixes it (or rejects the topic).
// Output: content/queue/<date>/script.json (+ caption.txt). render.mjs turns it into reel.mp4.
// Run: GEMINI_API_KEY=... node content/brain.mjs [--date 2026-12-26] [--topic "own idea"]
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.CONTENT_MODEL || 'gemini-flash-latest';
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const today = arg('--date') || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10); // IST date

export const BRAND = `Creator: Krishil, 18, AI engineer from Junagadh, India. Handle @krishilbuilds. Founder of Ovrix (AI studio: websites, AI agents, AI video).
Taglines: "I build the AI that runs my businesses" and "it does all my work while I sleep". Has 24 AI agents (Ruby is the secretary).
Real things he has built (only claim these): Kaapo (chat-to-edit reel editor, captions in 12 languages), Kaapo Story (voiceover to full YouTube video),
Ovrix agents (12 agents that turn a client brief into a plan and wait for his approval), God View (3D globe of live flights, webcams, ships),
KRISHIL edu hub shop autopilot (WhatsApp orders, UPI, print helper), Saathi (WhatsApp ordering for elders), 6-DOF robotic arm, AI waste segregator, God Father Discord bot.
Lanes: AI tools and news that matter to Indian creators and small businesses, building in public, agents, automation, his builds and lessons.
Voice: first person, simple English a 15-year-old understands, confident, no hype words ("revolutionary", "game-changer", "insane"), no fake numbers, no promises of money.
Never: politics, religion fights, fake news, other people's private info, copyrighted characters, medical or money advice.`;

async function gemini(prompt, { search = false, json = true } = {}) {
  if (!KEY) throw new Error('GEMINI_API_KEY is not set');
  for (let k = 0; k < 4; k++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(search ? { tools: [{ google_search: {} }] } : {}),
        // Search grounding and JSON mode cannot be combined, so grounded calls ask for JSON in the prompt.
        generationConfig: { temperature: 0.7, ...(json && !search ? { responseMimeType: 'application/json' } : {}) },
      }),
    });
    if (r.ok) {
      const j = await r.json();
      const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      const sources = (j.candidates?.[0]?.groundingMetadata?.groundingChunks || []).map((c) => c.web?.uri).filter(Boolean);
      return { text, sources };
    }
    if (![429, 500, 503].includes(r.status)) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 300)}`);
    await new Promise((res) => setTimeout(res, 4000 * (k + 1)));
  }
  throw new Error('Gemini busy');
}
export function parseJSON(t) { t = String(t || '').replace(/```(json)?/g, ''); const a = t.search(/[[{]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']')); return JSON.parse(t.slice(a, b + 1)); }

const TONES = ['violet', 'teal', 'ember', 'blue', 'mono'];

/** Checks a script against the template's limits. Returns a list of problems (empty = fine). */
export function validate(s) {
  const p = [];
  if (!s || !Array.isArray(s.slides)) return ['no slides'];
  if (s.slides.length < 4 || s.slides.length > 8) p.push('needs 4 to 8 slides');
  if (s.slides[0]?.kind !== 'hook') p.push('first slide must be a hook');
  if (s.slides.at(-1)?.kind !== 'end') p.push('last slide must be an end card');
  for (const [i, x] of s.slides.entries()) {
    if (!['hook', 'point', 'list', 'shot', 'end'].includes(x.kind)) p.push(`slide ${i + 1}: unknown kind`);
    const words = JSON.stringify(x).split(/\s+/).length;
    if (words > 40) p.push(`slide ${i + 1}: too many words`);
    if (x.kind === 'list' && (!Array.isArray(x.items) || x.items.length < 2 || x.items.length > 5)) p.push(`slide ${i + 1}: list needs 2-5 items`);
  }
  if (!TONES.includes(s.tone) && s.tone !== 'festive') p.push('unknown tone');
  if (!s.caption || s.caption.length > 2000) p.push('caption missing or too long');
  if (/game.?changer|revolution|insane|guaranteed|crore/i.test(JSON.stringify(s))) p.push('hype or money words');
  return p;
}

export async function analyst(date, ownTopic = '') {
  if (ownTopic) return { topics: [{ title: ownTopic, why: 'chosen by Krishil', angle: ownTopic }], sources: [] };
  // 1) the planner's calendar for today, 2) the radar's hottest trends, 3) a fresh web search
  try {
    const { today } = await import('./planner.mjs');
    const plan = await today();
    if (plan?.topic && plan.kind !== 'library') {
      const radar = JSON.parse(await fs.readFile(path.join(HERE, '..', 'studio', 'data', 'radar.json'), 'utf8').catch(() => '{}'));
      const backup = (radar.top?.today || []).slice(0, 2).map((t) => ({ title: t.title, why: t.why, angle: t.angle, source: t.source }));
      return { topics: [{ title: plan.topic, why: plan.why, angle: [plan.angle, plan.hook && `Hook idea: ${plan.hook}`].filter(Boolean).join(' · ') }, ...backup], sources: [] };
    }
    const radar = JSON.parse(await fs.readFile(path.join(HERE, '..', 'studio', 'data', 'radar.json'), 'utf8'));
    if (Date.now() - Date.parse(radar.updated) < 12 * 3600e3 && radar.top?.today?.length) {
      return { topics: radar.top.today.slice(0, 5).map((t) => ({ title: t.title, why: t.why, angle: t.angle, source: t.source })), sources: radar.top.today.map((t) => t.source).filter(Boolean) };
    }
  } catch { /* no plan or radar yet: search now */ }
  const { text, sources } = await gemini(`${BRAND}
Today is ${date}. You are the trend analyst. Search the web for what is trending in the last 48 hours that fits these lanes, especially in India:
new AI tools and model releases, AI for creators and small shops, automation, festivals or big events today (if any) that a builder can relate to.
Pick 5 topics. For each, give a reel angle that connects it to Krishil's real builds or lessons.
Reply with JSON only: {"topics":[{"title":string,"why":string,"angle":string,"source":string}]}`, { search: true });
  const j = parseJSON(text);
  return { topics: (j.topics || []).slice(0, 5), sources };
}

export async function writer(date, topic, recent = []) {
  const { text } = await gemini(`${BRAND}
You are the writer. Write today's Instagram reel (also posted as a YouTube Short) about:
Topic: ${topic.title}
Angle: ${topic.angle}
Avoid repeating these recent hooks: ${recent.join(' | ') || 'none'}.
Format: a kinetic-text reel, 5 to 7 slides, about 3 seconds each. Every slide shares one colour tone.
Slide kinds:
- {"kind":"hook","small":"short label like DAY 12 or AI NEWS","line1":"setup, max 6 words","line2":"payoff, max 5 words"}
- {"kind":"point","num":"01 · WHY","title":"max 6 words","sub":"max 14 words"}
- {"kind":"list","title":"max 5 words","items":["max 4 words each", "2 to 5 items"]}
- {"kind":"end","line1":"max 3 words","line2":"max 8 words","cta":"comment KEYWORD or ovrix.in","handle":"@krishilbuilds"}
First slide is the hook, last is the end card. Write so a 15-year-old understands.
Reply with JSON only:
{"tone":"one of ${TONES.join(', ')}","slides":[...],"caption":"3 to 6 short lines, first line is the hook, ends with a question or comment keyword","hashtags":["8 to 12 without #"],"title":"YouTube Short title under 70 chars","keyword":"the comment keyword if any"}`);
  return parseJSON(text);
}

export async function editor(draft, topic) {
  const problems = validate(draft);
  const { text } = await gemini(`${BRAND}
You are the editor. Check this reel draft against the brand rules: true claims only (only the real builds listed), no hype, simple words, a hook that stops the scroll, every slide under the word limits.
Known problems from the checker: ${problems.join('; ') || 'none'}.
Fix everything and return the corrected draft in exactly the same JSON shape, plus "score" (1-10) and "notes" (one line).
Topic: ${topic.title}
Draft: ${JSON.stringify(draft)}`);
  const fixed = parseJSON(text);
  return { ...draft, ...fixed };
}

export async function run({ date = today, topic = arg('--topic') } = {}) {
  const dir = path.join(HERE, 'queue', date);
  await fs.mkdir(dir, { recursive: true });
  const recent = [];
  for (const d of (await fs.readdir(path.join(HERE, 'queue')).catch(() => [])).sort().slice(-14)) {
    try { const s = JSON.parse(await fs.readFile(path.join(HERE, 'queue', d, 'script.json'), 'utf8')); recent.push(`${s.slides[0].line1} ${s.slides[0].line2}`); } catch { }
  }
  const trends = await analyst(date, topic);
  let best = null;
  for (const t of trends.topics.slice(0, 3)) {
    try {
      const draft = await writer(date, t, recent);
      const final = await editor(draft, t);
      const problems = validate(final);
      if (!problems.length && (final.score ?? 7) >= 6) { best = { ...final, topic: t }; break; }
      console.log('rejected', t.title, problems, final.score);
    } catch (e) { console.log('writer failed on', t.title, e.message); }
  }
  if (!best) throw new Error('No draft passed the editor today');
  best.date = date;
  best.sources = trends.sources.slice(0, 8);
  await fs.writeFile(path.join(dir, 'trends.json'), JSON.stringify(trends, null, 2));
  await fs.writeFile(path.join(dir, 'script.json'), JSON.stringify(best, null, 2));
  const caption = `${best.caption.trim()}\n\n${(best.hashtags || []).map((h) => '#' + String(h).replace(/^#/, '').replace(/\s+/g, '')).join(' ')}`;
  await fs.writeFile(path.join(dir, 'caption.txt'), caption);
  console.log(`Draft ready: ${dir} · "${best.slides[0].line1} ${best.slides[0].line2}" · score ${best.score ?? '-'}`);
  return { dir, script: best, caption };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
