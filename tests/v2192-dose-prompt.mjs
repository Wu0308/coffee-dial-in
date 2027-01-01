#!/usr/bin/env node
/** Bloom v2.19.4 dose prompt unification test */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function runSuite(name, fn) {
  try { fn(); console.log(`  PASS  ${name}`); return true; }
  catch (e) { console.error(`  FAIL  ${name}\n        ${e.stack || e.message}`); return false; }
}
function withApp(fn) {
  const app = loadBrewCraftApp();
  try {
    const run = (c) => vm.runInContext(c, app.ctx);
    fn(app, run);
    assert.equal(app.errors.length, 0, `app errors: ${JSON.stringify(app.errors)}`);
  } finally { app.destroy(); }
}
const probe = (run, method, roast, dose) => run(`(() => {
  selectMethod(${JSON.stringify(method)}); selectRoast(${JSON.stringify(roast)}); onDoseCommit(${dose});
  const host = document.getElementById('finetune-why-chips');
  const n = host.querySelectorAll('.finetune-why-chip').length;
  const chips = n ? [host.textContent.trim()] : [];
  chips.count = n;
  return { chips, count: n, why: document.getElementById('finetune-why-line')?.textContent || '' };
})()`);

console.log('Running Bloom v2.19.4 dose prompt suite...\n');
const results = [];

results.push(runSuite('1. immersion 46g: exactly one short warn chip, why line keeps grind', () => withApp((app, run) => {
  const r = probe(run, 'immersion', 'light', 46);
  assert.equal(r.count, 1, JSON.stringify(r.chips));
  assert.equal(r.chips[0], '單段水量大，可在自訂步驟拆段，或分兩壺');
  assert.ok(!r.chips.join('').includes('研磨封頂'));
  assert.ok(!r.chips.join('').includes('浸泡時長不變'));
  assert.match(r.why, /調粗/);
})));

results.push(runSuite('2. three_stage 46g: exactly one chip', () => withApp((app, run) => {
  const r = probe(run, 'three_stage', 'medium', 46);
  assert.equal(r.count, 1, JSON.stringify(r.chips));
  assert.match(r.chips[0], /單段水量大/);
})));

results.push(runSuite('3. 8g: exactly one short chip with 粉床過薄', () => withApp((app, run) => {
  const r = probe(run, 'three_stage', 'medium', 8);
  assert.equal(r.count, 1, JSON.stringify(r.chips));
  assert.equal(r.chips[0], '粉床過薄，預熱濾杯、水溫取上緣');
})));

results.push(runSuite('4. 15g normal: 0 chips', () => withApp((app, run) => {
  assert.equal(probe(run, 'three_stage', 'medium', 15).count, 0);
})));

results.push(runSuite('5. version sync & no 帶外', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '2.23.4');
  assert.match(sw, /const APP_VERSION = '2.23.4';/);
  assert.match(html, /const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g) || []).length, 3);
  assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(readme.includes('**v2.20.1**'));
  assert.ok(!html.includes('帶外') && !readme.includes('帶外'));
}));

if (results.includes(false)) process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.19.4 suites passed (0 app errors)`);
