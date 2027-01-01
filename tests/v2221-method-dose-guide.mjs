#!/usr/bin/env node
/**
 * Bloom v2.22.1 Per-Method Pour/Wait Balancing, Semantic Labels, Immersion Split & Settings Method Guide QA Suite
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

console.log('Running Bloom v2.22.1 method-dose-guide suite...\n');

// 1. three_stage small-dose (8/10/15g) & smooth monotonic 12-15g (<=5s/1g), plus iced
results.push(runSuite('1. three_stage 8/10/15g pour/drain/total & smooth monotonic 12-15g (<=5s/1g) + iced', () => withApp((_a, run) => {
  const probe = (dose, mode = 'hot') => run(`(() => {
    selectBrewMode(${JSON.stringify(mode)}); selectMethod('three_stage'); selectRoast('medium'); onDoseCommit(${dose});
    return {
      total: totalBrewSeconds,
      totalStr: formatTime(totalBrewSeconds),
      steps: currentStepsCache.map(s => ({ amount: s.amount, pour: s.pourSec, drain: s.drainSec, dur: s.durationSec, waitLabel: s.waitLabel }))
    };
  })()`);

  // 8g: 5/25, 22/23, 17/28, total 2:00
  const d8 = probe(8);
  assert.equal(d8.totalStr, '2:00');
  assert.deepEqual(d8.steps.map(s => [s.pour, s.drain, s.dur]), [[5, 25, 30], [22, 23, 45], [17, 28, 45]]);

  // 10g: 7/28, 26/24 (72g @ 2.81g/s = 25.66->26s), 19/26, total 2:10
  const d10 = probe(10);
  assert.equal(d10.totalStr, '2:10');
  assert.deepEqual(d10.steps.map(s => s.dur), [35, 50, 45]);
  assert.equal(d10.steps[0].pour, 7); assert.equal(d10.steps[0].drain, 28);
  assert.ok(Math.abs(d10.steps[1].pour - 25.5) <= 0.6, `10g pour1=${d10.steps[1].pour}`);
  assert.equal(d10.steps[2].pour, 19); assert.equal(d10.steps[2].drain, 26);

  // 15g: 9/31, 32/23, 24/31, total 2:30
  const d15 = probe(15);
  assert.equal(d15.totalStr, '2:30');
  assert.deepEqual(d15.steps.map(s => [s.pour, s.drain, s.dur]), [[9, 31, 40], [32, 23, 55], [24, 31, 55]]);

  // 12-15g monotonic & <=5s jump per 1g
  let prev = probe(12).total;
  for (let d = 13; d <= 15; d++) {
    const cur = probe(d).total;
    assert.ok(cur >= prev, `three_stage ${d}g (${cur}s) must be >= ${d - 1}g (${prev}s)`);
    assert.ok(cur - prev <= 5, `three_stage ${d - 1}->${d}g jump ${cur - prev}s must be <= 5s`);
    prev = cur;
  }

  // Iced 8g shortens hot-water steps
  const iced8 = probe(8, 'iced');
  assert.ok(iced8.total < 150, `three_stage iced 8g (${iced8.total}s) must shorten`);
  for (const s of iced8.steps) {
    assert.equal(s.pour + s.drain, s.dur);
    assert.equal(s.waitLabel, '等落水');
  }
})));

// 2. single_pour small-dose (8/10/15g) & smooth monotonic 12-15g (<=5s/1g)
results.push(runSuite('2. single_pour 8/10/15g durations/pour/drain/total & smooth 12-15g', () => withApp((_a, run) => {
  const probe = (dose, mode = 'hot') => run(`(() => {
    selectBrewMode(${JSON.stringify(mode)}); selectMethod('single_pour'); selectRoast('medium'); onDoseCommit(${dose});
    return {
      total: totalBrewSeconds,
      totalStr: formatTime(totalBrewSeconds),
      steps: currentStepsCache.map(s => ({ amount: s.amount, pour: s.pourSec, drain: s.drainSec, dur: s.durationSec, kind: s.phaseKind })),
      summaries: currentStepsCache.map((_, i) => document.getElementById('steps-timeline-container')?.children[i]?.innerHTML || '')
    };
  })()`);

  // 8g: bloom 30 (8/22), main 60 (60/0), tail 20 -> 1:50
  const d8 = probe(8);
  assert.equal(d8.totalStr, '1:50');
  assert.deepEqual(d8.steps.map(s => [s.pour, s.drain, s.dur]), [[8, 22, 30], [60, 0, 60], [0, 20, 20]]);
  assert.match(d8.summaries[1], /注水 60秒（同時落水）/);
  assert.match(d8.summaries[2], /等待落水 20秒/);

  // 10g: bloom 30 (9/21), main 65 (65/0), tail 20 -> 1:55
  const d10 = probe(10);
  assert.equal(d10.totalStr, '1:55');
  assert.deepEqual(d10.steps.map(s => [s.pour, s.drain, s.dur]), [[9, 21, 30], [65, 0, 65], [0, 20, 20]]);

  // 15g: 2:20 unchanged
  const d15 = probe(15);
  assert.equal(d15.totalStr, '2:20');
  assert.deepEqual(d15.steps.map(s => s.dur), [35, 70, 35]);

  // 12-15g monotonic & <=5s jump per 1g
  let prev = probe(12).total;
  for (let d = 13; d <= 15; d++) {
    const cur = probe(d).total;
    assert.ok(cur >= prev, `single_pour ${d}g (${cur}s) must be >= ${d - 1}g (${prev}s)`);
    assert.ok(cur - prev <= 5, `single_pour ${d - 1}->${d}g jump ${cur - prev}s must be <= 5s`);
    prev = cur;
  }
})));

// 3. Original methods (four_six, hoffmann, matsuya) preserve 8g durations & use metadata-driven semantic labels
results.push(runSuite('3. four_six/hoffmann/matsuya 8g durations unchanged & metadata-driven semantic labels', () => withApp((_a, run) => {
  const probe = (method, dose, mode = 'hot') => run(`(() => {
    selectBrewMode(${JSON.stringify(mode)}); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(${dose});
    return {
      total: totalBrewSeconds,
      durs: currentStepsCache.map(s => s.durationSec),
      summaries: currentStepsCache.map((_, i) => document.getElementById('steps-timeline-container')?.children[i]?.innerHTML || ''),
      rhythmArias: currentStepsCache.map((_, i) => document.getElementById('steps-rhythm-bar')?.children[i]?.getAttribute('aria-label') || ''),
      legendWait: document.getElementById('steps-rhythm-legend-wait')?.textContent || '',
      timelineHtml: (document.getElementById('steps-timeline-container')?.children || []).map(el => el.innerHTML).join(' ')
    };
  })()`);

  // four_six 8g: 45/45/45/45/30 = 210s, 停壺等待
  const fs8 = probe('four_six', 8);
  assert.equal(fs8.total, 210);
  assert.deepEqual(fs8.durs, [45, 45, 45, 45, 30]);
  assert.match(fs8.summaries[0], /停壺等待/);
  assert.match(fs8.rhythmArias[0], /停壺等待/);
  assert.equal(fs8.legendWait, '停壺等待');
  assert.match(fs8.timelineHtml, /aria-label="減少第 1 段停壺等待秒數"/);

  // hoffmann 8g: 45/30/30/90 = 195s, 停壺等待 / 同時落水 / 等待落乾
  const hf8 = probe('hoffmann', 8);
  assert.equal(hf8.total, 195);
  assert.deepEqual(hf8.durs, [45, 30, 30, 90]);
  assert.match(hf8.summaries[0], /停壺等待/);
  assert.match(hf8.summaries[1], /注水 30秒（同時落水）/);
  assert.match(hf8.summaries[2], /注水 30秒（同時落水）/);
  assert.match(hf8.summaries[3], /等待落乾 90秒/);
  assert.doesNotMatch(hf8.summaries[1], /等落水 0秒/);

  // matsuya 8g hot: 45/180/45/15 = 285s, 同時落水 / 加蓋悶蒸 / 稀釋注水（直接稀釋）
  const mt8 = probe('matsuya', 8, 'hot');
  assert.equal(mt8.total, 285);
  assert.deepEqual(mt8.durs, [45, 180, 45, 15]);
  assert.match(mt8.summaries[0], /注水 45秒（同時落水）/);
  assert.match(mt8.summaries[1], /加蓋悶蒸 180秒/);
  assert.match(mt8.summaries[2], /注水 45秒（同時落水）/);
  assert.match(mt8.summaries[3], /稀釋注水 15秒（直接稀釋）/);
  assert.doesNotMatch(mt8.summaries.join(' '), /等落水 0秒/);

  // matsuya 8g iced: bypass 0g step untouched at 15s
  const mt8i = probe('matsuya', 8, 'iced');
  assert.equal(mt8i.durs[3], 15);
  assert.match(mt8i.summaries[3], /攪拌急冷 15秒/);
})));

// 4. Immersion 8g/15g/50g pour/steep split, labels, iced & brew ring sync
results.push(runSuite('4. immersion 8/15/50g pour/steep split, labels, iced & brew ring sync', () => withApp((_a, run) => {
  const probe = (dose, mode = 'hot') => run(`(() => {
    selectBrewMode(${JSON.stringify(mode)}); selectMethod('immersion'); selectRoast('medium'); onDoseCommit(${dose});
    openZenBaristaMode();
    const ringInfo0 = getZenStagePourMarkerInfo(0);
    const ringInfo1 = getZenStagePourMarkerInfo(1);
    startBrewTimerNow();
    syncBrewModeFromClock({ elapsedSec: 25, forceChrome: true });
    const cdSteep = document.getElementById('zen-step-countdown')?.textContent || '';
    resetTimer();
    closeZenBaristaMode();
    return {
      total: totalBrewSeconds,
      totalStr: formatTime(totalBrewSeconds),
      steps: currentStepsCache.map(s => ({ pour: s.pourSec, drain: s.drainSec, dur: s.durationSec, kind: s.phaseKind })),
      summaries: currentStepsCache.map((_, i) => document.getElementById('steps-timeline-container')?.children[i]?.innerHTML || ''),
      legendWait: document.getElementById('steps-rhythm-legend-wait')?.textContent || '',
      timelineHtml: (document.getElementById('steps-timeline-container')?.children || []).map(el => el.innerHTML).join(' '),
      ringFrac0: ringInfo0.pourFrac,
      ringFrac1: ringInfo1.pourFrac,
      cdSteep
    };
  })()`);

  // 8g: 10/25 (35), 11/74 (85), 0/30 (30) -> 150s
  const i8 = probe(8);
  assert.equal(i8.total, 150);
  assert.deepEqual(i8.steps.map(s => [s.pour, s.drain, s.dur]), [[10, 25, 35], [11, 74, 85], [0, 30, 30]]);
  assert.match(i8.summaries[0], /注水 10秒 · 浸泡等待 25秒/);
  assert.match(i8.summaries[1], /注水 11秒 · 浸泡等待 74秒/);
  assert.match(i8.summaries[2], /等待落水 30秒/);
  assert.equal(i8.legendWait, '浸泡等待');
  assert.match(i8.timelineHtml, /aria-label="減少第 1 段浸泡等待秒數"/);
  assert.equal(i8.cdSteep, '浸泡等待剩 10s');

  // 15g: 20/15 (35), 21/64 (85), 0/30 (30) -> 150s
  const i15 = probe(15);
  assert.equal(i15.total, 150);
  assert.deepEqual(i15.steps.map(s => [s.pour, s.drain, s.dur]), [[20, 15, 35], [21, 64, 85], [0, 30, 30]]);
  assert.ok(Math.abs(i15.ringFrac0 - 20 / 35) < 1e-6);
  assert.ok(Math.abs(i15.ringFrac1 - 21 / 85) < 1e-6);

  // 50g: 50/0 (50), 64/21 (85), 0/30 (30) -> 2:45
  const i50 = probe(50);
  assert.equal(i50.totalStr, '2:45');
  assert.deepEqual(i50.steps.map(s => [s.pour, s.drain, s.dur]), [[50, 0, 50], [64, 21, 85], [0, 30, 30]]);

  // Iced 15g: splits pour/steep with hot-water portion, total unchanged 150s
  const i15iced = probe(15, 'iced');
  assert.equal(i15iced.total, 150);
  assert.ok(i15iced.steps[0].pour < 35 && i15iced.steps[0].drain > 0);
  assert.ok(i15iced.steps[1].pour < 85 && i15iced.steps[1].drain > 0);
})));

// 5. Six anchors & 50g totals unchanged; custom timings, custom steps, custom total time preserved
results.push(runSuite('5. six anchors & 50g totals unchanged; custom timings/steps/total time preserved', () => withApp((_a, run) => {
  const anchors = {
    four_six: { dose: 20, total: 210 },
    hoffmann: { dose: 30, total: 195 },
    matsuya: { dose: 18, total: 285 },
    single_pour: { dose: 15, total: 140 },
    three_stage: { dose: 15, total: 150 },
    immersion: { dose: 15, total: 150 },
  };
  for (const [m, exp] of Object.entries(anchors)) {
    const tot = run(`selectBrewMode('hot'); selectMethod(${JSON.stringify(m)}); selectRoast('medium'); onDoseCommit(${exp.dose}); totalBrewSeconds`);
    assert.equal(tot, exp.total, `${m} anchor total`);
  }

  const exp50 = { four_six: '4:00', hoffmann: '3:55', matsuya: '7:10', single_pour: '4:35', three_stage: '3:55', immersion: '2:45' };
  for (const [m, expStr] of Object.entries(exp50)) {
    const str = run(`selectBrewMode('hot'); selectMethod(${JSON.stringify(m)}); selectRoast('medium'); onDoseCommit(50); formatTime(totalBrewSeconds)`);
    assert.equal(str, expStr, `${m} 50g total`);
  }

  // Custom per-step timings preserve method semantic labels; custom steps use 注水/等落水; custom total time overrides
  const customCheck = run(`(() => {
    selectBrewMode('hot'); selectMethod('immersion'); selectRoast('medium'); onDoseCommit(15);
    adjustStepPourDrain(0, 'drain', 5);
    const immCustomSummary = document.getElementById('steps-timeline-container')?.children[0]?.innerHTML || '';
    const immCustomDrain = currentStepsCache[0].drainSec;
    resetCustomStepTimings();

    selectMethod('three_stage'); onDoseCommit(8);
    setHonestRangeParam('time', 165);
    const customTotal = totalBrewSeconds;
    resetCustomTime();

    state.isCustomSteps = true;
    state.customStepsData = [
      { name: '自訂悶蒸', amount: 30, durationSec: 40, flowType: 'medium', animType: 'bloom', note: '' }
    ];
    calculateAndRender();
    const customStepSummary = document.getElementById('steps-timeline-container')?.children[0]?.innerHTML || '';
    return { immCustomSummary, immCustomDrain, customTotal, customStepSummary };
  })()`);

  assert.equal(customCheck.immCustomDrain, 20);
  assert.match(customCheck.immCustomSummary, /浸泡等待 20秒/);
  assert.equal(customCheck.customTotal, 165);
  assert.match(customCheck.customStepSummary, /注水 \d+秒 · 等落水 \d+秒/);
})));

// 6. Settings guide method-dose-guide: 6 methods, anchor facts, collapsed default, 44px, version v2.22.1, no 帶外
results.push(runSuite('6. settings method-dose-guide completeness, collapsed default, 44px, v2.22.1 sync & no 帶外', () => {
  const guideStart = html.indexOf('data-guide-item="method-dose-guide"');
  assert.ok(guideStart > 0, 'method-dose-guide details must exist');
  const outerTag = html.slice(html.lastIndexOf('<details', guideStart), html.indexOf('>', guideStart) + 1);
  assert.ok(!/\bopen\b/i.test(outerTag), 'method-dose-guide must be collapsed by default');

  const sectionEnd = html.indexOf('data-guide-item="source-labels"', guideStart);
  const block = html.slice(guideStart, sectionEnd);
  assert.match(block, /各手法基準與粉量影響/);
  assert.match(block, /粉水比與水溫.*不會因粉量自動改變|粉水比與水溫不因粉量自動改變/);

  const methodSpecs = [
    { key: 'four_six',    patterns: [/四六法/, /20g/, /1:15/, /300g/, /45 秒/, /停壺等待/, /15g/, /最粗/] },
    { key: 'hoffmann',    patterns: [/Hoffmann/, /30g/, /1:16\.7/, /500g/, /0:45/, /22\.5g/, /拆段/] },
    { key: 'matsuya',     patterns: [/松屋流/, /20g/, /1:5/, /100g/, /1:10/, /200g/, /3 分鐘/, /15g/, /分兩壺/] },
    { key: 'single_pour', patterns: [/一刀流/, /15g/, /1:15/, /225g/, /30g/, /11g/, /縮短/, /拆段/] },
    { key: 'three_stage', patterns: [/經典三段式/, /15g/, /1:15/, /225g/, /107g/, /88g/, /23–28 秒/, /11g/] },
    { key: 'immersion',   patterns: [/浸泡 Switch/, /15g/, /1:15/, /225g/, /90g/, /135g/, /浸泡等待/, /10g/, /30g/, /45g/] },
  ];

  for (const spec of methodSpecs) {
    const idx = block.indexOf(`data-guide-method="${spec.key}"`);
    assert.ok(idx > 0, `missing sub-details for ${spec.key}`);
    const subTag = block.slice(block.lastIndexOf('<details', idx), block.indexOf('>', idx) + 1);
    assert.ok(!/\bopen\b/i.test(subTag), `${spec.key} sub-details must be collapsed by default`);
    const subEnd = block.indexOf('</details>', idx);
    const subHtml = block.slice(idx, subEnd);
    for (const pat of spec.patterns) {
      assert.match(subHtml, pat, `${spec.key} guide must match ${pat}`);
    }
  }

  assert.match(html, /\.settings-guide-subsummary\s*\{[^}]*min-height:\s*44px;/);

  // Version sync & no 帶外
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
}));

if (results.includes(false)) process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.22.1 suites passed (0 app errors)`);
