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

      // Verify unified dripper select options: conical / flat_wave / trapezoid / switch + optional blank; NO AeroPress or Espresso
      const htmlRaw = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      const selectMatch = htmlRaw.match(/<select id="record-dripper-select"[\s\S]*?<\/select>/);
      assert.ok(selectMatch, '#record-dripper-select must exist in index.html');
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

      // Open unified record form (manual posture), pick a DIFFERENT dripper ('flat_wave') and 2 mouthfeel tags, and submit
      vm.runInContext(`(() => {
        openRatingModalForCurrentBrew();
        const dripSel = document.getElementById('record-dripper-select');
        dripSel.value = 'flat_wave';
        const mfBtns = document.querySelectorAll('#record-mouthfeel-picker button');
        toggleRecordMouthfeelTag(mfBtns[0], '絲滑柔順');
        toggleRecordMouthfeelTag(mfBtns[5], '尾韻回甘');
        setRecordRating(4.7);
        const commentEl = document.getElementById('record-comment-input');
        commentEl.value = '平底濾杯測試心得';
        submitUnifiedBrewRecord();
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

      // Verify displayed in Bean Detail unified timeline (collapsed & expanded)
      vm.runInContext(`toggleTimelineRoundExpand(getSavedBeans()[0].methodRatings[0].id)`, ctx);
      const detailHtml = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(detailHtml, /濾杯：平底蛋糕/, 'detail timeline must display recorded dripper label');
      assert.match(detailHtml, /絲滑柔順/, 'detail timeline must display first mouthfeel tag');
      assert.match(detailHtml, /尾韻回甘/, 'detail timeline must display second mouthfeel tag');

      // Verify optional blank dripper ('') + empty mouthfeelTags works cleanly
      vm.runInContext(`(() => {
        openRecordViewForCurrentBean();
        const dripSel = document.getElementById('record-dripper-select');
        dripSel.value = '';
        setRecordRating(4.2);
        submitUnifiedBrewRecord();
      })()`, ctx);
      const blankRating = vm.runInContext(`getSavedBeans()[0].methodRatings[0]`, ctx);
      assert.equal(blankRating.dripper, '');
      assert.deepEqual([...blankRating.mouthfeelTags], []);
      assert.equal(vm.runInContext(`getRatingDripperLabel(getSavedBeans()[0].methodRatings[0])`, ctx), '');

      // Verify search by mouthfeel tag works in Bean Shelf list
      vm.runInContext(`
        openRecipeVaultModal();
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
      const { ctx, document } = app;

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
        openPostBrewRecordSheet();
        document.getElementById('record-dripper-select').value = 'trapezoid';
        const fbMf = document.querySelectorAll('#record-mouthfeel-picker button');
        toggleRecordMouthfeelTag(fbMf[2], '清透茶感');
        toggleRecordTaste('太酸');
        submitUnifiedBrewRecord();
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
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans()[0])?.action`, ctx), 'grind_finer');
      assert.match(document.getElementById('bean-detail-content')?.innerHTML || '', /研磨細一格/);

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
        state.selectedBeanId = 'bean_legacy_1';
        renderBeansList();
        openBeanDetail('bean_legacy_1');
        toggleTimelineRoundExpand('rate_old_with_params');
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
      const detailHtml = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(detailHtml, /濾杯：錐形 V60/);
      assert.match(detailHtml, /一刀流/);

      // Applying a legacy record without params must not throw
      vm.runInContext(`applyMethodRatingParams('bean_legacy_1', 'rate_old_minimal')`, ctx);
      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Version 2.19.4 full synchronization check
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Version 2.19.4 synchronized across index.html, package.json, sw.js & README.md', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const sw = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

    assert.equal(pkg.version, '2.23.4', 'package.json version must be 2.21.0');
    assert.match(sw, /const APP_VERSION = '2.23.4';/, 'sw.js APP_VERSION must be 2.20.0');
    assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m, 'README.md title must be v2.20.0');

    const v2181Badges = html.match(/>v2.23.4</g) || [];
    assert.equal(v2181Badges.length, 3, `index.html must have 3 active v2.20.0 badges, found ${v2181Badges.length}`);

    const stale2180Badges = html.match(/>v2\.18\.0</g) || [];
    assert.equal(stale2180Badges.length, 0, 'index.html must have zero active v2.18.0 badges');
    assert.match(html, /const APP_VERSION = '2.23.4';/, 'index.html APP_VERSION must be 2.20.0');

    const app = loadBrewCraftApp();
    try {
      assert.equal(app.getAppVersion(), '2.23.4');
      assert.equal(app.document.getElementById('settings-app-version')?.textContent, 'v2.23.4');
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

// ---------------------------------------------------------------------------
// 7. Inspire flip card back face keeps rotateY(180deg) & auto-height equal faces
// ---------------------------------------------------------------------------
results.push(
  runSuite('7. Inspire flip card pop runs on inner wrapper (back face keeps rotateY(180deg) & equal height)', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    assert.match(
      html,
      /\.inspire-face-back\s*\{[^}]*transform:\s*rotateY\(180deg\)/,
      '.inspire-face-back must keep transform: rotateY(180deg)'
    );
    assert.match(
      html,
      /\.inspire-flip-card\s*\{[^}]*display:\s*grid;/,
      '.inspire-flip-card must use CSS grid so both faces share equal auto-expanding height'
    );
    assert.match(
      html,
      /\.inspire-face\s*\{[^}]*grid-area:\s*1\s*\/\s*1;/,
      '.inspire-face must use grid-area: 1 / 1 instead of position: absolute clipping'
    );
    assert.match(
      html,
      /\.mood-result-inner\s*\{[^}]*display:\s*flex;/,
      '.mood-result-inner must exist as flex wrapper for anim-mood-pop'
    );

    const clock = createVirtualClock(1000);
    const app = loadBrewCraftApp({ clock, reducedMotion: false });
    try {
      const { ctx, document } = app;
      const flipEl = document.getElementById('inspire-flip-card');
      const backEl = document.getElementById('mood-result-card');
      assert.ok(flipEl && backEl, 'flip card & back face must exist');

      const applyBtn = document.getElementById('mood-apply-btn');

      // 1) Open modal: front face visible, nothing pre-drawn, apply button disabled
      vm.runInContext('openMoodMatcherModal()', ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), false, 'open shows front face');
      assert.equal(vm.runInContext('currentMoodMatch', ctx), null, 'open must not pre-draw');
      assert.equal(applyBtn.disabled, true, 'apply button disabled before any draw');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false, '#mood-result-card must never carry anim-mood-pop');

      // 2) First draw (click card / draw button)
      vm.runInContext('rollMoodMatch()', ctx);
      assert.equal(applyBtn.disabled, false, 'apply button enabled after draw');
      assert.equal(flipEl.classList.contains('is-flipped'), true, 'first draw must flip to back face');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false, 'back face must not have anim-mood-pop after first draw');
      assert.match(backEl.innerHTML, /id="mood-result-note"/);

      // 3) Re-draw (wasFlipped path)
      vm.runInContext('rollMoodMatch()', ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), false, 're-draw starts by flipping back to front');
      clock.advance(320);
      assert.equal(flipEl.classList.contains('is-flipped'), true, 're-draw flips back to reveal new card');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false, 'back face must not have anim-mood-pop after re-draw');
      assert.match(backEl.innerHTML, /class="mood-result-inner anim-mood-pop"/);

      // 4) Select mood preset: back to front face, no auto draw, no flip
      vm.runInContext("selectMoodPreset('afternoon_iced')", ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), false, 'selecting mood returns to front face');
      clock.advance(600);
      assert.equal(flipEl.classList.contains('is-flipped'), false, 'selecting mood must not auto flip');
      assert.equal(vm.runInContext('currentMoodMatch', ctx), null, 'selecting mood must not auto draw');
      assert.equal(applyBtn.disabled, true, 'apply button disabled after mood switch');
      vm.runInContext('rollMoodMatch()', ctx);
      clock.advance(320);
      assert.equal(flipEl.classList.contains('is-flipped'), true, 'drawing after mood switch flips card');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false);
      assert.match(backEl.innerHTML, /class="mood-result-inner anim-mood-pop"/, 'pop animation must be on inner wrapper');
      assert.match(backEl.innerHTML, /冰手沖/);
      assert.equal(applyBtn.disabled, false);

      // 5) Reduced-motion path
      app.setReducedMotion(true);
      vm.runInContext('rollMoodMatch()', ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), true, 'reduced-motion draw must reveal immediately');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false);
      app.setReducedMotion(false);

      // 6) Close & reopen modal then draw
      vm.runInContext('closeMoodMatcherModal(); openMoodMatcherModal();', ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), false, 'reopen resets to front face');
      vm.runInContext('rollMoodMatch()', ctx);
      assert.equal(flipEl.classList.contains('is-flipped'), true, 'draw after reopen flips cleanly');
      assert.equal(backEl.classList.contains('anim-mood-pop'), false);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 8. Honest range bars fixed header columns, stable +/- buttons & 360px fit
// ---------------------------------------------------------------------------
results.push(
  runSuite('8. Honest range bars use fixed value column, keep custom tag intact & preserve grind um band', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    assert.match(
      html,
      /\.honest-range-header\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto;/,
      '.honest-range-header must use fixed 2-column grid'
    );
    const ctrlMatch = html.match(/\.honest-range-controls\s*\{[^}]*grid-template-columns:\s*(\d+)px\s+(\d+)px\s+(\d+)px;/);
    assert.ok(ctrlMatch, '.honest-range-controls must define explicit fixed 3-track grid (btn, value, btn)');
    const [, leftBtnW, valW, rightBtnW] = ctrlMatch.map(Number);
    assert.equal(leftBtnW, 28, 'minus button track must be fixed 28px');
    assert.equal(rightBtnW, 28, 'plus button track must be fixed 28px');
    assert.ok(valW >= 68 && valW <= 84, `fixed value width (${valW}px) must fit 4 CJK chars & 360px budget`);

    // 360px viewport budget: 266px inner host - controls (leftBtnW + valW + rightBtnW + 12px gaps) - 8px header gap >= 90px for label + 自訂
    const controlsTotalW = leftBtnW + valW + rightBtnW + 12;
    const labelAvailableAt360 = 266 - controlsTotalW - 8;
    assert.ok(
      labelAvailableAt360 >= 90,
      `360px label budget (${labelAvailableAt360}px) must comfortably fit name + 自訂 tag without squeeze`
    );
    assert.match(
      html,
      /\.honest-range-value\s*\{[^}]*width:\s*76px;[^}]*white-space:\s*nowrap;/,
      '.honest-range-value must have fixed width & nowrap'
    );
    assert.match(
      html,
      /\.honest-custom-tag\s*\{[^}]*flex-shrink:\s*0;[^}]*white-space:\s*nowrap;/,
      '.honest-custom-tag must not shrink or wrap'
    );

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const host = document.getElementById('honest-range-bars-host');
      assert.ok(host, '#honest-range-bars-host must exist');

      // Exercise extreme values across all 4 rows with custom tags active
      vm.runInContext(`(() => {
        selectMethod('four_six');
        state.tempAdjust = 10;       // drives temp to upper bound (100°C)
        state.ratioAdjust = 0.5;     // 1:15.5
        state.customGrind = '中粗研磨';
        state.customTotalTimeSec = 245;
        calculateAndRender();
      })()`, ctx);

      const rendered = host.innerHTML;
      assert.equal(rendered.includes('min-w-[44px]'), false, 'must not use variable-width min-w-[44px] on range values');

      const headerMatches = rendered.match(/class="honest-range-header"/g) || [];
      const controlMatches = rendered.match(/class="honest-range-controls"/g) || [];
      const customTags = rendered.match(/class="honest-custom-tag">自訂<\/span>/g) || [];
      assert.equal(headerMatches.length, 4, 'all 4 rows must use .honest-range-header');
      assert.equal(controlMatches.length, 4, 'all 4 rows must use .honest-range-controls');
      assert.equal(customTags.length, 4, 'all 4 customized rows must render intact 自訂 tag');

      // Extract all 4 header values
      const values = [...rendered.matchAll(/class="honest-range-value[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
      assert.equal(values.length, 4, 'must render 4 fixed-width .honest-range-value slots');
      for (const v of values) {
        assert.equal(v.includes('µm'), false, `header value "${v}" must not contain long µm band`);
      }
      assert.equal(values[2], '中粗研磨', 'grind header value should show concise grind name only');
      assert.equal(rendered.includes('µm'), false, 'grind µm must not appear on main range bar');
      assert.match(document.getElementById('finetune-basis-list')?.textContent || '', /約 750–1000µm/, 'grind µm reference band must still be preserved in 為什麼 details');

      // Sweep every GRIND_LADDER level and verify concise header value + µm band preserved in 為什麼 details
      const ladder = vm.runInContext('GRIND_LADDER', ctx);
      const bands = vm.runInContext('GRIND_REFERENCE_BANDS', ctx);
      for (const g of ladder) {
        vm.runInContext(`state.customGrind = ${JSON.stringify(g)}; calculateAndRender();`, ctx);
        const curHtml = host.innerHTML;
        const curVals = [...curHtml.matchAll(/class="honest-range-value[^"]*">([^<]+)<\/span>/g)].map((m) => m[1]);
        assert.equal(curVals[2], g, `grind header value should equal "${g}"`);
        const basisText = document.getElementById('finetune-basis-list')?.textContent || '';
        assert.ok(basisText.includes(bands[g]), `為什麼 details must preserve band "${bands[g]}" for "${g}"`);
      }

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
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
