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
