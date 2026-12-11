// Security checks: AI endpoint guard (origin + rate limits, fail closed) and Razorpay dispute/refund alerts.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { guard, sameSite } from '../../api/_guard.js';
import { verifyRazorpay, normalizeRazorpay } from '../lib/webhooks.js';
import { createBilling } from '../agents/billing.js';

const res = () => { const r = { code: 0, body: null, h: {} }; r.status = c => (r.code = c, r); r.json = b => (r.body = b, r); r.setHeader = (k, v) => (r.h[k] = v); return r; };
const req = (origin, host = 'ovrix.in') => ({ headers: { host, origin, 'x-forwarded-for': '1.2.3.4' } });
const L = { bucket: 't', perIp: 2, windowSec: 600, perDay: 100 };
const fakeDb = () => { const c = {}; return { rpc: async (_f, a) => { c[a.p_key] = (c[a.p_key] || 0) + 1; return { data: c[a.p_key] <= a.p_max, error: null }; } }; };
let n = 0; const ok = (m) => { n++; console.log('  ✓ ' + m); };

assert.equal(sameSite(req('https://ovrix.in')), true);
assert.equal(sameSite(req('https://evil.com')), false);
assert.equal(sameSite(req(undefined)), false);
assert.equal(sameSite({ headers: { host: 'ovrix.in', referer: 'https://ovrix.in/kaapo/app' } }), true);
ok('only our own site may call the AI endpoints');

{ const r = res(); assert.equal(await guard(req('https://evil.com'), r, L, { db: fakeDb() }), false); assert.equal(r.code, 403); }
ok('other websites get 403');

{ const d = fakeDb(); for (let i = 0; i < 2; i++) assert.equal(await guard(req('https://ovrix.in'), res(), L, { db: d }), true);
  const r = res(); assert.equal(await guard(req('https://ovrix.in'), r, L, { db: d }), false); assert.equal(r.code, 429); }
ok('3rd call over the per-visitor limit gets 429');

{ const d = fakeDb(); const r = res(); const L2 = { ...L, perIp: 99, perDay: 1 };
  await guard(req('https://ovrix.in'), res(), L2, { db: d }); assert.equal(await guard(req('https://ovrix.in'), r, L2, { db: d }), false); assert.equal(r.code, 429); }
ok('daily cap for the whole site is enforced');

{ const r = res(); const broken = { rpc: async () => { throw new Error('db down'); } };
  assert.equal(await guard(req('https://ovrix.in'), r, L, { db: broken }), false); assert.equal(r.code, 503); }
ok('limiter down => refuse (fail closed, no unlimited bill)');

{ const body = Buffer.from(JSON.stringify({ event: 'payment.dispute.created', payload: { dispute: { entity: { id: 'disp_1', payment_id: 'pay_9', amount: 50000, currency: 'INR' } } } }));
  const sig = crypto.createHmac('sha256', 'whsec').update(body).digest('hex');
  assert.equal(verifyRazorpay(body, sig, 'whsec'), true);
  assert.equal(verifyRazorpay(body, sig.replace(/.$/, c => c === 'a' ? 'b' : 'a'), 'whsec'), false);
  const e = normalizeRazorpay(JSON.parse(body), 'ev1'); assert.equal(e.kind, 'dispute'); assert.equal(e.amount, 500);
  const posts = []; const b = createBilling({ db: { insertPayment: async () => ({ id: 'p1' }), log: async () => {}, claimPayment: async () => ({}) }, discord: { postTo: async (c, m) => posts.push([c, m]) } });
  const out = await b.handleEvent(e); assert.equal(out.dispute, true); assert.match(posts[0][1], /chargeback/i); }
ok('signed dispute webhook => urgent #payments alert; tampered signature refused');

{ const e = normalizeRazorpay({ event: 'refund.created', payload: { refund: { entity: { id: 'rfnd_1', payment_id: 'pay_1', amount: 1000, currency: 'INR' } } } });
  assert.equal(e.kind, 'refund'); assert.notEqual(e.event_id, normalizeRazorpay({ event: 'refund.processed', payload: { refund: { entity: { id: 'rfnd_1', amount: 1000 } } } }).event_id); }
ok('refund.created alerts too (so a refund you did not start is noticed)');

console.log(`✅ All ${n} security checks passed`);
