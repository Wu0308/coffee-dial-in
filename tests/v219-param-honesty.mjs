#!/usr/bin/env node
/**
 * Bloom v2.19.0 Param Honesty Verification Suite
 *
 *   1. Honest copy: Hoffmann 96 estimate, Matsuya 傳承整理, immersion generic, inspiration copy matches code
 *   2. Tail time smoothing: monotonic, no single-step jump > 10s (dose by 1g), base dose unchanged
 *   3. Ice fraction 25/40/50: mass conservation, default 40 unchanged, save compat
 *   4. Sensory radar low/mid/high labels
 *   5. Four-six pours not overwritten by roast switch; inspiration resets pours
 *   6. Version sync & forbidden wording
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

function runSuite(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    return true;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err.stack || err.message}`);
    return false;
  }
}

function withApp(fn) {
  const app = loadBrewCraftApp();
  try {
    const run = (code) => vm.runInContext(code, app.ctx);
    fn(app, run);
    assert.equal(app.errors.length, 0, `app errors: ${JSON.stringify(app.errors)}`);
  } finally {
    app.destroy();
  }
}

console.log('Running Bloom v2.19.0 Param Honesty test suite...\n');
const results = [];

// 1. Honest copy
results.push(runSuite('1. Honest copy labels (Hoffmann estimate, Matsuya heritage, immersion generic, inspiration)', () => {
  withApp((app, run) => {
    const hoff = run(`getMethodAnchor('hoffmann', 'medium', 3, 30).tempSource`);
    assert.match(hoff, /^推估/);
    assert.match(hoff, /原版無固定數字/);
    const mats = run(`(() => { const a = getMethodAnchor('matsuya', 'medium', 3, 20); return [a.ratioSource, a.tempSource, a.grindSource, a.timeSource]; })()`);
    for (const t of mats) assert.match(t, /^傳承整理/);
    const imm = run(`(() => { const a = getMethodAnchor('immersion', 'medium', 3, 15); return a.ratioSource + a.timeSource; })()`);
    assert.match(imm, /通用版/);
    assert.match(imm, /Hoffmann／Kasuya／Hario/);
    assert.equal(run(`shortSourceTag('推估 · x')`), '推估');
    assert.equal(run(`shortSourceTag('傳承整理 · x')`), '傳承');
    // immersion window copy no longer claims +15s
    const immBig = run(`getMethodAnchor('immersion', 'medium', 3, 30).timeSource`);
    assert.doesNotMatch(immBig, /\+15s/);
  });
  assert.doesNotMatch(html, /65% 熱萃/, 'inspiration must not claim 65/35');
  assert.doesNotMatch(html, /微細刻度/, 'inspiration must not claim fine grind step');
  assert.doesNotMatch(html, /收窄粉水比搭配/, 'inspiration must not claim narrowed ratio');
  assert.equal(html.includes('帶外'), false);
  assert.ok(html.includes('傳承整理深悶蒸 3:00'));
  assert.equal(html.includes('開閥落水約 +15s'), false);
}));

// 2. Tail smoothing
results.push(runSuite('2. Tail time smoothing: monotonic, no step > 10s, base doses unchanged', () => {
  withApp((app, run) => {
    for (const method of ['single_pour', 'three_stage']) {
      let prev = null;
      for (let d = 8; d <= 50; d++) {
        const v = run(`getDoseTailTimeDelta('${method}', ${d})`);
        assert.equal(Math.abs(v % 5), 0, `${method} ${d}g must be a multiple of 5s`);
        if (prev !== null) {
          assert.ok(v >= prev, `${method} ${d}g must be monotonic (${prev} -> ${v})`);
          assert.ok(Math.abs(v - prev) <= 10, `${method} ${d}g step jump ${prev} -> ${v} exceeds 10s`);
        }
        prev = v;
      }
      assert.equal(run(`getDoseTailTimeDelta('${method}', 10)`), -15);
      assert.equal(run(`getDoseTailTimeDelta('${method}', 15)`), 0);
      assert.equal(run(`getDoseTailTimeDelta('${method}', 20)`), 0);
      assert.equal(run(`getDoseTailTimeDelta('${method}', 30)`), 30);
      assert.equal(run(`getDoseTailTimeDelta('${method}', 50)`), 45);
      // 22g no longer jumps
      assert.ok(run(`getDoseTailTimeDelta('${method}', 23)`) <= 10);
    }
    for (const m of ['four_six', 'hoffmann', 'matsuya', 'immersion']) {
      assert.equal(run(`getDoseTailTimeDelta('${m}', 40)`), 0);
    }
    // Actual generated drain step follows delta
    run(`selectMethod('single_pour'); onDoseCommit(26);`);
    const drain = run(`currentStepsCache[currentStepsCache.length - 1].durationSec`);
    assert.equal(drain, 35 + run(`getDoseTailTimeDelta('single_pour', 26)`));
  });
}));

// 3. Ice fraction
results.push(runSuite('3. Ice fraction 25/40/50: conservation, default unchanged, save compat', () => {
  withApp((app, run) => {
    assert.equal(run(`state.icePct`), 40);
    assert.equal(run(`normalizeIcePct(undefined)`), 40);
    assert.equal(run(`normalizeIcePct(10)`), 25);
    assert.equal(run(`normalizeIcePct(90)`), 50);
    assert.equal(run(`normalizeIcePct(33)`), 35);
    // default 40: identical to previous round(total*0.4)
    for (const dose of [10, 15, 18, 20, 30]) {
      for (const ratio of [10, 14.5, 15, 16.7]) {
        const a = run(`computeBrewWaterAllocation(${dose}, ${ratio}, true)`);
        const total = Math.round(dose * ratio);
        assert.equal(a.iceWeight, Math.round(total * 0.4));
      }
    }
    for (const method of ['four_six', 'single_pour', 'three_stage', 'hoffmann', 'matsuya', 'immersion']) {
      for (const pct of [25, 40, 50]) {
        run(`selectBrewMode('hot'); selectMethod('${method}'); onDoseCommit(20); selectBrewMode('iced'); setIcePct(${pct});`);
        const r = JSON.parse(run(`JSON.stringify((() => {
          const last = currentStepsCache[currentStepsCache.length - 1];
          const hot = currentStepsCache.reduce((s, st) => s + st.amount, 0);
          const alloc = computeBrewWaterAllocation(state.dose, getCurrentEffectiveRatio(), true);
          return { hot, last: last.cumulative, ice: state.currentIceWeight, alloc, pct: state.icePct };
        })())`));
        assert.equal(r.pct, pct);
        assert.equal(r.hot, r.alloc.hotWaterTotal, `${method} ${pct}% steps must sum to hot water`);
        assert.equal(r.ice, r.alloc.iceWeight);
        assert.equal(r.hot + r.ice, r.alloc.totalTargetMass, `${method} ${pct}% hot+ice must equal total`);
      }
    }
    // UI visible only when iced
    run(`selectBrewMode('hot')`);
    assert.ok(app.document.getElementById('ice-fraction-box').classList.contains('hidden'));
    run(`selectBrewMode('iced')`);
    assert.ok(!app.document.getElementById('ice-fraction-box').classList.contains('hidden'));
    // stepper clamps at 25..50 by 5
    run(`setIcePct(50); adjustIcePct(1);`);
    assert.equal(run(`state.icePct`), 50);
    run(`setIcePct(25); adjustIcePct(-1);`);
    assert.equal(run(`state.icePct`), 25);
    run(`adjustIcePct(1);`);
    assert.equal(run(`state.icePct`), 30);
    // Matsuya iced: total ratio governs; hot extract derived from ice share
    run(`selectMethod('matsuya'); onDoseCommit(20); setIcePct(50);`);
    const hotMats = run(`currentStepsCache.reduce((s, st) => s + st.amount, 0)`);
    assert.equal(hotMats, 100, 'matsuya 1:10 x 20g, 50% ice -> 100g hot');
    assert.match(run(`document.getElementById('flavor-adjustment-tip').textContent`), /松屋冰沖以總比例/);
    assert.match(run(`document.getElementById('flavor-adjustment-tip').textContent`), /濾速可能較慢/);

    // Save round trip + legacy compat
    run(`selectMethod('four_six'); selectBrewMode('iced'); setIcePct(30);`);
    const payload = run(`buildSavedParamsPayload()`);
    assert.equal(payload.icePct, 30);
    run(`localStorage.setItem(STORAGE_KEY_SAVED_PARAMS, ${JSON.stringify(JSON.stringify({ ...payload, icePct: 50 }))}); restoreSavedParamsFromStorage();`);
    assert.equal(run(`state.icePct`), 50);
    const legacy = { ...payload };
    delete legacy.icePct;
    run(`localStorage.setItem(STORAGE_KEY_SAVED_PARAMS, ${JSON.stringify(JSON.stringify(legacy))}); restoreSavedParamsFromStorage();`);
    assert.equal(run(`state.icePct`), 40, 'legacy saves default to 40');
    run(`state.icePct = 25; const s = captureL1ParamSnapshot ? captureL1ParamSnapshot() : null; state.icePct = 40; if (s) restoreL1ParamSnapshot(s);`);
    assert.equal(run(`state.icePct`), 25);
  });
}));

// 4. Radar
results.push(runSuite('4. Sensory radar shows 低/中/高 relative tendency (no numeric score)', () => {
  withApp((app, run) => {
    const lv = run(`toContinuousTendency(4.5).level + toContinuousTendency(3).level + toContinuousTendency(1.5).level`);
    assert.equal(lv, '高中低');
    for (const roast of ['light', 'dark']) {
      run(`selectRoast('${roast}'); updateSensoryRadar();`);
      for (const k of ['acidity', 'sweetness', 'body', 'aftertaste', 'cleanliness']) {
        const t = app.document.getElementById(`dim-level-${k}`)?.textContent;
        assert.ok(['低', '中', '高'].includes(t), `dim-level-${k} must be 低/中/高, got ${t}`);
      }
    }
    run(`selectRoast('light'); updateSensoryRadar();`);
    assert.equal(app.document.getElementById('dim-level-acidity').textContent, '高');
    run(`selectRoast('dark'); updateSensoryRadar();`);
    assert.equal(app.document.getElementById('dim-level-acidity').textContent, '低');
    assert.match(html, /相對傾向，非實際量測值/);
    assert.match(app.document.getElementById('radar-barista-diagnosis').textContent, /低／中／高|相對傾向/);
  });
}));

// 5. Four-six pours
results.push(runSuite('5. Four-six pours preserved on roast switch; inspiration resets to preset', () => {
  withApp((app, run) => {
    run(`selectMethod('four_six'); selectRoast('medium');`);
    assert.equal(run(`state.fourSixBackPours`), 3);
    // default follows roast when not user-chosen
    run(`selectRoast('dark');`);
    assert.equal(run(`state.fourSixBackPours`), 2);
    run(`selectRoast('medium');`);
    assert.equal(run(`state.fourSixBackPours`), 3);
    // user choice survives roast switches both ways
    run(`selectFourSixBackPours(1);`);
    run(`selectRoast('dark');`);
    assert.equal(run(`state.fourSixBackPours`), 1, 'user 1 pour must survive switching to dark');
    run(`selectRoast('light');`);
    assert.equal(run(`state.fourSixBackPours`), 1);
    run(`selectFourSixBackPours(2);`);
    run(`selectRoast('medium');`);
    assert.equal(run(`state.fourSixBackPours`), 2, 'user 2 pours must survive leaving dark/medium_dark');
    run(`selectFourSixBackPours(3); selectRoast('dark');`);
    assert.equal(run(`state.fourSixBackPours`), 3, 'explicit 3 must survive dark switch');
    // persistence keeps the user flag
    const payload = run(`buildSavedParamsPayload()`);
    assert.equal(payload.fourSixBackPoursUser, true);
    run(`localStorage.setItem(STORAGE_KEY_SAVED_PARAMS, ${JSON.stringify(JSON.stringify(payload))}); state.fourSixBackPoursUser = false; restoreSavedParamsFromStorage();`);
    assert.equal(run(`state.fourSixBackPoursUser`), true);
    // inspiration apply resets to preset default
    run(`state.fourSixBackPours = 1; state.fourSixBackPoursUser = true;
         currentMoodMatch = { moodKey: 'morning_bright', signature: 'x', bean: getSavedBeans()[0] || DEFAULT_BEANS_DATA[0],
           method: 'four_six', dripper: 'conical', brewMode: 'hot', roast: 'medium', flavor: 'acid', dose: 15, estTemp: 92, note: 'n' };
         applyMoodMatch();`);
    assert.equal(run(`state.fourSixBackPours`), 3, 'inspiration (medium) resets pours to 3');
    assert.equal(run(`state.fourSixBackPoursUser`), false);
    run(`state.fourSixBackPours = 1; state.fourSixBackPoursUser = true;
         currentMoodMatch = { moodKey: 'rainy_cozy', signature: 'y', bean: getSavedBeans()[0] || DEFAULT_BEANS_DATA[0],
           method: 'four_six', dripper: 'conical', brewMode: 'hot', roast: 'dark', flavor: 'body', dose: 18, estTemp: 83, note: 'n' };
         applyMoodMatch();`);
    assert.equal(run(`state.fourSixBackPours`), 2, 'inspiration (dark) resets pours to 2');
  });
}));

// 6. Version & wording
results.push(runSuite('6. Version 2.19.4 sync across files', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '2.23.4');
  assert.match(sw, /const APP_VERSION = '2.23.4';/);
  assert.match(html, /const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g) || []).length, 3);
  assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.match(readme, /\*\*v2\.20\.0\*\*/);
  assert.equal(html.includes('v2.18.1<'), false);
}));

const failed = results.filter((r) => !r).length;
console.log('');
if (failed > 0) {
  console.error(`FAIL: ${failed}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`PASS: All ${results.length} Bloom v2.19.1 Param Honesty suites passed (0 app errors)`);
