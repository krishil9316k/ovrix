// Producer: renders content/queue/<date>/script.json into reel.mp4 (1080x1920, 30 fps) and cover.jpg.
// Steps the template's clock frame by frame in headless Chromium and pipes JPEGs into ffmpeg,
// so a 20 s reel takes about 30 s and every frame is exact.
// Run: node content/render.mjs [--date 2026-12-26]   (needs: npm i -D playwright, npx playwright install chromium, ffmpeg)
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beat, seedFor } from './music.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const FPS = 30;

function serve(root) {
  const types = { '.html': 'text/html', '.woff2': 'font/woff2', '.js': 'text/javascript' };
  const srv = http.createServer(async (req, res) => {
    const p = path.join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!p.startsWith(root)) { res.writeHead(403).end(); return; }
    try { const b = await fs.readFile(p); res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }).end(b); }
    catch { res.writeHead(404).end(); }
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

export async function render(date) {
  const dir = path.join(HERE, 'queue', date);
  const script = JSON.parse(await fs.readFile(path.join(dir, 'script.json'), 'utf8'));
  const { chromium } = await import('playwright');
  const srv = await serve(HERE);
  const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
    await page.addInitScript((s) => { window.SCRIPT = s; }, { tone: script.tone, slides: script.slides });
    await page.goto(`http://127.0.0.1:${srv.address().port}/reel-template.html`);
    await page.evaluate('window.ready');
    const dur = await page.evaluate('window.DURATION');
    const out = path.join(dir, 'reel.mp4');
    // original beat made in code for this reel (set script.music = false for a silent reel, e.g. to add Instagram audio)
    const wav = path.join(dir, 'music.wav');
    const audio = script.music === false ? ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
      : (await fs.writeFile(wav, beat({ seconds: dur + 0.5, tone: script.tone, seed: seedFor(date) })), ['-i', wav]);
    const ff = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-i', '-',
      ...audio, '-shortest',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
    const n = Math.round(dur * FPS);
    for (let i = 0; i < n; i++) {
      const url = await page.evaluate((t) => { window.frame(t); return document.getElementById('c').toDataURL('image/jpeg', 0.93); }, i / FPS);
      const buf = Buffer.from(url.split(',')[1], 'base64');
      if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    }
    ff.stdin.end();
    await new Promise((r, j) => ff.on('close', (c) => (c ? j(new Error('ffmpeg ' + c)) : r())));
    await fs.rm(wav, { force: true });
    // cover = the end card, fully drawn
    const cover = await page.evaluate((t) => { window.frame(t); return document.getElementById('c').toDataURL('image/jpeg', 0.9); }, dur - 0.6);
    await fs.writeFile(path.join(dir, 'cover.jpg'), Buffer.from(cover.split(',')[1], 'base64'));
    console.log(`Rendered ${out} (${dur.toFixed(1)} s)`);
    return out;
  } finally { await browser.close(); srv.close(); }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const date = arg('--date') || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  render(date).catch((e) => { console.error(e.message); process.exit(1); });
}
