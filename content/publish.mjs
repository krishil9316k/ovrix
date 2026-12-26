// Publisher: posts content/queue/<date>/reel.mp4 to Instagram (Reel) and YouTube (Short).
// Runs only after Krishil approves the day's reel (GitHub "Review deployments" on his phone),
// unless the repo variable AUTO_PUBLISH is set to "true".
// Each platform is skipped quietly if its keys are not set, so it can be switched on one at a time.
//
// Env (GitHub repo secrets):
//   SUPABASE_URL, SUPABASE_SERVICE_KEY     public "reels" bucket so Instagram can fetch the video
//   IG_USER_ID, IG_ACCESS_TOKEN            Instagram professional account + long-lived token (instagram_content_publish)
//   IG_GRAPH_HOST                          graph.instagram.com (Instagram Login) or graph.facebook.com (Facebook Login)
//   YT_CLIENT_ID, YT_CLIENT_SECRET, YT_REFRESH_TOKEN   YouTube Data API v3, scope youtube.upload
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const env = (k, d = '') => String(process.env[k] || d).trim();
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : ''; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const GRAPH = `https://${env('IG_GRAPH_HOST', 'graph.instagram.com')}/v23.0`;

async function uploadPublic(file, key) {
  const url = env('SUPABASE_URL'), sk = env('SUPABASE_SERVICE_KEY');
  if (!url || !sk) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_KEY not set (needed so Instagram can fetch the video)');
  const h = { authorization: `Bearer ${sk}`, apikey: sk };
  // create the public bucket once (409 = already there)
  await fetch(`${url}/storage/v1/bucket`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'reels', name: 'reels', public: true }) });
  const r = await fetch(`${url}/storage/v1/object/reels/${key}`, { method: 'POST', headers: { ...h, 'content-type': 'video/mp4', 'x-upsert': 'true' }, body: await fs.readFile(file) });
  if (!r.ok) throw new Error(`storage upload ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return `${url}/storage/v1/object/public/reels/${key}`;
}

async function instagram(videoUrl, coverUrl, caption) {
  const id = env('IG_USER_ID'), token = env('IG_ACCESS_TOKEN');
  if (!id || !token) return { skipped: 'IG_USER_ID / IG_ACCESS_TOKEN not set' };
  const q = (o) => new URLSearchParams({ ...o, access_token: token });
  let r = await fetch(`${GRAPH}/${id}/media`, { method: 'POST', body: q({ media_type: 'REELS', video_url: videoUrl, cover_url: coverUrl, caption, share_to_feed: 'true' }) });
  let j = await r.json();
  if (!j.id) throw new Error('Instagram container: ' + JSON.stringify(j.error || j).slice(0, 300));
  const container = j.id;
  for (let k = 0; k < 40; k++) {                       // Instagram processes the video first (up to ~5 min)
    await sleep(8000);
    j = await (await fetch(`${GRAPH}/${container}?${q({ fields: 'status_code,status' })}`)).json();
    if (j.status_code === 'FINISHED') break;
    if (j.status_code === 'ERROR' || j.status_code === 'EXPIRED') throw new Error('Instagram processing: ' + (j.status || j.status_code));
  }
  r = await fetch(`${GRAPH}/${id}/media_publish`, { method: 'POST', body: q({ creation_id: container }) });
  j = await r.json();
  if (!j.id) throw new Error('Instagram publish: ' + JSON.stringify(j.error || j).slice(0, 300));
  return { id: j.id };
}

async function youtube(file, title, description, tags) {
  const cid = env('YT_CLIENT_ID'), cs = env('YT_CLIENT_SECRET'), rt = env('YT_REFRESH_TOKEN');
  if (!cid || !cs || !rt) return { skipped: 'YouTube keys not set' };
  const tok = await (await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: cid, client_secret: cs, refresh_token: rt, grant_type: 'refresh_token' }) })).json();
  if (!tok.access_token) throw new Error('YouTube token: ' + JSON.stringify(tok).slice(0, 200));
  const buf = await fs.readFile(file);
  const meta = { snippet: { title: `${title} #Shorts`.slice(0, 100), description, tags: tags.slice(0, 15), categoryId: '28' }, status: { privacyStatus: 'public', selfDeclaredMadeForKids: false } };
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST', headers: { authorization: `Bearer ${tok.access_token}`, 'content-type': 'application/json', 'x-upload-content-type': 'video/mp4', 'x-upload-content-length': String(buf.length) }, body: JSON.stringify(meta) });
  const loc = init.headers.get('location');
  if (!loc) throw new Error('YouTube upload start: ' + init.status + ' ' + (await init.text()).slice(0, 200));
  const up = await fetch(loc, { method: 'PUT', headers: { 'content-type': 'video/mp4' }, body: buf });
  const j = await up.json();
  if (!j.id) throw new Error('YouTube upload: ' + JSON.stringify(j).slice(0, 200));
  return { id: j.id, url: `https://youtube.com/shorts/${j.id}` };
}

export async function publish(date) {
  const dir = path.join(HERE, 'queue', date);
  const script = JSON.parse(await fs.readFile(path.join(dir, 'script.json'), 'utf8'));
  const caption = await fs.readFile(path.join(dir, 'caption.txt'), 'utf8');
  const done = JSON.parse(await fs.readFile(path.join(dir, 'published.json'), 'utf8').catch(() => '{}'));
  const out = { ...done };
  if (!done.instagram?.id) {
    try {
      const v = await uploadPublic(path.join(dir, 'reel.mp4'), `${date}.mp4`);
      const c = await uploadPublic(path.join(dir, 'cover.jpg'), `${date}.jpg`).catch(() => '');
      out.instagram = await instagram(v, c, caption);
    } catch (e) { out.instagram = { error: e.message }; }
  }
  if (!done.youtube?.id) {
    try { out.youtube = await youtube(path.join(dir, 'reel.mp4'), script.title || script.slides[0].line1, caption, script.hashtags || []); }
    catch (e) { out.youtube = { error: e.message }; }
  }
  out.at = new Date().toISOString();
  await fs.writeFile(path.join(dir, 'published.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
  if (out.instagram?.error || out.youtube?.error) process.exitCode = 1;
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const date = arg('--date') || new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  publish(date).catch((e) => { console.error(e.message); process.exit(1); });
}
