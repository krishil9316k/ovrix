import { fail } from './_gemini.js';
import { guard, LIMITS } from './_guard.js';

// Kaapo Story scene art. The key stays on the server (GEMINI_API_KEY).
// Cheapest model first; the next one is tried if a model is busy or missing.
const MODELS = (process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-lite-image,gemini-3.1-flash-image,gemini-2.5-flash-image')
  .split(',').map(s => s.trim()).filter(Boolean);
const ASPECTS = new Set(['16:9', '9:16', '1:1']);
const BUDGET_MS = 55000;

// POST /api/image { prompt, aspect: '16:9'|'9:16'|'1:1', refs?: [base64 jpeg] (cast sheets, max 3) }
// -> { image: base64, mime }
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!(await guard(req, res, LIMITS.image))) return;
  try {
    const { prompt, aspect = '16:9', refs = [] } = req.body || {};
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 4000) return res.status(400).json({ error: 'bad prompt' });
    if (!ASPECTS.has(aspect)) return res.status(400).json({ error: 'bad aspect' });
    if (!Array.isArray(refs) || refs.length > 3 || refs.some(r => typeof r !== 'string' || r.length > 1_500_000)) return res.status(400).json({ error: 'bad refs' });
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw Object.assign(new Error('GEMINI_API_KEY is not set'), { status: 503 });

    const parts = [
      { text: `${prompt}\nNo text, letters, captions, logos or watermarks in the image.${refs.length ? ' Keep every character exactly as in the reference images (same face, hair, clothes, colours).' : ''}` },
      ...refs.map(data => ({ inline_data: { mime_type: 'image/jpeg', data } })),
    ];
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
            contents: [{ role: 'user', parts }],
            generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: aspect } },
          }),
        });
        if (r.ok) {
          const j = await r.json();
          const img = (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData || p.inline_data);
          const d = img && (img.inlineData || img.inline_data);
          if (d?.data) return res.status(200).json({ image: d.data, mime: d.mimeType || d.mime_type || 'image/png' });
          last = Object.assign(new Error('The AI did not draw this scene (it may break the content rules). Try different words.'), { status: 422 });
          break;
        }
        last = Object.assign(new Error(`image ${model} ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: r.status });
        if (![404, 429, 500, 503].includes(r.status)) break;
      } catch {
        last = Object.assign(new Error(`image ${model} timed out`), { status: 503 });
      } finally { clearTimeout(timer); }
    }
    if (last?.status === 422) return res.status(422).json({ error: last.message });
    throw last || Object.assign(new Error('AI is busy, try again in a minute'), { status: 503 });
  } catch (e) { fail(res, e); }
}
