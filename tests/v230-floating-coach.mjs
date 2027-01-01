/**
 * Bloom v2.23.4 Floating Coach Onboarding QA Suite
 *
 * Verifies:
 *   1. Onboarding state, welcome sheet triggers (new vs existing user, skip, corrupt JSON, splash wait) & Settings restart
 *   2. Floating coach visibility rules (active home only; hidden on brew/record/vault/settings/mood/capsule/timer) & minimize persistence
 *   3. Six-method plain copy switching inside coach card, bottom CTA copy priority & zero in-page guide bloat
 *   4. 1st cup record flow (guided copy, auto-return home, finetune auto-open, no auto-apply, param diff & multi-var gentle note)
 *   5. Optional reference direction (collapsed default in coach & bean detail, apply/undo/close, home screen no auto-expanded bean card)
 *   6. 2nd cup completion (done -> completed), cancel/reset recovery & restart without deleting data
 *   7. 360px layout safety, 44px touch targets, reduced motion, version v2.23.4 sync & zero forbidden wording (帶外)
 *   8. Text reduction checks
 *   9. Coach card next-step primary buttons (choose & adjust), handleBottomPrimaryBrewAction delegation & extreme warning cancel/confirm flow
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { loadBrewCraftApp } from './app-harness.mjs';

const ROOT = process.cwd();
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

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

console.log('Running Bloom v2.23.4 floating-coach suite...\n');

const results = [];

// ---------------------------------------------------------------------------
// 1. Welcome sheet triggers: new user vs existing user, skip, Esc, corrupt JSON & splash deferral
// ---------------------------------------------------------------------------
results.push(
  runSuite('1. New user shows welcome; existing user silent; skip/Esc persists; corrupt JSON safe; splash waits', () => {
    // 1a. Brand-new user (reducedMotion=true removes splash immediately) -> welcome opens
    const appNew = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = appNew;
      const welcome = document.getElementById('onboarding-welcome-modal');
      assert.ok(welcome, '#onboarding-welcome-modal must exist');
      assert.equal(welcome.open, true, 'new user with no user records must see welcome bottom sheet');
      assert.match(html, /id="onboarding-welcome-title"[^>]*>日常手沖，一杯比一杯好喝</);
      assert.match(html, /選烘焙度、手法與粉量[\s\S]*跟著計時沖第一杯[\s\S]*記錄味道，自己試下一杯/);
      assert.ok(document.getElementById('onboarding-welcome-start-btn'), 'welcome start button exists');
      assert.ok(document.getElementById('onboarding-welcome-skip-btn'), 'welcome skip button exists');
      assert.match(html, /id="onboarding-welcome-start-btn"[^>]*>跟著沖第一杯</);
      assert.match(html, /id="onboarding-welcome-skip-btn"[^>]*>我自己來</);

      // Coach must NOT show while welcome dialog is open
      const coachHost = document.getElementById('floating-coach-host');
      assert.equal(coachHost.classList.contains('hidden'), true, 'coach must stay hidden while welcome dialog is open');

      // Esc skips welcome & persists skipped
      document.dispatchEvent({ type: 'keydown', key: 'Escape', preventDefault() {} });
      assert.equal(welcome.open, false, 'Esc must close welcome dialog');
      const saved = JSON.parse(ctx.localStorage.getItem('bloom_onboarding_v1'));
      assert.equal(saved.status, 'skipped', 'Esc must mark onboarding skipped');
      assert.equal(coachHost.classList.contains('hidden'), true, 'coach stays hidden after skip');

      // Re-init after skip must NOT re-open welcome
      vm.runInContext(`initOnboarding();`, ctx);
      assert.equal(welcome.open, false, 'skipped user must not see welcome again');

      // Corrupt localStorage JSON must recover safely without throwing
      ctx.localStorage.setItem('bloom_onboarding_v1', '{bad-json');
      vm.runInContext(`initOnboarding();`, ctx);
      assert.equal(appNew.errors.length, 0, 'corrupt onboarding JSON must not cause errors');
    } finally {
      appNew.destroy();
    }

    // 1b. Splash present (reducedMotion=false) -> welcome waits until splash is removed
    const appSplash = loadBrewCraftApp({ reducedMotion: false });
    try {
      const { ctx, document } = appSplash;
      const splash = document.getElementById('bloom-splash');
      const welcome = document.getElementById('onboarding-welcome-modal');
      assert.ok(splash, '#bloom-splash should still exist when reducedMotion=false');
      assert.equal(welcome.open, false, 'welcome must wait until splash finishes');

      // Simulate splash removal completion
      splash.remove();
      vm.runInContext(`bloomSplashActive = false; maybeShowOnboardingWelcome();`, ctx);
      assert.equal(welcome.open, true, 'welcome opens once splash is removed');
      assert.equal(appSplash.errors.length, 0);
    } finally {
      appSplash.destroy();
    }

    // 1c. Existing user with a real methodRating -> welcome must NOT auto-open
    const appExisting = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = appExisting;
      vm.runInContext(`
        closeOnboardingWelcomeModal();
        localStorage.removeItem('bloom_onboarding_v1');
        const beans = getSavedBeans();
        beans[0].methodRatings.unshift({
          id: 'rate_user_existing_1',
          methodKey: 'four_six',
          rating: 4.5,
          tasteTags: ['剛好'],
          date: '2026/12/30 09:00',
          params: { roast: 'medium', method: 'four_six', dose: 15, temp: '90°C', ratio: '1:15', grind: '粗研磨' }
        });
        saveBeansToStorage(beans);
        initOnboarding();
      `, ctx);
      const welcome = document.getElementById('onboarding-welcome-modal');
      assert.equal(welcome.open, false, 'existing user with records must NOT see welcome popup');
      assert.equal(vm.runInContext(`onboardingState.status`, ctx), 'completed');
      assert.equal(appExisting.errors.length, 0);
    } finally {
      appExisting.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 2. Floating coach visibility rules, minimize/expand persistence & modal/timer hiding
// ---------------------------------------------------------------------------
results.push(
  runSuite('2. Coach shows only on active home; hides on brew/record/modals/capsule/timer; minimize persists', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      const host = document.getElementById('floating-coach-host');

      // Start onboarding from welcome
      vm.runInContext(`startOnboardingFromWelcome();`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'coach must show on active home');
      assert.ok(document.getElementById('floating-coach-card'), 'expanded coach card must render');
      assert.match(host.textContent, /第 1 步 · 選三件事/);
      assert.match(host.textContent, /1\/5/);

      // Minimize -> pill "引導 1/5" & saved to localStorage
      vm.runInContext(`setOnboardingMinimized(true);`, ctx);
      assert.equal(host.classList.contains('hidden'), false);
      const pill = document.getElementById('floating-coach-pill');
      assert.ok(pill, 'minimized pill must render');
      assert.match(host.textContent, /引導 1\/5/);
      assert.equal(JSON.parse(ctx.localStorage.getItem('bloom_onboarding_v1')).minimized, true);

      // Re-init respects persisted minimized state
      vm.runInContext(`initOnboarding();`, ctx);
      assert.ok(document.getElementById('floating-coach-pill'), 'minimized state must persist across reload');

      // Expand back
      vm.runInContext(`setOnboardingMinimized(false);`, ctx);
      assert.ok(document.getElementById('floating-coach-card'), 'coach expands from pill');

      // Hides on Settings modal, restores on close
      vm.runInContext(`openSettingsModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'coach must hide when Settings is open');
      vm.runInContext(`closeSettingsModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'coach must restore when Settings closes');

      // Hides on Bean Shelf modal, restores on close
      vm.runInContext(`openRecipeVaultModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'coach must hide when Bean Shelf is open');
      vm.runInContext(`closeRecipeVaultModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'coach must restore when Bean Shelf closes');

      // Hides on Mood Matcher modal, restores on close
      vm.runInContext(`openMoodMatcherModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'coach must hide when Mood Matcher is open');
      vm.runInContext(`closeMoodMatcherModal();`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'coach must restore when Mood Matcher closes');

      // Hides when Result Capsule panel is open, restores on close
      vm.runInContext(`setResultCapsuleOpen(true);`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'coach must hide when result capsule panel is open');
      vm.runInContext(`setResultCapsuleOpen(false);`, ctx);
      assert.equal(host.classList.contains('hidden'), false, 'coach must restore when result capsule closes');

      // Hides during timer / brew mode, restores on reset
      vm.runInContext(`startBrewTimerNow();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'brew');
      assert.equal(host.classList.contains('hidden'), true, 'coach must hide during brew/timer');
      vm.runInContext(`closeZenBaristaMode();`, ctx);
      assert.equal(host.classList.contains('hidden'), true, 'coach must stay hidden while timer is running even if zen closed');
      vm.runInContext(`resetTimer();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose', 'reset before 1st cup recovers to choose');
      assert.equal(host.classList.contains('hidden'), false, 'coach restores after timer reset');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 3. Six-method copy switching inside coach, bottom CTA priority & no in-page teaching clutter
// ---------------------------------------------------------------------------
results.push(
  runSuite('3. Six-method copy switches inside coach; bottom CTA priority; no in-page guide bloat', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`startOnboardingFromWelcome();`, ctx);

      const expectedByMethod = {
        three_stage: '悶蒸後分兩段注水，步驟少、容易重現。',
        four_six: '分五注，前段影響酸甜、後段影響濃度。',
        hoffmann: '高水溫與攪拌提萃，原版一次兩杯。',
        single_pour: '悶蒸後持續注水，節奏單純。',
        matsuya: '少量水加蓋悶蒸萃取，再稀釋到目標濃度。',
        immersion: '先浸泡再開閥釋放，對注水技巧要求較低。'
      };

      const extractTagText = (srcHtml, id) => {
        const m = srcHtml.match(new RegExp(`<p[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/p>`));
        return m ? m[1].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() : '';
      };

      for (const [method, copy] of Object.entries(expectedByMethod)) {
        vm.runInContext(`selectMethod('${method}');`, ctx);
        const coachHost = document.getElementById('floating-coach-host');
        const coachHostText = coachHost?.textContent || '';
        const coachHostHtml = coachHost?.innerHTML || '';
        assert.ok(coachHostText.includes(copy), `method ${method} coach copy mismatch: ${coachHostText}`);
        const bodyText = extractTagText(coachHostHtml, 'floating-coach-method-desc');
        const subText = extractTagText(coachHostHtml, 'floating-coach-sub');
        const totalLen = bodyText.length + subText.length;
        assert.ok(bodyText.length > 0 && subText.length > 0, `choose body/sub must be non-empty for ${method}`);
        assert.ok(totalLen <= 45, `choose coach total copy for ${method} (${totalLen} chars) must be <= 45: "${bodyText}" + "${subText}"`);
        assert.ok(subText.includes('按住') && subText.includes('雙擊') && subText.includes('15g 約一杯'), `choose sub copy must preserve key hints: ${subText}`);
      }

      // Bottom primary button copy in choose vs running vs paused vs normal
      const bottomText = () => document.getElementById('bottom-start-brew-text')?.textContent.trim();
      assert.equal(bottomText(), '跟著沖第一杯', 'choose step bottom CTA');

      vm.runInContext(`timerRunning = true; timerSeconds = 12; syncBottomActionBar();`, ctx);
      assert.match(bottomText(), /^回到沖煮模式/, 'timer running copy must take priority');

      vm.runInContext(`timerRunning = false; timerSeconds = 12; timerElapsedSec = 12; syncBottomActionBar();`, ctx);
      assert.match(bottomText(), /^繼續沖煮/, 'timer paused copy must take priority');

      vm.runInContext(`resetTimer();`, ctx);
      assert.equal(bottomText(), '跟著沖第一杯', 'back to choose CTA after reset');

      // Verify no in-page onboarding bars/method-info bars/diff bars added inside L1
      const l1Start = html.indexOf('id="layer-1-controls"');
      const l2Start = html.indexOf('id="l2-expand-bar"');
      const l1Slice = html.slice(l1Start, l2Start);
      assert.equal(l1Slice.includes('floating-coach-host'), false, 'coach must not be embedded inside L1');
      assert.equal(l1Slice.includes('悶蒸後分兩段注水'), false, 'method guide copy must live only in floating coach');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 4. First cup record flow -> adjust step, finetune auto-open, no auto-apply & diff/multi-var reminder
// ---------------------------------------------------------------------------
results.push(
  runSuite('4. 1st cup record -> adjust step, finetune open, no auto-apply, diff & multi-var reminder', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('medium');
        selectMethod('four_six');
        onDoseCommit(15);
        applyFineTuneAccordionUI(false, false);
      `, ctx);

      // Start brew then open post-brew record sheet
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = 210;
        timerElapsedSec = 210;
        timerRunning = false;
        openRatingFromZenMode();
      `, ctx);

      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'record');
      assert.equal(document.getElementById('floating-coach-host').classList.contains('hidden'), true, 'coach hidden in record form');
      assert.equal(document.getElementById('record-form-heading')?.textContent.trim(), '這杯喝起來如何？');
      assert.equal(document.getElementById('record-submit-btn')?.textContent.trim(), '記錄完成，看下一杯');

      // Select taste "太酸" & submit 1st cup (reset timer first as if brew finished)
      vm.runInContext(`
        timerSeconds = 0;
        timerElapsedSec = 0;
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
      `, ctx);

      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'adjust', '1st cup transitions to adjust');
      assert.equal(document.getElementById('recipe-vault-modal').open, false, 'returns to home screen after 1st cup');
      assert.equal(document.getElementById('finetune-panel').classList.contains('is-open'), true, 'finetune accordion auto-expands');
      assert.equal(vm.runInContext(`state.customGrind`, ctx), null, 'must NOT auto-apply grind suggestion');
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), null, 'must NOT auto-apply suggestion tag');

      // Bottom CTA switches to adjust copy
      assert.equal(document.getElementById('bottom-start-brew-text')?.textContent.trim(), '照我的參數沖下一杯');

      // Coach shows last cup summary, consistent 4/5 step numbering & 0-diff prompt
      const coachHost = document.getElementById('floating-coach-host');
      assert.equal(coachHost.classList.contains('hidden'), false);
      assert.match(coachHost.textContent, /第 4 步 · 調整下一杯/);
      assert.match(coachHost.textContent, /4\/5/);
      assert.match(coachHost.textContent, /太酸/);
      assert.match(coachHost.textContent, /3\.5/);
      assert.equal(document.getElementById('floating-coach-diff')?.dataset.diffCount, '0');

      // Minimized pill in adjust must also show 4/5
      vm.runInContext(`setOnboardingMinimized(true);`, ctx);
      assert.match(coachHost.textContent, /引導 4\/5/);
      vm.runInContext(`setOnboardingMinimized(false);`, ctx);

      // Only changing dose (15g -> 18g, temp/ratio/grind unchanged on four_six) must NOT misreport same as last cup
      vm.runInContext(`onDoseCommit(18);`, ctx);
      assert.equal(document.getElementById('floating-coach-diff')?.dataset.diffCount, '1');
      assert.match(coachHost.textContent, /粉量 15g→18g/);
      assert.equal(coachHost.textContent.includes('與上一杯相同'), false);
      vm.runInContext(`onDoseCommit(15);`, ctx);
      assert.equal(document.getElementById('floating-coach-diff')?.dataset.diffCount, '0');

      // Only changing method/roast while temp/ratio/grind stay identical must still detect diff
      const methodOnlyDiff = vm.runInContext(`
        computeOnboardingParamDiff({
          methodKey: 'single_pour',
          targetTimeSec: totalBrewSeconds,
          params: { roast: state.roast, dose: state.dose, temp: '88°C', ratio: '1:15', grind: '粗研磨' }
        });
      `, ctx);
      assert.equal(methodOnlyDiff.count, 1, 'method-only change must report 1 diff');
      assert.match(methodOnlyDiff.diffs[0], /手法 一刀流→四六法/);

      const roastOnlyDiff = vm.runInContext(`
        computeOnboardingParamDiff({
          methodKey: state.method,
          targetTimeSec: totalBrewSeconds,
          params: { roast: 'light', dose: state.dose, temp: '88°C', ratio: '1:15', grind: '粗研磨' }
        });
      `, ctx);
      assert.equal(roastOnlyDiff.count, 1, 'roast-only change must report 1 diff');
      assert.match(roastOnlyDiff.diffs[0], /烘焙度 淺焙→中焙/);

      // Explicit custom total time change must be detected
      vm.runInContext(`setHonestRangeParam('time', 180);`, ctx);
      assert.equal(document.getElementById('floating-coach-diff')?.dataset.diffCount, '1');
      assert.match(coachHost.textContent, /總時間/);
      vm.runInContext(`state.customTotalTimeSec = null; calculateAndRender();`, ctx);

      // Change 1 variable (temp) -> positive single-variable hint
      vm.runInContext(`setHonestRangeParam('temp', 90);`, ctx);
      const diff1 = document.getElementById('floating-coach-diff');
      assert.equal(diff1?.dataset.diffCount, '1');
      assert.match(coachHost.textContent, /一次改一項/);
      assert.equal(diff1?.classList.contains('is-multi'), false);

      // Change 2nd variable (ratio) -> multi-variable gentle reminder, never prohibits
      vm.runInContext(`setHonestRangeParam('ratio', 16);`, ctx);
      const diff2 = document.getElementById('floating-coach-diff');
      assert.equal(diff2?.dataset.diffCount, '2');
      assert.match(coachHost.textContent, /同時改多項較難比對/);
      assert.equal(diff2?.classList.contains('is-multi'), true);
      assert.equal(vm.runInContext(`state.customRatio`, ctx), 16, 'multi-var change must NOT be blocked');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 5. Optional reference direction: collapsed default in coach & bean detail, apply/undo/close, home no auto-expanded bean card
// ---------------------------------------------------------------------------
results.push(
  runSuite('5. Reference direction collapsed by default; expand/apply/close works; home no auto-expanded bean card', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('medium');
        selectMethod('four_six');
        onDoseCommit(15);
        openPostBrewRecordSheet(180);
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
      `, ctx);

      // Home screen #l1-suggestion-card-host must NOT auto-expand full bean suggestion card
      // AND L1 bean bar must NOT permanently display "建議：..." badge
      const l1Host = document.getElementById('l1-suggestion-card-host');
      assert.equal(l1Host.classList.contains('hidden'), true, 'home screen must NOT auto-expand bean suggestion card');
      const l1BeanBarHtml = document.getElementById('l1-bean-bar')?.innerHTML || '';
      assert.doesNotMatch(l1BeanBarHtml, /data-badge="l1-suggestion"/, 'L1 bean bar must NOT permanently show suggestion badge');
      assert.doesNotMatch(l1BeanBarHtml, /建議：/, 'L1 bean bar must NOT permanently show 建議： text');

      // Coach reference direction is collapsed by default
      assert.ok(document.getElementById('coach-ref-toggle-btn'), '看參考方向 button must exist');
      assert.equal(document.getElementById('coach-ref-panel'), null, 'reference panel must be collapsed by default');

      // Expand reference direction -> shows advisory "可以先試"
      vm.runInContext(`toggleCoachRefPanel(true);`, ctx);
      const refPanel = document.getElementById('coach-ref-panel');
      assert.ok(refPanel, 'reference panel expands on click');
      assert.match(document.getElementById('floating-coach-host')?.textContent || '', /可以先試/);
      assert.ok(document.getElementById('coach-ref-apply-btn'), '採用方向 button exists');
      assert.ok(document.getElementById('coach-ref-close-btn'), '收起不用 button exists');

      // Close without applying -> still continues normally
      vm.runInContext(`toggleCoachRefPanel(false);`, ctx);
      assert.equal(document.getElementById('coach-ref-panel'), null, '收起不用 collapses panel');

      // Re-open & apply -> applies suggestion, user can still modify params afterward
      vm.runInContext(`toggleCoachRefPanel(true);`, ctx);
      const beanId = vm.runInContext(`state.selectedBeanId`, ctx);
      vm.runInContext(`applyCoachRefDirection('${beanId}');`, ctx);
      assert.equal(vm.runInContext(`state.paramSourceTag`, ctx), '依上杯回饋', '採用方向 reuses applyBeanSuggestion');
      assert.ok(document.getElementById('l1-suggest-undo-btn'), 'undo bar available after applying');
      vm.runInContext(`setHonestRangeParam('temp', 91);`, ctx);
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 91, 'user can keep modifying params after applying');

      // Undo restores pending suggestion; check Bean Detail shows collapsed <details id="detail-suggestion-card">
      vm.runInContext(`undoL1SuggestionApply(); openBeanDetail('${beanId}');`, ctx);
      const detailSug = document.getElementById('detail-suggestion-card');
      assert.ok(detailSug, 'bean detail suggestion card must exist');
      assert.equal(detailSug.tagName, 'DETAILS', 'bean detail suggestion must be collapsible <details>');
      assert.equal(detailSug.hasAttribute('open'), false, 'bean detail 參考方向 must be collapsed by default');
      assert.match(document.getElementById('bean-detail-content')?.innerHTML || '', /參考方向/);

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 6. Second cup completion -> done -> completed; Settings restart preserves all data
// ---------------------------------------------------------------------------
results.push(
  runSuite('6. 2nd cup -> done on home after closing vault -> completed; Settings restart keeps data', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('medium');
        selectMethod('four_six');
        onDoseCommit(15);
        openPostBrewRecordSheet(180);
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
      `, ctx);

      // Cancel record mid-way must not get stuck
      vm.runInContext(`openPostBrewRecordSheet(185); cancelRecordForm();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'adjust', 'cancelling record restores adjust step');

      // Record 2nd cup
      vm.runInContext(`
        openPostBrewRecordSheet(190);
        toggleRecordTaste('剛好');
        setRecordRating(4.6);
        submitUnifiedBrewRecord();
      `, ctx);

      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'done', '2nd cup transitions to done');
      // Vault stays on bean detail view; coach is hidden while vault is open
      assert.equal(document.getElementById('recipe-vault-modal').open, true);
      assert.equal(document.getElementById('floating-coach-host').classList.contains('hidden'), true);

      // Close vault -> home screen shows done coach card
      vm.runInContext(`closeRecipeVaultModal();`, ctx);
      const host = document.getElementById('floating-coach-host');
      assert.equal(host.classList.contains('hidden'), false, 'done coach card appears on home after closing vault');
      assert.match(host.textContent, /第一輪試錯完成/);
      assert.match(host.textContent, /5\/5/);

      // Minimized pill in done must also show 5/5
      vm.runInContext(`setOnboardingMinimized(true);`, ctx);
      assert.match(host.textContent, /引導 5\/5/);
      vm.runInContext(`setOnboardingMinimized(false);`, ctx);

      // Click 完成 -> completed & hidden; normal CTA restored
      vm.runInContext(`completeOnboardingFromCoach();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.status`, ctx), 'completed');
      assert.equal(host.classList.contains('hidden'), true);
      assert.equal(document.getElementById('bottom-start-brew-text')?.textContent.trim(), '開始沖煮');

      // Restart from Settings -> back to active/choose WITHOUT deleting beans, ratings, or params
      const ratingCountBefore = vm.runInContext(`getSavedBeans().reduce((n, b) => n + (b.methodRatings?.length || 0), 0)`, ctx);
      vm.runInContext(`
        state.customTemp = 91;
        openSettingsModal();
        restartOnboardingFromSettings();
      `, ctx);
      const ratingCountAfter = vm.runInContext(`getSavedBeans().reduce((n, b) => n + (b.methodRatings?.length || 0), 0)`, ctx);
      assert.equal(ratingCountAfter, ratingCountBefore, 'restarting onboarding must NOT delete brew records');
      assert.equal(vm.runInContext(`state.customTemp`, ctx), 91, 'restarting onboarding must NOT delete params');
      assert.equal(document.getElementById('settings-modal').open, false, 'Settings modal closes on restart');
      assert.equal(vm.runInContext(`onboardingState.status`, ctx), 'active');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose');
      assert.equal(host.classList.contains('hidden'), false, 'coach re-appears after Settings restart');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 7. 360px layout safety, 44px touch targets, reduced motion, version v2.23.4 sync & no 帶外
// ---------------------------------------------------------------------------
results.push(
  runSuite('7. 360px CSS safety, 44px touch targets, reduced motion, v2.23.4 sync & zero 帶外', () => {
    // CSS checks for floating coach & welcome dialog
    assert.match(html, /#floating-coach-host\s*\{[\s\S]*?pointer-events:\s*none;/, 'coach host must be pointer-events: none');
    assert.match(html, /\.floating-coach-card\s*\{[\s\S]*?backdrop-filter:\s*blur\(/, 'coach card uses frosted glass');
    assert.match(html, /@media\s*\(max-width:\s*390px\)\s*\{[\s\S]*?#floating-coach-host/, '360/390px responsive margin rule');
    assert.match(html, /\.floating-coach-actions\s*\{[\s\S]*?flex-wrap:\s*wrap;/, 'coach actions wrap safely at 360px');
    assert.match(html, /\.floating-coach-min-btn\s*\{[\s\S]*?min-height:\s*44px;/, 'minimize button >= 44px');
    assert.match(html, /\.floating-coach-pill\s*\{[\s\S]*?min-height:\s*44px;/, 'minimized pill >= 44px');
    assert.match(html, /\.floating-coach-btn\s*\{[\s\S]*?min-height:\s*44px;[\s\S]*?max-width:\s*100%;[\s\S]*?box-sizing:\s*border-box;/, 'coach action buttons >= 44px and bounded at 360px');
    assert.match(html, /\.onboarding-welcome-primary\s*\{[\s\S]*?min-height:\s*48px;/, 'welcome primary button >= 44px');
    assert.match(html, /\.onboarding-welcome-secondary\s*\{[\s\S]*?min-height:\s*44px;/, 'welcome secondary button >= 44px');
    assert.match(html, /\.detail-suggest-summary\s*\{[\s\S]*?min-height:\s*44px;/, 'detail reference summary >= 44px');
    assert.match(html, /prefers-reduced-motion:\s*reduce[\s\S]*?\.floating-coach-card/, 'reduced motion respected for coach');
    assert.ok(html.includes('id="settings-onboarding-btn"'), 'Settings onboarding entry button exists');

    // Version sync v2.23.4
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
    const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    assert.equal(pkg.version, '2.23.4');
    assert.match(sw, /const APP_VERSION = '2\.23\.4';/);
    assert.match(html, /const APP_VERSION = '2\.23\.4';/);
    assert.equal((html.match(/>v2\.23\.4</g) || []).length, 3);
    assert.match(readme, /^# Bloom · 手沖調配器 \(v2\.23\.4\)/m);
    assert.ok(readme.includes('**v2.23.4**'));
    assert.ok(readme.includes('**v2.23.3**'));
    assert.ok(readme.includes('**v2.23.2**'));
    assert.ok(readme.includes('**v2.23.0**'));
    assert.ok(readme.includes('浮動教練卡初次引導'));
    assert.ok(readme.includes('使用者主導試錯'));
    assert.ok(readme.includes('建議選用參考'));
    assert.ok(readme.includes('首屏與引導文字減量'));
    // README current feature intro (before ## 版本) must sync v2.23 short labels and drop old 抽一張靈感
    const readmeIntro = readme.slice(0, readme.indexOf('## 版本'));
    assert.equal(readmeIntro.includes('抽一張靈感'), false, 'README feature intro must not use old 抽一張靈感');
    assert.ok(readmeIntro.includes('「靈感」'), 'README feature intro must use 「靈感」');
    assert.ok(readmeIntro.includes('「依杯數」'), 'README feature intro must use 「依杯數」');
    assert.ok(readmeIntro.includes('「為什麼」'), 'README feature intro must use 「為什麼」');
    assert.ok(readmeIntro.includes('「更多設定」'), 'README feature intro must use 「更多設定」');
    assert.equal(html.includes('帶外'), false, 'zero forbidden wording 帶外');
  })
);

// ---------------------------------------------------------------------------
// 8. Text reduction checks: welcome/coach length caps, first-screen & finetune short labels,
//    onboarding finetune collapsed default, record short labels & settings guide baseline numbers
// ---------------------------------------------------------------------------
results.push(
  runSuite('8. Text reduction: copy caps, first-screen/finetune/record short labels, onboarding finetune collapse & guide facts', () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;

      // 8a. Welcome copy caps (desc <= 60, each step <= 12)
      const welcomeDesc = (html.match(/class="onboarding-welcome-desc">([^<]+)</) || [])[1] || '';
      assert.ok(welcomeDesc.length > 0 && welcomeDesc.length <= 60, `welcome desc (${welcomeDesc.length}): ${welcomeDesc}`);
      const welcomeSteps = [...html.matchAll(/class="onboarding-welcome-step-num"[^>]*>\d+<\/span><span>([^<]+)<\/span>/g)].map(m => m[1]);
      assert.equal(welcomeSteps.length, 3, 'welcome must have 3 steps');
      for (const s of welcomeSteps) {
        assert.ok(s.length <= 12, `welcome step "${s}" (${s.length}) must be <= 12 chars`);
      }

      // 8b. Six method copies <= 28 chars each
      const methodCopy = vm.runInContext('ONBOARDING_METHOD_COPY', ctx);
      for (const [k, v] of Object.entries(methodCopy)) {
        assert.ok(v.length > 0 && v.length <= 28, `method copy ${k} (${v.length}): ${v}`);
      }

      // 8c. Onboarding active (choose) collapses finetune even if previously opened
      vm.runInContext(`
        applyFineTuneAccordionUI(true, true);
        startOnboardingFromWelcome();
      `, ctx);
      assert.equal(document.getElementById('finetune-panel').classList.contains('is-open'), false, 'finetune must default collapsed during onboarding choose');

      // Check choose coach card copy caps
      const chooseHostHtml = document.getElementById('floating-coach-host')?.innerHTML || '';
      const chooseTitle = (chooseHostHtml.match(/class="floating-coach-title">([^<]+)</) || [])[1]?.trim() || '';
      const chooseBody = ((chooseHostHtml.match(/id="floating-coach-method-desc"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      const chooseSub = ((chooseHostHtml.match(/id="floating-coach-sub"[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      assert.ok(chooseTitle.length > 0 && chooseTitle.length <= 12, `choose title (${chooseTitle.length}): ${chooseTitle}`);
      assert.ok(chooseBody.length > 0 && chooseSub.length > 0, 'choose body and sub must exist');
      assert.ok(chooseBody.length + chooseSub.length <= 45, `choose total copy (${chooseBody.length + chooseSub.length}): "${chooseBody}" + "${chooseSub}"`);

      // 8d. First-screen short labels & preserved aria-labels
      assert.match(html, /id="mood-matcher-btn"[\s\S]*?aria-label="抽一張靈感"[\s\S]*?>\s*✦ 靈感\s*<\/button>/);
      assert.match(html, /id="reroast-btn"[\s\S]*?aria-label="重新烘焙（回到淺焙）"[\s\S]*?>↺<\/button>/);
      assert.match(html, /id="hold-bean-btn"[\s\S]*?aria-label="按住烘焙升階/);
      assert.equal(document.getElementById('roast-hold-lbl'), null, 'permanent 按住烘焙 label removed');
      const l1Start = html.indexOf('id="layer-1-controls"');
      const ftStart = html.indexOf('id="finetune-accordion"');
      const l1ControlsHtml = html.slice(l1Start, ftStart);
      assert.equal(l1ControlsHtml.includes('>✦ 抽一張靈感<'), false, 'first screen must not show 抽一張靈感');
      assert.equal(l1ControlsHtml.includes('>按住烘焙<'), false, 'first screen must not permanently show 按住烘焙');
      assert.equal(l1ControlsHtml.includes('>雙擊退階<'), false, 'first screen must not permanently show 雙擊退階');
      assert.equal(l1ControlsHtml.includes('>↺ 重新烘<'), false, 'first screen must not show 重新烘');
      assert.equal(l1ControlsHtml.includes('>按杯數反推<'), false, 'first screen must not show 按杯數反推');

      assert.match(html, /id="cup-scaler-toggle-btn"[\s\S]*?aria-label="按杯數反推建議粉量"[\s\S]*?<span>依杯數<\/span>/);

      vm.runInContext(`toggleCupScalerDrawer(true);`, ctx);
      const cupSum = document.getElementById('cup-scaler-summary')?.textContent.trim() || '';
      assert.match(cupSum, /15g 粉 · 總液 \d+g · 出杯 \d+ml/);
      assert.equal(cupSum.includes('粉吸水'), false, 'dose summary avoids redundant text');

      // Hero sub has no µm
      const heroSub = document.getElementById('l1-hero-sub')?.textContent || '';
      assert.equal(heroSub.includes('µm'), false, 'hero sub must not show µm');

      // 8e. Finetune short labels, why-line <= 18 chars & grind µm moved to 為什麼 details
      assert.match(html, /id="finetune-basis-summary"[\s\S]*?<span>為什麼<\/span>/);
      assert.equal(document.getElementById('finetune-more-btn-text')?.textContent.trim(), '更多設定');
      const whyLine = document.getElementById('finetune-why-line')?.textContent.trim() || '';
      assert.ok(whyLine.length > 0 && whyLine.length <= 18, `why-line (${whyLine.length}): ${whyLine}`);
      const moreStart = html.indexOf('id="finetune-more-panel"');
      const moreEnd = html.indexOf('id="copy-recipe-btn"', moreStart);
      assert.ok(moreStart > 0 && moreEnd > moreStart, 'copy-recipe-btn remains inside finetune-more-panel');
      const moreHtml = html.slice(moreStart, moreEnd);
      assert.ok(moreHtml.includes('>後段注數<') && moreHtml.includes('>濃度<'));
      assert.ok(moreHtml.includes('>冰熱<') && moreHtml.includes('>風味<') && moreHtml.includes('>濾杯<'));
      assert.equal(moreHtml.includes('>四六法後 60% 注數<'), false);
      assert.equal(moreHtml.includes('>調整濃度傾向（深焙建議 2 注）<'), false);
      assert.equal(document.getElementById('honest-range-bars-host')?.innerHTML.includes('µm'), false, 'grind main row hides µm');
      assert.match(document.getElementById('finetune-basis-list')?.textContent || '', /µm/, '為什麼 details preserves µm');

      // 8f. Adjust coach card & reference direction length caps (ref <= 50 chars)
      vm.runInContext(`
        openPostBrewRecordSheet(180);
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
        toggleCoachRefPanel(true);
      `, ctx);
      const adjustTitle = document.querySelector('#floating-coach-card .floating-coach-title')?.textContent.trim() || '';
      const adjustDiff = document.getElementById('floating-coach-diff')?.textContent.trim() || '';
      assert.ok(adjustTitle.length <= 12, `adjust title (${adjustTitle.length}): ${adjustTitle}`);
      assert.ok(adjustDiff.length <= 45, `adjust diff (${adjustDiff.length}): ${adjustDiff}`);
      const hostHtml = document.getElementById('floating-coach-host')?.innerHTML || '';
      const refStart = hostHtml.indexOf('id="coach-ref-panel"');
      assert.ok(refStart > 0, 'coach-ref-panel must render');
      const refBodyStart = hostHtml.indexOf('>', refStart) + 1;
      const refTextOnly = hostHtml.slice(refBodyStart).replace(/<div class="floating-coach-actions">[\s\S]*$/, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      assert.ok(refTextOnly.length > 0 && refTextOnly.length <= 50, `ref direction (${refTextOnly.length}): ${refTextOnly}`);

      // 8g. Record form short labels
      const recHtml = html.slice(html.indexOf('id="vault-view-record"'), html.indexOf('id="vault-detail-bottom-bar"'));
      assert.ok(recHtml.includes('>豆子<') && recHtml.includes('>評分<') && recHtml.includes('>實際時間<') && recHtml.includes('>更多（選填）<'));
      assert.equal(recHtml.includes('驅動下一杯建議'), false);

      // 8h. Settings guide reduced (~30%+) while preserving all 6 method baseline numbers
      const guideStart = html.indexOf('id="settings-guide-section"');
      const guideHtml = html.slice(guideStart, html.indexOf('</section>', guideStart));
      const guideText = guideHtml.replace(/<[^>]+>/g, '').replace(/\s+/g, '').trim();
      assert.ok(guideText.length <= 1250, `settings guide text (${guideText.length}) should be trimmed ~30% from 1739`);
      for (const num of ['20g', '1:15', '300g', '45 秒', '30g', '1:16.7', '500g', '1:5', '100g', '1:10', '200g', '3 分鐘', '15g', '225g', '107g', '88g', '90g', '135g', '45g']) {
        assert.ok(guideHtml.includes(num), `settings guide must preserve baseline number "${num}"`);
      }

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 9. Coach card next-step primary buttons (choose & adjust), delegation to handleBottomPrimaryBrewAction & extreme warning cancel/confirm
// ---------------------------------------------------------------------------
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

results.push(
  await runAsyncSuite('9. Choose & adjust coach primary buttons call handleBottomPrimaryBrewAction, enter brew/hide coach & respect extreme warning', async () => {
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;

      // 9a. Choose step primary button exists, wired to handleBottomPrimaryBrewAction(), enters brew/countdown & hides coach
      vm.runInContext(`
        startOnboardingFromWelcome();
        selectRoast('medium');
        selectMethod('three_stage');
        onDoseCommit(15);
      `, ctx);

      const host = document.getElementById('floating-coach-host');
      const chooseBtn = document.getElementById('floating-coach-next-btn');
      assert.ok(chooseBtn, 'choose coach card must render #floating-coach-next-btn');
      assert.match(host.innerHTML, /<button[^>]*id="floating-coach-next-btn"[^>]*>選好了，開始沖<\/button>/);
      assert.equal(chooseBtn.classList.contains('floating-coach-btn'), true);
      assert.equal(chooseBtn.classList.contains('floating-coach-btn--primary'), true);
      assert.equal(chooseBtn.getAttribute('onclick'), 'handleBottomPrimaryBrewAction()');
      assert.equal(document.getElementById('bottom-start-brew-text')?.textContent.trim(), '跟著沖第一杯', 'bottom CTA copy must stay unchanged');

      // Spy on handleBottomPrimaryBrewAction and invoke button onclick
      vm.runInContext(`
        window.__coachNextCalls = 0;
        const __origBottomAction = handleBottomPrimaryBrewAction;
        handleBottomPrimaryBrewAction = function() {
          window.__coachNextCalls += 1;
          return __origBottomAction.apply(this, arguments);
        };
      `, ctx);
      vm.runInContext(chooseBtn.getAttribute('onclick'), ctx);
      assert.equal(vm.runInContext(`window.__coachNextCalls`, ctx), 1, 'choose button must call handleBottomPrimaryBrewAction()');
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), true, 'choose button enters countdown/brew mode');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'brew', 'step advances to brew');
      assert.equal(host.classList.contains('hidden'), true, 'coach card hides when entering brew');

      // Close brew mode & reset recovers to choose
      vm.runInContext(`closeZenBaristaMode(); resetTimer();`, ctx);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose');
      assert.equal(host.classList.contains('hidden'), false);

      // 9b. Extreme parameter warning from choose: cancel stays in choose & keeps coach visible; confirm proceeds to brew & hides coach
      vm.runInContext(`
        state.customRatio = 20;
        state.ratioAdjust = 5;
        onDoseCommit(50);
      `, ctx);
      assert.ok(vm.runInContext(`getExtremeBrewWarning()`, ctx), '50g x 1:20 must trigger extreme warning');
      const chooseBtnExtreme = document.getElementById('floating-coach-next-btn');
      vm.runInContext(chooseBtnExtreme.getAttribute('onclick'), ctx);
      const cancelBtn1 = document.getElementById('brew-confirm-cancel-btn');
      assert.ok(cancelBtn1, 'extreme warning confirm overlay must open');
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false, 'countdown must wait for confirmation');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose', 'step stays choose while waiting');

      // Click cancel (改參數)
      cancelBtn1.dispatchEvent({ type: 'click' });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(vm.runInContext(`extremeBrewConfirmPending`, ctx), false);
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false);
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'choose', 'cancel must stay in choose');
      assert.equal(host.classList.contains('hidden'), false, 'coach card must stay visible after cancelling warning');

      // Re-trigger and click confirm (仍要沖)
      vm.runInContext(document.getElementById('floating-coach-next-btn').getAttribute('onclick'), ctx);
      const okBtn1 = document.getElementById('brew-confirm-ok-btn');
      assert.ok(okBtn1, 'confirm button must exist');
      okBtn1.dispatchEvent({ type: 'click' });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), true, 'confirming extreme warning starts countdown');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'brew');
      assert.equal(host.classList.contains('hidden'), true, 'coach hides after confirming warning');

      // Reset params to normal and record 1st cup -> adjust step
      vm.runInContext(`
        closeZenBaristaMode();
        resetTimer();
        state.customRatio = null;
        state.ratioAdjust = 0;
        selectMethod('four_six');
        onDoseCommit(15);
        openPostBrewRecordSheet(180);
        toggleRecordTaste('太酸');
        setRecordRating(3.5);
        submitUnifiedBrewRecord();
      `, ctx);

      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'adjust');
      assert.equal(document.getElementById('bottom-start-brew-text')?.textContent.trim(), '照我的參數沖下一杯', 'adjust bottom CTA copy must stay unchanged');

      // 9c. Adjust step primary button exists alongside secondary 看參考方向 in the same .floating-coach-actions row
      const adjustBtn = document.getElementById('floating-coach-next-btn');
      const refToggleBtn = document.getElementById('coach-ref-toggle-btn');
      assert.ok(adjustBtn, 'adjust coach card must render #floating-coach-next-btn');
      assert.match(host.innerHTML, /<div class="floating-coach-actions">\s*<button[^>]*id="floating-coach-next-btn"[^>]*>調好了，開始沖<\/button>\s*<button[^>]*id="coach-ref-toggle-btn"[^>]*>看參考方向<\/button>\s*<\/div>/);
      assert.equal(adjustBtn.classList.contains('floating-coach-btn'), true);
      assert.equal(adjustBtn.classList.contains('floating-coach-btn--primary'), true);
      assert.equal(adjustBtn.getAttribute('onclick'), 'handleBottomPrimaryBrewAction()');
      assert.ok(refToggleBtn, 'adjust coach card must keep #coach-ref-toggle-btn');
      assert.equal(refToggleBtn.classList.contains('floating-coach-btn--primary'), false, '看參考方向 must stay secondary');

      // 9d. Extreme warning cancel in adjust stays in adjust with coach visible
      vm.runInContext(`
        selectMethod('three_stage');
        state.customRatio = 20;
        state.ratioAdjust = 5;
        onDoseCommit(50);
      `, ctx);
      vm.runInContext(document.getElementById('floating-coach-next-btn').getAttribute('onclick'), ctx);
      const cancelBtn2 = document.getElementById('brew-confirm-cancel-btn');
      assert.ok(cancelBtn2, 'adjust extreme warning confirm overlay must open');
      cancelBtn2.dispatchEvent({ type: 'click' });
      await Promise.resolve();
      await Promise.resolve();
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'adjust', 'cancel in adjust must stay in adjust');
      assert.equal(host.classList.contains('hidden'), false, 'coach card stays visible after cancelling in adjust');

      // 9e. Normal adjust click calls handleBottomPrimaryBrewAction(), enters countdown/brew & hides coach
      vm.runInContext(`
        state.customRatio = null;
        state.ratioAdjust = 0;
        onDoseCommit(15);
      `, ctx);
      const callsBefore = vm.runInContext(`window.__coachNextCalls`, ctx);
      vm.runInContext(document.getElementById('floating-coach-next-btn').getAttribute('onclick'), ctx);
      assert.equal(vm.runInContext(`window.__coachNextCalls`, ctx), callsBefore + 1, 'adjust button must call handleBottomPrimaryBrewAction()');
      assert.equal(vm.runInContext(`brewCountdownActive`, ctx), true, 'adjust button enters countdown/brew mode');
      assert.equal(vm.runInContext(`onboardingState.step`, ctx), 'brew');
      assert.equal(host.classList.contains('hidden'), true, 'coach card hides when entering brew from adjust');

      assert.equal(app.errors.length, 0);
    } finally {
      app.destroy();
    }
  })
);

// ---------------------------------------------------------------------------
// 10. v2.23.4: Record brew entry directly below coffee dose section (after decision card,
//     before #finetune-accordion), outside data-timer-lock & finetune accordion/more panel,
//     visible when collapsed, handler unchanged, copy/recalculate/reset remain in more-panel,
//     coexists with pending draft
// ---------------------------------------------------------------------------
results.push(
  runSuite('10. v2.23.4: Record entry below coffee dose & before finetune-accordion, outside timer-lock/finetune, handler & draft coexistence', () => {
    function extractDivBlockFromOpenIdx(src, openIdx, label) {
      assert.ok(openIdx >= 0, `<div for ${label} must exist`);
      const tagRe = /<\/?div\b/g;
      tagRe.lastIndex = openIdx;
      let depth = 0;
      let m;
      while ((m = tagRe.exec(src))) {
        if (m[0] === '<div') depth += 1;
        else depth -= 1;
        if (depth === 0) {
          const endIdx = src.indexOf('>', m.index) + 1;
          return { start: openIdx, end: endIdx, html: src.slice(openIdx, endIdx) };
        }
      }
      throw new Error(`Unclosed <div> for ${label}`);
    }

    function extractDivBlockById(src, id) {
      const idIdx = src.indexOf(`id="${id}"`);
      assert.ok(idIdx > 0, `element #${id} must exist`);
      const openIdx = src.lastIndexOf('<div', idIdx);
      return extractDivBlockFromOpenIdx(src, openIdx, `#${id}`);
    }

    // Static HTML structure, uniqueness & containment checks
    assert.equal((html.match(/id="finetune-record-brew-btn"/g) || []).length, 1, 'must have exactly one #finetune-record-brew-btn (no duplicate)');
    assert.equal((html.match(/<span>記錄這杯配方<\/span>/g) || []).length, 1, 'must have single 記錄這杯配方 label');

    const decisionHeadingIdx = html.indexOf('今天喝什麼</h2>');
    assert.ok(decisionHeadingIdx > 0, '今天喝什麼 decision card heading must exist');
    const decisionCardOpenIdx = html.lastIndexOf('<div class="brew-card', decisionHeadingIdx);
    const decisionCardBlock = extractDivBlockFromOpenIdx(html, decisionCardOpenIdx, 'decision card');
    assert.ok(decisionCardBlock.html.includes('id="dose-input"'), 'decision card contains coffee dose section (#dose-input)');
    assert.ok(decisionCardBlock.html.includes('id="cup-scaler-drawer"'), 'decision card contains cup scaler drawer');
    assert.ok(decisionCardBlock.html.includes('data-timer-lock="true"'), 'decision card has data-timer-lock="true"');

    const accBlock = extractDivBlockById(html, 'finetune-accordion');
    const moreBlock = extractDivBlockById(html, 'finetune-more-panel');
    const recordBtnIdx = html.indexOf('id="finetune-record-brew-btn"');
    const recordBtnOpenIdx = html.lastIndexOf('<button', recordBtnIdx);
    const recordBtnCloseIdx = html.indexOf('</button>', recordBtnIdx) + '</button>'.length;
    const recordBtnHtml = html.slice(recordBtnOpenIdx, recordBtnCloseIdx);
    const doseInputIdx = html.indexOf('id="dose-input"');

    assert.equal(decisionCardBlock.html.includes('id="finetune-record-brew-btn"'), false, '#finetune-record-brew-btn must NOT be inside decision card (data-timer-lock container)');
    assert.equal(recordBtnHtml.includes('data-timer-lock'), false, '#finetune-record-brew-btn must NOT have data-timer-lock');
    assert.equal(moreBlock.html.includes('id="finetune-record-brew-btn"'), false, '#finetune-record-brew-btn must NOT be inside #finetune-more-panel');
    assert.equal(accBlock.html.includes('id="finetune-record-brew-btn"'), false, '#finetune-record-brew-btn must NOT be inside #finetune-accordion');
    assert.ok(moreBlock.html.includes('id="copy-recipe-btn"'), 'copy-recipe-btn stays inside #finetune-more-panel');
    assert.ok(moreBlock.html.includes('onclick="recalculate()"'), 'recalculate stays inside #finetune-more-panel');
    assert.ok(moreBlock.html.includes('onclick="resetDefaults()"'), 'resetDefaults stays inside #finetune-more-panel');
    assert.ok(recordBtnIdx > doseInputIdx && recordBtnIdx > decisionCardBlock.end && recordBtnIdx < accBlock.start, 'record button is after coffee dose / decision card and before #finetune-accordion');
    assert.ok(recordBtnHtml.includes('<span>記錄這杯配方</span>'), 'record button displays 記錄這杯配方');
    assert.ok(recordBtnHtml.includes('min-h-[44px]'), 'record button has >= 44px touch height');
    assert.ok(recordBtnHtml.includes('onclick="openRatingModalForCurrentBrew()"'), 'record button preserves openRatingModalForCurrentBrew() handler');

    // Runtime behavior checks
    const app = loadBrewCraftApp({ reducedMotion: true });
    try {
      const { ctx, document } = app;
      const ftPanel = document.getElementById('finetune-panel');
      const morePanel = document.getElementById('finetune-more-panel');
      const recordBtn = document.getElementById('finetune-record-brew-btn');
      const l2Bar = document.getElementById('l2-expand-bar');
      const copyBtn = document.getElementById('copy-recipe-btn');

      assert.ok(recordBtn && ftPanel && morePanel && l2Bar && copyBtn, 'all key DOM elements exist');

      // Touch height >= 44px and handler preserved
      assert.match(recordBtn.className || '', /min-h-\[44px\]/, 'record button must have >= 44px touch height');
      assert.equal(recordBtn.getAttribute('onclick'), 'openRatingModalForCurrentBrew()', 'handler must remain openRatingModalForCurrentBrew()');

      // Visible & clickable while finetune is collapsed and more-panel is hidden
      vm.runInContext(`
        applyFineTuneAccordionUI(false, false);
        toggleFineTuneMore(false);
      `, ctx);
      assert.equal(ftPanel.classList.contains('is-open'), false, 'finetune-panel is collapsed');
      assert.equal(morePanel.classList.contains('hidden'), true, 'finetune-more-panel is hidden');
      assert.equal(recordBtn.classList.contains('hidden'), false, 'record button is visible when collapsed');
      assert.equal(recordBtn.disabled, false, 'record button is clickable when collapsed');

      // Triggering onclick opens manual record form
      vm.runInContext(recordBtn.getAttribute('onclick'), ctx);
      assert.equal(document.getElementById('recipe-vault-modal').classList.contains('hidden'), false, 'clicking record button opens vault record modal');
      assert.equal(vm.runInContext(`recordFormState.mode`, ctx), 'manual', 'opens in manual mode');
      vm.runInContext(`closeRecipeVaultModal();`, ctx);

      // Coexists with completed pendingBrewDraft: bottom bar shows 記錄上一杯, manual entry keeps draft intact
      vm.runInContext(`
        startBrewTimerNow();
        timerSeconds = totalBrewSeconds;
        timerElapsedSec = totalBrewSeconds;
        updateTimerStepHighlight(totalBrewSeconds);
        closeZenBaristaMode();
        resetTimer();
      `, ctx);
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true, 'completed pending draft exists');
      assert.equal(document.getElementById('bottom-record-brew-btn').classList.contains('hidden'), false, 'bottom record button visible');
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄上一杯', 'bottom CTA shows 記錄上一杯');
      assert.equal(recordBtn.classList.contains('hidden'), false, 'manual entry remains visible alongside 記錄上一杯');

      vm.runInContext(`
        openRatingModalForCurrentBrew();
        toggleRecordTaste('剛好');
        setRecordRating(4.2);
        submitUnifiedBrewRecord();
        closeRecipeVaultModal();
      `, ctx);
      assert.equal(vm.runInContext(`hasCompletedPendingBrewDraft()`, ctx), true, 'manual entry submission must NOT clear pendingBrewDraft');
      assert.equal(document.getElementById('bottom-record-brew-text')?.textContent.trim(), '記錄上一杯', 'bottom CTA still shows 記錄上一杯');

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
console.log(`\nPASS: All ${results.length} Bloom v2.23.4 floating-coach suites passed (0 app errors)`);
