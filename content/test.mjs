// Checks the content team's script rules without calling any API.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { validate, parseJSON } from './brain.mjs';
const good = JSON.parse(fs.readFileSync(new URL('./queue/2026-12-26/script.json', import.meta.url)));
assert.deepEqual(validate(good), []);
assert.ok(validate({ ...good, slides: good.slides.slice(1) }).includes('first slide must be a hook'));
assert.ok(validate({ ...good, caption: 'This is a game changer' }).some((p) => /hype/.test(p)));
assert.ok(validate({ ...good, slides: [...good.slides, ...good.slides] }).length);
assert.deepEqual(parseJSON('```json\n{"a":1}\n```'), { a: 1 });
console.log('✅ Content team checks passed');
import { rollup } from './radar.mjs';
import { kindFor } from './planner.mjs';
const now = Date.parse('2026-12-26T06:00:00Z');
const scans = [{ at: '2026-12-26T05:00:00Z', trends: [{ key: 'a', title: 'A', heat: 9, fit: 9 }] }, { at: '2026-12-20T05:00:00Z', trends: [{ key: 'a', title: 'A', heat: 5, fit: 9 }, { key: 'b', title: 'B', heat: 9, fit: 2 }] }];
const r = rollup(scans, now);
assert.equal(r.today.length, 1); assert.equal(r.week[0].key, 'a'); assert.equal(r.week[0].seen, 2);
assert.equal(kindFor('2026-12-29', true), 'library'); assert.equal(kindFor('2026-12-29', false), 'trend'); assert.equal(kindFor('2026-12-27', true), 'build');
console.log('✅ Radar and planner checks passed');
