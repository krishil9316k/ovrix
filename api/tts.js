import { fail } from './_gemini.js';
import { guard, LIMITS } from './_guard.js';

// Kathaa: script to voice. The key stays on the server (GEMINI_API_KEY).
// Returns raw 16-bit mono PCM at 24 kHz, base64. The app sends the script in short pieces
// (under ~600 characters) so every answer stays well under Vercel's response size limit.
const MODELS = (process.env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview,gemini-2.5-flash-preview-tts')
  .split(',').map(s => s.trim()).filter(Boolean);
const VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Zephyr', 'Sulafat', 'Achird', 'Gacrux', 'Sadachbia']);
const STYLES = {
  story: 'Read this like a warm storyteller, with natural pauses and feeling',
  documentary: 'Read this like a calm, serious documentary narrator',
  energetic: 'Read this with energy, like an exciting YouTube explainer',
  calm: 'Read this slowly and calmly, clear and gentle',
};
const BUDGET_MS = 55000;

// POST /api/tts { text, voice, style, lang? } -> { audio: base64 PCM s16le, rate: 24000 }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!(await guard(req, res, LIMITS.tts))) return;
  try {
    const { text, voice = 'Kore', style = 'story', lang = '' } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || text.length > 900) return res.status(400).json({ error: 'bad text' });
    if (!VOICES.has(voice)) return res.status(400).json({ error: 'bad voice' });
    if (!STYLES[style]) return res.status(400).json({ error: 'bad style' });
    if (typeof lang !== 'string' || lang.length > 20) return res.status(400).json({ error: 'bad lang' });
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw Object.assign(new Error('GEMINI_API_KEY is not set'), { status: 503 });

    const prompt = `${STYLES[style]}${lang ? ` in ${lang}` : ''}. Read every word exactly as written, nothing else:\n${text.trim()}`;
    const t0 = Date.now();
    let last;
    for (const model of MODELS) {
      const left = BUDGET_MS - (Date.now() - t0);
      if (left < 6000) break;
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), left);
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: 'POST', signal: ac.signal,
          headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
          }),
        });
        if (r.ok) {
          const j = await r.json();
          const p = (j.candidates?.[0]?.content?.parts || []).find(x => x.inlineData || x.inline_data);
          const d = p && (p.inlineData || p.inline_data);
          if (d?.data) {
            const rate = +((d.mimeType || d.mime_type || '').match(/rate=(\d+)/)?.[1] || 24000);
            return res.status(200).json({ audio: d.data, rate });
          }
          last = Object.assign(new Error('The AI did not read this part. Try different words.'), { status: 422 });
          break;
        }
        last = Object.assign(new Error(`tts ${model} ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: r.status });
        if (![404, 429, 500, 503].includes(r.status)) break;
      } catch {
        last = Object.assign(new Error(`tts ${model} timed out`), { status: 503 });
      } finally { clearTimeout(timer); }
    }
    if (last?.status === 422) return res.status(422).json({ error: last.message });
    throw last || Object.assign(new Error('AI is busy, try again in a minute'), { status: 503 });
  } catch (e) { fail(res, e); }
}
