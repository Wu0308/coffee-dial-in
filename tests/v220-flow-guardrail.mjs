#!/usr/bin/env node
/**
 * Bloom v2.20.0 Flow Guardrail verification suite
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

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

function withApp(fn) {
  const app = loadBrewCraftApp();
  try {
    const run = (code) => JSON.parse(JSON.stringify(vm.runInContext(code, app.ctx)));
    fn(app, run);
    assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
  } finally {
    app.destroy();
  }
}

console.log('Running Bloom v2.20.0 flow guardrail suite...\n');
const results = [];

// 1. FLOW_PROFILES & Hoffmann / Matsuya wording
results.push(runSuite('1. FLOW_PROFILES replan & honest wording', () => {
  withApp((_app, run) => {
    const p = run(`({
      drip: { t: FLOW_PROFILES.drip.targetRate, m: FLOW_PROFILES.drip.maxRateSafe },
      matsuya_core: { t: FLOW_PROFILES.matsuya_core.targetRate, m: FLOW_PROFILES.matsuya_core.maxRateSafe },
      steam_cover: { t: FLOW_PROFILES.steam_cover.targetRate, m: FLOW_PROFILES.steam_cover.maxRateSafe },
      fastName: FLOW_PROFILES.fast.name,
      steamResolve: getStepFlowProfile({ amount: 0, flowType: 'steam_cover' }).key,
    })`);
    assert.deepEqual(p.drip, { t: 0.85, m: 1.2 });
    assert.deepEqual(p.matsuya_core, { t: 1.2, m: 1.8 });
    assert.deepEqual(p.steam_cover, { t: 0, m: 0 });
    assert.equal(p.steamResolve, 'steam_cover');
    assert.equal(p.fastName, '中大水流');

    const hoffSteps = run(`(() => {
      selectMethod('hoffmann'); selectRoast('medium'); onDoseCommit(30);
      return currentStepsCache.map(s => ({ flowType: s.flowType, guardRate: s.guardRate, note: s.note, title: s.actionTitle, tip: s.actionTip }));
    })()`);
    assert.notEqual(hoffSteps[2].flowType, 'gentle', 'Hoffmann step 2 must not be tagged gentle');
    assert.equal(hoffSteps[1].guardRate, 8.0);
    assert.equal(hoffSteps[2].guardRate, 6.7);
    assert.doesNotMatch(hoffSteps[2].note + hoffSteps[2].title + hoffSteps[2].tip, /溫和補水|柔和補滿/);
    assert.match(hoffSteps[2].note, /較慢注滿/);

    const matsuyaHot = run(`(() => { selectBrewMode('hot'); selectMethod('matsuya'); onDoseCommit(18); return currentStepsCache.map(s => s.flowType); })()`);
    const matsuyaIced = run(`(() => { selectBrewMode('iced'); selectMethod('matsuya'); onDoseCommit(18); return currentStepsCache.map(s => s.flowType); })()`);
    assert.equal(matsuyaHot[2], 'matsuya_core');
    assert.equal(matsuyaIced[2], 'matsuya_core');
  });
}));

// 2. Anchor doses: zero diff across all 6 methods
results.push(runSuite('2. Six method anchor doses have zero timing diff', () => {
  const expected = {
    four_six:    { dose: 20, total: 210, durs: [45, 45, 45, 45, 30] },
    single_pour: { dose: 15, total: 140, durs: [35, 70, 35] },
    three_stage: { dose: 15, total: 150, durs: [40, 55, 55] },
    hoffmann:    { dose: 30, total: 195, durs: [45, 30, 30, 90] },
    matsuya:     { dose: 18, total: 285, durs: [45, 180, 45, 15] },
    immersion:   { dose: 15, total: 150, durs: [35, 85, 30] },
  };
  withApp((_app, run) => {
    for (const [method, exp] of Object.entries(expected)) {
      const got = run(`(() => {
        selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(${exp.dose});
        return {
          total: totalBrewSeconds,
          durs: currentStepsCache.map(s => s.durationSec),
          guardActive: lastGuardrailState.active
        };
      })()`);
      assert.equal(got.total, exp.total, `${method} anchor total`);
      assert.deepEqual(got.durs, exp.durs, `${method} anchor step durations`);
      assert.equal(got.guardActive, false, `${method} anchor must not activate guardrail`);
    }
  });
}));

// 3. 50g six methods exact total times & UI markers (v2.22.0 sub-linear flow scaling)
results.push(runSuite('3. 50g six methods match 4:00/4:35/3:55/3:55/7:10/2:45 & UI markers', () => {
  const expected = [
    ['four_six',    '4:00', [55, 55, 45, 45, 40]],
    ['single_pour', '4:35', [55, 140, 80]],
    ['three_stage', '3:55', [45, 90, 100]],
    ['hoffmann',    '3:55', [45, 50, 50, 90]],
    ['matsuya',     '7:10', [110, 180, 115, 25]],
    ['immersion',   '2:45', [50, 85, 30]],
  ];
  withApp((_app, run) => {
    for (const [method, totalStr, durs] of expected) {
      const got = run(`(() => {
        selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(50);
        const tl = (document.getElementById('steps-timeline-container')?.children || []).map(el => el.innerHTML || '').join(' ');
        const bars = document.getElementById('honest-range-bars-host')?.innerHTML || '';
        return {
          totalStr: formatTime(totalBrewSeconds),
          durs: currentStepsCache.map(s => s.durationSec),
          guardActive: lastGuardrailState.active,
          why: document.getElementById('finetune-why-line')?.textContent || '',
          hasApprox: tl.includes('約 '),
          timeSrc: (bars.match(/data-range-item="time"[\\s\\S]*?text-\\[var\\(--muted\\)\\][^>]*>([^<]+)</) || [])[1] || ''
        };
      })()`);
      assert.equal(got.totalStr, totalStr, `${method} 50g total`);
      assert.deepEqual(got.durs, durs, `${method} 50g step durations`);
      assert.equal(got.guardActive, true, `${method} 50g must activate guardrail`);
      assert.match(got.why, /流速略提/, `${method} 50g why line`);
      assert.equal(got.hasApprox, true, `${method} 50g timeline must prefix 約`);
      assert.match(got.timeSrc, /^綜合/, `${method} 50g time source must be 綜合, got ${got.timeSrc}`);
    }
  });
}));

// 4. Custom steps bypass guardrail & preserve maxRateSafe warning thresholds
results.push(runSuite('4. Custom steps bypass guardrail & keep warning thresholds', () => {
  withApp((_app, run) => {
    const res = run(`(() => {
      selectMethod('matsuya');
      onDoseCommit(50);
      const custom = [
        { name: '自訂點滴', amount: 100, durationSec: 30, flowType: 'drip', animType: 'drip_slow', note: '' },
        { name: '自訂核心', amount: 150, durationSec: 30, flowType: 'matsuya_core', animType: 'steady_center', note: '' }
      ];
      state.isCustomSteps = true;
      state.customStepsData = custom;
      calculateAndRender();
      return {
        durs: currentStepsCache.map(s => s.durationSec),
        guardActive: lastGuardrailState.active,
        dripMax: getStepFlowProfile(custom[0]).maxRateSafe,
        coreMax: getStepFlowProfile(custom[1]).maxRateSafe
      };
    })()`);
    assert.deepEqual(res.durs, [30, 30], 'custom steps must NOT be auto-lengthened');
    assert.equal(res.guardActive, false);
    assert.equal(res.dripMax, 1.2);
    assert.equal(res.coreMax, 1.8);
  });
}));

// 5. Unknown flowType safe fallback & custom total time scaling runs after guardrail
results.push(runSuite('5. Unknown flowType fallback & custom total time precedence', () => {
  withApp((_app, run) => {
    const fb = run(`(() => {
      const prof = getStepFlowProfile({ amount: 100, flowType: 'mystery_pour' });
      const res = applyLargeDoseFlowGuardrail([
        { name: '未知型態段', amount: 200, durationSec: 30, flowType: 'mystery_pour', animType: 'spiral' },
        { name: '固定等待', amount: 0, durationSec: 20, flowType: 'mystery_wait' }
      ]);
      return {
        profKey: prof.key,
        step0Dur: res.steps[0].durationSec,
        step0Rate: res.steps[0].guardRate,
        step0Interval: res.steps[0].drainIntervalSec,
        step1Dur: res.steps[1].durationSec,
        step1Applied: res.steps[1].guardApplied
      };
    })()`);
    assert.equal(fb.profKey, 'medium');
    assert.equal(fb.step0Rate, 3.3);
    assert.equal(fb.step0Interval, 15);
    assert.equal(fb.step0Dur, 80); // ceil5(200/3.3 + 15) = ceil5(75.6) = 80
    assert.equal(fb.step1Dur, 20);
    assert.equal(fb.step1Applied, false);

    const scaled = run(`(() => {
      selectMethod('four_six'); onDoseCommit(50);
      state.customTotalTimeSec = 240;
      calculateAndRender();
      return { total: totalBrewSeconds, guardActive: lastGuardrailState.active };
    })()`);
    assert.equal(scaled.total, 240, 'custom total time must override guardrail');
    assert.equal(scaled.guardActive, false);
  });
}));

// 6. Version 2.20.0 sync & no forbidden words
results.push(runSuite('6. Version 2.20.0 sync across files & no 帶外', () => {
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
console.log(`\nPASS: All ${results.length} Bloom v2.20.0 suites passed (0 app errors)`);
