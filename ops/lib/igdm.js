// Comment-to-DM: when someone comments a reel keyword (KATHAA, SETUP, ...), send them the link
// as an Instagram private reply, answer the comment publicly, and save them as a lead.
// Pure logic + injected fetch/db so it is fully testable without keys.
import crypto from 'node:crypto';

/** Meta signs webhook bodies: X-Hub-Signature-256: sha256=<hmac of raw body with the app secret>. */
export function verifyMeta(rawBuf, header, appSecret) {
  if (!header || !appSecret) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBuf).digest('hex');
  const A = Buffer.from(String(header)), B = Buffer.from(expected);
  return A.length === B.length && crypto.timingSafeEqual(A, B);
}

/** GET verification handshake. Returns the challenge string or null. */
export function verifyChallenge(params, verifyToken) {
  if (!verifyToken) return null;
  if (params.get('hub.mode') !== 'subscribe') return null;
  const t = String(params.get('hub.verify_token') || '');
  const A = Buffer.from(t), B = Buffer.from(String(verifyToken));
  if (A.length !== B.length || !crypto.timingSafeEqual(A, B)) return null;
  const c = String(params.get('hub.challenge') || '');
  return /^[\w-]{1,200}$/.test(c) ? c : null;
}

/** Pull comment events out of a webhook payload. Skips our own comments and replies-to-replies. */
export function commentsFrom(payload, ownId = '') {
  const out = [];
  if (!payload || payload.object !== 'instagram') return out;
  for (const e of payload.entry || []) {
    for (const ch of e.changes || []) {
      if (ch.field !== 'comments' || !ch.value) continue;
      const v = ch.value;
      if (!v.id || !v.from || !v.from.id) continue;
      if (ownId && String(v.from.id) === String(ownId)) continue;      // our own public replies
      if (v.from.self_ig_scoped_id && v.from.self_ig_scoped_id === v.from.id) continue;
      out.push({ commentId: String(v.id), fromId: String(v.from.id), username: String(v.from.username || ''),
        text: String(v.text || ''), mediaId: String(v.media && v.media.id || ''), parentId: String(v.parent_id || '') });
    }
  }
  return out;
}

/** Find the keyword in a comment: whole word, any case, ignores emoji and punctuation. */
export function matchKeyword(text, keywords) {
  const words = String(text || '').toUpperCase().normalize('NFKC').split(/[^A-Z0-9]+/).filter(Boolean);
  for (const k of Object.keys(keywords)) if (words.includes(k.toUpperCase())) return k.toUpperCase();
  return null;
}

export function makeIgDm({ igUserId, token, host = 'graph.instagram.com', keywords, db, fetchImpl = fetch, publicReply = true }) {
  const GRAPH = `https://${host}/v25.0`;
  const post = async (path, body) => {
    const r = await fetchImpl(`${GRAPH}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(`${path} ${r.status}: ${JSON.stringify(j.error || j).slice(0, 200)}`);
    return j;
  };

  /** Returns what happened for each comment: 'sent' | 'duplicate' | 'no-keyword' | 'error'. */
  async function handle(payload) {
    const results = [];
    for (const c of commentsFrom(payload, igUserId)) {
      const k = matchKeyword(c.text, keywords);
      if (!k) { results.push({ id: c.commentId, status: 'no-keyword' }); continue; }
      // one DM per person per keyword (Instagram also allows only one private reply per comment)
      if (db && await db.seen(c.fromId, k)) { results.push({ id: c.commentId, status: 'duplicate', keyword: k }); continue; }
      const kw = keywords[k];
      try {
        await post(`/${igUserId}/messages`, { recipient: { comment_id: c.commentId }, message: { text: kw.dm } });
        if (publicReply && kw.reply) await post(`/${c.commentId}/replies`, { message: kw.reply.replace('{name}', c.username ? '@' + c.username : '') }).catch(() => {});
        if (db) await db.save({ ig_user_id: c.fromId, username: c.username, keyword: k, comment_id: c.commentId, media_id: c.mediaId, comment: c.text.slice(0, 500) });
        results.push({ id: c.commentId, status: 'sent', keyword: k });
      } catch (e) { results.push({ id: c.commentId, status: 'error', keyword: k, error: e.message }); }
    }
    return results;
  }
  return { handle };
}

/** Supabase-backed store (table ig_leads, see ops/ig-leads.sql). */
export function supabaseLeads(client) {
  return {
    async seen(igUserId, keyword) {
      const { data, error } = await client.from('ig_leads').select('id').eq('ig_user_id', igUserId).eq('keyword', keyword).limit(1);
      if (error) throw new Error('ig_leads read: ' + error.message);
      return !!(data && data.length);
    },
    async save(row) {
      const { error } = await client.from('ig_leads').insert(row);
      if (error && !/duplicate/i.test(error.message)) throw new Error('ig_leads insert: ' + error.message);
    },
  };
}
