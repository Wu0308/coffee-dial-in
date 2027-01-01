/**
 * Bloom v2.23.2 Pending Brew Draft & Onboarding Steps 2–5 QA Suite
 *
 * Covers:
 *   1. Brew completion advances onboarding brew -> record, Zen rate btn shows Step 3 label,
 *      exiting zen / resetting timer keeps Step 3 coach card (3/5) & bottom "記錄上一杯" entry
 *   2. Reload persistence: completed draft survives reload (all users + onboarding brew/record -> record);
 *      in-progress draft & countdown cancel / incomplete reset are discarded without fake pending record
 *   3. Snapshot fidelity: modifying home screen params/bean/method/steps after reset does NOT affect
 *      post-brew draft form or submitted rating params/steps/target/actual time; "稍後再記" preserves draft;
 *      submitting draft clears it
 *   4. Manual bean-shelf record does NOT use or clear pending brew draft
 *   5. Overwrite protection: starting a new cup while a completed draft exists prompts confirmation;
 *      cancel ("先保留") preserves draft & blocks overwrite; confirm ("捨棄並開始新杯") clears old draft and starts new cup
 *   6. Full 2-cup onboarding loop: 1st cup -> record -> adjust (4/5) -> 2nd cup -> record (3/5) -> done (5/5)
 */
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { loadBrewCraftApp } from './app-harness.mjs';

const results = [];

