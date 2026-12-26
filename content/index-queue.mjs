// Builds studio/data/queue.json (drafts and posted reels) for the Studio dashboard.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = async (f) => { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return null; } };
const q = path.join(HERE, 'queue'), items = [];
for (const d of (await fs.readdir(q).catch(() => [])).sort().reverse().slice(0, 60)) {
  const s = await read(path.join(q, d, 'script.json')); if (!s) continue;
  const p = await read(path.join(q, d, 'published.json'));
  const caption = await fs.readFile(path.join(q, d, 'caption.txt'), 'utf8').catch(() => '');
  items.push({
    date: d, kind: s.kind === 'library' ? 'library' : 'new',
    hook: s.kind === 'library' ? s.hook : [s.slides?.[0]?.line1, s.slides?.[0]?.line2].filter(Boolean).join(' '),
    topic: s.topic?.title || s.about || '', score: s.score ?? null, slides: s.slides?.length || 0, caption,
    instagram: p?.instagram?.id ? 'posted' : p?.instagram?.error ? 'error' : p?.instagram?.skipped ? 'off' : 'waiting',
    youtube: p?.youtube?.url || (p?.youtube?.error ? 'error' : p?.youtube?.skipped ? 'off' : 'waiting'),
  });
}
await fs.mkdir(path.join(HERE, '..', 'studio', 'data'), { recursive: true });
await fs.writeFile(path.join(HERE, '..', 'studio', 'data', 'queue.json'), JSON.stringify({ updated: new Date().toISOString(), items }, null, 1));
console.log('Queue index:', items.length, 'reels');
