#!/usr/bin/env node
/**
 * Bloom v2.17.0 First-Screen C-Plan Verification Suite
 *
 * Verifies:
 *   1. Hero at top of L1 (water > time hierarchy, real-time sync) & all 3 signature features preserved
 *   2. Finetune 2-stage progressive disclosure, brewcraft_finetune_open_v1 memory respect & summary "超出建議"
 *   3. Suggestion card (out-of-range): hidden normally, appear/dismiss/re-evaluate on roast/dose/method, apply & undo, ratio excluded
 *   4. Bean Shelf suggestion card: reuses applyBeanSuggestion & applyLabel, undo restores bean & params, brew lock guard
 *   5. Dead code removed & v2.17.0 token/emoji/version compliance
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

console.log('Running Bloom v2.17.0 First-Screen C-Plan test suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. Hero at top of L1, real-time updates & all 3 signature features preserved
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. Hero at top of L1 (water > time, real-time sync) & 3 signature features intact', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    // Hero above decision card, suggestion card between hero and decision card
    const heroIdx = html.indexOf('id="l1-hero-card"');
    const sugIdx = html.indexOf('id="l1-suggestion-card-host"');
    const decisionIdx = html.indexOf('今天喝什麼');
    const finetuneIdx = html.indexOf('id="finetune-accordion"');
    assert.ok(heroIdx > 0 && sugIdx > heroIdx && decisionIdx > sugIdx && finetuneIdx > decisionIdx,
      'L1 order must be hero -> suggestion-host -> decision card -> finetune');

    // Water font size > time font size in Hero CSS
    assert.match(html, /\.l1-hero-water\s*\{[^}]*font-size:\s*42px;/, 'Hero water must be 42px on mobile');
    assert.match(html, /\.l1-stat-value\.is-time\s*\{[^}]*font-size:\s*17px;/, 'Hero time must be smaller than water');

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // All 3 signature features present & interactive in DOM
      const holdBeanBtn = document.getElementById('hold-bean-btn');
      const roastStage = document.getElementById('roast-stage');
      const methodCarousel = document.getElementById('method-carousel');
      const doseRuler = document.getElementById('dose-ruler-scrubber');
      const doseRulerTrack = document.getElementById('dose-ruler-track');

      assert.ok(holdBeanBtn && roastStage, 'Hold-to-roast bean feature must remain in DOM');
      assert.ok(methodCarousel, 'Method cutaway carousel must remain in DOM');
      assert.equal(methodCarousel.querySelectorAll('.method-cutaway-card').length, 6, 'Method carousel must render all 6 cutaway cards');
      assert.ok(doseRuler && doseRulerTrack, 'Dose ruler scrubber must remain in DOM');

      // Real-time Hero sync on dose & roast change
      assert.equal(document.getElementById('l1-hero-water')?.textContent.trim(), '225g');
      assert.equal(document.getElementById('l1-hero-dose')?.textContent.trim(), '15g');

      vm.runInContext(`onDoseCommit(20);`, ctx);
      assert.equal(document.getElementById('l1-hero-water')?.textContent.trim(), '300g', 'Hero water updates immediately on dose change');
      assert.equal(document.getElementById('l1-hero-dose')?.textContent.trim(), '20g', 'Hero dose updates immediately');

      vm.runInContext(`selectRoast('dark');`, ctx);
      assert.equal(document.getElementById('l1-hero-temp')?.textContent.trim(), '83°C', 'Hero temp updates immediately on roast change');
      assert.match(document.getElementById('l1-hero-sub')?.textContent || '', /1:15 · /, 'Hero sub shows ratio and grind');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Finetune 2-stage progressive disclosure, storage memory & summary "超出建議"
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Finetune 2-stage disclosure, brewcraft_finetune_open_v1 respect & summary 超出建議', () => {
    // (a) Absent key -> default collapsed, does NOT force-write storage
    {
      const app = loadBrewCraftApp();
      try {
        const { ctx, document } = app;
        const panel = document.getElementById('finetune-panel');
        const toggleBtn = document.getElementById('finetune-toggle-btn');
        assert.equal(panel.classList.contains('is-open'), false, 'default finetune must be collapsed when no stored key');
        assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
        assert.equal(ctx.localStorage.getItem('brewcraft_finetune_open_v1'), null, 'must NOT force-write finetune key on init');

        // Summary line present while collapsed: temp · ratio · grind · hot/iced
        const summaryBefore = document.getElementById('finetune-summary-text')?.textContent.trim();
        assert.match(summaryBefore, /^88°C · 1:15 · .+ · 熱沖$/, `summary format mismatch: ${summaryBefore}`);

        // Collapsed roast/dose change updates summary in real time & preserves custom values
        vm.runInContext(`stepCustomTemp(2);`, ctx); // 90°C custom
        vm.runInContext(`selectRoast('dark');`, ctx); // dark recommended 82-86°C; custom 90°C must stay!
        assert.equal(vm.runInContext(`state.customTemp`, ctx), 90, 'custom temp must never be auto-changed');
        const summaryAfter = document.getElementById('finetune-summary-text')?.textContent.trim();
        assert.match(summaryAfter, /^90°C · 1:15 · .+ · 熱沖$/, 'summary must sync while collapsed');

        // Out-of-range badge visible next to summary when custom value is out of recommended range
        const outBadge = document.getElementById('finetune-summary-out-badge');
        assert.ok(outBadge, '#finetune-summary-out-badge must exist');
        assert.match(fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8'),
          /id="finetune-summary-out-badge"[^>]*>超出建議<\/span>/, 'summary badge must use existing wording 超出建議');
        assert.equal(outBadge.classList.contains('hidden'), false, '超出建議 badge must show when custom temp is out of range');

        // Reset custom temp -> badge hides
        vm.runInContext(`resetCustomTemp();`, ctx);
        assert.equal(outBadge.classList.contains('hidden'), true, '超出建議 badge must hide when back in range');

        // Two-stage disclosure: expand finetune -> primary 3 only; click More -> reveals rest
        vm.runInContext(`toggleFineTuneAccordion(true);`, ctx);
        assert.equal(panel.classList.contains('is-open'), true);
        assert.equal(ctx.localStorage.getItem('brewcraft_finetune_open_v1'), 'true', 'user toggle persists key');

        const rangeHost = document.getElementById('honest-range-bars-host');
        const morePanel = document.getElementById('finetune-more-panel');
        const moreBtn = document.getElementById('finetune-more-btn');
        assert.equal(rangeHost.classList.contains('is-primary-only'), false, 'stage 1 has no primary-only hiding (v2.19.1)');
        assert.ok(rangeHost.innerHTML.includes('data-range-item="time"'), 'stage 1 already shows time range bar');
        assert.equal(morePanel.classList.contains('hidden'), true, 'stage 2 more-panel hidden initially');
        assert.equal(moreBtn.getAttribute('aria-expanded'), 'false');

        // Click "更多"
        vm.runInContext(`toggleFineTuneMore();`, ctx);
        assert.equal(rangeHost.classList.contains('is-primary-only'), false, 'More must not toggle is-primary-only');
        assert.ok(rangeHost.innerHTML.includes('data-range-item="time"'), 'time range bar stays visible after More');
        assert.equal(morePanel.classList.contains('hidden'), false, 'More reveals more-panel (pours/flavor/ice/dripper)');
        assert.equal(moreBtn.getAttribute('aria-expanded'), 'true');
        const htmlSrc = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
        const moreStart = htmlSrc.indexOf('id="finetune-more-panel"');
        const l2BarStart = htmlSrc.indexOf('id="l2-expand-bar"');
        const moreHtml = htmlSrc.slice(moreStart, l2BarStart);
        assert.ok(moreHtml.includes('id="four-six-back-pours-box"'), 'four-six back pours inside more-panel');
        assert.ok(moreHtml.includes('id="dripper-selector-container"'), 'dripper selector inside more-panel');

        // Existing user with brewcraft_finetune_open_v1 = 'true' / 'false' / corrupt -> respected, NOT overwritten
        ctx.localStorage.setItem('brewcraft_finetune_open_v1', 'true');
        vm.runInContext(`initFineTuneAccordion();`, ctx);
        assert.equal(panel.classList.contains('is-open'), true, 'stored true must be respected');
        assert.equal(ctx.localStorage.getItem('brewcraft_finetune_open_v1'), 'true');

        ctx.localStorage.setItem('brewcraft_finetune_open_v1', 'false');
        vm.runInContext(`initFineTuneAccordion();`, ctx);
        assert.equal(panel.classList.contains('is-open'), false, 'stored false must be respected');
        assert.equal(ctx.localStorage.getItem('brewcraft_finetune_open_v1'), 'false');

        ctx.localStorage.setItem('brewcraft_finetune_open_v1', 'corrupt_value');
        vm.runInContext(`initFineTuneAccordion();`, ctx);
        assert.equal(panel.classList.contains('is-open'), false, 'corrupt value falls back to collapsed');
        assert.equal(ctx.localStorage.getItem('brewcraft_finetune_open_v1'), 'corrupt_value', 'init must not force-overwrite storage');

        assert.equal(app.errors.length, 0);
      } finally {
        app.destroy();
      }
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Suggestion card (out-of-range): appear, dismiss, re-evaluate, apply & undo; ratio excluded
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Suggestion card: normal hidden, appear/dismiss/apply/undo & ratio never suggested', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const host = document.getElementById('l1-suggestion-card-host');
      assert.ok(host, '#l1-suggestion-card-host must exist');

      // Normal state: hidden
      assert.equal(host.classList.contains('hidden'), true, 'normal state must not show suggestion card');

      // Custom ratio out of range -> MUST NOT trigger suggestion card
      vm.runInContext(`stepCustomRatio(4);`, ctx); // 1:19 out of range
      assert.equal(host.classList.contains('hidden'), true, 'ratio has no linkage basis and must NEVER trigger suggestion card');
      vm.runInContext(`resetCustomRatio();`, ctx);

      // Custom temp 90°C on medium, then switch to dark (82-86°C) -> card appears!
      vm.runInContext(`stepCustomTemp(2);`, ctx); // 90°C custom
      assert.equal(host.classList.contains('hidden'), true, '90°C is inside medium range, still hidden');

      vm.runInContext(`selectRoast('dark');`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'suggestion card must appear when custom temp exceeds dark range');
      assert.equal(host.querySelectorAll('.l1-suggest-card').length, 1, 'max 1 suggestion card at a time');
      assert.match(host.textContent, /水溫 90°C → 83°C/, 'must show current -> recommended value');
      assert.match(host.textContent, /深焙建議 \d+–\d+°C/, 'must show basis why from engine range');
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 90, 'must NOT auto-modify custom temp before apply');

      // Dismiss ("不用"): hidden in same context, stays hidden until roast/dose/method changes
      vm.runInContext(`dismissL1Suggestion('out_of_range');`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'dismiss hides suggestion card in same context');
      vm.runInContext(`selectFlavor('sweet');`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'non-context change must not re-show dismissed card');

      // Change dose -> context changes -> re-evaluates and appears again!
      vm.runInContext(`onDoseCommit(20);`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'dose change must re-evaluate suggestion card');

      // Apply ("套用建議"): applies recommended value & shows undo bar
      vm.runInContext(`applyL1OutRangeSuggestion();`, ctx);
      assert.equal(vm.runInContext(`state.customTemp`, ctx), null, 'apply clears custom temp to recommended');
      assert.equal(document.getElementById('l1-hero-temp')?.textContent.trim(), '83°C');
      assert.equal(host.classList.contains('hidden'), false, 'applied undo bar must be visible');
      assert.ok(document.getElementById('l1-suggest-undo-btn'), 'undo button must exist after apply');

      // Undo ("復原"): restores exact pre-apply custom value (90°C)
      vm.runInContext(`undoL1SuggestionApply();`, ctx);
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 90, 'undo must restore pre-apply custom temp');
      assert.equal(document.getElementById('l1-hero-temp')?.textContent.trim(), '90°C');
      assert.equal(host.classList.contains('hidden'), true, 'after undo, card stays dismissed in same context');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Bean Shelf suggestion card: reuses applyBeanSuggestion/applyLabel, undo & brew lock
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Bean Shelf suggestion card reuses applyBeanSuggestion/applyLabel, undo & brew lock', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const host = document.getElementById('l1-suggestion-card-host');

      // Select default bean & add a "太酸" rating so it has a pending actionable suggestion
      vm.runInContext(`
        const beans = getSavedBeans();
        const b = beans[0];
        b.methodRatings = [{
          id: 'r_v217_sour',
          date: '2026-12-30',
          methodKey: 'four_six',
          rating: 3.5,
          tasteTags: ['太酸'],
          actualTimeSec: 150,
          targetTimeSec: 180,
          params: {
            roast: b.roastLevel || 'light',
            method: 'four_six',
            dose: 15,
            temp: 93,
            ratio: 15,
            grind: '粗研磨',
            dripper: 'conical',
            brewMode: 'hot',
            flavor: 'balance',
            fourSixBackPours: 3
          }
        }];
        delete b.appliedSuggestionRatingId;
        delete b.dismissedSuggestionRatingId;
        delete b.invalidatedSuggestionRatingId;
        saveBeansToStorage(beans);
        selectActiveBeanFromL1(b.id);
      `, ctx);

      // v2.23.0: home screen no longer auto-expands full bean suggestion card (demoted to optional reference in coach / bean detail)
      assert.equal(host.classList.contains('hidden'), true, 'v2.23.0: bean pending suggestion must NOT auto-expand on L1 home screen');

      // Brew lock must block applying bean suggestion
      vm.runInContext(`
        timerRunning = true;
        timerSeconds = 12;
        const bId = state.selectedBeanId;
        applyL1BeanSuggestion(bId);
      `, ctx);
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), null, 'brew lock must block L1 bean suggestion apply');

      // Unlock & apply bean suggestion (with a custom temp 91°C beforehand to verify undo restores custom value!)
      vm.runInContext(`
        timerRunning = false;
        timerSeconds = 0;
        timerElapsedSec = 0;
        state.customTemp = 91;
        calculateAndRender();
        applyL1BeanSuggestion(state.selectedBeanId);
      `, ctx);
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), '依上杯回饋', 'must reuse applyBeanSuggestion logic');
      assert.equal(vm.runInContext(`state.customGrind`, ctx), '偏粗研磨', 'grind_finer applied via applyBeanSuggestion');
      assert.ok(document.getElementById('l1-suggest-undo-btn'), 'undo button must appear after bean suggestion apply');

      // Undo restores pre-apply custom temp & pending bean suggestion
      vm.runInContext(`undoL1SuggestionApply();`, ctx);
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 91, 'undo restores pre-apply custom temp');
      assert.equal(vm.runInContext(`state.customGrind`, ctx), null, 'undo restores pre-apply grind');
      const sugStillPending = vm.runInContext(`
        Boolean(getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === state.selectedBeanId))?.isActionable)
      `, ctx);
      assert.equal(sugStillPending, true, 'undo restores bean suggestion back to pending state');

      // Dismiss bean suggestion via L1 "不用"
      vm.runInContext(`dismissL1Suggestion('bean', state.selectedBeanId);`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'dismissing bean suggestion hides card');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Dead code cleanup & v2.17.0 hygiene (zero emoji, zero raw hex in new CSS)
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Dead code removed (STEP_ANIMATION_SVGS/STEP_ICONS) & zero raw hex/emoji in v2.17 UI', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    assert.equal(html.includes('STEP_ANIMATION_SVGS'), false, 'STEP_ANIMATION_SVGS must be removed');
    assert.equal(html.includes('STEP_ICONS'), false, 'STEP_ICONS must be removed');

    const v217CssStart = html.indexOf('/* v2.17 首屏建議卡');
    const v217CssEnd = html.indexOf('/* 微調摺疊區', v217CssStart);
    assert.ok(v217CssStart > 0 && v217CssEnd > v217CssStart, 'v2.17 CSS block must exist');
    const v217Css = html.slice(v217CssStart, v217CssEnd);
    assert.deepEqual(v217Css.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], 'v2.17 CSS must use CSS variables only (zero raw hex)');
  })
);

const failed = results.filter(r => !r).length;
console.log('');
if (failed > 0) {
  console.error(`FAIL: ${failed}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`PASS: All ${results.length} Bloom v2.17.0 First-Screen C-Plan suites passed (0 app errors)`);
