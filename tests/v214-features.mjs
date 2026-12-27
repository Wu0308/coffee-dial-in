#!/usr/bin/env node
/**
 * BrewCraft v2.14.0 Feature & Compatibility Test Suite
 *
 * Drives the real `index.html` application logic via `tests/app-harness.mjs`:
 *   1. Hold-to-roast double-tap/double-click step-back (no hold conflict, stop at lightest, keyboard a11y, timer lock)
 *   2. Rating record dripper & mouthfeel tags (methodRatings persistence, display, search, zero parameter impact, no AeroPress/Espresso)
 *   3. Post-brew feedback optional dripper & mouthfeel tags (zero impact on suggestion & parameters)
 *   4. Legacy data backward compatibility (missing dripper/mouthfeelTags/tags/params)
 *   5. Version 2.14.0 full synchronization across index.html, package.json, sw.js, README.md
 *   6. Brew mode target grams > timer digits sizing & 4-digit class toggle
 *
 * Zero external dependencies. Exit code 0 on pass, 1 on failure.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

function createVirtualClock(startMs = 1000) {
  let nowMs = startMs;
  let seq = 1;
  const timeouts = new Map();
  const rafs = new Map();

  return {
    now() {
      return nowMs;
    },
    setTimeout(cb, ms = 0) {
      const id = seq++;
      timeouts.set(id, { cb, due: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    setInterval() {
      return seq++;
    },
    clearInterval() {},
    requestAnimationFrame(cb) {
      const id = seq++;
      rafs.set(id, cb);
      return id;
    },
    cancelAnimationFrame(id) {
      rafs.delete(id);
    },
    advance(ms, frameStepMs = 16) {
      const target = nowMs + ms;
      while (nowMs < target) {
        let nextTimerDue = Infinity;
        for (const t of timeouts.values()) {
          if (t.due < nextTimerDue) nextTimerDue = t.due;
        }
        const nextFrame = rafs.size > 0 ? nowMs + frameStepMs : Infinity;
        const nextTime = Math.min(target, nextTimerDue, nextFrame);
        nowMs = nextTime;

        // Fire due timeouts
        for (const [id, t] of [...timeouts.entries()]) {
          if (t.due <= nowMs) {
            timeouts.delete(id);
            t.cb();
          }
        }
        // Fire queued rAFs if we stepped a frame
        if (nextTime === nextFrame && rafs.size > 0) {
          const batch = [...rafs.entries()];
          rafs.clear();
          for (const [, cb] of batch) {
            cb(nowMs);
          }
        }
      }
      // Flush zero-delay timeouts due at target
      for (const [id, t] of [...timeouts.entries()]) {
        if (t.due <= nowMs) {
          timeouts.delete(id);
          t.cb();
        }
      }
    },
  };
}

function runSuite(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    return true;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err && err.stack ? err.stack : String(err)}`);
    return false;
  }
}

console.log('Running BrewCraft v2.14.0 Feature & Compatibility test suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. Hold-to-roast double-tap step-back + no hold conflict + stop at lightest
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. Hold-to-roast double-tap steps back 1 level, stops at light, no conflict with hold', () => {
    const clock = createVirtualClock(1000);
    const app = loadBrewCraftApp({ clock });
    try {
      const { ctx, document } = app;
      const holdBtn = document.getElementById('hold-bean-btn');
      assert.ok(holdBtn, '#hold-bean-btn must exist');

      const getRoast = () => vm.runInContext('state.roast', ctx);
      const getMsg = () => (document.getElementById('roast-msg')?.textContent || '').trim();

      // Start at dark
      vm.runInContext(`selectRoast('dark')`, ctx);
      assert.equal(getRoast(), 'dark');

      const pointerTap = (holdMs = 40) => {
        holdBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 1, preventDefault() {} });
        clock.advance(holdMs);
        holdBtn.dispatchEvent({ type: 'pointerup', button: 0, pointerId: 1, preventDefault() {} });
      };

      // Single short tap: must NOT start hold roasting or change roast
      pointerTap(50);
      assert.equal(getRoast(), 'dark', 'single short tap should not change roast');
      assert.equal(vm.runInContext('isHoldRoasting', ctx), false);

      // Wait beyond double-tap window so next tap is fresh
      clock.advance(500);

      // Double-tap #1: dark -> medium_dark (plus immediately following dblclick must be deduped!)
      pointerTap(40);
      clock.advance(110);
      pointerTap(40);
      holdBtn.dispatchEvent({ type: 'dblclick', preventDefault() {} });
      assert.equal(getRoast(), 'medium_dark', 'double-tap from dark should step back to medium_dark (deduping dblclick)');
      assert.match(getMsg(), /回退一階/);

      // Double-tap #2: medium_dark -> medium
      clock.advance(100);
      pointerTap(40);
      clock.advance(100);
      pointerTap(40);
      assert.equal(getRoast(), 'medium');

      // Double-tap #3: medium -> medium_light
      clock.advance(100);
      pointerTap(40);
      clock.advance(100);
      pointerTap(40);
      assert.equal(getRoast(), 'medium_light');

      // Double-tap #4: medium_light -> light
      clock.advance(100);
      pointerTap(40);
      clock.advance(100);
      pointerTap(40);
      assert.equal(getRoast(), 'light');

      // Double-tap #5 at lightest: MUST stay at light (no wrap-around to dark!)
      clock.advance(100);
      pointerTap(40);
      clock.advance(100);
      pointerTap(40);
      assert.equal(getRoast(), 'light', 'must stay at light and not wrap to dark');
      assert.match(getMsg(), /最淺/);

      // Standalone dblclick from medium -> medium_light
      clock.advance(300);
      vm.runInContext(`selectRoast('medium')`, ctx);
      holdBtn.dispatchEvent({ type: 'dblclick', preventDefault() {} });
      assert.equal(getRoast(), 'medium_light', 'standalone dblclick should step back 1 level');

      // Hold gesture (press >= 180ms and hold 1000ms): must roast UPWARD, not step back!
      clock.advance(300);
      vm.runInContext(`selectRoast('light')`, ctx);
      holdBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 2, preventDefault() {} });
      clock.advance(1100);
      assert.equal(vm.runInContext('isHoldRoasting', ctx), true, 'holding past delay should enter roasting state');
      holdBtn.dispatchEvent({ type: 'pointerup', button: 0, pointerId: 2, preventDefault() {} });
      assert.equal(vm.runInContext('isHoldRoasting', ctx), false);
      assert.notEqual(getRoast(), 'light', 'holding from light should advance to a darker roast');

      // Short tap followed quickly by a long hold: must enter hold, NOT step back!
      clock.advance(300);
      vm.runInContext(`selectRoast('medium')`, ctx);
      pointerTap(40);
      clock.advance(100);
      holdBtn.dispatchEvent({ type: 'pointerdown', button: 0, pointerId: 3, preventDefault() {} });
      clock.advance(1050);
      assert.equal(vm.runInContext('isHoldRoasting', ctx), true, 'tap then hold should enter roasting');
      holdBtn.dispatchEvent({ type: 'pointerup', button: 0, pointerId: 3, preventDefault() {} });
      assert.ok(
        ['medium_dark', 'dark'].includes(getRoast()),
        `tap-then-hold from medium should advance upward, got ${getRoast()}`
      );

      // Keyboard accessibility: ArrowLeft & double-tap Space & timer lock
      clock.advance(300);
      vm.runInContext(`selectRoast('medium_dark')`, ctx);
      holdBtn.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', code: 'ArrowLeft', repeat: false, preventDefault() {} });
      assert.equal(getRoast(), 'medium', 'ArrowLeft should step back 1 level');

      holdBtn.dispatchEvent({ type: 'keydown', key: 'Backspace', code: 'Backspace', repeat: false, preventDefault() {} });
      assert.equal(getRoast(), 'medium_light', 'Backspace should step back 1 level');

      // Double-tap Space key
      clock.advance(300);
      holdBtn.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', repeat: false, preventDefault() {} });
      clock.advance(40);
      holdBtn.dispatchEvent({ type: 'keyup', key: ' ', code: 'Space', preventDefault() {} });
      clock.advance(100);
      holdBtn.dispatchEvent({ type: 'keydown', key: ' ', code: 'Space', repeat: false, preventDefault() {} });
      clock.advance(40);
      holdBtn.dispatchEvent({ type: 'keyup', key: ' ', code: 'Space', preventDefault() {} });
      assert.equal(getRoast(), 'light', 'double-tap Space should step back to light');

      // When timer-params-locked is active, double-tap & ArrowLeft must do nothing
      vm.runInContext(`selectRoast('dark')`, ctx);
      document.body.classList.add('timer-params-locked');
      holdBtn.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', code: 'ArrowLeft', repeat: false, preventDefault() {} });
      clock.advance(200);
      holdBtn.dispatchEvent({ type: 'dblclick', preventDefault() {} });
      assert.equal(getRoast(), 'dark', 'step-back must be ignored while timer-params-locked');
      document.body.classList.remove('timer-params-locked');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Rating record dripper & mouthfeel tags (storage, display, search, zero param impact)
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Rating record dripper & mouthfeel tags persist, display, search & never affect brew params', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // Verify dripper select options: conical / flat_wave / trapezoid / switch + optional blank; NO AeroPress or Espresso
      const htmlRaw = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      const selectMatch = htmlRaw.match(/<select id="rate-target-dripper-select"[\s\S]*?<\/select>/);
      assert.ok(selectMatch, '#rate-target-dripper-select must exist in index.html');
      const selectBlock = selectMatch[0];
      assert.match(selectBlock, /value=""/, 'must allow optional blank selection');
      assert.match(selectBlock, /value="conical"/, 'must include conical dripper');
      assert.match(selectBlock, /value="flat_wave"/, 'must include flat_wave dripper');
      assert.match(selectBlock, /value="trapezoid"/, 'must include trapezoid dripper');
      assert.match(selectBlock, /value="switch"/, 'must include immersion switch dripper');
      assert.doesNotMatch(selectBlock, /愛樂壓|aeropress|義式|espresso/i, 'must NOT include AeroPress or Espresso');

      // Snapshot current brewing state & computed recipe BEFORE rating form interaction
      vm.runInContext(`
        selectRoast('light');
        selectMethod('four_six');
        selectBrewMode('hot');
        selectDripper('conical');
        onDoseCommit(20);
      `, ctx);

      const snapshotBefore = vm.runInContext(`JSON.stringify({
        method: state.method,
        roast: state.roast,
        dripper: state.dripper,
        dose: state.dose,
        brewMode: state.brewMode,
        temp: document.getElementById('param-temp')?.textContent,
        ratio: document.getElementById('param-ratio')?.textContent,
        water: document.getElementById('param-water')?.textContent,
        steps: currentStepsCache,
      })`, ctx);

      // Open rating form, pick a DIFFERENT dripper ('flat_wave') and 2 mouthfeel tags, and submit
      vm.runInContext(`(() => {
        populateBeanDropdown();
        syncRateFormWithCurrentState();
        const dripSel = document.getElementById('rate-target-dripper-select');
        dripSel.value = 'flat_wave';
        const mfBtns = document.querySelectorAll('#mouthfeel-tag-picker button');
        toggleLogMouthfeelTag(mfBtns[0], '絲滑柔順');
        toggleLogMouthfeelTag(mfBtns[5], '尾韻回甘');
        setLogRating(4.7);
        const commentEl = document.getElementById('rate-comment-input');
        commentEl.value = '平底濾杯測試心得';
        submitMethodRating();
      })()`, ctx);

      // Snapshot AFTER rating submit: brewing state & params MUST be 100% unchanged
      const snapshotAfter = vm.runInContext(`JSON.stringify({
        method: state.method,
        roast: state.roast,
        dripper: state.dripper,
        dose: state.dose,
        brewMode: state.brewMode,
        temp: document.getElementById('param-temp')?.textContent,
        ratio: document.getElementById('param-ratio')?.textContent,
        water: document.getElementById('param-water')?.textContent,
        steps: currentStepsCache,
      })`, ctx);
      assert.equal(snapshotAfter, snapshotBefore, 'recording dripper/mouthfeel must NOT affect any brewing parameters');

      // Verify persisted record in methodRatings
      const savedRating = vm.runInContext(`(() => {
        const beans = getSavedBeans();
        return beans[0].methodRatings[0];
      })()`, ctx);
      assert.equal(savedRating.dripper, 'flat_wave');
      assert.deepEqual([...savedRating.mouthfeelTags], ['絲滑柔順', '尾韻回甘']);

      // Verify displayed in rating list (#beans-list-container) and Dial-in timeline (#bean-timeline-list)
      const beansHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.match(beansHtml, /濾杯：平底蛋糕/, 'rating list must display recorded dripper label');
      assert.match(beansHtml, /絲滑柔順/, 'rating list must display first mouthfeel tag');
      assert.match(beansHtml, /尾韻回甘/, 'rating list must display second mouthfeel tag');

      vm.runInContext(`renderBeanDialInTimeline()`, ctx);
      const timelineHtml = document.getElementById('bean-timeline-list')?.innerHTML || '';
      assert.match(timelineHtml, /平底蛋糕/, 'timeline list must display recorded dripper');
      assert.match(timelineHtml, /絲滑柔順/, 'timeline list must display mouthfeel tags');

      // Verify optional blank dripper ('') + empty mouthfeelTags works cleanly
      vm.runInContext(`(() => {
        populateBeanDropdown();
        const dripSel = document.getElementById('rate-target-dripper-select');
        dripSel.value = '';
        setLogRating(4.2);
        submitMethodRating();
      })()`, ctx);
      const blankRating = vm.runInContext(`getSavedBeans()[0].methodRatings[0]`, ctx);
      assert.equal(blankRating.dripper, '');
      assert.deepEqual([...blankRating.mouthfeelTags], []);
      assert.equal(vm.runInContext(`getRatingDripperLabel(getSavedBeans()[0].methodRatings[0])`, ctx), '');

      // Verify search by mouthfeel tag works in vault
      vm.runInContext(`
        document.getElementById('vault-search-input').value = '尾韻回甘';
        renderBeansList();
      `, ctx);
      const searchHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.match(searchHtml, /耶加雪菲/, 'searching by mouthfeel tag should match the rated bean');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Post-brew feedback optional dripper & mouthfeel tags (zero param/suggestion impact)
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Post-brew feedback persists optional dripper & mouthfeel without affecting suggestion or params', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx } = app;

      vm.runInContext(`
        selectRoast('medium');
        selectMethod('three_stage');
        selectDripper('conical');
        onDoseCommit(15);
      `, ctx);

      const beforeParams = vm.runInContext(`JSON.stringify({
        dripper: state.dripper,
        water: document.getElementById('param-water')?.textContent,
        temp: document.getElementById('param-temp')?.textContent,
      })`, ctx);

      vm.runInContext(`(() => {
        renderDialInBeanSelector();
        syncPostBrewFeedbackDefaults();
        document.getElementById('fb-record-dripper-select').value = 'trapezoid';
        const fbMf = document.querySelectorAll('#fb-mouthfeel-tag-picker button');
        togglePostBrewMouthfeelTag(fbMf[2], '清透茶感');
        togglePostBrewTaste('太酸');
        submitPostBrewFeedback();
      })()`, ctx);

      const afterParams = vm.runInContext(`JSON.stringify({
        dripper: state.dripper,
        water: document.getElementById('param-water')?.textContent,
        temp: document.getElementById('param-temp')?.textContent,
      })`, ctx);
      assert.equal(afterParams, beforeParams, 'post-brew dripper/mouthfeel must not alter active state.dripper or params');

      const latest = vm.runInContext(`getSavedBeans()[0].methodRatings[0]`, ctx);
      assert.equal(latest.dripper, 'trapezoid');
      assert.deepEqual([...latest.mouthfeelTags], ['清透茶感']);
      assert.equal(vm.runInContext(`pendingNextCupSuggestion?.action`, ctx), 'grind_finer');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Legacy data backward compatibility (missing dripper/mouthfeelTags/tags/params)
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Legacy methodRatings without dripper/mouthfeelTags/params load & render without errors', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      const legacyBeans = [
        {
          id: 'bean_legacy_1',
          name: '舊版測試豆 A',
          origin: '衣索比亞 · 水洗 · 淺焙',
          methodRatings: [
            {
              id: 'rate_old_with_params',
              methodKey: 'four_six',
              methodName: '四六法 (粕谷哲)',
              rating: 4.5,
              date: '2025/08/01 09:00',
              params: { dripper: 'conical', dose: 15, temp: '92°C', ratio: '1:15', water: '225g', grind: '粗研磨' },
              tags: ['明亮果酸'],
              comment: '舊版資料沒有 rate.dripper 與 mouthfeelTags',
            },
            {
              id: 'rate_old_minimal',
              methodKey: 'single_pour',
              methodName: '一刀流',
              rating: 4,
              date: '2025/07/15',
              // Intentionally missing: dripper, mouthfeelTags, tags, params, comment
            },
          ],
        },
      ];

      vm.runInContext(`
        localStorage.setItem(STORAGE_KEY_BEANS, ${JSON.stringify(JSON.stringify(legacyBeans))});
        expandedBeanIds.add('bean_legacy_1');
        state.selectedBeanId = 'bean_legacy_1';
        renderBeansList();
        renderBeanDialInTimeline();
      `, ctx);

      const beans = vm.runInContext(`getSavedBeans()`, ctx);
      assert.equal(beans.length, 1);
      assert.equal(beans[0].methodRatings.length, 2);

      // Legacy fallback: params.dripper -> 錐形 V60; missing params -> ''
      const label1 = vm.runInContext(`getRatingDripperLabel(getSavedBeans()[0].methodRatings[0])`, ctx);
      const label2 = vm.runInContext(`getRatingDripperLabel(getSavedBeans()[0].methodRatings[1])`, ctx);
      assert.equal(label1, '錐形 V60');
      assert.equal(label2, '');

      const mf1 = vm.runInContext(`getRatingMouthfeelTags(getSavedBeans()[0].methodRatings[0])`, ctx);
      const mf2 = vm.runInContext(`getRatingMouthfeelTags(getSavedBeans()[0].methodRatings[1])`, ctx);
      assert.deepEqual([...mf1], []);
      assert.deepEqual([...mf2], []);

      const listHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.match(listHtml, /舊版測試豆 A/);
      assert.match(listHtml, /濾杯：錐形 V60/);
      assert.match(listHtml, /一刀流/);

      // Applying a legacy record without params must not throw
      vm.runInContext(`applyMethodRatingParams('bean_legacy_1', 'rate_old_minimal')`, ctx);
      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Version 2.14.0 full synchronization check
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Version 2.14.0 synchronized across index.html, package.json, sw.js & README.md', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const sw = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

    assert.equal(pkg.version, '2.14.0', 'package.json version must be 2.14.0');
    assert.match(sw, /const APP_VERSION = '2\.14\.0';/, 'sw.js APP_VERSION must be 2.14.0');
    assert.match(readme, /^# BrewCraft · 手沖調配器 \(v2\.14\.0\)/m, 'README.md title must be v2.14.0');

    const v214Badges = html.match(/>v2\.14\.0</g) || [];
    assert.equal(v214Badges.length, 3, `index.html must have 3 active v2.14.0 badges, found ${v214Badges.length}`);

    const stale2134Badges = html.match(/>v2\.13\.4</g) || [];
    assert.equal(stale2134Badges.length, 0, 'index.html must have zero active v2.13.4 badges');
    assert.match(html, /const APP_VERSION = '2\.14\.0';/, 'index.html APP_VERSION must be 2.14.0');

    const app = loadBrewCraftApp();
    try {
      assert.equal(app.getAppVersion(), '2.14.0');
      assert.equal(app.document.getElementById('settings-app-version')?.textContent, 'v2.14.0');
      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 6. Brew mode target grams > time font-size CSS, 360px fit & 4-digit class handling
// ---------------------------------------------------------------------------
results.push(
  runSuite('6. Brew mode target grams CSS rules larger than timer digits, 360px-safe & 4-digit toggle works', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const ringWidths = [...html.matchAll(/#zen-ring-wrap\s*\{\s*width:\s*(\d+)px;/g)].map((m) => Number(m[1]));
    const targetSizes = [...html.matchAll(/#zen-target-water\s*\{\s*font-size:\s*(\d+)px;/g)].map((m) => Number(m[1]));
    const timerSizes = [...html.matchAll(/#zen-timer-digits\s*\{\s*font-size:\s*(\d+)px;/g)].map((m) => Number(m[1]));

    assert.ok(targetSizes.length >= 5, `expected 5 responsive #zen-target-water font-size rules, got ${targetSizes.length}`);
    assert.equal(targetSizes.length, timerSizes.length, 'each breakpoint must pair target & timer sizes');
    assert.equal(ringWidths.length, targetSizes.length, 'each breakpoint must pair ring width & target size');

    for (let i = 0; i < targetSizes.length; i++) {
      assert.ok(
        targetSizes[i] >= timerSizes[i] * 2.5,
        `breakpoint[${i}]: target water (${targetSizes[i]}px) must be >= 2.5x timer digits (${timerSizes[i]}px)`
      );
      // Ring must fit inside 360px viewport (360 - 32px px-4 padding = 328px) on all breakpoints
      assert.ok(
        ringWidths[i] <= 328,
        `breakpoint[${i}]: ring width (${ringWidths[i]}px) must not overflow 360px viewport`
      );
    }

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      vm.runInContext(`(() => {
        selectMethod('four_six');
        onDoseCommit(20);
        isZenModeOpen = true;
        renderZenLiveFrameUI({
          hasSteps: true, totalWater: 300, elapsedSec: 20, wholeSec: 20, activeIndex: 0, remainingSec: 25,
          stepProgress: 0.44, isCompleted: false, overtimeSec: 0, isRunning: true, isIdle: false,
          profile: { currentWater: 60, statusPhase: 'pouring', flowRate: 3, flowType: 'spiral', writtenFlowRate: 3, stepTarget: 60, isPouring: true }
        }, { forceChrome: true });
      })()`, ctx);
      const targetEl = document.getElementById('zen-target-water');
      assert.equal(targetEl.textContent, '60');
      assert.equal(targetEl.classList.contains('is-4digit'), false);

      vm.runInContext(`(() => {
        renderZenLiveFrameUI({
          hasSteps: true, totalWater: 1000, elapsedSec: 120, wholeSec: 120, activeIndex: 0, remainingSec: 0,
          stepProgress: 1, isCompleted: false, overtimeSec: 0, isRunning: true, isIdle: false,
          profile: { currentWater: 1000, statusPhase: 'pouring', flowRate: 5, flowType: 'spiral', writtenFlowRate: 5, stepTarget: 1000, isPouring: true }
        }, { forceChrome: true });
      })()`, ctx);
      assert.equal(targetEl.textContent, '1000');
      assert.equal(targetEl.classList.contains('is-4digit'), true, '4-digit water should toggle is-4digit');
      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

const failed = results.filter((ok) => !ok).length;
console.log('');
if (failed > 0) {
  console.error(`FAIL: ${failed}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`PASS: All ${results.length} v2.14.0 feature & compatibility suites passed (0 app errors)`);
