#!/usr/bin/env node
/**
 * BrewCraft Finetune B+ QA Test Suite
 *
 * Verifies every requirement of Micro-Tune B+:
 *   1. Roast -> Temp curves, moving range bands & original-locked preservation (Hoffmann/Matsuya/4:6)
 *   2. Roast -> Grind hint-only (no step shift) & Ratio invariance across roast & dose
 *   3. Dose -> Grind ratio thresholds (0.75/1.5 general, 0.67/2 immersion), ±1 cap, coarsest cap & extreme warnings
 *   4. Dose -> Time generic tail tiers (<=11 -15s, 12-22 base, 23-32 +30s, >=33 +45s, fixed bloom) & window hints
 *   5. Absolute custom value preservation (no offset drift, no 4:6 roast clear), diff badge & one-click restore
 *   6. Why-changed chips, 3-tier source labels & bean shelf feedback baseline (anti-double-deduction)
 *   7. Legacy saved params compatibility, iced brew linkage, brew lock & 360px layout/red-line checks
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

console.log('Running BrewCraft Finetune B+ test suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. Roast -> Temp & range bands across all 6 methods
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. Roast -> Temp curves, moving range bands & original-locked preservation', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      const roasts = ['light', 'medium_light', 'medium', 'medium_dark', 'dark'];

      const getTemps = (method) =>
        roasts.map((roast) =>
          vm.runInContext(
            `(() => {
              selectMethod(${JSON.stringify(method)});
              onDoseCommit(15);
              selectRoast(${JSON.stringify(roast)});
              const a = getMethodAnchor(state.method, state.roast, state.fourSixBackPours, state.dose);
              return JSON.stringify({ temp: parseInt(document.getElementById('param-temp').textContent, 10), range: a.tempRange });
            })()`,
            ctx
          )
        ).map((s) => JSON.parse(s));

      // three_stage & single_pour: 93/92/90/87/85 with moving ranges
      for (const m of ['three_stage', 'single_pour']) {
        const res = getTemps(m);
        assert.deepEqual(res.map((r) => r.temp), [93, 92, 90, 87, 85], `${m} temps`);
        assert.deepEqual(
          res.map((r) => r.range),
          [[91, 95], [90, 94], [88, 92], [85, 90], [83, 88]],
          `${m} temp ranges`
        );
      }

      // immersion: 94/93/92/90/88 with narrower span
      const imm = getTemps('immersion');
      assert.deepEqual(imm.map((r) => r.temp), [94, 93, 92, 90, 88], 'immersion temps');
      assert.deepEqual(
        imm.map((r) => r.range),
        [[92, 96], [91, 95], [90, 94], [88, 92], [86, 90]],
        'immersion temp ranges'
      );

      // four_six: unchanged 93/93/88/83/83
      const fsRes = getTemps('four_six');
      assert.deepEqual(fsRes.map((r) => r.temp), [93, 93, 88, 83, 83], 'four_six temps unchanged');

      // hoffmann: 96 across all roasts, fixed near-boil [96, 100] band (no per-roast moving range) + dark 15-25s instruction & NO out-of-band alert
      const hoff = getTemps('hoffmann');
      assert.deepEqual(hoff.map((r) => r.temp), [96, 96, 96, 96, 96], 'hoffmann base temp stays 96');
      assert.deepEqual(
        hoff.map((r) => r.range),
        [[96, 100], [96, 100], [96, 100], [96, 100], [96, 100]],
        'hoffmann temp ranges stay fixed at [96, 100] across all roasts'
      );
      for (const roast of roasts) {
        const check = JSON.parse(vm.runInContext(
          `(() => {
            selectMethod('hoffmann');
            onDoseCommit(15);
            selectRoast(${JSON.stringify(roast)});
            const barsHtml = document.getElementById('honest-range-bars-host')?.innerHTML || '';
            const tempSlice = barsHtml.split('data-range-item="ratio"')[0] || '';
            const sugItems = typeof getL1OutOfRangeSuggestions === 'function' ? getL1OutOfRangeSuggestions() : [];
            const tipText = document.getElementById('flavor-adjustment-tip')?.textContent || '';
            const srcText = getMethodAnchor('hoffmann', ${JSON.stringify(roast)}, state.fourSixBackPours, 15).tempSource;
            return JSON.stringify({
              temp: parseInt(document.getElementById('param-temp').textContent, 10),
              dotOut: tempSlice.includes('honest-range-dot is-out'),
              hasOutTag: tempSlice.includes('超出建議'),
              lastTempOut: Boolean(lastRangeOutStatus && lastRangeOutStatus.temp),
              sugCount: sugItems.length,
              tipText,
              srcText
            });
          })()`,
          ctx
        ));
        assert.equal(check.temp, 96, `hoffmann ${roast} default temp must be 96`);
        assert.equal(check.dotOut, false, `hoffmann ${roast} default dot must not be is-out`);
        assert.equal(check.hasOutTag, false, `hoffmann ${roast} default must not show 超出建議`);
        assert.equal(check.lastTempOut, false, `hoffmann ${roast} default lastRangeOutStatus.temp must be false`);
        assert.equal(check.sugCount, 0, `hoffmann ${roast} default must not trigger suggestion card`);
        if (roast === 'medium_dark') {
          assert.doesNotMatch(check.srcText, /中深焙/, 'hoffmann medium_dark must not fabricate separate wait instruction');
          assert.doesNotMatch(check.tipText, /15–25/, 'hoffmann medium_dark tip must not fabricate 15-25s instruction');
        }
      }
      // Verify custom temp on hoffmann: 98 inside [96,100] -> not out; 95 outside -> is-out
      const hoffCustomCheck = JSON.parse(vm.runInContext(
        `(() => {
          selectMethod('hoffmann');
          selectRoast('dark');
          setHonestRangeParam('temp', 98);
          const html98 = (document.getElementById('honest-range-bars-host')?.innerHTML || '').split('data-range-item="ratio"')[0] || '';
          const in98Out = html98.includes('honest-range-dot is-out') || html98.includes('超出建議');
          setHonestRangeParam('temp', 95);
          const html95 = (document.getElementById('honest-range-bars-host')?.innerHTML || '').split('data-range-item="ratio"')[0] || '';
          const out95Out = html95.includes('honest-range-dot is-out');
          const out95Tag = html95.includes('超出建議');
          const out95Status = Boolean(lastRangeOutStatus && lastRangeOutStatus.temp);
          resetCustomTemp();
          return JSON.stringify({ in98Out, out95Out, out95Tag, out95Status });
        })()`,
        ctx
      ));
      assert.equal(hoffCustomCheck.in98Out, false, 'hoffmann custom 98°C inside [96,100] must not be is-out');
      assert.equal(hoffCustomCheck.out95Out, true, 'hoffmann custom 95°C outside [96,100] must be is-out');
      assert.equal(hoffCustomCheck.out95Tag, true, 'hoffmann custom 95°C outside [96,100] must show 超出建議');
      assert.equal(hoffCustomCheck.out95Status, true, 'hoffmann custom 95°C outside [96,100] must set lastRangeOutStatus.temp');

      const hoffDarkBars = document.getElementById('honest-range-bars-host')?.innerHTML || '';
      const hoffDarkChips = document.getElementById('finetune-why-chips')?.innerHTML || '';
      assert.match(hoffDarkBars, /沸騰後等 15–25s/, 'hoffmann dark must display 15-25s instruction in range bar');
      assert.match(hoffDarkChips, /沸騰後等 15–25s/, 'hoffmann dark must display 15-25s instruction in why chips');
      assert.doesNotMatch(hoffDarkBars, /超出常見範圍/, 'untouched hoffmann dark default must not trigger red out-of-range alert');

      // matsuya: 96 across all roasts + dark caution
      const mat = getTemps('matsuya');
      assert.deepEqual(mat.map((r) => r.temp), [96, 96, 96, 96, 96], 'matsuya temp stays 96');
      assert.match(document.getElementById('finetune-why-chips')?.innerHTML || '', /深焙慎選/, 'matsuya dark must display deep roast caution');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Dose -> Grind thresholds, ±1 cap, coarsest cap & extreme warnings
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Dose -> Grind thresholds, ±1 cap, coarsest cap & 8g/40g/50g extreme warnings', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      const evalCase = (method, roast, dose) =>
        vm.runInContext(
          `(() => {
            selectMethod(${JSON.stringify(method)});
            selectRoast(${JSON.stringify(roast)});
            onDoseCommit(${dose});
            return {
              grind: state.effectiveGrind,
              ratio: parseFloat(document.getElementById('param-ratio').textContent.replace('1:', '')),
              water: parseInt(document.getElementById('param-water').textContent, 10),
              totalSec: totalBrewSeconds,
              bloomSec: currentStepsCache[0]?.durationSec,
              chips: document.getElementById('finetune-why-chips')?.textContent || '',
              basis: document.getElementById('finetune-basis-list')?.textContent || '',
              bars: document.getElementById('honest-range-bars-host')?.textContent || '',
              waterNote: document.getElementById('param-water-note')?.textContent || '',
            };
          })()`,
          ctx
        );

      // three_stage (orig 15g, base 中度研磨): 10g->中細, 15g->中度, 20g->中度, 30g->中粗 (+1), 50g->偏粗 (+2)
      assert.equal(evalCase('three_stage', 'medium', 10).grind, '中細研磨');
      assert.equal(evalCase('three_stage', 'medium', 15).grind, '中度研磨');
      assert.equal(evalCase('three_stage', 'medium', 20).grind, '中度研磨');
      assert.equal(evalCase('three_stage', 'medium', 30).grind, '中粗研磨');
      const ts50 = evalCase('three_stage', 'medium', 50);
      assert.equal(ts50.grind, '偏粗研磨', '50g three_stage must coarsen grind shift by +2');
      assert.equal(ts50.ratio, 15, 'ratio invariant at 50g');
      assert.equal(ts50.water, 750, 'water scales proportionally at 50g');
      assert.match(ts50.chips, /拆段|分兩壺/, '50g must warn to split pour or split pot');
      assert.doesNotMatch(ts50.chips, /封頂|尾段/, 'v2.19.4: 50g chips collapsed to one warn chip');
      assert.match(ts50.basis, /最多兩階/, '50g grind cap explanation kept in basis list');
      assert.match(ts50.basis, /尾段 \+45s/, '50g tail time instruction kept in basis list');
      assert.match(ts50.waterNote, /1:15/, '50g must preserve ratio display');

      // 8g thin bed warning
      const ts8 = evalCase('three_stage', 'medium', 8);
      assert.equal(ts8.grind, '中細研磨');
      assert.equal(ts8.ratio, 15);
      assert.equal(ts8.water, 120);
      assert.match(ts8.chips, /粉床過薄/, '8g must show thin-bed warning');
      assert.match(ts8.chips, /上緣/, 'small dose must hint upper temp edge');

      // four_six 40g capped at 粗研磨 + hint + large dose warning
      const fs40 = evalCase('four_six', 'medium', 40);
      assert.equal(fs40.grind, '粗研磨', 'four_six 40g capped at 粗研磨');
      assert.doesNotMatch(fs40.chips, /已是最粗階|不要照表硬注/, 'v2.19.4: four_six 40g chip stack collapsed to one warn chip');
      assert.match(fs40.chips, /換大濾杯|分兩壺/, 'four_six 40g (>30g) must warn dripper/split');

      // hoffmann (orig 30g, base 中細研磨): 15g->中細偏細, 30g->中細, 45g->中度
      assert.equal(evalCase('hoffmann', 'medium', 15).grind, '中細偏細');
      assert.equal(evalCase('hoffmann', 'medium', 30).grind, '中細研磨');
      assert.equal(evalCase('hoffmann', 'medium', 45).grind, '中度研磨');

      // immersion thresholds: 0.67 / 2 (15g orig -> 10g < 0.67 finer, 11g >= 0.67 base, 25g < 2 base, 30g >= 2 coarser)
      assert.equal(evalCase('immersion', 'medium', 10).grind, '中細研磨');
      assert.equal(evalCase('immersion', 'medium', 11).grind, '中度研磨');
      assert.equal(evalCase('immersion', 'medium', 25).grind, '中度研磨');
      const imm30 = evalCase('immersion', 'medium', 30);
      assert.equal(imm30.grind, '中粗研磨');
      assert.equal(imm30.totalSec, 150, 'v2.22.0: immersion 30g sub-linear flow scaling keeps 150s');
      assert.doesNotMatch(imm30.basis, /\+15s/, 'immersion basis drawer must not claim +15s drawdown (removed in v2.19.0)');
      assert.match(imm30.basis, /時間：通用版常見起始浸泡 2:30/, 'immersion basis drawer keeps generic 2:30 steep time');

      // Roast does not shift grind, only hints fine/coarse end in basis drawer
      const tsLight15 = evalCase('three_stage', 'light', 15);
      const tsDark15 = evalCase('three_stage', 'dark', 15);
      assert.equal(tsLight15.grind, '中度研磨');
      assert.equal(tsDark15.grind, '中度研磨');
      assert.match(tsLight15.basis, /細端/);
      assert.match(tsDark15.basis, /粗端/);

      // Water note & basis drawer explain ratio invariance when dose !== origDose
      const ts30 = evalCase('three_stage', 'medium', 30);
      assert.match(ts30.waterNote, /30g 粉 · 1:15/, 'param-water-note must show concise dose & ratio');
      assert.match(ts30.basis, /比例：1:15 不變/, 'basis drawer must explain ratio stays unchanged');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Dose -> Time generic tail tiers (bloom fixed) & original window hints
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Dose -> Time generic tail smooth interpolation (<=11 -15s, 15-22 base, 30-32 +30s, >=40 +45s, 5s rounding) & fixed bloom', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx } = app;

      const checkTime = (method, dose) =>
        JSON.parse(vm.runInContext(
          `(() => {
            selectMethod(${JSON.stringify(method)});
            selectRoast('medium');
            onDoseCommit(${dose});
            return JSON.stringify({
              total: totalBrewSeconds,
              bloom: currentStepsCache[0].durationSec,
              last: currentStepsCache[currentStepsCache.length - 1].durationSec,
            });
          })()`,
          ctx
        ));

      // three_stage: small-dose balance (v2.22.1) + large-dose flow scaling (v2.22.0)
      assert.deepEqual(checkTime('three_stage', 10), { total: 130, bloom: 35, last: 45 });
      assert.deepEqual(checkTime('three_stage', 11), { total: 130, bloom: 35, last: 45 });
      assert.deepEqual(checkTime('three_stage', 12), { total: 135, bloom: 35, last: 50 });
      assert.deepEqual(checkTime('three_stage', 22), { total: 155, bloom: 40, last: 55 });
      assert.deepEqual(checkTime('three_stage', 23), { total: 160, bloom: 40, last: 60 });
      assert.deepEqual(checkTime('three_stage', 32), { total: 195, bloom: 40, last: 85 });
      assert.deepEqual(checkTime('three_stage', 33), { total: 195, bloom: 40, last: 85 });
      assert.deepEqual(checkTime('three_stage', 50), { total: 235, bloom: 45, last: 100 });

      // single_pour: 115 / 140 / 190 / 240 (v2.22.1 small-dose + v2.22.0 flow scaling)
      assert.deepEqual(checkTime('single_pour', 10), { total: 115, bloom: 30, last: 20 });
      assert.deepEqual(checkTime('single_pour', 15), { total: 140, bloom: 35, last: 35 });
      assert.deepEqual(checkTime('single_pour', 30), { total: 190, bloom: 40, last: 65 });
      assert.deepEqual(checkTime('single_pour', 40), { total: 240, bloom: 50, last: 80 });

      // hoffmann / matsuya: anchor & below unchanged; large doses scaled
      assert.equal(checkTime('hoffmann', 15).total, 195);
      assert.equal(checkTime('hoffmann', 30).total, 195);
      assert.equal(checkTime('hoffmann', 45).total, 225);
      assert.equal(checkTime('matsuya', 10).total, 285);
      assert.equal(checkTime('matsuya', 18).total, 285);
      assert.equal(checkTime('matsuya', 35).total, 360);
      assert.equal(checkTime('four_six', 10).total, 210);
      assert.equal(checkTime('four_six', 40).total, 225);
      assert.equal(checkTime('immersion', 10).total, 150);
      assert.equal(checkTime('immersion', 40).total, 155);

      // Hoffmann drawdown window shifts across doses
      const hw15 = vm.runInContext(`selectMethod('hoffmann'); onDoseCommit(15); getMethodAnchor().timeWindowLabel`, ctx);
      const hw30 = vm.runInContext(`selectMethod('hoffmann'); onDoseCommit(30); getMethodAnchor().timeWindowLabel`, ctx);
      const hw40 = vm.runInContext(`selectMethod('hoffmann'); onDoseCommit(40); getMethodAnchor().timeWindowLabel`, ctx);
      assert.match(hw15, /2:45–3:15/);
      assert.match(hw30, /3:00–3:30/);
      assert.match(hw40, /3:30–4:00/);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Absolute custom value retention (no drift, no 4:6 clear), diff text & one-click restore
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Absolute custom values preserved across roast/dose, diff badge & one-click restore', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // Three-stage light (93°C) -> customize temp to 90°C -> switch to dark (rec 85°C):
      // MUST stay 90°C (NOT drift to 82°C!), show diff +5°C, and restore to 85°C on resetCustomTemp()
      vm.runInContext(`
        selectMethod('three_stage');
        selectRoast('light');
        onDoseCommit(15);
        setHonestRangeParam('temp', 90);
        selectRoast('dark');
      `, ctx);
      assert.equal(document.getElementById('param-temp')?.textContent, '90°C', 'custom 90°C must not drift when switching to dark');
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 90);
      const barsDark = document.getElementById('honest-range-bars-host')?.innerHTML || '';
      assert.match(barsDark, /自訂 \+5°/, 'must show concise +5° custom status');
      assert.match(barsDark, /class="honest-out-tag">超出建議</, 'out-of-band must use neutral amber 超出建議 tag');
      assert.doesNotMatch(barsDark, /超出常見範圍|text-red-600/, 'red out-of-range wording must be retired');
      assert.match(barsDark, /onclick="resetCustomTemp\(\)"[^>]*>還原建議</, 'must render one-click restore button for temp');

      // Click restore -> snaps back to recommended 85°C
      vm.runInContext(`resetCustomTemp()`, ctx);
      assert.equal(document.getElementById('param-temp')?.textContent, '85°C');
      assert.equal(vm.runInContext(`state.customTemp`, ctx), null);

      // Four-six: customizing temp to 90°C on light then switching to dark MUST NOT clear customTemp!
      vm.runInContext(`
        selectMethod('four_six');
        selectRoast('light');
        setHonestRangeParam('temp', 90);
        selectRoast('dark');
      `, ctx);
      assert.equal(document.getElementById('param-temp')?.textContent, '90°C', 'four_six roast switch must preserve custom temp');
      assert.match(document.getElementById('honest-range-bars-host')?.innerHTML || '', /自訂 \+7°/);

      // Custom ratio, grind & time persist across dose change and each has one-click restore
      vm.runInContext(`
        selectMethod('three_stage');
        selectRoast('medium');
        onDoseCommit(15);
        setHonestRangeParam('ratio', 16.0);
        setHonestRangeParam('grind', 3); // 中細研磨
        setHonestRangeParam('time', 175);
        onDoseCommit(30); // rec grind becomes 中粗研磨 (idx 5), rec time becomes 180s
      `, ctx);
      assert.equal(document.getElementById('param-ratio')?.textContent, '1:16');
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '中細研磨', 'custom grind preserved across dose change');
      assert.equal(vm.runInContext(`totalBrewSeconds`, ctx), 175, 'custom time preserved across dose change');
      const bars30 = document.getElementById('honest-range-bars-host')?.innerHTML || '';
      assert.match(bars30, /自訂 \+1/);
      assert.match(bars30, /自訂 細2階/);
      assert.match(bars30, /自訂 -5s/);
      assert.match(bars30, /onclick="resetCustomRatio\(\)"/);
      assert.match(bars30, /onclick="resetCustomGrind\(\)"/);
      assert.match(bars30, /onclick="resetCustomTime\(\)"/);

      vm.runInContext(`resetCustomRatio(); resetCustomGrind(); resetCustomTime();`, ctx);
      assert.equal(document.getElementById('param-ratio')?.textContent, '1:15');
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '中粗研磨');
      assert.equal(vm.runInContext(`totalBrewSeconds`, ctx), 195);

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Three-tier source labels & bean shelf feedback baseline (no double deduction)
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Three-tier source labels distinct & bean shelf feedback avoids double deduction', () => {
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // Verify three distinct concise 2-char source tiers appear appropriately
      vm.runInContext(`selectMethod('four_six'); selectRoast('medium'); onDoseCommit(20);`, ctx);
      assert.match(document.getElementById('honest-range-bars-host')?.textContent || '', /原版 ·/);

      vm.runInContext(`selectMethod('three_stage'); selectRoast('dark'); onDoseCommit(15);`, ctx);
      const ts15Text = document.getElementById('honest-range-bars-host')?.textContent || '';
      assert.match(ts15Text, /綜合 ·/);
      assert.match(ts15Text, /常見 ·/);

      // Anti-double-deduction: brew 30g three_stage dark (recommended: 85°C, 中粗研磨, 180s),
      // record '苦乾' (suggests grind_coarser). Applying suggestion must step ONCE from 中粗研磨 -> 偏粗研磨,
      // keep dark temp at 85°C (NOT double-deducted), and prioritize feedback chip.
      vm.runInContext(`
        selectMethod('three_stage');
        selectRoast('dark');
        onDoseCommit(30);
        openPostBrewRecordSheet(180);
        const sel = document.getElementById('record-bean-select');
        sel.value = 'bean_default_pink_bomb';
        onRecordBeanChange('bean_default_pink_bomb');
        toggleRecordTaste('苦乾');
        submitUnifiedBrewRecord();
        applyBeanSuggestion('bean_default_pink_bomb');
      `, ctx);

      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '偏粗研磨', 'feedback must step once from 30g recommended 中粗研磨 -> 偏粗研磨');
      assert.equal(document.getElementById('param-temp')?.textContent, '85°C', 'temp must remain dark recommended 85°C without double deduction');
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), '依上杯回饋');
      const chipsHtml = document.getElementById('finetune-why-chips')?.innerHTML || '';
      assert.match(chipsHtml, /^<span class="finetune-why-chip is-feedback">依上杯回饋/, 'feedback tag must display first with priority');

      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 6. Iced brew linkage, legacy storage compatibility & brew lock
// ---------------------------------------------------------------------------
results.push(
  runSuite('6. Iced brew linkage, legacy storage compatibility & brew param lock', () => {
    // 6a. Legacy storage payload (only tempAdjust/ratioAdjust, no customTemp/customRatio) loads cleanly
    const app1 = loadBrewCraftApp();
    try {
      const { ctx, document } = app1;
      const legacyPayload = {
        version: 1,
        method: 'three_stage',
        roast: 'dark',
        dose: 30,
        brewMode: 'iced',
        tempAdjust: 2,
        ratioAdjust: -0.5,
        customGrind: null,
        customTotalTimeSec: null,
      };
      vm.runInContext(
        `localStorage.setItem(STORAGE_KEY_SAVED_PARAMS, ${JSON.stringify(JSON.stringify(legacyPayload))});
         restoreSavedParamsFromStorage();
         calculateAndRender();`,
        ctx
      );
      // dark three_stage base is 85°C + legacy tempAdjust 2 = 87°C
      assert.equal(document.getElementById('param-temp')?.textContent, '87°C');
      // 30g * 14.5 = 435g total liquid -> 40% ice = 174g, 60% hot = 261g
      assert.equal(document.getElementById('param-ratio')?.textContent, '1:14.5');
      assert.equal(vm.runInContext(`state.currentIceWeight`, ctx), 174);
      assert.equal(document.getElementById('param-water')?.textContent, '261g');
      assert.equal(vm.runInContext(`state.effectiveGrind`, ctx), '中粗研磨');

      // New roundtrip persists customTemp & customRatio
      vm.runInContext(`setHonestRangeParam('temp', 90); saveParamsToStorage();`, ctx);
      const saved = JSON.parse(vm.runInContext(`localStorage.getItem(STORAGE_KEY_SAVED_PARAMS)`, ctx));
      assert.equal(saved.customTemp, 90);

      // Brew lock prevents resetCustomTime & setHonestRangeParam
      vm.runInContext(`
        setHonestRangeParam('time', 200);
        timerRunning = true;
        document.body.classList.add('timer-params-locked');
        resetCustomTime();
        setHonestRangeParam('temp', 82);
        timerRunning = false;
        document.body.classList.remove('timer-params-locked');
      `, ctx);
      assert.equal(vm.runInContext(`state.customTotalTimeSec`, ctx), 200, 'brew lock must block resetCustomTime');
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 90, 'brew lock must block setHonestRangeParam');

      assert.equal(app1.errors.length, 0, `unexpected app errors: ${app1.errors.join('; ')}`);
    } finally {
      app1.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 7. 360px layout safety, zero emoji icons, zero new raw hex & version 2.19.4
// ---------------------------------------------------------------------------
results.push(
  runSuite('7. 360px layout safety, zero emoji in new UI, token compliance & version 2.19.4', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));

    assert.equal(pkg.version, '2.23.4', 'package.json version must stay 2.21.0');
    assert.match(html, /const APP_VERSION = '2.23.4';/, 'APP_VERSION must stay 2.20.0');

    // Verify 360px wrapping CSS rules for new chip & custom-meta elements
    assert.match(html, /\.finetune-why-chips\s*\{[^}]*flex-wrap:\s*wrap;/);
    assert.match(html, /\.finetune-why-chip\s*\{[^}]*max-width:\s*100%;[^}]*word-break:\s*break-word;/);
    assert.match(html, /\.honest-custom-meta\s*\{[^}]*flex-wrap:\s*wrap;/);
    assert.match(html, /\.honest-custom-diff\s*\{[^}]*min-width:\s*0;[^}]*word-break:\s*break-word;/);
    assert.match(html, /\.honest-restore-btn\s*\{[^}]*white-space:\s*nowrap;/);

    // Zero raw hex codes in new CSS block (.finetune-why-chips .. .honest-restore-btn::after)
    const cssStart = html.indexOf('.finetune-why-chips {');
    const cssEnd = html.indexOf('.taste-chip-btn {', cssStart);
    assert.ok(cssStart > 0 && cssEnd > cssStart, 'new finetune CSS block must exist');
    const newCss = html.slice(cssStart, cssEnd);
    assert.deepEqual(newCss.match(/#[0-9a-fA-F]{3,8}\b/g) || [], [], 'new CSS must use CSS variables only (zero raw hex)');

    // Zero emoji in rendered why-chips & range bars across extreme combinations
    const emojiRe = /\p{Extended_Pictographic}/u;
    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;
      for (const method of ['four_six', 'single_pour', 'three_stage', 'hoffmann', 'matsuya', 'immersion']) {
        for (const roast of ['light', 'dark']) {
          for (const dose of [8, 15, 40]) {
            vm.runInContext(
              `selectMethod(${JSON.stringify(method)}); selectRoast(${JSON.stringify(roast)}); onDoseCommit(${dose});`,
              ctx
            );
            const chipText = document.getElementById('finetune-why-chips')?.textContent || '';
            const barText = document.getElementById('honest-range-bars-host')?.textContent || '';
            assert.equal(emojiRe.test(chipText), false, `no emoji allowed in why-chips (${method}/${roast}/${dose})`);
            assert.equal(emojiRe.test(barText), false, `no emoji allowed in range-bars (${method}/${roast}/${dose})`);
          }
        }
      }
      assert.equal(app.errors.length, 0, `unexpected app errors: ${app.errors.join('; ')}`);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 8. UI Polish: Legend removed, 0 normal chips, persistent why line <=40 chars, basis drawer <=30 chars,
//    no duplicate reset btn, compact bean bar above roast inside card, roast override & timer-lock
// ---------------------------------------------------------------------------
results.push(
  runSuite('8. UI Polish: streamlined finetune copy, compact bean bar above roast & timer-lock', () => {
    const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

    // (a) Legend sentence removed, red out-of-range wording removed, duplicate apply-original-config-btn removed
    assert.equal(html.includes('粗線＝建議範圍，圓點＝你的選擇（超出僅提示不禁止）'), false, 'legend sentence must be removed');
    assert.equal(html.includes('超出常見範圍'), false, 'red out-of-range wording must be retired');
    assert.equal(html.includes('id="apply-original-config-btn"'), false, 'duplicate apply-original-config-btn must be removed');
    assert.match(html, /還原推薦/, '還原推薦 button must remain');

    // (b) Bean bar exists ONCE, inside "今天喝什麼" card and ABOVE roast-stage; v2.17 C-plan puts Hero at top of L1
    const beanWrapMatches = html.match(/id="l1-bean-bar-wrap"/g) || [];
    assert.equal(beanWrapMatches.length, 1, 'must have exactly one #l1-bean-bar-wrap (no duplicate entry)');
    const cardIdx = html.indexOf('今天喝什麼');
    const beanIdx = html.indexOf('id="l1-bean-bar-wrap"');
    const roastIdx = html.indexOf('id="roast-stage"');
    const fineTuneIdx = html.indexOf('id="finetune-accordion"');
    const heroIdx = html.indexOf('id="l1-hero-card"');
    assert.ok(heroIdx > 0 && heroIdx < cardIdx, 'v2.17 Hero must sit at top of L1 above 今天喝什麼 card');
    assert.ok(cardIdx > 0 && beanIdx > cardIdx && beanIdx < roastIdx, 'bean bar must sit inside 今天喝什麼 card above roast-stage');
    assert.ok(roastIdx < fineTuneIdx, 'order must be hero -> bean -> roast -> method/dose -> finetune');

    // (c) Bean bar CSS: <=48px height, single-line truncation, floating overlay menu
    assert.match(html, /\.l1-bean-bar\s*\{[^}]*height:\s*44px;[^}]*max-height:\s*48px;/, 'bean bar height must be <=48px');
    assert.match(html, /\.l1-bean-bar-name\s*\{[^}]*white-space:\s*nowrap;[^}]*text-overflow:\s*ellipsis;/, 'bean name must truncate single-line');
    assert.match(html, /\.l1-bean-switcher-menu\s*\{[^}]*position:\s*absolute;/, 'bean switcher menu must float without pushing layout');

    const app = loadBrewCraftApp();
    try {
      const { ctx, document } = app;

      // (d) Normal state has 0 why chips
      const initialChips = document.getElementById('finetune-why-chips')?.querySelectorAll('.finetune-why-chip') || [];
      assert.equal(initialChips.length, 0, 'normal initial state must render 0 why chips');

      // Persistent why line (v2.19.1): always present, <=40 chars, mentions roast name & temp; no transient chip
      const whyLine = document.getElementById('finetune-why-line');
      assert.ok(whyLine && whyLine.textContent.length > 0, '#finetune-why-line must exist with text');
      vm.runInContext(`selectMethod('three_stage'); onDoseCommit(15); selectRoast('light');`, ctx);
      const transChips = document.getElementById('finetune-why-chips')?.querySelectorAll('.finetune-why-chip') || [];
      assert.equal(transChips.length, 0, 'roast change must not create transient chips');
      const lineText = document.getElementById('finetune-why-line').textContent;
      assert.match(lineText, /淺焙/, 'why line must name the roast');
      assert.match(lineText, /\d+°C/, 'why line must state water temp');
      assert.ok(lineText.length <= 18, `why line "${lineText}" must be <=18 chars`);
      assert.equal(/setTransientWhyChip|is-transient/.test(html), false, 'transient chip machinery must be gone');

      // Basis drawer collapsed by default, every item <=30 chars
      const basisDetails = document.getElementById('finetune-basis-details');
      assert.ok(basisDetails, '#finetune-basis-details must exist');
      assert.equal(Boolean(basisDetails.open), false, '建議依據 must be collapsed by default');
      const basisItems = Array.from(document.getElementById('finetune-basis-list')?.querySelectorAll('li') || []);
      assert.ok(basisItems.length >= 3, '建議依據 must contain linkage reasons');
      for (const li of basisItems) {
        assert.ok(li.textContent.length <= 30, `basis line "${li.textContent}" must be <=30 chars`);
      }

      // (e) Bean bar content: no rating/cup count on bar, roast override shows 豆標○焙 without unselecting bean
      vm.runInContext(`selectActiveBeanFromL1('bean_default_pink_bomb');`, ctx); // light roast bean
      const barHtmlLight = document.getElementById('l1-bean-bar')?.innerHTML || '';
      assert.match(barHtmlLight, /耶加雪菲 粉紅炸彈/);
      assert.match(barHtmlLight, /換豆/);
      assert.doesNotMatch(barHtmlLight, /★|已沖/, 'bean bar must not display rating or cup count');
      assert.doesNotMatch(barHtmlLight, /豆標/, 'matching roast must not show override hint');

      // Manually override roast to dark -> keeps bean selected, does NOT mutate bean card, shows 豆標淺焙
      vm.runInContext(`selectRoast('dark');`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_default_pink_bomb', 'roast override must keep bean selected');
      const beanRoastInStore = vm.runInContext(`getSavedBeans().find(b => b.id === 'bean_default_pink_bomb')?.roastLevel`, ctx);
      assert.equal(beanRoastInStore, 'light', 'roast override must NOT write back to bean card');
      assert.match(document.getElementById('l1-bean-bar')?.innerHTML || '', /豆標淺焙/, 'mismatched roast must show 豆標淺焙 hint');

      // (f) Esc closes bean switcher menu
      vm.runInContext(`toggleL1BeanSwitcher();`, ctx);
      const menu = document.getElementById('l1-bean-switcher-menu');
      assert.equal(menu.classList.contains('hidden'), false, 'bean switcher menu must open');
      document.dispatchEvent({ type: 'keydown', key: 'Escape', defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
      assert.equal(menu.classList.contains('hidden'), true, 'Esc must close bean switcher menu');

      // (g) data-timer-lock locks bean bar (running & paused) and closes open switcher when brew starts
      const beanWrap = document.getElementById('l1-bean-bar-wrap');
      assert.equal(beanWrap?.getAttribute('data-timer-lock'), 'true', '#l1-bean-bar-wrap must carry data-timer-lock="true"');
      vm.runInContext(`toggleL1BeanSwitcher();`, ctx);
      assert.equal(menu.classList.contains('hidden'), false, 'menu open before brew start');
      const t0 = vm.runInContext(`getBrewClockNowMs()`, ctx);
      vm.runInContext(`startBrewTimerNow(${t0});`, ctx);
      assert.equal(menu.classList.contains('hidden'), true, 'starting brew must close open bean switcher menu');
      assert.equal(beanWrap.getAttribute('aria-disabled'), 'true', 'running brew must lock bean bar');
      vm.runInContext(`selectActiveBeanFromL1(null); toggleL1BeanSwitcher();`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_default_pink_bomb', 'brew lock must block bean change');
      assert.equal(menu.classList.contains('hidden'), true, 'brew lock must block opening bean switcher');

      // Paused brew keeps bean bar locked
      vm.runInContext(`tickBrewClock(${t0} + 5000); toggleTimer();`, ctx);
      assert.equal(vm.runInContext(`timerRunning`, ctx), false);
      assert.equal(beanWrap.getAttribute('aria-disabled'), 'true', 'paused brew must keep bean bar locked');
      vm.runInContext(`selectActiveBeanFromL1(null);`, ctx);
      assert.equal(vm.runInContext(`state.selectedBeanId`, ctx), 'bean_default_pink_bomb', 'paused brew lock must block bean change');

      // Reset unlocks bean bar
      vm.runInContext(`resetTimer();`, ctx);
      assert.equal(beanWrap.getAttribute('aria-disabled'), 'false', 'reset must unlock bean bar');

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
console.log(`PASS: All ${results.length} Finetune B+ verification suites passed (0 app errors)`);
