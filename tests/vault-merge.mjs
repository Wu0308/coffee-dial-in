#!/usr/bin/env node
/**
 * BrewCraft v2.15.0 Bean Shelf / Vault Merge Test Suite
 *
 * Covers Batch A IA merge & zero-migration invariants:
 *   1. Three-generation fixtures (v2.12 legacy / v2.13-2.14 post-brew / v2.15 unified),
 *      read-time tag & auto-comment separation without write-back, unknown field preservation,
 *      and corrupt/non-array JSON quarantine backup.
 *   2. Backup export/import roundtrip (v1 wrapper + bare array + cancel safety + ghost selectedBeanId fix).
 *   3. IA structure (L2 cards removed, Bean Shelf naming, 3-view navigation, Esc stack, focus restore, L1 bean bar).
 *   4. Unified record form (postbrew sheet & detail manual postures, taste mutual exclusivity & validation,
 *      0.1 star spinbutton, 30-600s time clamp, mini bean creator, wrong-bean fix, idempotency, unique IDs).
 *   5. List search (incl. tasteTags), process filter, 3 sorts (newest / recent_brew / highest_rating),
 *      card/detail best consistency, apply params + fourSixBackPours residue fix, delete selected bean fallback.
 *   6. Next-cup suggestion priority order (F6), derived persistence across reload, clamping, dismiss/new-cup reset,
 *      and Mood Matcher (F13) regression.
 *   7. Hard red-line static audit (zero alert/confirm/prompt, zero forbidden copy, v2.14 token compliance).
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

console.log('Running BrewCraft v2.15.0 Bean Shelf / Vault Merge test suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. Three-generation fixtures, read-time separation (no write-back) & corrupt JSON quarantine
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. Three-generation fixtures load, separate tags/comments on read (no write-back) & quarantine corrupt JSON', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      const threeGenFixture = [
        {
          id: 'bean_gen1',
          name: '第一代舊豆',
          origin: '衣索比亞 · 日曬 · 淺焙',
          customBeanFlag: 'preserve-me',
          methodRatings: [
            {
              id: 'rate_gen1_old',
              methodKey: 'four_six',
              methodName: '四六法 (粕谷哲)',
              rating: 4,
              date: '2025/05/01 08:30',
              tags: ['🍊 柑橘清香', '明亮果酸'],
              comment: '第一代手寫心得',
              params: { dripper: 'conical', dose: 15, temp: '93°C', ratio: '1:15', water: '225g', grind: '粗研磨' },
              unknownRatingExtra: { foo: 'bar' },
            },
          ],
        },
        {
          id: 'bean_gen2',
          name: '第二代沖後豆',
          country: '肯亞',
          process: '水洗',
          roastLevel: 'light',
          origin: '肯亞 · 水洗 · 淺焙',
          methodRatings: [
            {
              id: 'rate_gen2_postbrew',
              methodKey: 'three_stage',
              methodName: '經典三段式',
              rating: 4.1,
              date: '2026/02/10 09:15',
              dripper: '', // explicit blank must NOT fallback to params.dripper
              tasteTags: ['太酸'],
              tags: ['太酸'], // legacy v2.13/v2.14 polluted tags with taste
              mouthfeelTags: ['清透茶感'],
              actualTimeSec: 225,
              targetTimeSec: 210,
              comment: '味道：太酸 · 實際時間 3:45', // legacy auto-generated comment
              params: { dripper: 'conical', dose: 15, temp: '92°C', ratio: '1:15', water: '225g', grind: '中度研磨' },
            },
          ],
        },
        {
          id: 'bean_gen3',
          name: '第三代豆架豆',
          country: '台灣',
          process: '蜜處理',
          roastLevel: 'medium_light',
          origin: '台灣 · 蜜處理 · 中淺焙',
          methodRatings: [
            {
              id: 'rate_gen3_unified',
              methodKey: 'hoffmann',
              methodName: 'James Hoffmann 旋轉攪拌法',
              rating: 4.6,
              date: '2026/12/27 10:00',
              createdAtMs: 1798365600000,
              source: 'postbrew',
              dripper: 'switch',
              tasteTags: ['太淡'],
              tags: ['茉莉花香', '焦糖甜感'],
              mouthfeelTags: ['絲滑柔順'],
              actualTimeSec: 195,
              targetTimeSec: 200,
              comment: '花香清楚但稍淡',
              params: { dripper: 'conical', dose: 15, temp: '94°C', ratio: '1:16.7', water: '250g', grind: '細研磨' },
            },
          ],
        },
      ];

      const rawJson = JSON.stringify(threeGenFixture);
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, ${JSON.stringify(rawJson)});`, ctx);

      const loaded = vm.runInContext(`getSavedBeans()`, ctx);
      assert.equal(loaded.length, 3);

      // Zero write-back on read
      const rawAfterRead = vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS)`, ctx);
      assert.equal(rawAfterRead, rawJson, 'getSavedBeans() must NOT rewrite localStorage on read');

      // Unknown fields preserved
      assert.equal(loaded[0].customBeanFlag, 'preserve-me', 'unknown bean fields must be preserved');
      assert.equal(loaded[0].methodRatings[0].unknownRatingExtra.foo, 'bar', 'unknown rating fields must be preserved');

      // Gen 1 normalized country/process/roastLevel + legacy dripper fallback
      assert.equal(loaded[0].country, '衣索比亞');
      assert.equal(loaded[0].process, '日曬');
      assert.equal(loaded[0].roastLevel, 'light');
      assert.equal(vm.runInContext(`getRatingDripperLabel(getSavedBeans()[0].methodRatings[0])`, ctx), '錐形 V60');
      assert.deepEqual([...vm.runInContext(`getRatingFlavorTags(getSavedBeans()[0].methodRatings[0])`, ctx)], ['柑橘清香', '明亮果酸']);

      // Gen 2 read-time separation: taste not in flavor/swatch, auto-comment hidden, explicit blank dripper stays ''
      assert.deepEqual([...vm.runInContext(`getRatingTasteTags(getSavedBeans()[1].methodRatings[0])`, ctx)], ['太酸']);
      assert.deepEqual([...vm.runInContext(`getRatingFlavorTags(getSavedBeans()[1].methodRatings[0])`, ctx)], []);
      assert.deepEqual([...vm.runInContext(`getBeanFlavorSwatch(getSavedBeans()[1]).labels`, ctx)], []);
      assert.equal(vm.runInContext(`getRatingDisplayComment(getSavedBeans()[1].methodRatings[0])`, ctx), '');
      assert.equal(vm.runInContext(`getRatingDripperLabel(getSavedBeans()[1].methodRatings[0])`, ctx), '');

      // Render Gen 2 detail & expand round: auto-comment must NOT appear, derived suggestion must appear
      vm.runInContext(`openBeanDetail('bean_gen2'); toggleTimelineRoundExpand('rate_gen2_postbrew');`, ctx);
      const gen2Detail = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.doesNotMatch(gen2Detail, /心得：味道：太酸/, 'legacy auto-comment must not render in detail');
      assert.match(gen2Detail, /研磨粗一格/, 'Gen 2 sour + 15s slow must derive grind_coarser suggestion');

      // Gen 3 unified fields
      assert.equal(vm.runInContext(`getRatingDripperLabel(getSavedBeans()[2].methodRatings[0])`, ctx), '浸泡 Switch');
      assert.equal(vm.runInContext(`getRatingDisplayComment(getSavedBeans()[2].methodRatings[0])`, ctx), '花香清楚但稍淡');
      assert.deepEqual([...vm.runInContext(`getBeanFlavorSwatch(getSavedBeans()[2]).labels`, ctx)], ['茉莉花香', '焦糖甜感']);

      // Corrupt JSON quarantine backup
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, '{broken-json');`, ctx);
      const fallback1 = vm.runInContext(`getSavedBeans()`, ctx);
      assert.equal(fallback1.length, 4, 'corrupt JSON must safely fall back to default 4 beans');
      const quarantine1 = JSON.parse(vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS_CORRUPT_BACKUP)`, ctx));
      assert.equal(quarantine1.raw, '{broken-json', 'corrupt raw JSON must be quarantined to backup key');

      // Non-array JSON quarantine backup
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, '{"not":"array"}');`, ctx);
      const fallback2 = vm.runInContext(`getSavedBeans()`, ctx);
      assert.equal(fallback2.length, 4, 'non-array JSON must safely fall back to default 4 beans');
      const quarantine2 = JSON.parse(vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS_CORRUPT_BACKUP)`, ctx));
      assert.equal(quarantine2.raw, '{"not":"array"}', 'non-array raw JSON must be quarantined to backup key');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Backup export & import roundtrip (v1 wrapper, bare array, cancel safety, ghost bean fix)
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Backup export/import roundtrip preserves v1 format, supports bare array & fixes ghost selectedBeanId', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // Capture Blob content and filename from exportBeansBackup
      const exported = vm.runInContext(`(() => {
        let capturedBlobText = '';
        let capturedFilename = '';
        const OrigBlob = globalThis.Blob;
        const origCreateObj = URL.createObjectURL;
        const origRevoke = URL.revokeObjectURL;
        const origCreateEl = document.createElement.bind(document);
        globalThis.Blob = class MockBlob {
          constructor(parts) { capturedBlobText = parts.join(''); }
        };
        URL.createObjectURL = () => 'blob:mock';
        URL.revokeObjectURL = () => {};
        document.createElement = (tag) => {
          const el = origCreateEl(tag);
          if (tag === 'a') {
            el.click = () => { capturedFilename = el.download; };
          }
          return el;
        };
        try {
          exportBeansBackup();
        } finally {
          globalThis.Blob = OrigBlob;
          URL.createObjectURL = origCreateObj;
          URL.revokeObjectURL = origRevoke;
          document.createElement = origCreateEl;
        }
        return { text: capturedBlobText, filename: capturedFilename };
      })()`, ctx);

      assert.match(exported.filename, /^brewcraft-beans-\d{8}\.json$/);
      const payload = JSON.parse(exported.text);
      assert.equal(payload.app, 'brewcraft');
      assert.equal(payload.type, 'beans-backup');
      assert.equal(payload.version, 1);
      assert.ok(Array.isArray(payload.beans) && payload.beans.length === 4);

      // Helper to trigger handleImportBeansFile with mocked FileReader
      const runImport = (jsonString, confirmChoice) => {
        vm.runInContext(`(() => {
          const origConfirm = showBrewConfirm;
          showBrewConfirm = () => ({ then(cb) { cb(${confirmChoice ? 'true' : 'false'}); } });
          globalThis.FileReader = class MockReader {
            readAsText() {
              this.result = ${JSON.stringify(jsonString)};
              if (this.onload) this.onload();
            }
          };
          try {
            handleImportBeansFile({ target: { files: [{}], value: 'mock.json' } });
          } finally {
            showBrewConfirm = origConfirm;
          }
        })()`, ctx);
      };

      // Import cancel must NOT touch existing data
      const importedOne = [{ id: 'bean_imp_1', name: '匯入測試豆', origin: '巴拿馬 · 水洗 · 淺焙', methodRatings: [] }];
      runImport(JSON.stringify(importedOne), false);
      assert.equal(vm.runInContext(`getSavedBeans().length`, ctx), 4, 'canceling import must keep original beans untouched');

      // Import bare array + confirm: must fix stale selectedBeanId
      vm.runInContext(`state.selectedBeanId = 'bean_ghost_999';`, ctx);
      runImport(JSON.stringify(importedOne), true);
      assert.equal(vm.runInContext(`getSavedBeans().length`, ctx), 1);
      assert.equal(vm.runInContext(`getSavedBeans()[0].name`, ctx), '匯入測試豆');
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_imp_1', 'invalid selectedBeanId must auto-correct on import');
      assert.equal(document.getElementById('saved-beans-badge')?.textContent, '1');

      // Re-import exported v1 wrapper -> full roundtrip back to 4 beans
      runImport(exported.text, true);
      assert.equal(vm.runInContext(`getSavedBeans().length`, ctx), 4);
      assert.equal(document.getElementById('saved-beans-badge')?.textContent, '4');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. IA structure, L2 removal, 3-view navigation, Esc stack & L1 bean bar
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. IA merge removes L2 cards, renames to Bean Shelf, handles 3-view Esc stack & L1 bean bar', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // L2 removed cards & abolished tabs
      assert.equal(document.getElementById('post-brew-feedback-card'), null, 'L2 post-brew card must be removed');
      assert.equal(document.getElementById('bean-dialin-timeline-card'), null, 'L2 timeline card must be removed');
      assert.equal(document.getElementById('tab-btn-beans'), null, 'old vault tabs must be abolished');
      assert.equal(document.getElementById('tab-btn-rate'), null, 'old vault tabs must be abolished');
      assert.ok(document.getElementById('steps-card'), 'L2 steps card must remain');
      assert.ok(document.getElementById('sensory-radar-card'), 'L2 sensory radar card must remain');

      // Naming & subtitles
      const htmlRaw = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
      assert.match(htmlRaw, /id="vault-toggle-btn"[\s\S]*?>豆架</, 'entry button must be named 豆架');
      assert.match(htmlRaw, /豆子 · 沖煮紀錄 · 下一杯建議/, 'subtitle must be present');
      assert.match(htmlRaw, /豆架備份（原評分庫）/, 'settings backup label must be updated');

      // 3-view stack & Esc order: record -> detail -> list -> close
      const modal = document.getElementById('recipe-vault-modal');
      vm.runInContext(`openRecipeVaultModal()`, ctx);
      assert.equal(modal.dataset.view, 'list');
      assert.equal(modal.open, true);

      vm.runInContext(`openBeanDetail('bean_default_pink_bomb')`, ctx);
      assert.equal(modal.dataset.view, 'detail');

      vm.runInContext(`openRecordViewForCurrentBean()`, ctx);
      assert.equal(modal.dataset.view, 'record');
      assert.equal(modal.dataset.posture, 'vault');

      const pressEsc = () => {
        document.dispatchEvent({ type: 'keydown', key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
      };

      pressEsc();
      assert.equal(modal.dataset.view, 'detail', '1st Esc from record must go to detail');
      assert.equal(modal.open, true);

      pressEsc();
      assert.equal(modal.dataset.view, 'list', '2nd Esc from detail must go to list');
      assert.equal(modal.open, true);

      pressEsc();
      assert.equal(modal.open, false, '3rd Esc from list must close dialog');

      // L1 bean bar: starts unchosen (散沖) -> selecting bean ONLY brings in roastLevel, not method/dose/fine-tune
      vm.runInContext(`
        state.selectedBeanId = null;
        selectMethod('three_stage');
        onDoseCommit(22);
        state.tempAdjust = 2;
        state.ratioAdjust = -0.5;
        state.customGrind = '細研磨';
        state.fourSixBackPours = 1;
        selectRoast('dark');
        renderL1BeanBar();
      `, ctx);
      assert.match(document.getElementById('l1-bean-bar')?.innerHTML || '', /散沖/);

      // Select light-roast bean from L1
      vm.runInContext(`selectActiveBeanFromL1('bean_default_pink_bomb')`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_default_pink_bomb');
      assert.equal(vm.runInContext(`state.roast`, ctx), 'light', 'L1 bean selection must bring in roastLevel');
      assert.equal(vm.runInContext(`state.method`, ctx), 'three_stage', 'L1 bean selection must NOT overwrite method');
      assert.equal(vm.runInContext(`state.dose`, ctx), 22, 'L1 bean selection must NOT overwrite dose');
      assert.equal(vm.runInContext(`state.tempAdjust`, ctx), 2, 'L1 bean selection must NOT overwrite tempAdjust');
      assert.equal(vm.runInContext(`state.ratioAdjust`, ctx), -0.5, 'L1 bean selection must NOT overwrite ratioAdjust');
      assert.equal(vm.runInContext(`state.customGrind`, ctx), '細研磨', 'L1 bean selection must NOT overwrite customGrind');
      assert.equal(vm.runInContext(`state.fourSixBackPours`, ctx), 1, 'L1 bean selection must NOT overwrite fourSixBackPours');
      assert.match(document.getElementById('l1-bean-bar')?.innerHTML || '', /耶加雪菲 粉紅炸彈/);

      // Switch back to 散沖
      vm.runInContext(`selectActiveBeanFromL1(null)`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), null);
      assert.equal(vm.runInContext(`state.roast`, ctx), 'light', 'switching to 散沖 keeps current roast');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Unified record form (two postures, validation, mutual exclusivity, 0.1 spinbutton, clamp, mini bean, idempotency)
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Unified record form covers postbrew sheet, manual view, validation, mutual exclusivity, mini bean & idempotency', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const modal = document.getElementById('recipe-vault-modal');

      // No method select inside record form (bound to snapshot)
      assert.equal(document.getElementById('rate-target-method-select'), null, 'method override select must be removed from record form');

      // Open post-brew bottom sheet with actualSec = 222
      vm.runInContext(`openPostBrewRecordSheet(222)`, ctx);
      assert.equal(modal.dataset.posture, 'postbrew-sheet');
      assert.equal(modal.dataset.view, 'record');
      assert.equal(document.getElementById('record-actual-time-display')?.textContent, '3:42');

      // Empty taste submit blocked with inline hint (post-brew requires taste)
      const blocked = vm.runInContext(`submitUnifiedBrewRecord()`, ctx);
      assert.equal(blocked, null, 'post-brew submit without taste tag must be blocked');
      assert.match(document.getElementById('record-form-hint')?.textContent || '', /味道標籤/);

      // Taste mutual exclusivity: 太酸 + 澀 -> 剛好 clears others -> 太濃 clears 剛好
      vm.runInContext(`toggleRecordTaste('太酸'); toggleRecordTaste('澀');`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], ['太酸', '澀']);
      vm.runInContext(`toggleRecordTaste('剛好');`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], ['剛好']);
      vm.runInContext(`toggleRecordTaste('太濃');`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], ['太濃']);

      // 0.1 star rating spinbutton keyboard + precision check (4.3)
      vm.runInContext(`setRecordRating(4.0);`, ctx);
      const spin = document.getElementById('record-rating-control');
      for (let i = 0; i < 3; i++) {
        vm.runInContext(`handleRatingKeydown({ key: 'ArrowRight', preventDefault(){} }, 'record')`, ctx);
      }
      assert.equal(vm.runInContext(`recordFormState.rating`, ctx), 4.3);
      assert.equal(spin.getAttribute('aria-valuenow'), '4.3');
      vm.runInContext(`handleRatingKeydown({ key: 'Home', preventDefault(){} }, 'record')`, ctx);
      assert.equal(vm.runInContext(`recordFormState.rating`, ctx), 1.0);
      vm.runInContext(`handleRatingKeydown({ key: 'End', preventDefault(){} }, 'record')`, ctx);
      assert.equal(vm.runInContext(`recordFormState.rating`, ctx), 5.0);
      vm.runInContext(`setRecordRating(4.3);`, ctx);

      // Actual time clamp 30..600s
      vm.runInContext(`adjustRecordActualTime(-999);`, ctx);
      assert.equal(vm.runInContext(`recordFormState.actualTimeSec`, ctx), 30);
      vm.runInContext(`adjustRecordActualTime(999);`, ctx);
      assert.equal(vm.runInContext(`recordFormState.actualTimeSec`, ctx), 600);
      vm.runInContext(`recordFormState.actualTimeSec = 222; renderRecordActualTimeUI();`, ctx);

      // Skip closes without leaving draft
      vm.runInContext(`cancelRecordForm()`, ctx);
      assert.equal(modal.open, false);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], []);

      // Re-open postbrew sheet, change bean to Alishan (fixes QA R3 wrong-bean bug), select taste + flavor, double-submit -> ONLY 1 record
      const beforeAlishanCount = vm.runInContext(`getSavedBeans().find(b => b.id === 'bean_default_alishan').methodRatings.length`, ctx);
      vm.runInContext(`(() => {
        openPostBrewRecordSheet(215);
        const sel = document.getElementById('record-bean-select');
        sel.value = 'bean_default_alishan';
        onRecordBeanChange('bean_default_alishan');
        toggleRecordTaste('太酸');
        const flBtns = document.querySelectorAll('#record-flavor-picker button');
        toggleRecordFlavorTag(flBtns[0], '明亮果酸');
        setRecordRating(4.3);
        submitUnifiedBrewRecord();
        submitUnifiedBrewRecord(); // rapid double-click must be ignored!
      })()`, ctx);

      const afterAlishan = vm.runInContext(`getSavedBeans().find(b => b.id === 'bean_default_alishan')`, ctx);
      assert.equal(afterAlishan.methodRatings.length, beforeAlishanCount + 1, 'double submit must create only 1 record');
      const rec = afterAlishan.methodRatings[0];
      assert.match(rec.id, /^rate_\d+_[a-z0-9]{4}$/, 'rating ID must include random suffix');
      assert.equal(rec.source, 'postbrew');
      assert.equal(rec.rating, 4.3);
      assert.deepEqual([...rec.tasteTags], ['太酸']);
      assert.deepEqual([...rec.tags], ['明亮果酸'], 'tags must contain flavor ONLY, not taste');
      assert.equal(rec.comment, '', 'blank comment must stay empty (no auto-generated comment)');
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_default_alishan');
      assert.equal(modal.dataset.posture, 'vault', 'postbrew submit transitions to vault detail posture');
      assert.equal(modal.dataset.view, 'detail', 'postbrew submit lands on target bean detail view');
      assert.match(document.getElementById('bean-detail-content')?.innerHTML || '', /剛記錄/);
      // v2.23.0: bean detail next-cup suggestion is collapsed by default as optional 「參考方向」
      assert.match(document.getElementById('bean-detail-content')?.innerHTML || '', /id="detail-suggestion-card"[\s\S]*參考方向/);

      // Manual posture allows submitting without taste tag
      vm.runInContext(`(() => {
        openRecordViewForCurrentBean();
        setRecordRating(4.8);
        submitUnifiedBrewRecord();
      })()`, ctx);
      const recManual = vm.runInContext(`getSavedBeans().find(b => b.id === 'bean_default_alishan').methodRatings[0]`, ctx);
      assert.equal(recManual.source, 'manual');
      assert.deepEqual([...recManual.tasteTags], []);
      assert.notEqual(recManual.id, rec.id, 'sequential records must have distinct IDs');

      // Empty shelf (0 beans) -> mini bean creator unblocks recording (F12)
      vm.runInContext(`
        saveBeansToStorage([]);
        openPostBrewRecordSheet(190);
      `, ctx);
      assert.equal(document.getElementById('record-mini-bean-box')?.classList.contains('hidden'), false, 'mini bean box must auto-open when 0 beans');
      vm.runInContext(`
        document.getElementById('record-mini-bean-name').value = '迷你新建豆';
        createMiniBeanInRecordForm();
        toggleRecordTaste('剛好');
        submitUnifiedBrewRecord();
      `, ctx);
      const miniBeans = vm.runInContext(`getSavedBeans()`, ctx);
      assert.equal(miniBeans.length, 1);
      assert.equal(miniBeans[0].name, '迷你新建豆');
      assert.equal(miniBeans[0].methodRatings.length, 1);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. List search (tasteTags), process pills, 3 sorts, best consistency, fourSix apply fix & delete fallback
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. List search (incl. tasteTags), 3 sorts, best consistency, fourSix apply fix & delete fallback', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      const testBeans = [
        {
          id: 'b_a',
          name: '豆 A 日曬',
          country: '衣索比亞',
          process: '日曬',
          roastLevel: 'light',
          methodRatings: [
            {
              id: 'r_a_new_tie',
              methodKey: 'four_six',
              methodName: '四六法 (粕谷哲)',
              rating: 4.5,
              date: '2026/12/27 11:00',
              createdAtMs: 3000,
              tasteTags: ['太酸'],
              params: { roast: 'light', dose: 15, temp: '93°C', ratio: '1:15', water: '225g', grind: '粗研磨' }, // missing fourSixBackPours
            },
            {
              id: 'r_a_old_tie',
              methodKey: 'four_six',
              methodName: '四六法 (粕谷哲)',
              rating: 4.5,
              date: '2026/12/20 09:00',
              createdAtMs: 1000,
              tasteTags: ['剛好'],
              params: { roast: 'light', dose: 15, temp: '93°C', ratio: '1:15', water: '225g', grind: '粗研磨' },
            },
          ],
        },
        {
          id: 'b_b',
          name: '豆 B 水洗',
          country: '肯亞',
          process: '水洗',
          roastLevel: 'medium',
          methodRatings: [
            {
              id: 'r_b_1',
              methodKey: 'single_pour',
              methodName: '一刀流',
              rating: 4.9,
              date: '2026/12/26 08:00',
              createdAtMs: 2000,
              tasteTags: ['苦乾'],
              params: { roast: 'medium', dose: 18, temp: '90°C', ratio: '1:15', water: '270g', grind: '中度研磨' },
            },
          ],
        },
        {
          id: 'b_c',
          name: '豆 C 未沖',
          country: '巴西',
          process: '水洗',
          roastLevel: 'dark',
          methodRatings: [],
        },
      ];

      vm.runInContext(`saveBeansToStorage(${JSON.stringify(testBeans)}); openRecipeVaultModal();`, ctx);

      // Search by tasteTags ('太酸')
      vm.runInContext(`document.getElementById('vault-search-input').value = '太酸'; renderBeansList();`, ctx);
      let listHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.match(listHtml, /豆 A 日曬/);
      assert.doesNotMatch(listHtml, /豆 B 水洗/);

      // Process filter ('水洗')
      vm.runInContext(`document.getElementById('vault-search-input').value = ''; selectVaultProcessFilter('水洗');`, ctx);
      listHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.doesNotMatch(listHtml, /豆 A 日曬/);
      assert.match(listHtml, /豆 B 水洗/);
      assert.match(listHtml, /豆 C 未沖/);

      // Reset filters -> verify 3 sorts
      const getCardIds = () => {
        const html = document.getElementById('beans-list-container')?.innerHTML || '';
        return [...html.matchAll(/data-bean-card="([^"]+)"/g)].map((m) => m[1]);
      };

      vm.runInContext(`resetVaultFilters();`, ctx);
      assert.deepEqual(getCardIds(), ['b_a', 'b_b', 'b_c'], 'newest sort preserves array order');

      vm.runInContext(`document.getElementById('vault-sort-select').value = 'recent_brew'; renderBeansList();`, ctx);
      assert.deepEqual(getCardIds(), ['b_a', 'b_b', 'b_c'], 'recent_brew orders by latest createdAtMs desc, unrated last');

      vm.runInContext(`document.getElementById('vault-sort-select').value = 'highest_rating'; renderBeansList();`, ctx);
      assert.deepEqual(getCardIds(), ['b_b', 'b_a', 'b_c'], 'highest_rating orders by avg desc, unrated last');

      // Best rating consistency between list card & detail view (tie-break newest -> r_a_new_tie)
      const listApplyMatch = (document.getElementById('beans-list-container')?.innerHTML || '')
        .match(/applyMethodRatingParams\('b_a', '([^']+)'\)/);
      assert.equal(listApplyMatch?.[1], 'r_a_new_tie', 'list card best must tie-break to newest rating');
      vm.runInContext(`openBeanDetail('b_a')`, ctx);
      const detailBestId = document.getElementById('detail-best-card')?.dataset.bestRatingId;
      assert.equal(detailBestId, 'r_a_new_tie', 'detail best must match list card best');

      // fourSixBackPours residue fix: set state.fourSixBackPours = 1, apply legacy record missing fourSixBackPours -> resets to 3
      vm.runInContext(`
        state.fourSixBackPours = 1;
        state.paramSourceTag = '依上杯回饋';
        applyMethodRatingParams('b_a', 'r_a_new_tie');
      `, ctx);
      assert.equal(vm.runInContext(`state.fourSixBackPours`, ctx), 3, 'fourSixBackPours must reset to 3 when missing from applied params');
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), null, 'applyMethodRatingParams must clear paramSourceTag');
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'b_a');

      // Deleting currently selected bean falls back to first remaining bean, then null when last bean deleted
      vm.runInContext(`executeDeleteBean('b_a')`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'b_b', 'deleting selected bean falls back to remaining first bean');
      vm.runInContext(`executeDeleteBean('b_b'); executeDeleteBean('b_c');`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), null, 'deleting last bean sets selectedBeanId to null');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 6. Next-cup suggestion priority order (F6), derived persistence across reload, clamping & Mood Matcher (F13)
// ---------------------------------------------------------------------------
results.push(
  runSuite('6. Next-cup suggestion F6 priority order, derived persistence, clamping & Mood Matcher (F13)', () => {
    const app1 = loadBrewCraftApp();
    let persistedRaw = '';
    try {
      const { ctx } = app1;

      // Verify strict F6 priority rules
      const checkSug = (tastes, actual, target) =>
        vm.runInContext(`buildNextCupSuggestion(${JSON.stringify(tastes)}, ${actual}, ${target})`, ctx);

      assert.equal(checkSug(['澀'], 210, 210).action, 'none');
      assert.equal(checkSug(['太酸', '澀'], 200, 210).action, 'none', 'astringent must override sour');
      assert.equal(checkSug(['太酸'], 225, 210).action, 'grind_coarser', 'sour + slow >= 15s -> coarser');
      assert.equal(checkSug(['太酸'], 224, 210).action, 'grind_finer', 'sour + slow < 15s -> finer');
      assert.equal(checkSug(['苦乾'], 210, 210).action, 'grind_coarser');
      assert.equal(checkSug(['太淡'], 210, 210).action, 'ratio_narrow');
      assert.equal(checkSug(['太濃'], 210, 210).action, 'ratio_wider');
      assert.equal(checkSug(['剛好'], 210, 210).action, 'none');
      assert.equal(checkSug(['剛好'], 210, 210).kind, 'good');
      assert.equal(checkSug([], 210, 210).action, 'none');

      // Record a sour cup in app1, persist, then verify derived suggestion survives fresh app2 reload
      vm.runInContext(`
        openPostBrewRecordSheet(210);
        toggleRecordTaste('太酸');
        submitUnifiedBrewRecord();
      `, ctx);
      persistedRaw = vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS)`, ctx);

      // Test ratio clamping & custom steps clearing on applyBeanSuggestion
      vm.runInContext(`(() => {
        const beans = getSavedBeans();
        beans[0].methodRatings.unshift({
          id: 'rate_weak_clamp',
          methodKey: 'matsuya',
          methodName: '松屋流',
          rating: 3.8,
          tasteTags: ['太淡'],
          actualTimeSec: 210,
          targetTimeSec: 210,
        });
        delete beans[0].dismissedSuggestionRatingId;
        saveBeansToStorage(beans);
        selectMethod('matsuya'); // baseRatio = 10.0 (MIN_RATIO)
        state.isCustomSteps = true;
        state.customStepsData = [{ name: '自訂', amount: 100, durationSec: 60, cumulative: 100 }];
        applyBeanSuggestion(beans[0].id);
      })()`, ctx);
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), '依上杯回饋');
      assert.equal(vm.runInContext(`state.isCustomSteps`, ctx), false, 'ratio suggestion must clear custom steps');
      assert.equal(
        vm.runInContext(`getMethodAnchor(state.method, state.roast, state.fourSixBackPours).baseRatio + state.ratioAdjust`, ctx),
        10.0,
        'ratio narrow must clamp at MIN_RATIO (10.0)'
      );

      // F13 Mood Matcher reads methodRatings to exclude rated methods in surprise_twist
      const moodResult = vm.runInContext(`pickMoodBrew('surprise_twist')`, ctx);
      assert.ok(moodResult && moodResult.bean && moodResult.method, 'Mood Matcher must still produce valid match');

      assert.equal(app1.errors.length, 0, `unexpected app1 errors: ${app1.errors.join('; ')}`);
    } finally {
      app1.destroy();
    }

    // Fresh app2 reload: derived suggestion must STILL appear (no volatile state)
    const app2 = loadBrewCraftApp();
    try {
      const { ctx } = app2;
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, ${JSON.stringify(persistedRaw)});`, ctx);
      const sugAfterReload = vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans()[0])`, ctx);
      assert.ok(sugAfterReload, 'suggestion must be derived on reload');
      assert.equal(sugAfterReload.action, 'grind_finer');

      // Dismiss persists across calls
      vm.runInContext(`dismissBeanSuggestion(getSavedBeans()[0].id)`, ctx);
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans()[0])`, ctx), null, 'dismissed suggestion must stay hidden');

      assert.equal(app2.errors.length, 0, `unexpected app2 errors: ${app2.errors.join('; ')}`);
    } finally {
      app2.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 7. Hard red-line static audit (zero native dialogs, zero forbidden words, token compliance)
// ---------------------------------------------------------------------------
results.push(
  runSuite('7. Hard red lines: zero native alert/confirm/prompt, zero forbidden words & v2.14 tokens only', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');

    // Zero native alert / confirm / prompt calls in script
    const scriptBlock = html.slice(html.indexOf('<script>'));
    assert.doesNotMatch(scriptBlock, /\b(?:window\.)?(?:alert|confirm|prompt)\s*\(/, 'must have zero native alert/confirm/prompt calls');

    // Zero forbidden words in UI/markup (exclude only historical changelog comment if any)
    assert.doesNotMatch(html, /金杯|黃金比例|極致/, 'index.html must not contain forbidden words (金杯/黃金比例/極致)');
    const readmeActive = readme.split('## 版本')[0];
    assert.doesNotMatch(readmeActive, /金杯|黃金比例|極致/, 'README active copy must not contain forbidden words');

    // Reduced-motion & 44px touch targets check in new CSS
    assert.match(html, /\.vault-view\s*\{\s*animation:\s*none\s*!important;/, 'vault view transitions must respect prefers-reduced-motion');
    assert.match(html, /@media\s*\(max-width:\s*639px\)[\s\S]*?100dvw[\s\S]*?100dvh/, 'mobile <640px dialog must be 100dvw x 100dvh fullscreen sheet');

    // Verify no new hex codes introduced in v2.15 CSS section
    const v215CssStart = html.indexOf('/* ===== v2.15.0：豆架三視圖');
    const v215CssEnd = html.indexOf('/* ===== v2.13.4：全域 prefers-reduced-motion', v215CssStart);
    assert.ok(v215CssStart !== -1 && v215CssEnd !== -1, 'v2.15.0 CSS block must exist');
    const v215Css = html.slice(v215CssStart, v215CssEnd);
    const hexInNewCss = v215Css.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
    assert.equal(hexInNewCss.length, 0, `v2.15.0 CSS must reuse v2.14 CSS variables only (found raw hex: ${hexInNewCss.join(', ')})`);
  })
);

// ---------------------------------------------------------------------------
// 8. Batch B Suggestion Lifecycle: snapshot lock (QA R4), 3-surface sync, manual invalidation,
//    gentle copy (剛好/澀/無標籤), all F6 clamps, paramSourceTag & scrollIntoView
// ---------------------------------------------------------------------------
results.push(
  runSuite('8. Batch B lifecycle: snapshot lock, 3-surface sync, manual invalidation, gentle copy & all F6 clamps', () => {
    const app = loadBrewCraftApp();
    let appliedPersistedRaw = '';
    let invalidatedPersistedRaw = '';
    try {
      const { ctx, document } = app;

      // Track scrollIntoView calls on #finetune-accordion
      let fineTuneScrolled = 0;
      const acc = document.getElementById('finetune-accordion');
      assert.ok(acc, 'finetune-accordion must exist');
      const origScroll = acc.scrollIntoView.bind(acc);
      acc.scrollIntoView = (...args) => {
        fineTuneScrolled += 1;
        return origScroll(...args);
      };

      // 1) Record a sour cup on four_six (light, 15g, 中粗研磨, 1:16) -> verify 3-surface sync + before->after copy
      vm.runInContext(`
        selectRoast('light');
        selectMethod('four_six');
        onDoseCommit(15);
        state.customGrind = '中粗研磨';
        calculateAndRender();
        openPostBrewRecordSheet(210);
        const sel = document.getElementById('record-bean-select');
        sel.value = 'bean_default_pink_bomb';
        onRecordBeanChange('bean_default_pink_bomb');
        toggleRecordTaste('太酸');
        submitUnifiedBrewRecord();
      `, ctx);

      // Detail & list show pending suggestion; L1 bean bar must NOT permanently display "建議：..." badge (v2.23.0 opt-in reference)
      const detailHtml1 = document.getElementById('bean-detail-content')?.innerHTML || '';
      const listHtml1 = document.getElementById('beans-list-container')?.innerHTML || '';
      const l1Html1 = document.getElementById('l1-bean-bar')?.innerHTML || '';
      assert.match(detailHtml1, /id="detail-suggestion-card"/, 'detail suggestion card must render');
      assert.match(detailHtml1, /中粗研磨 → 中度研磨/, 'detail card must display locked before->after values');
      assert.match(listHtml1, /data-badge="suggestion"/, 'list card badge must sync');
      assert.doesNotMatch(l1Html1, /data-badge="l1-suggestion"/, 'L1 slim bar must NOT show permanent suggestion badge');
      assert.doesNotMatch(l1Html1, /建議：/, 'L1 slim bar must NOT show permanent 建議： text');

      // 2) Snapshot lock (QA R4): change main screen to single_pour / dark / 22g / 細研磨,
      //    then applyBeanSuggestion on pink_bomb -> MUST restore pink_bomb's four_six/light/15g snapshot
      //    and step grind ONLY from 中粗研磨 -> 中度研磨 (NOT 細研磨 -> 極細研磨)!
      vm.runInContext(`
        selectActiveBeanFromL1('bean_default_alishan'); // switch active bean so edits don't invalidate pink_bomb
        selectMethod('single_pour');
        selectRoast('dark');
        onDoseCommit(22);
        state.customGrind = '細研磨';
        calculateAndRender();
        applyBeanSuggestion('bean_default_pink_bomb');
      `, ctx);

      assert.equal(vm.runInContext(`state.method`, ctx), 'four_six', 'apply must lock to snapshot method');
      assert.equal(vm.runInContext(`state.roast`, ctx), 'light', 'apply must lock to snapshot roast');
      assert.equal(vm.runInContext(`state.dose`, ctx), 15, 'apply must lock to snapshot dose');
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '中度研磨', 'grind_finer must step from snapshot 中粗研磨 -> 中度研磨');
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), '依上杯回饋', 'paramSourceTag must be set');
      assert.equal(document.getElementById('param-source-pill')?.textContent, '依上杯回饋');
      assert.ok(fineTuneScrolled >= 1, 'applyBeanSuggestion must scroll to finetune-accordion');
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), 'applied');

      // All 3 surfaces must clear immediately after apply
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb')`, ctx);
      assert.doesNotMatch(document.getElementById('bean-detail-content')?.innerHTML || '', /id="detail-suggestion-card"/, 'detail card cleared after apply');
      assert.doesNotMatch(document.getElementById('beans-list-container')?.innerHTML || '', /data-badge="suggestion"/, 'list badge cleared after apply');
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /data-badge="l1-suggestion"/, 'L1 badge cleared after apply');
      appliedPersistedRaw = vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS)`, ctx);

      // 3) New record replaces old applied suggestion; unrelated param edit keeps it; related param edit invalidates & syncs all 3 places
      vm.runInContext(`
        openPostBrewRecordSheet(210);
        toggleRecordTaste('苦乾');
        submitUnifiedBrewRecord();
      `, ctx);
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb')).action`, ctx), 'grind_coarser');
      assert.match(document.getElementById('beans-list-container')?.innerHTML || '', /data-badge="suggestion"/);
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /data-badge="l1-suggestion"/);
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /建議：/);

      // Unrelated edit (temp) must NOT invalidate grind_coarser
      vm.runInContext(`stepCustomTemp(1);`, ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), 'pending', 'unrelated temp change must keep grind suggestion');

      // Related edit (grind) MUST invalidate grind_coarser and clear all 3 places
      vm.runInContext(`onCustomGrindSelect('粗研磨');`, ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), 'invalidated', 'manual grind edit must invalidate grind suggestion');
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), null);
      assert.doesNotMatch(document.getElementById('bean-detail-content')?.innerHTML || '', /id="detail-suggestion-card"/);
      assert.doesNotMatch(document.getElementById('beans-list-container')?.innerHTML || '', /data-badge="suggestion"/);
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /data-badge="l1-suggestion"/);
      invalidatedPersistedRaw = vm.runInContext(`localStorage.getItem(STORAGE_KEY_BEANS)`, ctx);

      // 4) Ratio suggestion invalidation: unrelated grind keeps it, related ratio invalidates it
      vm.runInContext(`
        openPostBrewRecordSheet(210);
        toggleRecordTaste('太濃');
        submitUnifiedBrewRecord();
      `, ctx);
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb')).action`, ctx), 'ratio_wider');
      vm.runInContext(`onCustomGrindSelect('中度研磨');`, ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), 'pending', 'unrelated grind change must keep ratio suggestion');
      vm.runInContext(`stepCustomRatio(0.5);`, ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, ctx), 'invalidated', 'manual ratio edit must invalidate ratio suggestion');

      // 5) Gentle copy for 剛好 / 澀 / 無標籤: no forced adjustment, no list/L1 badge
      vm.runInContext(`
        openPostBrewRecordSheet(210);
        toggleRecordTaste('剛好');
        submitUnifiedBrewRecord();
      `, ctx);
      const goodDetail = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(goodDetail, /is-gentle/, '剛好 must render gentle card');
      assert.match(goodDetail, /保持參數再沖確認/);
      assert.match(goodDetail, /保持參數再沖/);
      assert.doesNotMatch(document.getElementById('beans-list-container')?.innerHTML || '', /data-badge="suggestion"/, '剛好 must NOT show actionable list badge');
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /data-badge="l1-suggestion"/, '剛好 must NOT show actionable L1 badge');

      vm.runInContext(`
        openPostBrewRecordSheet(210);
        toggleRecordTaste('澀');
        submitUnifiedBrewRecord();
      `, ctx);
      const astDetail = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(astDetail, /is-gentle/, '澀 must render gentle card');
      assert.match(astDetail, /暫不改參數/);
      assert.doesNotMatch(document.getElementById('beans-list-container')?.innerHTML || '', /data-badge="suggestion"/, '澀 must NOT show actionable list badge');
      assert.doesNotMatch(document.getElementById('l1-bean-bar')?.innerHTML || '', /data-badge="l1-suggestion"/, '澀 must NOT show actionable L1 badge');

      // Manual record with NO taste tags -> no forced suggestion card
      vm.runInContext(`
        openRecordViewForCurrentBean();
        submitUnifiedBrewRecord();
      `, ctx);
      assert.doesNotMatch(document.getElementById('bean-detail-content')?.innerHTML || '', /id="detail-suggestion-card"/, 'no-tag record must NOT force suggestion card');
      assert.match(vm.runInContext(`buildNextCupSuggestion([], 210, 210).title`, ctx), /維持目前參數/);

      // 6) All 4 F6 clamping boundaries: grind finest (0), grind coarsest (7), ratio min (10.0), ratio max (20.0)
      vm.runInContext(`(() => {
        const testClamp = (id, taste, params) => {
          const beans = getSavedBeans();
          beans[0].methodRatings.unshift({
            id,
            methodKey: 'four_six',
            methodName: '四六法',
            rating: 3.5,
            tasteTags: [taste],
            actualTimeSec: 210,
            targetTimeSec: 210,
            params,
          });
          delete beans[0].appliedSuggestionRatingId;
          delete beans[0].dismissedSuggestionRatingId;
          delete beans[0].invalidatedSuggestionRatingId;
          saveBeansToStorage(beans);
          state.isCustomSteps = true;
          state.customStepsData = [{ name: '自訂', amount: 100, durationSec: 60, cumulative: 100 }];
          applyBeanSuggestion(beans[0].id);
        };
        testClamp('r_clamp_finest', '太酸', { roast: 'light', dose: 15, customGrind: '極細研磨', grind: '極細研磨' });
      })()`, ctx);
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '極細研磨', 'grind_finer clamps at 極細研磨');

      vm.runInContext(`(() => {
        const beans = getSavedBeans();
        beans[0].methodRatings.unshift({
          id: 'r_clamp_coarsest', methodKey: 'four_six', methodName: '四六法', rating: 3.5,
          tasteTags: ['苦乾'], actualTimeSec: 210, targetTimeSec: 210,
          params: { roast: 'light', dose: 15, customGrind: '粗研磨', grind: '粗研磨' }
        });
        delete beans[0].appliedSuggestionRatingId;
        saveBeansToStorage(beans);
        applyBeanSuggestion(beans[0].id);
      })()`, ctx);
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '粗研磨', 'grind_coarser clamps at 粗研磨');

      vm.runInContext(`(() => {
        const beans = getSavedBeans();
        beans[0].methodRatings.unshift({
          id: 'r_clamp_max_ratio', methodKey: 'four_six', methodName: '四六法', rating: 3.5,
          tasteTags: ['太濃'], actualTimeSec: 210, targetTimeSec: 210,
          params: { roast: 'light', dose: 15, ratioAdjust: 4.8, ratio: '1:19.8' }
        });
        delete beans[0].appliedSuggestionRatingId;
        saveBeansToStorage(beans);
        state.isCustomSteps = true;
        state.customStepsData = [{ name: '自訂', amount: 100, durationSec: 60, cumulative: 100 }];
        applyBeanSuggestion(beans[0].id);
      })()`, ctx);
      assert.equal(vm.runInContext(`getMethodAnchor(state.method, state.roast, state.fourSixBackPours).baseRatio + state.ratioAdjust`, ctx), 20.0, 'ratio_wider clamps at MAX_RATIO (20.0)');
      assert.equal(vm.runInContext(`state.isCustomSteps`, ctx), false, 'ratio_wider must clear custom steps');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }

    // Verify applied & invalidated states persist cleanly across fresh reloads
    const appApplied = loadBrewCraftApp();
    try {
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, ${JSON.stringify(appliedPersistedRaw)});`, appApplied.ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, appApplied.ctx), 'applied');
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, appApplied.ctx), null);
    } finally {
      appApplied.destroy();
    }

    const appInvalidated = loadBrewCraftApp();
    try {
      vm.runInContext(`localStorage.setItem(STORAGE_KEY_BEANS, ${JSON.stringify(invalidatedPersistedRaw)});`, appInvalidated.ctx);
      assert.equal(vm.runInContext(`getBeanSuggestionLifecycleState(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, appInvalidated.ctx), 'invalidated');
      assert.equal(vm.runInContext(`getBeanNextCupSuggestion(getSavedBeans().find(b => b.id === 'bean_default_pink_bomb'))`, appInvalidated.ctx), null);
    } finally {
      appInvalidated.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 9. Trend dots (chronological order, latest/best ring, bounds) & recent_brew sort (zh-TW locale dates)
// ---------------------------------------------------------------------------
results.push(
  runSuite('9. Trend dots chronological order/markers & recent_brew sort (incl. zh-TW locale dates)', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      const sortBeans = [
        {
          id: 'bean_zh_am',
          name: '上午豆',
          country: '衣索比亞',
          process: '水洗',
          roastLevel: 'light',
          methodRatings: [
            { id: 'legacy_am', methodKey: 'four_six', rating: 4.1, date: '2026/11/14 上午9:15' },
          ],
        },
        {
          id: 'bean_zh_pm',
          name: '下午豆',
          country: '肯亞',
          process: '水洗',
          roastLevel: 'light',
          methodRatings: [
            { id: 'legacy_pm_latest', methodKey: 'four_six', rating: 4.2, date: '2026/11/14 下午2:30' },
            { id: 'legacy_pm_best', methodKey: 'hoffmann', rating: 4.9, date: '2026/11/10 上午8:00' },
            { id: 'legacy_pm_first', methodKey: 'single_pour', rating: 3.5, date: '2026/11/01 上午8:00' },
          ],
        },
        {
          id: 'bean_unrated',
          name: '未沖豆',
          country: '巴西',
          process: '日曬',
          roastLevel: 'medium',
          methodRatings: [],
        },
      ];

      vm.runInContext(`saveBeansToStorage(${JSON.stringify(sortBeans)}); openRecipeVaultModal();`, ctx);
      vm.runInContext(`document.getElementById('vault-sort-select').value = 'recent_brew'; renderBeansList();`, ctx);
      const listHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      const ids = [...listHtml.matchAll(/data-bean-card="([^"]+)"/g)].map((m) => m[1]);
      assert.deepEqual(ids, ['bean_zh_pm', 'bean_zh_am', 'bean_unrated'], 'recent_brew must sort zh-TW PM > AM > unrated');

      // Open detail for bean_zh_pm (3 cups) -> verify 3 trend dots in chronological order (Round 1..3)
      vm.runInContext(`openBeanDetail('bean_zh_pm')`, ctx);
      const dots = document.querySelectorAll('#bean-detail-content .detail-trend-dot');
      assert.equal(dots.length, 3, 'trend dots count must match cup count');
      assert.equal(dots[0].dataset.round, '1');
      assert.equal(dots[0].dataset.score, '3.5');
      assert.equal(dots[0].classList.contains('is-best'), false);
      assert.equal(dots[0].classList.contains('is-latest'), false);

      assert.equal(dots[1].dataset.round, '2');
      assert.equal(dots[1].dataset.score, '4.9');
      assert.equal(dots[1].classList.contains('is-best'), true, 'Round 2 (4.9) must carry is-best ring');
      assert.equal(dots[1].classList.contains('is-latest'), false);

      assert.equal(dots[2].dataset.round, '3');
      assert.equal(dots[2].dataset.score, '4.2');
      assert.equal(dots[2].classList.contains('is-latest'), true, 'Round 3 (newest) must carry is-latest highlight');
      assert.equal(dots[2].classList.contains('is-best'), false);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 10. Back vs Close navigation (all entry paths + CSS .hidden cascade) & option cancel toggles
// ---------------------------------------------------------------------------
results.push(
  runSuite('10. Back vs Close navigation (all entry paths + .hidden CSS) & option cancel toggles', () => {
    // Static CSS cascade check: inline <style> must enforce .hidden { display: none !important; }
    // after .vault-icon-btn / .vault-topbar / .vault-count-badge / .vault-menu-pop
    const htmlRaw = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const styleMatch = htmlRaw.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, 'inline <style> must exist');
    const styleCss = styleMatch[1];
    const iconBtnIdx = styleCss.indexOf('.vault-icon-btn {');
    const hiddenRuleIdx = styleCss.indexOf('.hidden {\n      display: none !important;');
    assert.ok(iconBtnIdx > -1, '.vault-icon-btn rule must exist');
    assert.ok(hiddenRuleIdx > iconBtnIdx, '.hidden { display: none !important; } must appear after .vault-icon-btn in <style>');

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const modal = document.getElementById('recipe-vault-modal');
      const backBtn = document.getElementById('vault-back-btn');

      // A. List view: back button hidden, navigateVaultBack() must NOT close dialog; closeRecipeVaultModal() closes it
      vm.runInContext(`openRecipeVaultModal()`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'list');
      assert.equal(backBtn.classList.contains('hidden'), true, 'list view must hide back button');

      // A2. Process filter pill toggle-off: initial aria-pressed, click 水洗 -> active & filtered; click 水洗 again -> back to 全部
      const pills = document.querySelectorAll('#vault-process-pills .process-pill');
      const allPill = pills[0];
      const washedPill = pills[1];
      assert.equal(allPill.getAttribute('aria-pressed'), 'true', '全部 pill starts aria-pressed=true');
      assert.equal(washedPill.getAttribute('aria-pressed'), 'false', '水洗 pill starts aria-pressed=false');

      const totalCardsBefore = document.querySelectorAll('#beans-list-container [data-bean-card]').length;
      vm.runInContext(`selectVaultProcessFilter('水洗')`, ctx);
      assert.equal(document.getElementById('vault-filter-process').value, '水洗');
      assert.equal(washedPill.classList.contains('active'), true);
      assert.equal(washedPill.getAttribute('aria-pressed'), 'true');
      assert.equal(allPill.classList.contains('active'), false);
      assert.equal(allPill.getAttribute('aria-pressed'), 'false');
      const washedCardsCount = document.querySelectorAll('#beans-list-container [data-bean-card]').length;
      assert.ok(washedCardsCount > 0 && washedCardsCount < totalCardsBefore, '水洗 filter must narrow list');

      // Click 水洗 a second time -> cancels back to 全部
      vm.runInContext(`selectVaultProcessFilter('水洗')`, ctx);
      assert.equal(document.getElementById('vault-filter-process').value, '', '2nd click on 水洗 must reset filter value to empty');
      assert.equal(washedPill.classList.contains('active'), false, '2nd click on 水洗 must remove active class');
      assert.equal(washedPill.getAttribute('aria-pressed'), 'false', '2nd click on 水洗 must set aria-pressed=false');
      assert.equal(allPill.classList.contains('active'), true, '2nd click on 水洗 must reactivate 全部');
      assert.equal(allPill.getAttribute('aria-pressed'), 'true', '2nd click on 水洗 must set 全部 aria-pressed=true');
      assert.equal(document.querySelectorAll('#beans-list-container [data-bean-card]').length, totalCardsBefore, '2nd click on 水洗 must restore full bean list');

      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.open, true, 'navigateVaultBack() on list view must NOT close dialog');
      assert.equal(modal.dataset.view, 'list');

      // List view with add-bean drawer open -> navigateVaultBack() closes drawer, keeps dialog open
      vm.runInContext(`toggleBeanCreatorDrawer(true)`, ctx);
      assert.equal(document.getElementById('bean-creator-card').classList.contains('hidden'), false);
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(document.getElementById('bean-creator-card').classList.contains('hidden'), true, 'back must close open creator drawer');
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'list');

      // B. List -> Detail -> Back returns to list & dialog stays open
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb')`, ctx);
      assert.equal(modal.dataset.view, 'detail');
      assert.equal(backBtn.classList.contains('hidden'), false, 'detail view must show back button');

      // Detail with edit drawer open -> 1st back closes drawer (stays detail), 2nd back returns to list
      vm.runInContext(`editBeanProfile('bean_default_pink_bomb')`, ctx);
      assert.equal(document.getElementById('bean-creator-card').classList.contains('hidden'), false);
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(document.getElementById('bean-creator-card').classList.contains('hidden'), true);
      assert.equal(modal.dataset.view, 'detail', '1st back from detail with edit drawer stays on detail');
      assert.equal(modal.open, true);

      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.dataset.view, 'list', 'back from detail must return to list');
      assert.equal(modal.open, true, 'back from detail must keep dialog open');
      assert.equal(backBtn.classList.contains('hidden'), true, 'back button hidden again on list');

      // C. Detail -> Record -> Back returns to detail -> Back returns to list -> Close closes dialog
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb'); openRecordViewForCurrentBean();`, ctx);
      assert.equal(modal.dataset.view, 'record');
      assert.equal(backBtn.classList.contains('hidden'), false);
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.dataset.view, 'detail', 'back from record must return to detail');
      assert.equal(modal.open, true, 'back from record must keep dialog open');
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.dataset.view, 'list');
      assert.equal(modal.open, true);
      vm.runInContext(`closeRecipeVaultModal()`, ctx);
      assert.equal(modal.open, false, 'close button must close dialog');

      // D. L1 direct entry -> detail -> back returns to list (dialog stays open) -> close closes dialog
      vm.runInContext(`openBeanDetail('bean_default_alishan')`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'detail');
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.open, true, 'back from L1-opened detail must return to list without closing');
      assert.equal(modal.dataset.view, 'list');
      vm.runInContext(`closeRecipeVaultModal()`, ctx);
      assert.equal(modal.open, false);

      // E. Post-brew sheet: cancel closes entire sheet; submit -> detail -> back returns to list
      vm.runInContext(`openPostBrewRecordSheet(200)`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.posture, 'postbrew-sheet');
      assert.equal(document.getElementById('vault-topbar').classList.contains('hidden'), true);
      vm.runInContext(`cancelRecordForm()`, ctx);
      assert.equal(modal.open, false, 'post-brew sheet close must close entire sheet');

      vm.runInContext(`openPostBrewRecordSheet(205); toggleRecordTaste('剛好'); submitUnifiedBrewRecord();`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.posture, 'vault');
      assert.equal(modal.dataset.view, 'detail');
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.open, true, 'back after post-brew submit must return to list without closing');
      assert.equal(modal.dataset.view, 'list');

      // Native dialog cancel event (Esc): steps back detail -> list -> close
      vm.runInContext(`openBeanDetail('bean_default_alishan')`, ctx);
      const fireCancel = () => {
        modal.dispatchEvent({ type: 'cancel', cancelable: true, preventDefault() {} });
      };
      fireCancel();
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'list', 'native cancel from detail must step back to list');
      fireCancel();
      assert.equal(modal.open, false, 'native cancel from list must close dialog');

      // F. Record form taste, flavor & mouthfeel tags: click twice cancels both state and UI/aria-pressed
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb'); openRecordViewForCurrentBean();`, ctx);

      // Taste tag (太酸)
      const sourBtn = document.querySelectorAll('#record-taste-grid .record-taste-btn')[0];
      vm.runInContext(`toggleRecordTaste('太酸')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], ['太酸']);
      assert.equal(sourBtn.classList.contains('active'), true);
      assert.equal(sourBtn.getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordTaste('太酸')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], [], '2nd click on 太酸 must clear tasteTags');
      assert.equal(sourBtn.classList.contains('active'), false);
      assert.equal(sourBtn.getAttribute('aria-pressed'), 'false');

      // Taste tag (剛好)
      const goodBtn = document.querySelectorAll('#record-taste-grid .record-taste-btn')[5];
      vm.runInContext(`toggleRecordTaste('剛好')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], ['剛好']);
      assert.equal(goodBtn.getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordTaste('剛好')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.tasteTags`, ctx)], [], '2nd click on 剛好 must clear tasteTags');
      assert.equal(goodBtn.classList.contains('active'), false);
      assert.equal(goodBtn.getAttribute('aria-pressed'), 'false');

      // Flavor tag (明亮果酸)
      const flavorBtn = document.querySelectorAll('#record-flavor-picker button')[0];
      vm.runInContext(`toggleRecordFlavorTag(document.querySelectorAll('#record-flavor-picker button')[0], '明亮果酸')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.flavorTags`, ctx)], ['明亮果酸']);
      assert.equal(flavorBtn.classList.contains('active'), true);
      assert.equal(flavorBtn.getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordFlavorTag(document.querySelectorAll('#record-flavor-picker button')[0], '明亮果酸')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.flavorTags`, ctx)], [], '2nd click on 明亮果酸 must clear flavorTags');
      assert.equal(flavorBtn.classList.contains('active'), false);
      assert.equal(flavorBtn.getAttribute('aria-pressed'), 'false');

      // Mouthfeel tag (絲滑柔順)
      const mouthBtn = document.querySelectorAll('#record-mouthfeel-picker button')[0];
      vm.runInContext(`toggleRecordMouthfeelTag(document.querySelectorAll('#record-mouthfeel-picker button')[0], '絲滑柔順')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.mouthfeelTags`, ctx)], ['絲滑柔順']);
      assert.equal(mouthBtn.classList.contains('active'), true);
      assert.equal(mouthBtn.getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordMouthfeelTag(document.querySelectorAll('#record-mouthfeel-picker button')[0], '絲滑柔順')`, ctx);
      assert.deepEqual([...vm.runInContext(`recordFormState.mouthfeelTags`, ctx)], [], '2nd click on 絲滑柔順 must clear mouthfeelTags');
      assert.equal(mouthBtn.classList.contains('active'), false);
      assert.equal(mouthBtn.getAttribute('aria-pressed'), 'false');

      // Manual record opened from list (no bean) -> back returns to list & keeps dialog open
      vm.runInContext(`saveBeansToStorage([]); openUnifiedRecordForm({ mode: 'manual', beanId: null });`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'record');
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.open, true, 'back from list-entered record must return to list without closing');
      assert.equal(modal.dataset.view, 'list');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 11. Vault top-right ... menu: CSS .hidden precedence, toggle open/close, outside click, Esc & aria-expanded sync
// ---------------------------------------------------------------------------
results.push(
  runSuite('11. Vault top-right ... menu: toggle open/close, outside click, Esc only closes menu & aria-expanded sync', () => {
    // Static CSS check: .hidden { display: none !important; } must override .vault-menu-pop { display: flex; }
    const htmlRaw = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const styleMatch = htmlRaw.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, 'inline <style> must exist');
    const styleCss = styleMatch[1];
    assert.match(styleCss, /\.hidden\s*\{\s*display:\s*none\s*!important;\s*\}/, '.hidden must enforce display: none !important');
    const menuPopBlock = styleCss.match(/\.vault-menu-pop\s*\{[^}]*\}/);
    assert.ok(menuPopBlock, '.vault-menu-pop rule must exist');
    assert.doesNotMatch(menuPopBlock[0], /display\s*:[^;]*!important/, '.vault-menu-pop must NOT use !important on display');
    assert.match(
      htmlRaw,
      /<div id="vault-more-wrap"[^>]*>[\s\S]*?<button[^>]*id="vault-more-btn"[\s\S]*?<div id="vault-more-menu"[^>]*><\/div>\s*<\/div>/,
      '#vault-more-wrap must wrap both #vault-more-btn and #vault-more-menu'
    );

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const modal = document.getElementById('recipe-vault-modal');
      const moreWrap = document.getElementById('vault-more-wrap');
      const moreBtn = document.getElementById('vault-more-btn');
      const moreMenu = document.getElementById('vault-more-menu');
      const scrollBody = document.getElementById('vault-scroll-body');
      assert.ok(modal && moreWrap && moreBtn && moreMenu && scrollBody, 'vault menu elements must exist');
      // _seedFromHtml indexes flat nodes; mirror real HTML nesting for contains() checks
      moreWrap.appendChild(moreBtn);
      moreWrap.appendChild(moreMenu);

      const clickMoreBtn = () => {
        vm.runInContext(`toggleVaultMoreMenu({ stopPropagation() {} })`, ctx);
      };
      const pressEsc = () => {
        document.dispatchEvent({
          type: 'keydown',
          key: 'Escape',
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
        });
      };
      const fireCancel = () => {
        modal.dispatchEvent({ type: 'cancel', cancelable: true, preventDefault() {} });
      };

      // Open bean detail view -> initial state: menu hidden, aria-expanded="false"
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb')`, ctx);
      assert.equal(modal.open, true);
      assert.equal(modal.dataset.view, 'detail');
      assert.equal(moreMenu.classList.contains('hidden'), true, 'menu must start hidden');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'aria-expanded must start false');

      // 1) Click ... to open -> menu visible, aria-expanded="true", detail actions rendered
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false, 'clicking ... must open menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'true', 'opening menu must set aria-expanded=true');
      assert.match(moreMenu.innerHTML, /編輯豆款資料/, 'detail menu must include 編輯豆款資料');
      assert.match(moreMenu.innerHTML, /匯出豆架備份/, 'detail menu must include 匯出豆架備份');
      assert.match(moreMenu.innerHTML, /刪除這支豆款/, 'detail menu must include 刪除這支豆款');

      // 2) Click ... again to close -> menu hidden, aria-expanded="false"
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), true, 'clicking ... again must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'closing menu must set aria-expanded=false');

      // 3) Click inside menu container keeps it open; click outside closes menu & syncs aria-expanded
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false);
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'true');
      document.dispatchEvent({ type: 'click', target: moreMenu });
      assert.equal(moreMenu.classList.contains('hidden'), false, 'clicking inside menu wrapper must not dismiss menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'true');

      document.dispatchEvent({ type: 'click', target: scrollBody });
      assert.equal(moreMenu.classList.contains('hidden'), true, 'clicking outside menu must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'outside click must sync aria-expanded=false');
      assert.equal(modal.open, true, 'outside click inside modal must keep Bean Shelf open');
      assert.equal(modal.dataset.view, 'detail', 'outside click must keep current detail view');

      // 4) Native dialog cancel (Esc) while menu open on detail -> closes ONLY menu, keeps detail & dialog open
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false);
      fireCancel();
      assert.equal(moreMenu.classList.contains('hidden'), true, 'native cancel must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'native cancel must sync aria-expanded=false');
      assert.equal(modal.open, true, 'native cancel with menu open must NOT close Bean Shelf');
      assert.equal(modal.dataset.view, 'detail', 'native cancel with menu open must stay on detail view');

      // 5) Keydown Escape while menu open on detail -> closes ONLY menu (and synchronous cancel must not double-step)
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false);
      pressEsc();
      fireCancel();
      assert.equal(moreMenu.classList.contains('hidden'), true, 'Esc must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'Esc must sync aria-expanded=false');
      assert.equal(modal.open, true, 'Esc with menu open must NOT close Bean Shelf');
      assert.equal(modal.dataset.view, 'detail', 'Esc with menu open must NOT leave detail view');

      // 6) Selecting a menu item (editBeanProfile) closes menu & syncs aria-expanded
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false);
      vm.runInContext(`editBeanProfile('bean_default_pink_bomb')`, ctx);
      assert.equal(moreMenu.classList.contains('hidden'), true, 'choosing menu item must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'choosing menu item must sync aria-expanded=false');
      vm.runInContext(`cancelEditBeanProfile()`, ctx);

      // 7) List view: Esc with menu open closes ONLY menu (does NOT close Bean Shelf); 2nd Esc closes Bean Shelf
      vm.runInContext(`navigateVaultBack()`, ctx);
      assert.equal(modal.dataset.view, 'list');
      clickMoreBtn();
      assert.equal(moreMenu.classList.contains('hidden'), false);
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'true');
      assert.match(moreMenu.innerHTML, /匯出豆架備份/);
      assert.match(moreMenu.innerHTML, /匯入豆架備份/);
      assert.match(moreMenu.innerHTML, /顯示全部咖啡豆/);

      pressEsc();
      assert.equal(moreMenu.classList.contains('hidden'), true, 'Esc on list view must close menu');
      assert.equal(moreBtn.getAttribute('aria-expanded'), 'false', 'Esc on list view must sync aria-expanded=false');
      assert.equal(modal.open, true, 'Esc with menu open on list view must NOT close Bean Shelf');
      assert.equal(modal.dataset.view, 'list');

      pressEsc();
      assert.equal(modal.open, false, '2nd Esc on list view after menu closed must close Bean Shelf');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 12. Focus management: opening Bean Shelf / record view must NOT auto-focus inputs (no mobile keyboard pop)
// ---------------------------------------------------------------------------
results.push(
  runSuite('12. Focus management: list & record views avoid auto-focusing inputs/selects/textareas; detail focuses back button', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const INPUT_TAGS = new Set(['INPUT', 'SELECT', 'TEXTAREA']);
      const assertNotFormControl = (label) => {
        const el = document.activeElement;
        assert.ok(el, `${label}: activeElement should be set`);
        assert.notEqual(el.id, 'vault-search-input', `${label}: must NOT focus vault-search-input`);
        assert.equal(
          INPUT_TAGS.has(el.tagName),
          false,
          `${label}: must NOT focus form input/select/textarea (got <${el.tagName} id="${el.id}">)`
        );
      };

      // 1) Open Bean Shelf (list view) -> focus non-input heading (#vault-modal-title with tabindex="-1")
      vm.runInContext(`openRecipeVaultModal()`, ctx);
      assertNotFormControl('list view open');
      assert.equal(document.activeElement.id, 'vault-modal-title');
      assert.equal(document.getElementById('vault-modal-title').getAttribute('tabindex'), '-1');

      // Search bar still works when user explicitly focuses & types into it
      const searchEl = document.getElementById('vault-search-input');
      searchEl.focus();
      assert.equal(document.activeElement, searchEl, 'explicit focus on search input still works');
      vm.runInContext(`document.getElementById('vault-search-input').value = '粉紅炸彈'; renderBeansList();`, ctx);
      const filteredHtml = document.getElementById('beans-list-container')?.innerHTML || '';
      assert.match(filteredHtml, /粉紅炸彈/);
      assert.doesNotMatch(filteredHtml, /阿里山/);
      vm.runInContext(`document.getElementById('vault-search-input').value = ''; renderBeansList();`, ctx);

      // 2) Detail view -> focuses back button (#vault-back-btn)
      vm.runInContext(`openBeanDetail('bean_default_pink_bomb')`, ctx);
      assertNotFormControl('detail view');
      assert.equal(document.activeElement.id, 'vault-back-btn');

      // 3) Manual record view from detail -> focuses non-input (#vault-back-btn)
      vm.runInContext(`openRecordViewForCurrentBean()`, ctx);
      assertNotFormControl('manual record view');
      assert.equal(document.activeElement.id, 'vault-back-btn');

      // 4) Navigate back: record -> detail -> list keeps focus on non-input elements
      vm.runInContext(`navigateVaultBack()`, ctx);
      assertNotFormControl('back to detail');
      assert.equal(document.activeElement.id, 'vault-back-btn');

      vm.runInContext(`navigateVaultBack()`, ctx);
      assertNotFormControl('back to list');
      assert.equal(document.activeElement.id, 'vault-modal-title');

      // 5) Post-brew bottom sheet (with beans) -> focuses non-input heading (#record-form-heading with tabindex="-1")
      vm.runInContext(`openPostBrewRecordSheet(210)`, ctx);
      assertNotFormControl('postbrew sheet with beans');
      assert.equal(document.activeElement.id, 'record-form-heading');
      assert.equal(document.getElementById('record-form-heading').getAttribute('tabindex'), '-1');

      // 6) Post-brew bottom sheet (0 beans, mini creator auto-open) -> still must NOT auto-focus #record-mini-bean-name
      vm.runInContext(`saveBeansToStorage([]); openPostBrewRecordSheet(195);`, ctx);
      assert.equal(document.getElementById('record-mini-bean-box')?.classList.contains('hidden'), false);
      assertNotFormControl('postbrew sheet with 0 beans');
      assert.equal(document.activeElement.id, 'record-form-heading');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 13. Real-device UI & Mid-brew Paused Adjustment Regressions (5 items)
// ---------------------------------------------------------------------------
results.push(
  runSuite('13. Real-device fixes: search icon padding, WCAG AA bean form, styled tags, trend SVG chart & paused param lock', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    // (1) Bean shelf search icon padding & 360px-safe box sizing
    assert.match(html, /\.shelf-search-icon\s*\{[\s\S]*?left:\s*13px;[\s\S]*?width:\s*16px;/, 'search icon must have explicit left inset (13px) and 16px width');
    assert.match(html, /\.shelf-search-input\s*\{[\s\S]*?box-sizing:\s*border-box;[\s\S]*?padding:\s*8px 12px 8px 38px;/, 'search input must reserve >=38px left padding and border-box');
    assert.match(html, /<svg class="shelf-search-icon"[\s\S]*?<input type="search" id="vault-search-input"/, 'search box must use .shelf-search-icon instead of missing Tailwind left-3');

    // (2) Add-bean form explicit light contrast & WCAG AA (>= 4.5:1)
    const tokenVal = (name) => {
      const m = html.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`));
      assert.ok(m, `CSS token --${name} must exist`);
      return m[1];
    };
    const relLum = (hex) => {
      const [r, g, b] = hex.slice(1).match(/../g).map((c) => {
        const v = parseInt(c, 16) / 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrastRatio = (a, b) => {
      const l1 = relLum(a);
      const l2 = relLum(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const bgHex = tokenVal('bg');
    const surfaceHex = tokenVal('surface');
    const inkHex = tokenVal('ink');
    const textSubHex = tokenVal('text-sub');
    assert.ok(contrastRatio(inkHex, bgHex) >= 4.5, 'input text --ink on --bg must meet WCAG AA >= 4.5:1');
    assert.ok(contrastRatio(textSubHex, bgHex) >= 4.5, 'placeholder --text-sub on --bg must meet WCAG AA >= 4.5:1');
    assert.ok(contrastRatio(inkHex, surfaceHex) >= 4.5, 'option text --ink on --surface must meet WCAG AA >= 4.5:1');
    assert.ok(contrastRatio(bgHex, inkHex) >= 4.5, 'submit button --bg on --ink must meet WCAG AA >= 4.5:1');
    assert.match(html, /\.bean-creator-field\s*\{[\s\S]*?background-color:\s*var\(--bg\);[\s\S]*?color:\s*var\(--ink\);[\s\S]*?color-scheme:\s*light;/, 'bean creator inputs/selects must set explicit light colors');
    assert.match(html, /\.bean-creator-field::placeholder\s*\{[\s\S]*?color:\s*var\(--text-sub\);[\s\S]*?opacity:\s*1;/, 'bean creator placeholder must use WCAG AA --text-sub');
    assert.match(html, /\.bean-creator-field option\s*\{[\s\S]*?background-color:\s*var\(--surface\);[\s\S]*?color:\s*var\(--ink\);/, 'bean creator select options must be readable');
    assert.match(html, /\.bean-creator-submit\s*\{[\s\S]*?background-color:\s*var\(--ink\);[\s\S]*?color:\s*var\(--bg\);/, 'bean creator submit button must use explicit --bg on --ink');

    // (3) Flavor & mouthfeel CSS visual distinction (zero emoji) + toggle select/deselect
    assert.match(html, /\.tag-swatch-flavor\s*\{[\s\S]*?border-radius:\s*var\(--radius-pill\);/, 'flavor tags must use circular dot swatch');
    assert.match(html, /\.tag-swatch-mouthfeel\s*\{[\s\S]*?transform:\s*rotate\(45deg\);/, 'mouthfeel tags must use rotated diamond shape to distinguish from flavor');
    assert.match(html, /\.record-soft-tag-btn\.active \.tag-check-mark::after\s*\{/, 'selected tag must render pure-CSS checkmark indicator');

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const emojiRe = /\p{Extended_Pictographic}/u;

      const flavorPickerHtml = (html.match(/id="record-flavor-picker"[\s\S]*?<\/div>/) || [''])[0];
      const mouthPickerHtml = (html.match(/id="record-mouthfeel-picker"[\s\S]*?<\/div>/) || [''])[0];
      assert.equal((flavorPickerHtml.match(/tag-swatch-flavor/g) || []).length, 8, 'all 8 flavor tags must have CSS dot swatch');
      assert.equal((flavorPickerHtml.match(/tag-check-mark/g) || []).length, 8, 'all 8 flavor tags must have CSS check mark');
      assert.equal(emojiRe.test(flavorPickerHtml), false, 'flavor picker must not contain emoji');
      assert.equal((mouthPickerHtml.match(/tag-swatch-mouthfeel/g) || []).length, 8, 'all 8 mouthfeel tags must have CSS diamond swatch');
      assert.equal((mouthPickerHtml.match(/tag-check-mark/g) || []).length, 8, 'all 8 mouthfeel tags must have CSS check mark');
      assert.equal(emojiRe.test(mouthPickerHtml), false, 'mouthfeel picker must not contain emoji');

      const flavorBtns = document.querySelectorAll('button[data-flavor-tag]');
      const mouthBtns = document.querySelectorAll('button[data-mouthfeel]');
      assert.equal(flavorBtns.length, 8, '8 flavor tag buttons');
      assert.equal(mouthBtns.length, 8, '8 mouthfeel tag buttons');
      for (const btn of flavorBtns) {
        assert.ok(btn.classList.contains('record-flavor-tag-btn'), 'flavor tag must have group class');
      }
      for (const btn of mouthBtns) {
        assert.ok(btn.classList.contains('record-mouthfeel-tag-btn'), 'mouthfeel tag must have group class');
      }

      // Toggle select & deselect
      vm.runInContext(`openUnifiedRecordForm({ mode: 'manual' });`, ctx);
      vm.runInContext(`toggleRecordFlavorTag(document.querySelectorAll('button[data-flavor-tag]')[0], '明亮果酸')`, ctx);
      assert.equal(flavorBtns[0].classList.contains('active'), true);
      assert.equal(flavorBtns[0].getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordFlavorTag(document.querySelectorAll('button[data-flavor-tag]')[0], '明亮果酸')`, ctx);
      assert.equal(flavorBtns[0].classList.contains('active'), false);
      assert.equal(flavorBtns[0].getAttribute('aria-pressed'), 'false');

      vm.runInContext(`toggleRecordMouthfeelTag(document.querySelectorAll('button[data-mouthfeel]')[1], '醇厚飽滿')`, ctx);
      assert.equal(mouthBtns[1].classList.contains('active'), true);
      assert.equal(mouthBtns[1].getAttribute('aria-pressed'), 'true');
      vm.runInContext(`toggleRecordMouthfeelTag(document.querySelectorAll('button[data-mouthfeel]')[1], '醇厚飽滿')`, ctx);
      assert.equal(mouthBtns[1].classList.contains('active'), false);
      assert.equal(mouthBtns[1].getAttribute('aria-pressed'), 'false');

      // (4) Score trend mini-chart: 0 cups, 1 cup, 3 cups
      const trendBeans = [
        { id: 'trend_0', name: '零杯豆', country: '衣索比亞', process: '水洗', roastLevel: 'light', methodRatings: [] },
        {
          id: 'trend_1',
          name: '一杯豆',
          country: '肯亞',
          process: '水洗',
          roastLevel: 'light',
          methodRatings: [{ id: 'r1', methodKey: 'four_six', rating: 4.3, date: '2026-12-01' }],
        },
        {
          id: 'trend_3',
          name: '三杯豆',
          country: '巴拿馬',
          process: '日曬',
          roastLevel: 'light',
          methodRatings: [
            { id: 'r3_new', methodKey: 'four_six', rating: 4.4, date: '2026-12-03' },
            { id: 'r3_best', methodKey: 'four_six', rating: 4.8, date: '2026-12-02' },
            { id: 'r3_old', methodKey: 'four_six', rating: 3.6, date: '2026-12-01' },
          ],
        },
      ];
      vm.runInContext(`saveBeansToStorage(${JSON.stringify(trendBeans)}); openRecipeVaultModal();`, ctx);

      // 0 cups
      vm.runInContext(`openBeanDetail('trend_0')`, ctx);
      const detail0 = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(detail0, /detail-trend-empty/, '0-cup bean must render honest empty trend state');
      assert.doesNotMatch(detail0, /detail-trend-svg/, '0-cup bean must not render chart SVG');

      // 1 cup
      vm.runInContext(`openBeanDetail('trend_1')`, ctx);
      const detail1 = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(detail1, /detail-trend-svg/, '1-cup bean must render chart SVG');
      assert.doesNotMatch(detail1, /<polyline/, '1-cup bean must not fabricate a trend polyline');
      assert.match(detail1, /4\.3/, '1-cup bean must display exact score 4.3');
      assert.match(detail1, /已記錄 1 杯/, '1-cup bean must explain 1-cup state');

      // 3 cups
      vm.runInContext(`openBeanDetail('trend_3')`, ctx);
      const detail3 = document.getElementById('bean-detail-content')?.innerHTML || '';
      assert.match(detail3, /<polyline class="detail-trend-line"/, '3-cup bean must render trend polyline');
      assert.match(detail3, /detail-trend-best-ring/, '3-cup bean must highlight best score ring');
      assert.match(detail3, /左舊 → 右新/, '3-cup bean must label chronological direction');
      assert.match(detail3, />5<\/text>[\s\S]*?>3<\/text>[\s\S]*?>1<\/text>/, '3-cup bean must show honest 1-5 Y-axis ticks');
      assert.match(detail3, />3\.6<\/text>[\s\S]*?>4\.8<\/text>[\s\S]*?>4\.4<\/text>/, '3-cup bean must label exact per-cup scores in chronological order');
      vm.runInContext(`closeRecipeVaultModal()`, ctx);

      // (5) Start brew -> pause -> params stay LOCKED (incl. paused); only reset + restart unlocks
      vm.runInContext(`resetDefaults();`, ctx);
      const beforeSteps = vm.runInContext(`JSON.parse(JSON.stringify(currentStepsCache))`, ctx);
      assert.ok(beforeSteps.length >= 3, 'four_six default should have >= 3 steps');
      const step0Before = beforeSteps[0];
      const totalWaterBefore = beforeSteps[beforeSteps.length - 1].cumulative;
      const stateBefore = vm.runInContext(
        `JSON.stringify({dose: state.dose, method: state.method, roast: state.roast, flavor: state.flavor, dripper: state.dripper, brewMode: state.brewMode, tempAdjust: state.tempAdjust, ratioAdjust: state.ratioAdjust, customGrind: state.customGrind, isCustomSteps: state.isCustomSteps})`,
        ctx
      );

      // Paused-adjust machinery must be gone entirely
      assert.equal(vm.runInContext(`typeof applyPausedMidBrewRecalc`, ctx), 'undefined');
      assert.equal(vm.runInContext(`typeof brewSessionLockedSteps`, ctx), 'undefined');
      assert.doesNotMatch(html, /暫停後可調整|暫停後才能改|已暫停：可調整/);

      // Start brewing now on the live clock
      const t0 = vm.runInContext(`getBrewClockNowMs()`, ctx);
      vm.runInContext(`startBrewTimerNow(${t0});`, ctx);
      assert.equal(vm.runInContext(`timerRunning`, ctx), true);
      assert.equal(vm.runInContext(`isBrewParamLocked()`, ctx), true, 'running brew must lock params');
      assert.equal(document.body.classList.contains('timer-params-locked'), true, 'running timer must lock params');
      assert.equal(document.getElementById('bottom-lock-hint')?.getAttribute('data-lock-state'), 'locked');

      // Param changes while RUNNING are blocked too (no auto-reset, no partial apply)
      vm.runInContext(`onDoseCommit(18); selectMethod('hoffmann');`, ctx);
      assert.equal(vm.runInContext(`state.dose`, ctx), 15, 'running: dose change must be blocked');
      assert.equal(vm.runInContext(`state.method`, ctx), 'four_six', 'running: method change must be blocked');
      assert.equal(vm.runInContext(`timerRunning`, ctx), true, 'blocked change must not reset/stop the timer');

      // Advance past step 0 (e.g. step0.endSec + 15s)
      const pauseSec = step0Before.endSec + 15;
      vm.runInContext(`tickBrewClock(${t0} + ${pauseSec} * 1000);`, ctx);
      assert.equal(vm.runInContext(`timerSeconds`, ctx), pauseSec);

      // Pause & close Zen mode back to main screen: params must STAY locked
      vm.runInContext(`toggleTimer(); closeZenBaristaMode();`, ctx);
      assert.equal(vm.runInContext(`timerRunning`, ctx), false);
      assert.equal(vm.runInContext(`isBrewParamLocked()`, ctx), true, 'paused brew must stay locked');
      assert.equal(document.body.classList.contains('timer-params-locked'), true, 'paused state must keep params locked');
      const lockedNodes = document.querySelectorAll('[data-timer-lock="true"]');
      assert.ok(lockedNodes.length > 0, 'timer-lock nodes must exist');
      for (const el of lockedNodes) {
        assert.equal(el.getAttribute('aria-disabled'), 'true', 'paused state must keep aria-disabled=true');
        if ('inert' in el) assert.equal(el.inert, true, 'paused state must keep inert=true');
      }
      assert.equal(document.getElementById('bottom-lock-hint')?.getAttribute('data-lock-state'), 'paused-locked');
      assert.match(document.getElementById('bottom-lock-hint-text')?.textContent || '', /已暫停：參數仍鎖定，要調整請先重設/);

      // Every param entry point is blocked while paused (incl. bypass routes)
      vm.runInContext(`
        onDoseCommit(18); onDoseInput(20); stepDose(1); stepCustomRatio(2); resetCustomRatio();
        quickTuneTemp(2); stepCustomTemp(1); resetCustomTemp(); onCustomGrindSelect('中細研磨'); resetCustomGrind();
        selectMethod('hoffmann'); selectRoast('dark'); selectFlavor('acid'); selectDripper('flat_wave');
        selectBrewMode('iced'); selectFourSixBackPours(1); applyOriginalMethodConfig(); recalculate();
        toggleCustomStepsMode(); resetToRecommendedSteps(); addCustomStep('pour'); removeCustomStep(0);
        onCustomStepAmountChange(0, 99); onCustomStepDurationChange(0, 99);
        applyCupScalerPreset(2); selectCupSizeMl(220); setHonestRangeParam('temp', 95);
        applyMoodMatch(); repeatLastRecipeAndBrew(); selectActiveBeanFromL1(null);
        resetDefaults(); resetParamsToDefault();
      `, ctx);
      assert.equal(vm.runInContext(`timerSeconds`, ctx), pauseSec, 'blocked changes must not reset the paused timer');
      assert.equal(vm.runInContext(`timerRunning`, ctx), false, 'blocked changes must not resume the timer');
      const stateAfter = vm.runInContext(
        `JSON.stringify({dose: state.dose, method: state.method, roast: state.roast, flavor: state.flavor, dripper: state.dripper, brewMode: state.brewMode, tempAdjust: state.tempAdjust, ratioAdjust: state.ratioAdjust, customGrind: state.customGrind, isCustomSteps: state.isCustomSteps})`,
        ctx
      );
      assert.equal(stateAfter, stateBefore, 'paused: no param state may change');
      const pausedSteps = vm.runInContext(`JSON.parse(JSON.stringify(currentStepsCache))`, ctx);
      assert.deepEqual(pausedSteps, beforeSteps, 'paused: steps must be untouched');
      assert.equal(pausedSteps[pausedSteps.length - 1].cumulative, totalWaterBefore);

      // Resume brewing -> still locked, continues from paused second, same total target
      vm.runInContext(`toggleTimer();`, ctx);
      assert.equal(vm.runInContext(`timerRunning`, ctx), true);
      assert.equal(document.body.classList.contains('timer-params-locked'), true, 'resumed timer must stay locked');
      assert.equal(vm.runInContext(`timerSeconds`, ctx), pauseSec, 'resume must continue from paused second');
      assert.match(document.getElementById('zen-total-water')?.textContent || '', new RegExp(`${totalWaterBefore}g`), 'Zen total target must be unchanged');

      // Pause again, then reset -> unlocks; only now may params change (restart path)
      vm.runInContext(`toggleTimer();`, ctx);
      assert.equal(document.body.classList.contains('timer-params-locked'), true, 'second pause must stay locked');
      vm.runInContext(`resetTimer();`, ctx);
      assert.equal(vm.runInContext(`isBrewParamLocked()`, ctx), false, 'reset must unlock params');
      assert.equal(document.body.classList.contains('timer-params-locked'), false);
      assert.equal(document.getElementById('bottom-lock-hint')?.getAttribute('data-lock-state'), 'idle');
      vm.runInContext(`onDoseCommit(18);`, ctx);
      assert.equal(vm.runInContext(`state.dose`, ctx), 18, 'after reset, dose change must apply for the restarted brew');
      vm.runInContext(`resetDefaults();`, ctx);
      assert.equal(vm.runInContext(`state.dose`, ctx), 15, 'cleanup: resetDefaults works while idle');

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
console.log(`PASS: All ${results.length} v2.15.0 Bean Shelf / Vault Merge suites passed (0 app errors)`);