function runSuite(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    return { name, ok: true };
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err && err.stack ? err.stack : err}`);
    return { name, ok: false, err };
  }
}

async function runAsyncSuite(name, fn) {
  try {
    await fn();
    console.log(`  PASS  ${name}`);
    return { name, ok: true };
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(`        ${err && err.stack ? err.stack : err}`);
    return { name, ok: false, err };
  }
}

console.log('Running Bloom v2.23.2 pending-record & coach 2–5 suite...\n');

// ---------------------------------------------------------------------------
// 1. Completion -> record, Zen Step 3 label, exit/reset keeps Step 3 coach & bottom entry
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. Completion advances brew -> record; Zen label; exit & reset keep Step 3 coach & bottom entry', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('light');
        selectMethod('three_stage');
        onDoseCommit(15);
      `, ctx);

      // Step 1 -> click primary coach button -> countdown -> brew (Step 2)
      vm.runInContext(`handleBottomPrimaryBrewAction();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'brew');
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.status`, ctx), 'in_progress');
      assert.equal(document.getElementById('floating-coach-host').classList.contains('hidden'), true, 'coach hidden in brew');

      // Transition countdown -> running -> reach totalBrewSeconds
      vm.runInContext(`
        cancelBrewCountdown(true, { preserveDraft: true });
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
        syncBottomActionBar();
      `, ctx);

      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record', 'completion must advance brew -> record');
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.status`, ctx), 'completed');
      assert.equal(vm.runInContext(`pendingBrewDraft.actualTimeSec`, ctx), vm.runInContext(`totalBrewSeconds`, ctx));
      assert.equal(document.getElementById('zen-rate-btn-text')?.textContent.trim(), '第 3 步 · 記錄這一杯', 'zen rate button must show Step 3 label during onboarding');
      assert.equal(document.getElementById('floating-coach-host').classList.contains('hidden'), true, 'coach must not overlay zen mode');

      // Exit zen mode without resetting -> Step 3 coach card shows on home & bottom button says "記錄這一杯"
      vm.runInContext(`closeZenBaristaMode();`, ctx);
      const host = document.getElementById('floating-coach-host');
      assert.equal(host.classList.contains('hidden'), false, 'Step 3 coach card must show after exiting zen mode');
      assert.match(host.textContent, /第 3 步 · 記錄這一杯/);
      assert.match(host.textContent, /3\/5/);
      const coachRecordBtn = document.getElementById('floating-coach-record-btn');
      assert.ok(coachRecordBtn, 'Step 3 coach must have primary record button');
      assert.match(host.innerHTML, /<button[^>]*id="floating-coach-record-btn"[^>]*>記錄這一杯<\/button>/);
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false);
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄這一杯');

      // Reset timer without recording -> MUST NOT regress to Step 1; draft stays; bottom button says "記錄上一杯"
      vm.runInContext(`resetTimer();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record', 'reset after completion must stay in record, never regress to choose');
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true, 'completed draft must survive reset');
      assert.equal(host.classList.contains('hidden'), false, 'Step 3 coach card stays visible after reset');
      assert.match(host.textContent, /第 3 步 · 記錄這一杯/);
      assert.match(host.textContent, /3\/5/);
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false, 'bottom record entry stays visible after reset');
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄上一杯');

      // Click Step 3 coach primary button -> opens postbrew draft form
      vm.runInContext(coachRecordBtn.getAttribute('onclick'), ctx);
      assert.equal(document.getElementById('recipe-vault-modal').open, true);
      assert.equal(vm.runInContext(`recordFormState.mode`, ctx), 'postbrew');
      assert.equal(vm.runInContext(`recordFormState.pendingDraftId`, ctx), vm.runInContext(`pendingBrewDraft.id`, ctx));

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Reload persistence & incomplete brew / countdown cancel discard
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Reload retains completed draft & recovers record; incomplete reset / countdown cancel discards draft', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectMethod('four_six');
        onDoseCommit(15);
      `, ctx);

      // 2a. Countdown cancel discards in_progress draft & recovers to choose
      vm.runInContext(`handleBottomPrimaryBrewAction();`, ctx);
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.status`, ctx), 'in_progress');
      assert.ok(ctx.localStorage.getItem('bloom_pending_brew_draft_v1'), 'in_progress draft persisted');
      vm.runInContext(`cancelBrewCountdown(); closeZenBaristaMode();`, ctx);
      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null, 'countdown cancel must discard in_progress draft');
      assert.equal(ctx.localStorage.getItem('bloom_pending_brew_draft_v1'), null);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), true);

      // 2b. Reset mid-brew (before totalBrewSeconds) discards in_progress draft & recovers to choose
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = 45;
        timerElapsedSec = 45;
        updateTimerStepHighlight(45);
        closeZenBaristaMode();
        resetTimer();
      `, ctx);
      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null, 'incomplete reset must discard draft');
      assert.equal(ctx.localStorage.getItem('bloom_pending_brew_draft_v1'), null);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), true);

      // 2c. Reload with in_progress draft (e.g. tab killed mid-brew) discards fake draft & returns to choose
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = 30;
        timerElapsedSec = 30;
      `, ctx);
      const rawInProgress = ctx.localStorage.getItem('bloom_pending_brew_draft_v1');
      assert.ok(rawInProgress && JSON.parse(rawInProgress).status === 'in_progress');
      vm.runInContext(`
        closeZenBaristaMode();
        timerRunning = false; timerSeconds = 0; timerElapsedSec = 0;
        initPendingBrewDraft();
        initOnboarding();
      `, ctx);
      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null, 'reload with in_progress draft must discard it');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose', 'reload without completed draft regresses to choose');

      // 2d. Complete brew -> simulate reload (even if onboarding step was brew or record) -> recovers record & shows Step 3
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds + 5;
        timerElapsedSec = totalBrewSeconds + 5;
        updateTimerStepHighlight(totalBrewSeconds + 5);
        closeZenBaristaMode();
        resetTimer();
        // Force persisted step to 'brew' to verify reload recovery from both brew & record
        onboardingState.step = 'brew';
        saveOnboardingState();
        pendingBrewDraft = null;
        initPendingBrewDraft();
        initOnboarding();
      `, ctx);
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true, 'completed draft must survive reload');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record', 'reload with completed draft must recover record');
      const host = document.getElementById('floating-coach-host');
      assert.equal(host.classList.contains('hidden'), false, 'Step 3 coach card must render after reload');
      assert.match(host.textContent, /第 3 步 · 記錄這一杯/);
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false);
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄上一杯');

      // 2e. Non-onboarding (skipped) user also gets completed draft & bottom "記錄上一杯" across reload
      vm.runInContext(`
        skipOnboardingFromWelcome();
        initPendingBrewDraft();
        initOnboarding();
      `, ctx);
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true);
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false, 'non-onboarding user must see bottom record entry');
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄上一杯');
      assert.equal(document.getElementById('floating-coach-host').classList.contains('hidden'), true, 'coach stays hidden for skipped user');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Snapshot fidelity after modifying home params, "稍後再記" preserves, submit clears
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Modified home params do not taint draft; 稍後再記 preserves; submit uses original snapshot & clears', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      // Pick first bean, specific method/roast/dose/temp/ratio/steps
      const origBeanId = vm.runInContext(`
        skipOnboardingFromWelcome();
        const beans = getSavedBeans();
        state.selectedBeanId = beans[0].id;
        selectRoast('light');
        selectMethod('three_stage');
        onDoseCommit(16);
        setHonestRangeParam('temp', 93);
        setHonestRangeParam('ratio', 16);
        calculateAndRender();
        beans[0].id;
      `, ctx);

      const expectedTargetSec = vm.runInContext(`totalBrewSeconds`, ctx);
      const expectedStepsJson = vm.runInContext(`JSON.stringify(currentStepsCache)`, ctx);
      const expectedWater = vm.runInContext(`document.getElementById('param-water').textContent`, ctx);

      // Start and complete brew with 7s overtime
      const actualSec = expectedTargetSec + 7;
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = ${actualSec};
        timerElapsedSec = ${actualSec};
        updateTimerStepHighlight(${actualSec});
        closeZenBaristaMode();
        resetTimer();
      `, ctx);

      // Now drastically change ALL home screen params + switch bean
      vm.runInContext(`
        (() => {
          const allBeans = getSavedBeans();
          state.selectedBeanId = allBeans[1] ? allBeans[1].id : null;
          selectRoast('dark');
          selectMethod('immersion');
          onDoseCommit(24);
          setHonestRangeParam('temp', 82);
          setHonestRangeParam('ratio', 13);
          calculateAndRender();
        })();
      `, ctx);

      // Open postbrew record sheet -> must display ORIGINAL snapshot, NOT dark/immersion/24g
      vm.runInContext(`openPostBrewRecordSheet();`, ctx);
      const snapText = document.getElementById('record-params-snapshot')?.textContent || '';
      assert.match(snapText, /三段式/, `snapshot text must keep original method, got: ${snapText}`);
      assert.match(snapText, /16g/, `snapshot text must keep original dose, got: ${snapText}`);
      assert.match(snapText, /93°C/, `snapshot text must keep original temp, got: ${snapText}`);
      assert.equal(vm.runInContext(`recordFormState.beanId`, ctx), origBeanId, 'form bean must match draft bean');
      assert.equal(vm.runInContext(`recordFormState.targetTimeSec`, ctx), expectedTargetSec, 'target time must match draft');
      assert.equal(vm.runInContext(`recordFormState.actualTimeSec`, ctx), actualSec, 'actual time must match draft');

      // Click "稍後再記" -> draft MUST be preserved
      vm.runInContext(`cancelRecordForm();`, ctx);
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true, '稍後再記 must preserve pending draft');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false);

      // Re-open & submit -> saved rating must match original snapshot, and pending draft must be cleared
      const savedRating = vm.runInContext(`
        openPostBrewRecordSheet();
        toggleRecordTaste('剛好');
        setRecordRating(4.7);
        submitUnifiedBrewRecord();
      `, ctx);

      assert.ok(savedRating, 'rating must be created');
      assert.equal(savedRating.methodKey, 'three_stage');
      assert.equal(savedRating.params.roast, 'light');
      assert.equal(savedRating.params.dose, 16);
      assert.equal(savedRating.params.temp, '93°C');
      assert.equal(savedRating.params.ratio, '1:16');
      assert.equal(savedRating.params.water, expectedWater);
      assert.equal(savedRating.targetTimeSec, expectedTargetSec);
      assert.equal(savedRating.actualTimeSec, actualSec);
      assert.equal(JSON.stringify(savedRating.steps), expectedStepsJson, 'saved steps must match original brew steps');

      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null, 'submitting draft must clear pendingBrewDraft');
      assert.equal(ctx.localStorage.getItem('bloom_pending_brew_draft_v1'), null, 'localStorage draft must be cleared');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), true, 'bottom record button hides after submit');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. Manual bean-shelf record does NOT use or clear pending brew draft
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. Manual bean-shelf record uses current home params and does NOT clear pending draft', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        skipOnboardingFromWelcome();
        selectRoast('light');
        selectMethod('three_stage');
        onDoseCommit(15);
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
        closeZenBaristaMode();
        resetTimer();
      `, ctx);

      const draftIdBefore = vm.runInContext(`pendingBrewDraft.id`, ctx);

      // Change home params to four_six / 20g and manually record from bean shelf
      const manualRating = vm.runInContext(`
        selectRoast('medium');
        selectMethod('four_six');
        onDoseCommit(20);
        const beanId = getSavedBeans()[0].id;
        vaultDetailBeanId = beanId;
        openRecordViewForCurrentBean();
        setRecordRating(4.2);
        submitUnifiedBrewRecord();
      `, ctx);

      assert.equal(manualRating.source, 'manual');
      assert.equal(manualRating.methodKey, 'four_six', 'manual record must use current home method');
      assert.equal(manualRating.params.dose, 20, 'manual record must use current home dose');
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.id`, ctx), draftIdBefore, 'manual record must NOT clear pending draft');
      assert.equal(vm.runInContext(`pendingBrewDraft.methodKey`, ctx), 'three_stage');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false);

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Overwrite protection: starting a new cup cannot silently overwrite a completed draft
// ---------------------------------------------------------------------------
results.push(
  await runAsyncSuite('5. Starting a new cup prompts before overwriting completed draft (cancel preserves, confirm replaces)', async () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        skipOnboardingFromWelcome();
        selectMethod('three_stage');
        onDoseCommit(15);
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
        closeZenBaristaMode();
        resetTimer();
      `, ctx);

      const oldDraftId = vm.runInContext(`pendingBrewDraft.id`, ctx);

      // Switch method and try to start a new cup via handleBottomPrimaryBrewAction()
      vm.runInContext(`
        selectMethod('four_six');
        handleBottomPrimaryBrewAction();
      `, ctx);

      const cancelBtn = document.getElementById('brew-confirm-cancel-btn');
      const okBtn = document.getElementById('brew-confirm-ok-btn');
      assert.ok(cancelBtn && okBtn, 'overwrite confirm dialog must appear');
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false, 'countdown must not start before confirmation');
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.id`, ctx), oldDraftId, 'old draft must still be intact');

      // Click cancel ("先保留") -> old draft preserved, no countdown
      cancelBtn.dispatchEvent({ type: 'click' });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false);
      assert.equal(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.id`, ctx), oldDraftId, 'cancel must keep old draft');
      assert.equal(vm.runInContext(`pendingBrewDraft.methodKey`, ctx), 'three_stage');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false);

      // Try again and click confirm ("捨棄並開始新杯") -> old draft cleared, new in_progress draft created
      vm.runInContext(`handleBottomPrimaryBrewAction();`, ctx);
      const okBtn2 = document.getElementById('brew-confirm-ok-btn');
      assert.ok(okBtn2);
      okBtn2.dispatchEvent({ type: 'click' });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), true, 'confirming overwrite starts new countdown');
      assert.notEqual(vm.runInContext(`pendingBrewDraft && pendingBrewDraft.id`, ctx), oldDraftId);
      assert.equal(vm.runInContext(`pendingBrewDraft.status`, ctx), 'in_progress');
      assert.equal(vm.runInContext(`pendingBrewDraft.methodKey`, ctx), 'four_six');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 6. Full 2-cup onboarding flow (1 -> 2 -> 3 -> 4 -> 2 -> 3 -> 5)
// ---------------------------------------------------------------------------
results.push(
  runSuite('6. Full 2-cup onboarding flow: choose -> brew -> record -> adjust -> brew -> record -> done', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      const host = document.getElementById('floating-coach-host');

      // Step 1: choose
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('medium');
        selectMethod('four_six');
        onDoseCommit(15);
      `, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose');

      // Step 2: 1st cup brew -> complete -> Step 3: record
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
      `, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record');
      assert.equal(document.getElementById('zen-rate-btn-text')?.textContent.trim(), '第 3 步 · 記錄這一杯');

      // Open directly from zen mode & submit WITHOUT manually resetting timer first -> Step 4: adjust immediately visible on home!
      vm.runInContext(`
        openRatingFromZenMode();
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
      `, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'adjust');
      assert.equal(vm.runInContext(`timerSeconds`, ctx), 0, 'completed timer auto-resets after draft submission');
      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null);
      assert.equal(host.classList.contains('hidden'), false, 'Step 4 adjust coach card must immediately show on home');
      assert.match(host.textContent, /第 4 步 · 調整下一杯/);
      assert.match(host.textContent, /4\/5/);

      // Step 4 -> adjust 1 param -> 2nd cup brew -> complete -> Step 3: record
      vm.runInContext(`
        setHonestRangeParam('temp', 90);
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
        closeZenBaristaMode();
        resetTimer();
      `, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record', '2nd cup completion must advance to Step 3 record');
      assert.equal(host.classList.contains('hidden'), false);
      assert.match(host.textContent, /第 3 步 · 記錄這一杯/);
      assert.match(host.textContent, /3\/5/);

      // "稍後再記" on 2nd cup keeps Step 3 record & draft
      vm.runInContext(`openPostBrewRecordSheet(); cancelRecordForm();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record', '稍後再記 must keep Step 3 record');
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true);

      // Submit 2nd cup -> Step 5: done
      vm.runInContext(`
        openPostBrewRecordSheet();
        toggleRecordTaste('剛好');
        setRecordRating(4.6);
        submitUnifiedBrewRecord();
        closeRecipeVaultModal();
      `, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'done', '2nd cup submit advances to done');
      assert.equal(vm.runInContext(`pendingBrewDraft`, ctx), null);
      assert.equal(host.classList.contains('hidden'), false);
      assert.match(host.textContent, /第一輪試錯完成/);
      assert.match(host.textContent, /5\/5/);

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

const failed = results.filter((r) => !r.ok);
if (failed.length > 0) {
  console.error(`\nFAIL: ${failed.length}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`\nPASS: All ${results.length} Bloom v2.23.2 pending-record suites passed (0 app errors)`);
