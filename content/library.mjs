// Library agent: brings Krishil's old videos back as reels.
// Old videos live in the Supabase storage bucket "library" (drag them in from the Supabase dashboard).
// Each run picks the oldest one that hasn't been posted, has Gemini watch it and write the hook and caption
// in Krishil's voice, then makes a clean 1080x1920 reel with the hook on screen for the first seconds.
// Output: content/queue/<date>/ script.json, caption.txt, reel.mp4, cover.jpg  (same as brain + render)
// Run: GEMINI_API_KEY=... SUPABASE_URL=... SUPABASE_SERVICE_KEY=... node content/library.mjs [--date 2026-12-27]
import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { BRAND, parseJSON } from './brain.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const env = (k, d = '') => String(process.env[k] || d).trim();
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const POSTED = path.join(HERE, 'library-posted.json');
const MODEL = env('CONTENT_MODEL', 'gemini-flash-latest');

function sb() {
  const url = env('SUPABASE_URL'), key = env('SUPABASE_SERVICE_KEY');
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY not set');
  return { url, h: { authorization: `Bearer ${key}`, apikey: key } };
}

/** Videos in the library bucket, oldest first. */
export async function listLibrary() {
  const { url, h } = sb();
  const r = await fetch(`${url}/storage/v1/object/list/library`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ prefix: '', limit: 1000, sortBy: { column: 'created_at', order: 'asc' } }) });
  if (r.status === 400 || r.status === 404) return [];
  if (!r.ok) throw new Error(`library list ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).filter((o) => /\.(mp4|mov|m4v|webm)$/i.test(o.name));
}

export async function nextUnposted() {
  const posted = new Set(JSON.parse(await fs.readFile(POSTED, 'utf8').catch(() => '[]')));
  return (await listLibrary()).find((o) => !posted.has(o.name)) || null;
}

function ff(args) { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { encoding: 'utf8' }); if (r.status) throw new Error('ffmpeg: ' + r.stderr.slice(-300)); }
function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', file], { encoding: 'utf8' });
  const j = JSON.parse(r.stdout || '{}');
  return { w: j.streams?.[0]?.width || 1080, h: j.streams?.[0]?.height || 1920, dur: +(j.format?.duration || 0) };
}

async function watch(file, name) {
  // a small copy for the AI to watch (inline video must stay under ~20 MB)
  const small = file.replace(/\.\w+$/, '.small.mp4');
  ff(['-i', file, '-t', '90', '-vf', 'scale=-2:480,fps=12', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-c:a', 'aac', '-b:a', '48k', small]);
  const data = (await fs.readFile(small)).toString('base64');
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': env('GEMINI_API_KEY') },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [
        { inline_data: { mime_type: 'video/mp4', data } },
        { text: `${BRAND}
This is one of Krishil's older videos (file name: "${name}"). Watch it and say only what you can see or hear; do not invent facts.
Write it up as today's reel, posted again for his building-in-public series.
Reply with JSON only: {"about":"one line, what the video shows","hook":"on-screen hook for the first 3 seconds, max 7 words","caption":"3 to 5 short lines in first person, first line is the hook, end with a question or a comment keyword","hashtags":["8 to 12 without #"],"title":"YouTube Short title under 70 chars","ok":true or false (false if the video is private, blurry, unsafe, has other people's private info, or is not Krishil's own work)}` },
      ] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.6 },
    }),
  });
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return parseJSON((j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join(''));
}

function esc(t) { return String(t).replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019').replace(/%/g, '\\%'); }

export async function runLibrary(date) {
  const item = await nextUnposted();
  if (!item) return null;
  const dir = path.join(HERE, 'queue', date);
  await fs.mkdir(dir, { recursive: true });
  const { url, h } = sb();
  const src = path.join(dir, 'source' + path.extname(item.name).toLowerCase());
  const r = await fetch(`${url}/storage/v1/object/library/${encodeURIComponent(item.name)}`, { headers: h });
  if (!r.ok) throw new Error(`download ${r.status}`);
  await fs.writeFile(src, Buffer.from(await r.arrayBuffer()));

  const info = probe(src);
  const ai = await watch(src, item.name);
  if (ai.ok === false) {
    // never post it; remember so it is skipped next time
    const posted = JSON.parse(await fs.readFile(POSTED, 'utf8').catch(() => '[]'));
    posted.push(item.name); await fs.writeFile(POSTED, JSON.stringify(posted, null, 2));
    console.log('Skipped (editor said no):', item.name, ai.about);
    return runLibrary(date);
  }

  // 1080x1920: the video fits the frame, a blurred copy fills the rest; hook on screen for the first 3 s; max 90 s
  const font = path.join(HERE, 'fonts', 'geist.woff2');
  const fontArg = await fs.access(font).then(() => `:fontfile='${font}'`).catch(() => '');
  const vf = [
    `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=30:3,eq=brightness=-0.12[bg]`,
    `[0:v]scale=1080:1920:force_original_aspect_ratio=decrease[fg]`,
    `[bg][fg]overlay=(W-w)/2:(H-h)/2,drawbox=y=ih*0.11:w=iw:h=210:color=black@0.55:t=fill:enable='lt(t,3)',drawtext=text='${esc(ai.hook || '')}'${fontArg}:fontcolor=white:fontsize=64:x=(w-text_w)/2:y=h*0.11+70:enable='lt(t,3)'[v]`,
  ].join(';');
  const out = path.join(dir, 'reel.mp4');
  ff(['-i', src, '-t', String(Math.min(90, info.dur || 90)), '-filter_complex', vf, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
  ff(['-ss', '1', '-i', out, '-frames:v', '1', '-q:v', '3', path.join(dir, 'cover.jpg')]);
  await fs.rm(src, { force: true }); await fs.rm(src.replace(/\.\w+$/, '.small.mp4'), { force: true });

  const script = { kind: 'library', source: item.name, about: ai.about, hook: ai.hook, caption: ai.caption, hashtags: ai.hashtags || [], title: ai.title || ai.hook, date };
  await fs.writeFile(path.join(dir, 'script.json'), JSON.stringify(script, null, 2));
  await fs.writeFile(path.join(dir, 'caption.txt'), `${String(ai.caption || '').trim()}\n\n${(ai.hashtags || []).map((t) => '#' + String(t).replace(/^#/, '').replace(/\s+/g, '')).join(' ')}`);
  const posted = JSON.parse(await fs.readFile(POSTED, 'utf8').catch(() => '[]'));
  posted.push(item.name); await fs.writeFile(POSTED, JSON.stringify(posted, null, 2));
  console.log(`Library reel ready: ${item.name} · "${ai.hook}"`);
  return { dir, script };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const date = arg('--date') || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  runLibrary(date).then((r) => { if (!r) { console.log('Library is empty or fully posted'); process.exitCode = 3; } })
    .catch((e) => { console.error(e.message); process.exit(1); });
}
