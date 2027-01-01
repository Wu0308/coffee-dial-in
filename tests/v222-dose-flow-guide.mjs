#!/usr/bin/env node
/**
 * Bloom v2.22.0 Large-Dose Flow Scaling, Grind Stepping, Split-Pour Hint & Settings Guide QA Suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const results = [];
function runSuite(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    return true;
  } catch (err) {
    console.error(`  FAIL  ${name}\n        ${err.stack || err.message}`);
    return false;
  }
}

function withApp(fn, opts = {}) {
  const app = loadBrewCraftApp(opts);
  try {
    const run = (code) => JSON.parse(JSON.stringify(vm.runInContext(code, app.ctx)));
    fn(app, run);
    assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
  } finally {
    app.destroy();
  }
}

console.log('Running Bloom v2.22.0 dose-flow-guide suite...\n');

// 1. Six method anchors: durations, total time, grind, and guardrail inactive
results.push(runSuite('1. Six method anchor doses unchanged (durations, total, grind, no flow scaling)', () => withApp((_a, run) => {
  const anchors = {
    four_six:    { dose: 20, total: 210, durs: [45, 45, 45, 45, 30], grind: '粗研磨' },
    hoffmann:    { dose: 30, total: 195, durs: [45, 30, 30, 90],     grind: '中細研磨' },
    matsuya:     { dose: 18, total: 285, durs: [45, 180, 45, 15],    grind: '粗研磨' },
    single_pour: { dose: 15, total: 140, durs: [35, 70, 35],         grind: '中細研磨' },
    three_stage: { dose: 15, total: 150, durs: [40, 55, 55],         grind: '中度研磨' },
    immersion:   { dose: 15, total: 150, durs: [35, 85, 30],         grind: '中度研磨' },
  };
  for (const [method, exp] of Object.entries(anchors)) {
    const out = run(`(() => {
      selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(${exp.dose});
      return {
        total: totalBrewSeconds,
        durs: currentStepsCache.map(s => s.durationSec),
        grind: state.effectiveGrind,
        guard: lastGuardrailState
      };
    })()`);
    assert.equal(out.total, exp.total, `${method} anchor total`);
    assert.deepEqual(out.durs, exp.durs, `${method} anchor durations`);
    assert.equal(out.grind, exp.grind, `${method} anchor grind`);
    assert.equal(out.guard.active, false, `${method} anchor active=false`);
    assert.equal(out.guard.flowAdjusted, false, `${method} anchor flowAdjusted=false`);
    assert.equal(out.guard.durationExtended, false, `${method} anchor durationExtended=false`);
  }
})));

// 2. 50g six methods: per-step water, effective rate, pour/drain/duration & total time match report
results.push(runSuite('2. 50g six methods per-step amount/rate/pour/drain/dur & total time match report', () => withApp((_a, run) => {
  const report = {
    four_six: {
      totalStr: '4:00',
      steps: [
        { amount: 150, rate: 4.34, pour: 35, drain: 20, dur: 55 },
        { amount: 150, rate: 4.34, pour: 35, drain: 20, dur: 55 },
        { amount: 150, rate: 6.32, pour: 24, drain: 21, dur: 45 },
        { amount: 150, rate: 6.32, pour: 24, drain: 21, dur: 45 },
        { amount: 150, rate: 6.32, pour: 24, drain: 16, dur: 40 },
      ]
    },
    hoffmann: {
      totalStr: '3:55',
      steps: [
        { amount: 100, rate: 3.65, pour: 27, drain: 18, dur: 45 },
        { amount: 401, rate: 8.50, pour: 50, drain: 0,  dur: 50 },
        { amount: 334, rate: 7.42, pour: 50, drain: 0,  dur: 50 },
        { amount: 0,   rate: 0,    pour: 0,  drain: 90, dur: 90 },
      ]
    },
    matsuya: {
      totalStr: '7:10',
      steps: [
        { amount: 100, rate: 0.93,  pour: 110, drain: 0,   dur: 110 },
        { amount: 0,   rate: 0,     pour: 0,   drain: 180, dur: 180 },
        { amount: 150, rate: 1.32,  pour: 115, drain: 0,   dur: 115 },
        { amount: 250, rate: 12.00, pour: 25,  drain: 0,   dur: 25 },
      ]
    },
    single_pour: {
      totalStr: '4:35',
      steps: [
        { amount: 100, rate: 3.05, pour: 33,  drain: 22, dur: 55 },
        { amount: 650, rate: 4.80, pour: 140, drain: 0,  dur: 140 },
        { amount: 0,   rate: 0,    pour: 0,   drain: 80, dur: 80 },
      ]
    },
    three_stage: {
      totalStr: '3:55',
      steps: [
        { amount: 100, rate: 4.20, pour: 24, drain: 21, dur: 45 },
        { amount: 358, rate: 5.34, pour: 67, drain: 23, dur: 90 },
        { amount: 292, rate: 5.00, pour: 58, drain: 42, dur: 100 },
      ]
    },
    immersion: {
      totalStr: '2:45',
      steps: [
        { amount: 300, rate: 6.00, pour: 50, drain: 0,  dur: 50 },
        { amount: 450, rate: 7.00, pour: 64, drain: 21, dur: 85 },
        { amount: 0,   rate: 0,    pour: 0,  drain: 30, dur: 30 },
      ]
    }
  };

  for (const [method, exp] of Object.entries(report)) {
    const got = run(`(() => {
      selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(50);
      return {
        totalStr: formatTime(totalBrewSeconds),
        guard: lastGuardrailState,
        steps: currentStepsCache.map(s => ({
          amount: s.amount,
          rate: s.guardRate,
          baseRate: s.baseGuardRate,
          flowMultiplier: s.flowMultiplier,
          pour: s.pourSec,
          drain: s.drainSec,
          dur: s.durationSec
        }))
      };
    })()`);
    assert.equal(got.totalStr, exp.totalStr, `${method} 50g total time`);
    assert.equal(got.guard.flowAdjusted, true, `${method} 50g flowAdjusted`);
    assert.equal(got.guard.durationExtended, true, `${method} 50g durationExtended`);
    assert.equal(got.steps.length, exp.steps.length, `${method} step count`);
    exp.steps.forEach((es, i) => {
      const gs = got.steps[i];
      assert.equal(gs.amount, es.amount, `${method}[${i}] amount`);
      assert.ok(Math.abs(gs.rate - es.rate) <= 0.02, `${method}[${i}] rate ${gs.rate} vs ${es.rate}`);
      assert.equal(gs.pour, es.pour, `${method}[${i}] pourSec`);
      assert.equal(gs.drain, es.drain, `${method}[${i}] drainSec`);
      assert.equal(gs.dur, es.dur, `${method}[${i}] durationSec`);
    });
  }

  // Distinguish flowAdjusted=true with durationExtended=false (e.g. four_six 30g hot, r=1.5)
  const fs30 = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(30);
    return { guard: lastGuardrailState, total: totalBrewSeconds };
  })()`);
  assert.equal(fs30.total, 210);
  assert.equal(fs30.guard.flowAdjusted, true, 'four_six 30g flowAdjusted must be true');
  assert.equal(fs30.guard.durationExtended, false, 'four_six 30g durationExtended must be false');
  assert.equal(fs30.guard.active, true, 'four_six 30g active=true when flow adjusted even if no step extended');

  // Matsuya at origDose 20g: duration extended by drain guard but flow NOT scaled -> why must not claim flow adjusted
  const mat20 = run(`(() => {
    selectBrewMode('hot'); selectMethod('matsuya'); selectRoast('medium'); onDoseCommit(20);
    return { guard: lastGuardrailState, why: document.getElementById('finetune-why-line')?.textContent || '' };
  })()`);
  assert.equal(mat20.guard.flowAdjusted, false, 'matsuya 20g flowAdjusted=false at origDose');
  assert.doesNotMatch(mat20.why, /流速.*已調整/, 'matsuya 20g why must not claim flow adjusted');
  assert.match(mat20.why, /等落乾拉長/, 'matsuya 20g why explains drain extension');

  // Matsuya iced 50g: core step uses alpha 0.10, iced bypass 0g fixed step stays 15s
  const matIced = run(`(() => {
    selectBrewMode('iced'); selectMethod('matsuya'); selectRoast('medium'); onDoseCommit(50);
    return currentStepsCache.map(s => ({ amount: s.amount, rate: s.guardRate, alpha: s.guardAlpha, dur: s.durationSec }));
  })()`);
  assert.equal(matIced[2].alpha, 0.10, 'matsuya iced core step must have alpha 0.10');
  assert.ok(Math.abs(matIced[2].rate - 1.32) <= 0.02, `matsuya iced core rate ${matIced[2].rate}`);
  assert.equal(matIced[3].amount, 0, 'matsuya iced bypass step amount=0');
  assert.equal(matIced[3].dur, 15, 'matsuya iced bypass step stays 15s');
})));

// 3. Grind thresholds (general 1.49/1.5/2.49/2.5; immersion 1.99/2/2.99/3) & 50g six methods
results.push(runSuite('3. Grind threshold boundaries & 50g six-method grind results', () => withApp((_a, run) => {
  const probeAnchor = (method, dose) => run(`getMethodAnchor(${JSON.stringify(method)}, 'medium', 3, ${dose})`);

  // General method (three_stage, origDose=15):
  // r = 1.49 -> 22.35g (shift 0), r = 1.5 -> 22.5g (shift +1), r = 2.49 -> 37.35g (shift +1), r = 2.5 -> 37.5g (shift +2)
  assert.equal(probeAnchor('three_stage', 15 * 1.49).grindShift, 0, 'general r=1.49 -> 0');
  assert.equal(probeAnchor('three_stage', 15 * 1.50).grindShift, 1, 'general r=1.50 -> +1');
  assert.equal(probeAnchor('three_stage', 15 * 2.49).grindShift, 1, 'general r=2.49 -> +1');
  assert.equal(probeAnchor('three_stage', 15 * 2.50).grindShift, 2, 'general r=2.50 -> +2');

  // Immersion (origDose=15):
  // r = 1.99 -> 29.85g (shift 0), r = 2.0 -> 30g (shift +1), r = 2.99 -> 44.85g (shift +1), r = 3.0 -> 45g (shift +2)
  assert.equal(probeAnchor('immersion', 15 * 1.99).grindShift, 0, 'immersion r=1.99 -> 0');
  assert.equal(probeAnchor('immersion', 15 * 2.00).grindShift, 1, 'immersion r=2.00 -> +1');
  assert.equal(probeAnchor('immersion', 15 * 2.99).grindShift, 1, 'immersion r=2.99 -> +1');
  assert.equal(probeAnchor('immersion', 15 * 3.00).grindShift, 2, 'immersion r=3.00 -> +2');

  // 50g six methods expected grind
  const exp50Grind = {
    hoffmann: '中度研磨',
    single_pour: '中粗研磨',
    three_stage: '偏粗研磨',
    immersion: '偏粗研磨',
    four_six: '粗研磨',
    matsuya: '粗研磨',
  };
  for (const [m, g] of Object.entries(exp50Grind)) {
    const a = probeAnchor(m, 50);
    assert.equal(a.baseGrind, g, `${m} 50g grind must be ${g}`);
  }

  // Coarsest cap wording for four_six & matsuya
  for (const m of ['four_six', 'matsuya']) {
    const a = probeAnchor(m, 50);
    assert.equal(a.grindCappedAtCoarsest, true, `${m} 50g capped at coarsest`);
    assert.match(a.grindSource, /已是最粗階.*大濾杯／分壺／等落乾/);
  }
})));

// 4. Custom grind, custom step timings, custom total time & custom steps never overwritten
results.push(runSuite('4. Custom grind, per-step timings, total time & custom steps preserved over model', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('three_stage'); selectRoast('medium'); onDoseCommit(15);
    // Custom grind preserved when scaling to 50g
    setHonestRangeParam('grind', 2); // 中細偏細
    onDoseCommit(50);
    const customGrindAt50 = state.effectiveGrind;
    const recGrindAt50 = getMethodAnchor('three_stage', 'medium', 3, 50).baseGrind;
    resetCustomGrind();

    // Per-step custom pour/drain preserved at 50g
    adjustStepPourDrain(0, 'pour', 10);
    const customStep0Pour = currentStepsCache[0].pourSec;
    const customStep0Flag = currentStepsCache[0].isCustomTiming;
    resetCustomStepTimings();

    // Custom total time overrides guardrail at 50g
    setHonestRangeParam('time', 200);
    const customTotal = totalBrewSeconds;
    const guardWithCustomTotal = lastGuardrailState.active;
    resetCustomTime();

    // Custom steps bypass guardrail completely
    state.isCustomSteps = true;
    state.customStepsData = [
      { name: '自訂主注', amount: 400, durationSec: 60, flowType: 'medium', animType: 'spiral', note: '' }
    ];
    calculateAndRender();
    const customStepDur = currentStepsCache[0].durationSec;
    const guardWithCustomSteps = lastGuardrailState.active;

    return { customGrindAt50, recGrindAt50, customStep0Pour, customStep0Flag, customTotal, guardWithCustomTotal, customStepDur, guardWithCustomSteps };
  })()`);

  assert.equal(out.customGrindAt50, '中細偏細', 'custom grind must never be overwritten');
  assert.equal(out.recGrindAt50, '偏粗研磨', 'recommended grind still moves to 偏粗研磨');
  assert.equal(out.customStep0Pour, 34, 'per-step custom pourSec preserved (24+10)');
  assert.equal(out.customStep0Flag, true);
  assert.equal(out.customTotal, 200, 'custom total time overrides guardrail');
  assert.equal(out.guardWithCustomTotal, false);
  assert.equal(out.customStepDur, 60, 'custom steps not auto-lengthened');
  assert.equal(out.guardWithCustomSteps, false);
})));

// 5. Split-pour chip (>300g) deduplication, custom steps exclusion & Matsuya 50g fallback
results.push(runSuite('5. Split-pour chip (>300g) shows once, absent on custom steps, Matsuya 50g keeps large-dose chip', () => withApp((_a, run) => {
  const probeChips = (method, dose) => run(`(() => {
    selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(${dose});
    const host = document.getElementById('finetune-why-chips');
    const htmlStr = host?.innerHTML || '';
    const matches = [...htmlStr.matchAll(/<span[^>]*class="[^"]*finetune-why-chip[^"]*"[^>]*>([^<]*)<\\/span>/g)];
    return matches.map(m => m[1].trim());
  })()`);

  // >300g single step: single_pour 50g (650g), three_stage 50g (358g), hoffmann 50g (401g/334g), immersion 50g (450g)
  for (const m of ['single_pour', 'three_stage', 'hoffmann', 'immersion']) {
    const chips = probeChips(m, 50);
    assert.deepEqual(chips, ['單段水量大，可在自訂步驟拆段，或分兩壺'], `${m} 50g must show exactly one split-pour chip`);
  }

  // <=300g single step but large dose: matsuya 50g (max step 250g) & four_six 50g (max step 150g)
  assert.deepEqual(probeChips('matsuya', 50), ['粉量過大，建議換大濾杯或分兩壺'], 'matsuya 50g keeps existing large-dose chip');
  assert.deepEqual(probeChips('four_six', 50), ['粉量過大，建議換大濾杯或分兩壺'], 'four_six 50g keeps existing large-dose chip');

  // Custom steps with >300g step: must NOT show split-pour chip
  const customChips = run(`(() => {
    selectBrewMode('hot'); selectMethod('single_pour'); selectRoast('medium'); onDoseCommit(50);
    state.isCustomSteps = true;
    state.customStepsData = [
      { name: '自訂大段', amount: 450, durationSec: 120, flowType: 'medium', animType: 'spiral', note: '' }
    ];
    calculateAndRender();
    const htmlStr = document.getElementById('finetune-why-chips')?.innerHTML || '';
    return [...htmlStr.matchAll(/<span[^>]*class="[^"]*finetune-why-chip[^"]*"[^>]*>([^<]*)<\\/span>/g)].map(m => m[1].trim());
  })()`);
  assert.ok(!customChips.includes('單段水量大，可在自訂步驟拆段，或分兩壺'), 'custom steps must not show split-pour chip');
})));

// 6. Settings usage guide (6 groups, collapsed by default, >=44px summary), version v2.22.0 sync & no 帶外
results.push(runSuite('6. Settings usage guide 6 groups, collapsed default, version v2.22.0 sync & no 帶外', () => withApp((app) => {
  const { document } = app;
  const sectionEl = document.getElementById('settings-guide-section');
  assert.ok(sectionEl, 'settings-guide-section must exist inside settings modal');

  // Verify guide section sits inside #settings-modal and before 版本與更新
  const modalStart = html.indexOf('id="settings-modal"');
  const guideStart = html.indexOf('id="settings-guide-section"');
  const verTitleIdx = html.indexOf('版本與更新', modalStart);
  assert.ok(modalStart > 0 && guideStart > modalStart && guideStart < verTitleIdx, 'guide section must sit inside settings modal before version section');

  const sectionHtml = html.slice(guideStart, html.indexOf('</section>', guideStart) + 10);
  const topDetailsMatches = [...sectionHtml.matchAll(/<details\s+class="settings-guide-item"([^>]*)>[\s\S]*?<summary class="settings-guide-summary">[\s\S]*?<span>([^<]+)<\/span>/g)];
  assert.equal(topDetailsMatches.length, 7, 'must have 7 top-level collapsible guide groups');

  const expectedTitles = [
    '快速開始',
    '建議值怎麼來',
    '粉量變大時',
    '自訂不會被吃掉',
    '沖煮中鎖定',
    '各手法基準與粉量影響',
    '標示怎麼看'
  ];
  const titles = topDetailsMatches.map(m => m[2].trim());
  assert.deepEqual(titles, expectedTitles, '7 guide titles must match');
  for (const m of topDetailsMatches) {
    assert.ok(!/\bopen\b/i.test(m[1]), 'all guide details must be collapsed by default');
  }

  assert.match(sectionHtml, /1\.5 倍粗一階/);
  assert.match(sectionHtml, /2\.5 倍粗兩階/);
  assert.match(sectionHtml, /浸泡 2 倍粗一階/);
  assert.match(sectionHtml, /3 倍粗兩階/);
  assert.match(sectionHtml, /感測器/);
  assert.match(sectionHtml, /以現場為準/);
  assert.match(html, /\.settings-guide-summary\s*\{[^}]*min-height:\s*44px;/);

  // Version sync & forbidden wording
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '2.23.4');
  assert.match(sw, /const APP_VERSION = '2.23.4';/);
  assert.match(html, /const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g) || []).length, 3);
  assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(readme.includes('**v2.23.4**'));
  assert.ok(!html.includes('帶外') && !readme.includes('帶外'), 'forbidden word 帶外 must not appear');
})));

if (results.includes(false)) process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.22.0 suites passed (0 app errors)`);
