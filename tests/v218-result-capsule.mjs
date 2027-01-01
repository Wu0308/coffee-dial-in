#!/usr/bin/env node
/**
 * Bloom v2.18.0 Result Capsule (Plan 3) Verification Suite
 *
 * Verifies:
 *   1. 70/30 same-row bottom bar structure, frosted glass pointer-events:none panel, reduced-motion & active-session hiding
 *   2. Real-time sync of 3 capsule items (water/temp/time) & 6 panel items + currentStepsCache summary
 *   3. Expand/collapse toggle, aria-expanded/aria-hidden sync, Enter/Space keyboard toggle & no localStorage pollution
 *   4. Out-of-range detection: capsule temp turns orange (.is-out) & panel shows "超出建議"
 *   5. Version 2.18.0 sync across all files, zero "帶外" forbidden wording & zero raw hex in v2.18 CSS
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');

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

console.log('Running Bloom v2.18.0 Result Capsule test suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. 70/30 same-row structure, panel CSS, reduced-motion & active-session layout
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. 70/30 same-row layout, frosted glass panel, reduced-motion & pause/reset safety', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    // 70/30 flex CSS & equal 64px height
    assert.match(html, /\.bottom-action-row:not\(\.is-session-active\)\s*#bottom-start-brew-btn\s*\{[^}]*flex:\s*7\s+1\s+0%;/,
      'Start button must use flex: 7 1 0% in idle row');
    assert.match(html, /\.result-capsule-btn\s*\{[^}]*flex:\s*3\s+1\s+0%;[^}]*min-height:\s*64px;/,
      'Result capsule must use flex: 3 1 0% and min-height: 64px');
    assert.match(html, /\.bottom-action-row\.is-session-active\s*#bottom-start-brew-btn\s*\{[^}]*flex:\s*1\s+1\s+0%;/,
      'Start button must reclaim full flex when pause/reset appear');

    // Frosted glass panel: rgba deep brown .72 + backdrop blur + pointer-events: none + above bar
    assert.match(html, /\.result-capsule-panel\s*\{[^}]*bottom:\s*calc\(100%\s*\+\s*18px\);[^}]*background:\s*rgba\(43,\s*29,\s*20,\s*0\.72\);[^}]*backdrop-filter:\s*blur\(/,
      'Panel must sit above bottom bar with rgba(43, 29, 20, 0.72) and backdrop-filter blur');
    assert.match(html, /\.result-capsule-panel\s*\{[^}]*pointer-events:\s*none;/,
      'Panel must allow click-through via pointer-events: none');
    assert.match(html, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*\.result-capsule-panel\.is-open[^}]*animation:\s*none\s*!important;/,
      'prefers-reduced-motion must disable capsule/panel animations');

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const row = document.getElementById('bottom-action-row');
      const startBtn = document.getElementById('bottom-start-brew-btn');
      const capsuleBtn = document.getElementById('result-capsule-btn');
      const pauseBtn = document.getElementById('bottom-pause-btn');
      const resetBtn = document.getElementById('bottom-reset-btn');
      const panel = document.getElementById('result-capsule-panel');

      assert.ok(row && startBtn && capsuleBtn && pauseBtn && resetBtn && panel,
        'All bottom action row and result capsule elements must exist');
      assert.equal(row.classList.contains('is-session-active'), false, 'idle row should not be session-active');
      assert.equal(capsuleBtn.classList.contains('hidden'), false, 'capsule visible in idle state');
      assert.equal(pauseBtn.classList.contains('hidden'), true, 'pause hidden in idle state');
      assert.equal(resetBtn.classList.contains('hidden'), true, 'reset hidden in idle state');

      // Open panel, then enter active brewing session -> capsule hides & panel closes so pause/reset never break layout
      vm.runInContext(`toggleResultCapsule();`, ctx);
      assert.equal(panel.classList.contains('is-open'), true);

      vm.runInContext(`
        timerRunning = true;
        timerSeconds = 15;
        timerElapsedSec = 15;
        syncBottomActionBar();
      `, ctx);
      assert.equal(row.classList.contains('is-session-active'), true, 'row must enter session-active when brewing');
      assert.equal(capsuleBtn.classList.contains('hidden'), true, 'capsule hides while pause/reset buttons are active');
      assert.equal(panel.classList.contains('is-open'), false, 'open panel auto-closes when brewing starts');
      assert.equal(pauseBtn.classList.contains('hidden'), false, 'pause button visible during brewing');
      assert.equal(resetBtn.classList.contains('hidden'), false, 'reset button visible during brewing');

      // Paused state: reset button still visible -> capsule stays hidden
      vm.runInContext(`
        timerRunning = false;
        syncBottomActionBar();
      `, ctx);
      assert.equal(row.classList.contains('is-session-active'), true, 'row stays session-active while paused');
      assert.equal(capsuleBtn.classList.contains('hidden'), true, 'capsule stays hidden while paused');
      assert.equal(resetBtn.classList.contains('hidden'), false, 'reset stays visible while paused');

      // Reset back to idle -> capsule reappears
      vm.runInContext(`
        timerRunning = false;
        timerSeconds = 0;
        timerElapsedSec = 0;
        brewCountdownActive = false;
        syncBottomActionBar();
      `, ctx);
      assert.equal(row.classList.contains('is-session-active'), false, 'idle state clears session-active');
      assert.equal(capsuleBtn.classList.contains('hidden'), false, 'capsule reappears after reset');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Real-time sync of capsule (3 items) & panel (6 items + steps summary)
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Real-time sync on dose/temp/method changes (single sync path via syncL1HeroView)', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // Default: 15g, medium, four_six -> 225g, 88°C, 3:30
      assert.equal(document.getElementById('result-capsule-water')?.textContent.trim(), '225g');
      assert.equal(document.getElementById('result-capsule-temp')?.textContent.trim(), '88°C');
      assert.equal(document.getElementById('result-capsule-time')?.textContent.trim(), '3:30');

      assert.equal(document.getElementById('result-capsule-p-water')?.textContent.trim(), '225g');
      assert.equal(document.getElementById('result-capsule-p-dose')?.textContent.trim(), '15g');
      assert.equal(document.getElementById('result-capsule-p-ratio')?.textContent.trim(), '1:15');
      assert.equal(document.getElementById('result-capsule-p-temp')?.textContent.trim(), '88°C');
      assert.ok((document.getElementById('result-capsule-p-grind')?.textContent.trim() || '').length > 0);
      assert.equal(document.getElementById('result-capsule-p-time')?.textContent.trim(), '3:30');
      assert.match(document.getElementById('result-capsule-p-steps')?.textContent || '', /四六法.*225g/);

      // Change dose to 20g -> capsule & panel update immediately
      vm.runInContext(`onDoseCommit(20);`, ctx);
      assert.equal(document.getElementById('result-capsule-water')?.textContent.trim(), '300g');
      assert.equal(document.getElementById('result-capsule-p-water')?.textContent.trim(), '300g');
      assert.equal(document.getElementById('result-capsule-p-dose')?.textContent.trim(), '20g');
      assert.match(document.getElementById('result-capsule-p-steps')?.textContent || '', /300g/);

      // Change temp +2°C -> 90°C
      vm.runInContext(`stepCustomTemp(2);`, ctx);
      assert.equal(document.getElementById('result-capsule-temp')?.textContent.trim(), '90°C');
      assert.equal(document.getElementById('result-capsule-p-temp')?.textContent.trim(), '90°C');

      // Switch method to three_stage -> steps summary reflects currentStepsCache
      vm.runInContext(`selectMethod('three_stage');`, ctx);
      const stepCount = vm.runInContext(`currentStepsCache.length`, ctx);
      const stepsText = document.getElementById('result-capsule-p-steps')?.textContent || '';
      assert.match(stepsText, new RegExp(`三段式（${stepCount} 段）`), `steps summary mismatch: ${stepsText}`);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Expand/collapse, aria-expanded, Enter/Space keyboard & no localStorage write
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Expand/collapse, aria-expanded sync, Enter/Space keyboard & zero extra localStorage keys', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const btn = document.getElementById('result-capsule-btn');
      const panel = document.getElementById('result-capsule-panel');

      const keysBefore = vm.runInContext(`Object.keys(localStorage)`, ctx);

      assert.equal(btn.getAttribute('aria-expanded'), 'false');
      assert.equal(panel.getAttribute('aria-hidden'), 'true');
      assert.equal(panel.classList.contains('is-open'), false);

      // Click opens
      vm.runInContext(`toggleResultCapsule();`, ctx);
      assert.equal(btn.getAttribute('aria-expanded'), 'true');
      assert.equal(panel.getAttribute('aria-hidden'), 'false');
      assert.equal(btn.classList.contains('is-open'), true);
      assert.equal(panel.classList.contains('is-open'), true);

      // Click again collapses
      vm.runInContext(`toggleResultCapsule();`, ctx);
      assert.equal(btn.getAttribute('aria-expanded'), 'false');
      assert.equal(panel.getAttribute('aria-hidden'), 'true');
      assert.equal(panel.classList.contains('is-open'), false);

      // Keyboard Enter opens
      btn.dispatchEvent({ type: 'keydown', key: 'Enter', preventDefault() {} });
      assert.equal(btn.getAttribute('aria-expanded'), 'true');
      assert.equal(panel.classList.contains('is-open'), true);

      // Keyboard Space collapses
      btn.dispatchEvent({ type: 'keydown', key: ' ', preventDefault() {} });
      assert.equal(btn.getAttribute('aria-expanded'), 'false');
      assert.equal(panel.classList.contains('is-open'), false);

      // No new localStorage keys written for capsule open state
      const keysAfter = vm.runInContext(`Object.keys(localStorage)`, ctx);
      assert.deepEqual(keysAfter, keysBefore, 'capsule open state must not add localStorage keys');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Out-of-range detection: orange temp in capsule & "超出建議" in panel
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Out-of-range warning: capsule temp turns orange (.is-out) & panel shows 超出建議', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const capTemp = document.getElementById('result-capsule-temp');
      const pTempWarn = document.getElementById('result-capsule-p-temp-warn');
      const pOutBadge = document.getElementById('result-capsule-panel-out-badge');

      assert.equal(capTemp.classList.contains('is-out'), false, 'default temp is in range');
      assert.equal(pTempWarn.classList.contains('hidden'), true, 'default temp warning hidden');
      assert.equal(pOutBadge.classList.contains('hidden'), true, 'default panel out badge hidden');

      // Custom temp 90°C, then switch to dark roast (recommended 82-86°C) -> out of range
      vm.runInContext(`stepCustomTemp(2);`, ctx);
      vm.runInContext(`selectRoast('dark');`, ctx);
      assert.equal(capTemp.classList.contains('is-out'), true, 'out-of-range temp must get .is-out class');
      assert.equal(pTempWarn.classList.contains('hidden'), false, 'panel temp warning must appear');
      assert.equal(pTempWarn.textContent.trim(), '超出建議');
      assert.equal(pOutBadge.classList.contains('hidden'), false, 'panel header 超出建議 badge must appear');
      assert.equal(pOutBadge.textContent.trim(), '超出建議');

      // Reset custom temp -> back in range
      vm.runInContext(`resetCustomTemp();`, ctx);
      assert.equal(capTemp.classList.contains('is-out'), false, 'reset temp clears .is-out');
      assert.equal(pTempWarn.classList.contains('hidden'), true, 'reset temp hides warning');
      assert.equal(pOutBadge.classList.contains('hidden'), true, 'reset temp hides panel badge');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Version 2.19.4 sync, zero "帶外" wording, zero raw hex in v2.18 CSS & Hero intact
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Version 2.19.4 sync, zero 帶外 wording, zero raw hex in v2.18 CSS & Hero intact', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
    const sw = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

    assert.equal(pkg.version, '2.23.4');
    assert.match(sw, /const APP_VERSION = '2.23.4';/);
    assert.match(html, /const APP_VERSION = '2.23.4';/);
    assert.equal((html.match(/>v2.23.4</g) || []).length, 3, 'index.html must have 3 v2.20.0 badges');
    assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
    assert.match(readme, /\*\*v2\.20\.0\*\*/);

    // Zero forbidden "帶外" wording anywhere in index.html
    assert.equal(html.includes('帶外'), false, 'index.html must NOT contain forbidden word 帶外');

    // Hero still intact
    assert.ok(html.includes('id="l1-hero-card"'), 'Hero card must remain intact');

    // Zero raw hex in v2.18 CSS block
    const v218Start = html.indexOf('/* v2.18 結果膠囊');
    const v218End = html.indexOf('/* 統一自設計通知層', v218Start);
    assert.ok(v218Start > 0 && v218End > v218Start, 'v2.18 CSS block must exist');
    const v218Css = html.slice(v218Start, v218End);
    assert.deepEqual(v218Css.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], 'v2.18 CSS must use CSS variables/rgba only (zero raw hex)');
  })
);

const failed = results.filter(r => !r).length;
console.log('');
if (failed > 0) {
  console.error(`FAIL: ${failed}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`PASS: All ${results.length} Bloom v2.18.0 Result Capsule suites passed (0 app errors)`);
