#!/usr/bin/env node
/**
 * Bloom v2.21.0 Per-Step Pour/Drain Customization & Unified Source of Truth QA Suite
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

console.log('Running Bloom v2.21.0 pour/drain customization suite...\n');

// 1. Anchors unchanged & derived pourSec / drainSec single source of truth
results.push(runSuite('1. anchors unchanged & pourSec+drainSec=durationSec across 6 methods', () => withApp((_a, run) => {
  const expected = {
    four_six:    { dose: 20, total: 210, durs: [45, 45, 45, 45, 30], kinds: ['pulse', 'pulse', 'pulse', 'pulse', 'pulse'] },
    single_pour: { dose: 15, total: 140, durs: [35, 70, 35],         kinds: ['pulse', 'continuous', 'wait'] },
    three_stage: { dose: 15, total: 150, durs: [40, 55, 55],         kinds: ['pulse', 'pulse', 'pulse'] },
    hoffmann:    { dose: 30, total: 195, durs: [45, 30, 30, 90],     kinds: ['pulse', 'continuous', 'continuous', 'wait'] },
    matsuya:     { dose: 18, total: 285, durs: [45, 180, 45, 15],    kinds: ['continuous', 'wait', 'continuous', 'continuous'] },
    immersion:   { dose: 15, total: 150, durs: [35, 85, 30],         kinds: ['steep', 'steep', 'wait'] },
  };
  for (const [method, exp] of Object.entries(expected)) {
    const out = run(`(() => {
      selectBrewMode('hot'); selectMethod(${JSON.stringify(method)}); selectRoast('medium'); onDoseCommit(${exp.dose});
      return {
        total: totalBrewSeconds,
        steps: currentStepsCache.map(s => ({
          dur: s.durationSec,
          pour: s.pourSec,
          drain: s.drainSec,
          kind: s.phaseKind,
          amount: s.amount,
          guardRate: s.guardRate
        }))
      };
    })()`);
    assert.equal(out.total, exp.total, `${method} anchor total`);
    assert.deepEqual(out.steps.map(s => s.dur), exp.durs, `${method} anchor durations`);
    assert.deepEqual(out.steps.map(s => s.kind), exp.kinds, `${method} phaseKind`);
    for (const s of out.steps) {
      assert.equal(s.pour + s.drain, s.dur, `${method} pourSec+drainSec===durationSec`);
      if (s.kind === 'continuous') {
        assert.equal(s.drain, 0, `${method} continuous drainSec=0`);
        assert.equal(s.pour, s.dur, `${method} continuous pourSec=dur`);
      } else if (s.kind === 'wait') {
        assert.equal(s.pour, 0, `${method} wait pourSec=0`);
        assert.equal(s.drain, s.dur, `${method} wait drainSec=dur`);
      } else {
        assert.equal(s.pour, Math.round(s.amount / s.guardRate), `${method} pulse pourSec=round(amount/guardRate)`);
        assert.equal(s.drain, s.dur - s.pour, `${method} pulse drainSec=dur-pourSec`);
      }
    }
  }
})));

// 2. Per-step pour/drain steppers update duration, total time, subsequent start/end, and enforce bounds
results.push(runSuite('2. per-step pour/drain adjustments cascade start/end/total & enforce bounds', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
    const before = currentStepsCache.map(s => ({ s: s.startSec, e: s.endSec, d: s.durationSec, p: s.pourSec, dr: s.drainSec }));
    // Step 0: pour +5 (18->23), drain +5 (27->32) => dur 45->55 (+10s)
    adjustStepPourDrain(0, 'pour', 5);
    adjustStepPourDrain(0, 'drain', 5);
    const after = currentStepsCache.map(s => ({ s: s.startSec, e: s.endSec, d: s.durationSec, p: s.pourSec, dr: s.drainSec, cust: s.isCustomTiming }));
    const totalAfter = totalBrewSeconds;

    // Bounds: pour min 5, max 180; drain min 0, max 180
    adjustStepPourDrain(0, 'pour', -500);
    const minPour = currentStepsCache[0].pourSec;
    adjustStepPourDrain(0, 'pour', 500);
    const maxPour = currentStepsCache[0].pourSec;
    adjustStepPourDrain(0, 'drain', -500);
    const minDrain = currentStepsCache[0].drainSec;
    adjustStepPourDrain(0, 'drain', 500);
    const maxDrain = currentStepsCache[0].drainSec;

    // Pure wait step (Hoffmann step 3): pour adjustment ignored, wait adjustment works (min 5, max 180)
    resetCustomStepTimings();
    selectMethod('hoffmann'); onDoseCommit(30);
    const waitPourBlocked = adjustStepPourDrain(3, 'pour', 5);
    const waitDrainOk = adjustStepPourDrain(3, 'drain', 10);
    const waitDurAfter = currentStepsCache[3].durationSec;
    const waitPourAfter = currentStepsCache[3].pourSec;
    adjustStepPourDrain(3, 'drain', -500);
    const waitMin = currentStepsCache[3].drainSec;

    return { before, after, totalAfter, minPour, maxPour, minDrain, maxDrain, waitPourBlocked, waitDrainOk, waitDurAfter, waitPourAfter, waitMin };
  })()`);
  assert.equal(out.before[0].p, 18);
  assert.equal(out.before[0].dr, 27);
  assert.equal(out.after[0].p, 23);
  assert.equal(out.after[0].dr, 32);
  assert.equal(out.after[0].d, 55);
  assert.equal(out.after[0].e, 55);
  assert.equal(out.after[1].s, 55, 'step 1 startSec must shift by +10s');
  assert.equal(out.after[1].e, 100);
  assert.equal(out.after[4].e, 220);
  assert.equal(out.totalAfter, 220);
  assert.equal(out.after[0].cust, true);
  assert.equal(out.minPour, 5);
  assert.equal(out.maxPour, 180);
  assert.equal(out.minDrain, 0);
  assert.equal(out.maxDrain, 180);
  assert.equal(out.waitPourBlocked, false);
  assert.equal(out.waitDrainOk, true);
  assert.equal(out.waitDurAfter, 100);
  assert.equal(out.waitPourAfter, 0);
  assert.equal(out.waitMin, 5);

  // Verify 44px touch target CSS & timeline text
  assert.match(html, /\.step-tl-step-btn\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/);
})));

// 3. Custom badge, reset to recommended, and mutual exclusion with customTotalTimeSec
results.push(runSuite('3. custom badge, reset to recommended & mutual exclusion with total time', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
    const badgeBefore = document.getElementById('custom-timing-badge').classList.contains('hidden');
    const resetBefore = document.getElementById('reset-custom-timing-btn').classList.contains('hidden');

    adjustStepPourDrain(0, 'drain', 10);
    const badgeAfter = document.getElementById('custom-timing-badge').classList.contains('hidden');
    const resetAfter = document.getElementById('reset-custom-timing-btn').classList.contains('hidden');
    const whyStepCustom = document.getElementById('finetune-why-line').textContent;
    const totalStepCustom = totalBrewSeconds;

    // Setting total time overrides & clears customStepTimings
    setHonestRangeParam('time', 180);
    const timingsClearedByTime = state.customStepTimings;
    const totalBySlider = totalBrewSeconds;
    const whyTimeCustom = document.getElementById('finetune-why-line').textContent;

    // Adjusting step again clears customTotalTimeSec
    adjustStepPourDrain(1, 'pour', 5);
    const timeClearedByStep = state.customTotalTimeSec;

    // Reset restores recommended rhythm
    resetCustomStepTimings();
    const totalRestored = totalBrewSeconds;
    const badgeRestored = document.getElementById('custom-timing-badge').classList.contains('hidden');
    const resetRestored = document.getElementById('reset-custom-timing-btn').classList.contains('hidden');

    return {
      badgeBefore, resetBefore, badgeAfter, resetAfter, whyStepCustom, totalStepCustom,
      timingsClearedByTime, totalBySlider, whyTimeCustom, timeClearedByStep,
      totalRestored, badgeRestored, resetRestored
    };
  })()`);
  assert.equal(out.badgeBefore, true);
  assert.equal(out.resetBefore, true);
  assert.equal(out.badgeAfter, false);
  assert.equal(out.resetAfter, false);
  assert.match(out.whyStepCustom, /自訂逐段/);
  assert.equal(out.totalStepCustom, 220);
  assert.equal(out.timingsClearedByTime, null);
  assert.equal(out.totalBySlider, 180);
  assert.match(out.whyTimeCustom, /總時間已自訂/);
  assert.equal(out.timeClearedByStep, null);
  assert.equal(out.totalRestored, 210);
  assert.equal(out.badgeRestored, true);
  assert.equal(out.resetRestored, true);
})));

// 4. Brew param lock (running & paused) blocks steppers & reset
results.push(runSuite('4. brew param lock blocks steppers & reset during running and paused', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
    const baseTotal = totalBrewSeconds;
    // Start brewing
    startBrewTimerNow();
    const runBlocked = adjustStepPourDrain(0, 'drain', 10);
    const runTotal = totalBrewSeconds;

    // Pause brewing
    timerElapsedSec = 25;
    timerSeconds = 25;
    timerRunning = false;
    const pausedBlocked = adjustStepPourDrain(0, 'pour', 5);
    const resetPausedBlocked = resetCustomStepTimings();
    const pausedTotal = totalBrewSeconds;

    // Reset timer unlocks
    resetTimer();
    const unlockedOk = adjustStepPourDrain(0, 'drain', 10);
    const unlockedTotal = totalBrewSeconds;
    return { baseTotal, runBlocked, runTotal, pausedBlocked, resetPausedBlocked, pausedTotal, unlockedOk, unlockedTotal };
  })()`);
  assert.equal(out.runBlocked, false);
  assert.equal(out.runTotal, out.baseTotal);
  assert.equal(out.pausedBlocked, false);
  assert.equal(out.resetPausedBlocked, false);
  assert.equal(out.pausedTotal, out.baseTotal);
  assert.equal(out.unlockedOk, true);
  assert.equal(out.unlockedTotal, out.baseTotal + 10);
})));

// 5. Persistence: auto-save old-key compat, method/dose/ratio switching index mapping, bean shelf save/apply
results.push(runSuite('5. persistence, legacy save compat, method switch mapping & bean shelf params', () => {
  // 5a. Legacy saved params without customStepTimings loads cleanly with zero NaN
  withApp((_a, run) => {
    const out = run(`(() => {
      localStorage.setItem(STORAGE_KEY_SAVED_PARAMS, JSON.stringify({
        version: 1, method: 'four_six', roast: 'medium', dose: 20, brewMode: 'hot'
      }));
      restoreSavedParamsFromStorage();
      calculateAndRender();
      return {
        customStepTimings: state.customStepTimings,
        total: totalBrewSeconds,
        durs: currentStepsCache.map(s => s.durationSec)
      };
    })()`);
    assert.equal(out.customStepTimings, null);
    assert.equal(out.total, 210);
    assert.deepEqual(out.durs, [45, 45, 45, 45, 30]);
  });

  // 5b. Save & restore customStepTimings + index mapping across method switch + bean shelf legacy apply
  withApp((_a, run) => {
    const out = run(`(() => {
      selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
      adjustStepPourDrain(0, 'pour', 5);   // 18 -> 23
      adjustStepPourDrain(0, 'drain', 5);  // 27 -> 32
      adjustStepPourDrain(3, 'drain', 10); // 32 -> 42
      flushAutoSaveParams();
      const savedRaw = JSON.parse(localStorage.getItem(STORAGE_KEY_SAVED_PARAMS));

      // Switch to 3-step method (three_stage): index 0 maps, index 1/2 use recommended defaults
      selectMethod('three_stage');
      const tsStep0 = { p: currentStepsCache[0].pourSec, dr: currentStepsCache[0].drainSec, d: currentStepsCache[0].durationSec };
      const tsStep1 = { p: currentStepsCache[1].pourSec, dr: currentStepsCache[1].drainSec, cust: currentStepsCache[1].isCustomTiming };

      // Clear in-memory and reload from localStorage
      state.customStepTimings = null;
      restoreSavedParamsFromStorage();
      calculateAndRender();
      const restoredStep0 = { p: currentStepsCache[0].pourSec, dr: currentStepsCache[0].drainSec };
      const restoredStep3 = { dr: currentStepsCache[3].drainSec };

      // Apply legacy bean rating lacking customStepTimings => must reset to null (no leakage!)
      restoreRatingParamsSnapshotToState({
        methodKey: 'four_six',
        params: { dose: 20, roast: 'medium', brewMode: 'hot', dripper: 'conical' }
      });
      calculateAndRender();
      const afterLegacyBean = { customStepTimings: state.customStepTimings, total: totalBrewSeconds };

      // Apply v2.21.0 bean rating WITH customStepTimings => restores accurately
      restoreRatingParamsSnapshotToState({
        methodKey: 'four_six',
        params: { dose: 20, roast: 'medium', brewMode: 'hot', dripper: 'conical', customStepTimings: [{ pourSec: 25, drainSec: 35 }] }
      });
      calculateAndRender();
      const afterV221Bean = { step0: { p: currentStepsCache[0].pourSec, dr: currentStepsCache[0].drainSec }, total: totalBrewSeconds };

      return { savedRaw, tsStep0, tsStep1, restoredStep0, restoredStep3, afterLegacyBean, afterV221Bean };
    })()`);
    assert.ok(Array.isArray(out.savedRaw.customStepTimings));
    assert.deepEqual(out.savedRaw.customStepTimings[0], { pourSec: 23, drainSec: 32 });
    assert.equal(out.tsStep0.p, 23);
    assert.equal(out.tsStep0.dr, 32);
    assert.equal(out.tsStep0.d, 55);
    assert.equal(out.tsStep1.cust, false);
    assert.equal(out.restoredStep0.p, 23);
    assert.equal(out.restoredStep0.dr, 32);
    assert.equal(out.restoredStep3.dr, 42);
    assert.equal(out.afterLegacyBean.customStepTimings, null);
    assert.equal(out.afterLegacyBean.total, 210);
    assert.equal(out.afterV221Bean.step0.p, 25);
    assert.equal(out.afterV221Bean.step0.dr, 35);
    assert.equal(out.afterV221Bean.total, 225);
  });
}));

// 6. Rhythm bar split, brew ring pourFrac & stop-pour marker, stage countdown text, and water curve alignment
results.push(runSuite('6. rhythm bar split, brew ring ratio, stage countdown & water curve unified', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
    // Customize step 0: pour 20s, drain 30s => dur 50s, ratio = 0.4
    adjustStepPourDrain(0, 'pour', 2); // wait: delta is +5 -> 23; let's do +5 then test exact ratio 23/(23+37)=23/60
    adjustStepPourDrain(0, 'drain', 10); // 27 -> 37; dur = 60

    const seg0 = document.getElementById('steps-rhythm-seg-0');
    const pourSub = seg0.children.find(c => c.dataset && c.dataset.rhythmPart === 'pour');
    const drainSub = seg0.children.find(c => c.dataset && c.dataset.rhythmPart === 'drain');

    openZenBaristaMode();
    const ringInfo = getZenStagePourMarkerInfo(0);
    const track0 = getIntegratedFlowTrack()[0];
    const pts = getIdealCurveKeyPoints();

    // Check stage countdown during pour (t=10s) and during drain (t=30s)
    startBrewTimerNow();
    syncBrewModeFromClock({ elapsedSec: 10, forceChrome: true });
    const countdownDuringPour = document.getElementById('zen-step-countdown').textContent;
    syncBrewModeFromClock({ elapsedSec: 30, forceChrome: true });
    const countdownDuringDrain = document.getElementById('zen-step-countdown').textContent;

    return {
      step0: { pour: currentStepsCache[0].pourSec, drain: currentStepsCache[0].drainSec, dur: currentStepsCache[0].durationSec },
      rhythmPourFlex: pourSub ? pourSub.style.flex : '',
      rhythmDrainFlex: drainSub ? drainSub.style.flex : '',
      ringPourFrac: ringInfo.pourFrac,
      trackEffPour: track0.effectivePourSec,
      curveKnee0T: pts[1] ? pts[1].t : null,
      countdownDuringPour,
      countdownDuringDrain
    };
  })()`);
  assert.equal(out.step0.pour, 20); // 18 + 2 = 20
  assert.equal(out.step0.drain, 37); // 27 + 10 = 37
  assert.equal(out.step0.dur, 57);
  assert.match(out.rhythmPourFlex, /^20\b/);
  assert.match(out.rhythmDrainFlex, /^37\b/);
  const legendBlock = (html.match(/id="steps-rhythm-legend"[\s\S]*?<\/div>/) || [''])[0];
  assert.match(legendBlock, />注水</);
  assert.match(legendBlock, />等落水</);
  assert.match(legendBlock, />等待</);
  assert.ok(Math.abs(out.ringPourFrac - (20 / 57)) < 1e-6, `ringPourFrac ${out.ringPourFrac} !== 20/57`);
  assert.equal(out.trackEffPour, 20);
  assert.equal(out.curveKnee0T, 20);
  assert.equal(out.countdownDuringPour, '注水剩 10s');
  assert.equal(out.countdownDuringDrain, '停壺等待剩 27s');
})));

// 7. Warnings: low drain inline hint only (no block, no false no-drain-gap alarm); >=900g & extreme flow intact
results.push(runSuite('7. low drain inline hint only; custom small drain no false alarm; extreme warnings intact', () => withApp((_a, run) => {
  const out = run(`(() => {
    selectBrewMode('hot'); selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);
    const rowHtml = (idx) => (document.getElementById('steps-timeline-container')?.children[idx]?.innerHTML || '');
    // Default state must NOT show 超出建議
    const defaultHasWarn = rowHtml(0).includes('超出建議');

    // Reduce step 0 drainSec below 15s (27 -> 7)
    adjustStepPourDrain(0, 'drain', -20); // 27 -> 7 (< 15)
    const warnEl7 = rowHtml(0);
    const noDrainGapAt7 = getNoDrainGapWarning(currentStepsCache);

    adjustStepPourDrain(0, 'drain', -10); // 7 -> 0
    const drainAt0 = currentStepsCache[0].drainSec;
    const warnEl0 = rowHtml(0);
    const noDrainGapAt0 = getNoDrainGapWarning(currentStepsCache);

    // Last step (< 10s threshold)
    adjustStepPourDrain(4, 'drain', -10); // 17 -> 7 (< 10)
    const warnElLast = rowHtml(4);

    // >= 900g extreme warning still fires
    resetCustomStepTimings();
    onDoseCommit(50);
    setHonestRangeParam('ratio', 18);
    const extreme900 = getExtremeBrewWarning();

    return { defaultHasWarn, warnEl7, noDrainGapAt7, drainAt0, warnEl0, noDrainGapAt0, warnElLast, extreme900 };
  })()`);
  assert.equal(out.defaultHasWarn, false, 'default state must not warn');
  assert.match(out.warnEl7, /超出建議/);
  assert.match(out.warnEl7, /15/);
  assert.equal(out.noDrainGapAt7, null, 'custom small drain must not false-alarm');
  assert.equal(out.drainAt0, 0, '0s drain must be allowed');
  assert.match(out.warnEl0, /超出建議/);
  assert.equal(out.noDrainGapAt0, null, 'custom 0s drain must not false-alarm');
  assert.match(out.warnElLast, /超出建議/);
  assert.match(out.warnElLast, /10/);
  assert.match(out.extreme900, /900g|單壺難以達成/);
})));

// 8. Version v2.21.0 sync & zero forbidden words
results.push(runSuite('8. version v2.21.0 sync across files & no forbidden words', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '2.23.4');
  assert.match(sw, /const APP_VERSION = '2.23.4';/);
  assert.match(html, /const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g) || []).length, 3);
  assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(readme.includes('**v2.21.0**'));
  assert.ok(!html.includes('帶外') && !readme.includes('帶外'));
}));

if (results.includes(false)) process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.21.0 suites passed (0 app errors)`);
