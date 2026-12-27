// Mocked tests for comment-to-DM. No keys, no network.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { verifyMeta, verifyChallenge, commentsFrom, matchKeyword, makeIgDm } from '../lib/igdm.js';
import ALL from '../../content/keywords.json' with { type: 'json' };
const { _note, ...KW } = ALL;
let passed = 0; const ok = (n) => { passed++; console.log('  ✓', n); };

const body = Buffer.from(JSON.stringify({ object: 'instagram' }));
const sig = 'sha256=' + crypto.createHmac('sha256', 's3cret').update(body).digest('hex');
assert.equal(verifyMeta(body, sig, 's3cret'), true);
assert.equal(verifyMeta(Buffer.concat([body, Buffer.from(' ')]), sig, 's3cret'), false);
assert.equal(verifyMeta(body, sig, ''), false);
assert.equal(verifyMeta(body, 'sha256=00', 's3cret'), false);
ok('Meta signature: valid accepted, tampered/unconfigured/garbage rejected');

const P = (o) => new URLSearchParams(o);
assert.equal(verifyChallenge(P({ 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '12345' }), 'tok'), '12345');
assert.equal(verifyChallenge(P({ 'hub.mode': 'subscribe', 'hub.verify_token': 'bad', 'hub.challenge': '1' }), 'tok'), null);
assert.equal(verifyChallenge(P({ 'hub.mode': 'subscribe', 'hub.verify_token': 'tok', 'hub.challenge': '<script>' }), 'tok'), null);
assert.equal(verifyChallenge(P({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '1' }), ''), null);
ok('Webhook handshake: right token only, challenge sanitised');

assert.equal(matchKeyword('kathaa 🔥', KW), 'KATHAA');
assert.equal(matchKeyword('Setup!!', KW), 'SETUP');
assert.equal(matchKeyword('setups please', KW), null);
assert.equal(matchKeyword('nice reel', KW), null);
assert.equal(matchKeyword('yes', KW), 'YES');
ok('Keyword match: whole word, any case, emoji/punctuation ignored');

const ev = (id, from, text, username = 'fan') => ({ field: 'comments', value: { id, text, from: { id: from, username }, media: { id: 'm1' } } });
const payload = { object: 'instagram', entry: [{ id: 'ME', changes: [ev('c1', 'u1', 'KATHAA'), ev('c2', 'u1', 'kathaa again'), ev('c3', 'u2', 'wow'), ev('c4', 'ME', 'Sent you the link KATHAA', 'krishilbuilds'), ev('c5', 'u3', 'setup')] }] };
assert.equal(commentsFrom(payload, 'ME').length, 4);
ok('Own comments skipped (no DM loop)');

const calls = []; const store = new Map();
const db = { async seen(u, k) { return store.has(u + k); }, async save(r) { store.set(r.ig_user_id + r.keyword, r); } };
const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ id: 'x' }) }; };
const res = await makeIgDm({ igUserId: 'ME', token: 't', keywords: KW, db, fetchImpl }).handle(payload);
assert.deepEqual(res.map((r) => r.status), ['sent', 'duplicate', 'no-keyword', 'sent']);
const dms = calls.filter((c) => c.url.endsWith('/ME/messages'));
assert.equal(dms.length, 2);
assert.deepEqual(dms[0].body.recipient, { comment_id: 'c1' });
assert.match(dms[0].body.message.text, /ovrix\.in\/kathaa/);
assert.equal(calls.filter((c) => c.url.includes('/replies')).length, 2);
assert.equal(store.size, 2);
ok('One DM per person per keyword, public reply, lead saved');

const bad = async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'outside window' } }) });
const r2 = await makeIgDm({ igUserId: 'ME', token: 't', keywords: KW, db: { seen: async () => false, save: async () => { throw new Error('should not save'); } }, fetchImpl: bad }).handle({ object: 'instagram', entry: [{ changes: [ev('c9', 'u9', 'YES')] }] });
assert.equal(r2[0].status, 'error');
ok('Failed DM is reported and not saved as a lead (can retry)');

console.log(`✅ Comment-to-DM: ${passed} checks passed`);
