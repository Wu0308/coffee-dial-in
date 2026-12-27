#!/usr/bin/env node
/**
 * BrewCraft Single Brew Clock Verification Suite (zero external dependencies).
 *
 * Drives the real `index.html` inside a deterministic virtual monotonic clock +
 * rAF harness to prove that:
 *   1. Brew countdown & brew timer run on ONE single rAF loop (zero setInterval while visible).
 *   2. Cutaway (#zen-dripper-host), top-down choreography ring (#zen-choreography-host),
 *      flow curve (#zen-water-curve-svg), and progress ring (#zen-progress-ring-arc)
 *      all consume the exact same elapsedSec snapshot and flip pour->rest on the exact same frame.
 *   3. Pause / Resume / Reset / Skip / Countdown / Cancel / Complete / Overtime / Zen close-reopen /
 *      background-tab visibilitychange / prefers-reduced-motion all behave identically and without drift.
 *   4. SVG element density matches v1.x baseline and displayed numbers introduce zero fake precision.
 */

import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { loadBrewCraftApp } from './app-harness.mjs';

const HTML_PATH = path.resolve(process.cwd(), 'index.html');

function createVirtualClock(startMs = 10000) {
  let nowMs = startMs;
  let seq = 1;
  const rafQueue = new Map();
  const intervals = new Map();
  const timeouts = new Map();
  const stats = {
    rafRequested: 0,
    rafCancelled: 0,
    maxConcurrentRaf: 0,
    intervalsCreated: 0,
    maxConcurrentIntervals: 0,
  };

  const clock = {
    now: () => nowMs,
    requestAnimationFrame(cb) {
      const id = seq++;
      rafQueue.set(id, cb);
      stats.rafRequested++;
      if (rafQueue.size > stats.maxConcurrentRaf) {
        stats.maxConcurrentRaf = rafQueue.size;
      }
      return id;
    },
    cancelAnimationFrame(id) {
      if (rafQueue.delete(id)) stats.rafCancelled++;
    },
    setInterval(cb, ms) {
      const id = seq++;
      const period = Math.max(1, Number(ms) || 1);
      intervals.set(id, { cb, period, nextAt: nowMs + period });
      stats.intervalsCreated++;
      if (intervals.size > stats.maxConcurrentIntervals) {
        stats.maxConcurrentIntervals = intervals.size;
      }
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    setTimeout(cb, ms) {
      const id = seq++;
      timeouts.set(id, { cb, at: nowMs + Math.max(0, Number(ms) || 0) });
      return id;
    },
    clearTimeout(id) {
      timeouts.delete(id);
    },
    /** Advance virtual time by deltaMs and fire one rAF frame (plus due timers). */
    stepFrame(deltaMs = 16.6667) {
      nowMs += deltaMs;
      // Fire due timeouts
      for (const [id, t] of [...timeouts.entries()]) {
        if (t.at <= nowMs) {
          timeouts.delete(id);
          t.cb();
        }
      }
      // Fire due intervals
      for (const [id, iv] of [...intervals.entries()]) {
        if (!intervals.has(id)) continue;
        while (intervals.has(id) && iv.nextAt <= nowMs) {
          iv.nextAt += iv.period;
          iv.cb();
        }
      }
      // Fire currently queued rAF callbacks (snapshot, like real browser vsync)
      const batch = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of batch) {
        cb(nowMs);
      }
    },
    /** Advance virtual time in uniform 60fps steps (or custom stepMs). */
    advance(totalMs, stepMs = 50) {
      let rem = totalMs;
      while (rem > 0) {
        const dt = Math.min(stepMs, rem);
        clock.stepFrame(dt);
        rem -= dt;
      }
    },
    activeRafCount: () => rafQueue.size,
    activeIntervalCount: () => intervals.size,
    stats,
  };

  return clock;
}

function countSvgPrimitives(rootEl) {
  const counts = {};
  const visit = (node) => {
    for (const child of node.children || []) {
      const tag = child.tagName.toLowerCase();
      counts[tag] = (counts[tag] || 0) + 1;
      visit(child);
    }
  };
  visit(rootEl);
  return counts;
}

function runTest(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err && err.stack ? err.stack : String(err));
    process.exitCode = 1;
  }
}

function bootApp({ reducedMotion = false } = {}) {
  const clock = createVirtualClock(10000);
  const app = loadBrewCraftApp({ htmlPath: HTML_PATH, reducedMotion, clock });
  assert.equal(app.errors.length, 0, `App boot errors: ${app.errors.join('; ')}`);
  // Stop method carousel rAF so we isolate and count ONLY brew clock rAFs accurately
  vm.runInContext(
    `(() => {
      if (typeof methodCutawayRAF !== 'undefined' && methodCutawayRAF) {
        cancelAnimationFrame(methodCutawayRAF);
        methodCutawayRAF = null;
      }
    })()`,
    app.ctx
  );
  // Reset counters after boot
  clock.stats.rafRequested = 0;
  clock.stats.maxConcurrentRaf = clock.activeRafCount();
  clock.stats.intervalsCreated = 0;
  clock.stats.maxConcurrentIntervals = clock.activeIntervalCount();
  return { app, clock };
}

console.log('Running BrewCraft Single Brew Clock test suite...\n');

// ---------------------------------------------------------------------------
// Test 1: 3-second countdown -> auto-start -> single rAF, zero setInterval
// ---------------------------------------------------------------------------
runTest('1. 3s countdown & start use single rAF clock (zero setInterval while visible)', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;
    vm.runInContext(`toggleTimer();`, ctx);

    assert.equal(vm.runInContext(`brewCountdownActive`, ctx), true);
    assert.equal(vm.runInContext(`brewCountdownRemaining`, ctx), 3);
    assert.equal(document.getElementById('zen-countdown-number').textContent, '3');
    assert.equal(clock.activeRafCount(), 1, 'Countdown should schedule exactly 1 rAF');
    assert.equal(clock.activeIntervalCount(), 0, 'Countdown must NOT use setInterval while visible');

    // Advance 1.05s -> countdown 2
    clock.advance(1050, 50);
    assert.equal(vm.runInContext(`brewCountdownRemaining`, ctx), 2);
    assert.equal(document.getElementById('zen-countdown-number').textContent, '2');
    assert.equal(clock.activeRafCount(), 1);
    assert.equal(clock.activeIntervalCount(), 0);

    // Advance 1.0s -> countdown 1
    clock.advance(1000, 50);
    assert.equal(vm.runInContext(`brewCountdownRemaining`, ctx), 1);
    assert.equal(document.getElementById('zen-countdown-number').textContent, '1');

    // Advance 1.0s -> auto-starts brew timer, still EXACTLY 1 rAF and 0 setInterval!
    clock.advance(1000, 50);
    assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false);
    assert.equal(vm.runInContext(`timerRunning`, ctx), true);
    assert.equal(clock.activeRafCount(), 1, 'After countdown -> brew transition, MUST have exactly 1 rAF (no duplicate loop!)');
    assert.equal(clock.stats.maxConcurrentRaf, 1, 'Max concurrent brew rAFs must NEVER exceed 1');
    assert.equal(clock.activeIntervalCount(), 0, 'Running brew timer while visible must use 0 setInterval');
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 2: Exact pour->rest boundary lockstep across curve, cutaway, choreography & ring
// ---------------------------------------------------------------------------
runTest('2. Curve, cutaway, choreography ring & progress ring flip pour->rest on exact same frame', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;
    // Use four_six medium 15g hot (first step: bloom 45g in 45s)
    vm.runInContext(`
      selectRoast('medium');
      selectMethod('four_six');
      selectBrewMode('hot');
      onDoseCommit(15);
      openZenBaristaMode();
      startBrewTimerNow();
    `, ctx);

    const seg0 = vm.runInContext(`getIntegratedFlowTrack()[0]`, ctx);
    const effPourSec = seg0.effectivePourSec;
    assert.ok(effPourSec > 2 && effPourSec < 45, `Expected valid effectivePourSec, got ${effPourSec}`);

    // Step to 20ms BEFORE effectivePourSec
    const beforeMs = Math.max(100, Math.floor((effPourSec - 0.02) * 1000));
    clock.advance(beforeMs, 50);

    const beforeState = vm.runInContext(`({
      elapsed: lastBrewFrameSnapshot.elapsedSec,
      profilePhase: lastBrewFrameSnapshot.profile.statusPhase,
      dripperPhase: lastBrewFrameSnapshot.dripperPhase,
      choreoType: lastBrewFrameSnapshot.choreoType,
      inPour: lastBrewFrameSnapshot.directive.inPourWindow,
    })`, ctx);
    assert.equal(beforeState.profilePhase, 'pouring');
    assert.equal(beforeState.inPour, true);
    assert.equal(beforeState.dripperPhase, 'bloom');
    assert.equal(beforeState.choreoType, 'bloom');
    assert.equal(document.getElementById('zen-morph-kettle').style.opacity, '1');
    assert.equal(document.getElementById('zen-choreography-label').textContent, '中心向外悶蒸');
    assert.ok(parseFloat(document.getElementById('zen-curve-flow-rate').textContent) > 0);
    assert.equal(document.getElementById('zen-pour-marker-dot').getAttribute('fill'), '#FAF6F0');

    // Step 40ms forward -> now 20ms AFTER effectivePourSec: ALL FOUR MUST FLIP TOGETHER!
    clock.stepFrame(40);

    const afterState = vm.runInContext(`({
      elapsed: lastBrewFrameSnapshot.elapsedSec,
      profilePhase: lastBrewFrameSnapshot.profile.statusPhase,
      dripperPhase: lastBrewFrameSnapshot.dripperPhase,
      choreoType: lastBrewFrameSnapshot.choreoType,
      inPour: lastBrewFrameSnapshot.directive.inPourWindow,
    })`, ctx);
    assert.equal(afterState.profilePhase, 'resting', 'Curve must enter resting');
    assert.equal(afterState.inPour, false, 'Directive must exit pour window on exact same frame');
    assert.equal(afterState.dripperPhase, 'bloom_wait', 'Cutaway must switch to bloom_wait on exact same frame');
    assert.equal(afterState.choreoType, 'bloom_wait', 'Choreography must switch to bloom_wait on exact same frame');
    assert.equal(document.getElementById('zen-morph-kettle').style.opacity, '0', 'Kettle must hide on exact same frame');
    assert.equal(document.getElementById('zen-choreography-label').textContent, '停壺悶蒸');
    assert.equal(document.getElementById('zen-curve-flow-rate').textContent, '0.0');
    assert.equal(document.getElementById('zen-pour-marker-dot').getAttribute('fill'), '#F59E0B', 'Ring pour marker must turn hit amber on exact same frame');
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 3: Continuous lockstep motion + monotonic progression (zero fake precision)
// ---------------------------------------------------------------------------
runTest('3. Continuous 60fps progression & no fake precision in displayed metrics', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;
    vm.runInContext(`
      selectRoast('medium');
      selectMethod('four_six');
      selectBrewMode('hot');
      onDoseCommit(15);
      openZenBaristaMode();
      startBrewTimerNow();
    `, ctx);

    let prevPlayheadX = -1;
    let prevLiquidY = 999;
    let rotTransforms = new Set();
    let streamDashOffsets = new Set();

    // Sample 10 frames across 5 seconds of active bloom pouring
    for (let i = 0; i < 10; i++) {
      clock.advance(500, 50);

      const dotX = parseFloat(document.getElementById('zen-curve-playhead-dot').getAttribute('cx'));
      const liqY = parseFloat(document.getElementById('zen-morph-liquid').getAttribute('y'));
      const rotT = document.getElementById('zen-choreo-rot').getAttribute('transform');
      const streamOff = document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset');

      assert.ok(dotX > prevPlayheadX, `Playhead cx must advance monotonically (${prevPlayheadX} -> ${dotX})`);
      assert.ok(liqY <= prevLiquidY, `Server liquid y must rise monotonically (${prevLiquidY} -> ${liqY})`);
      prevPlayheadX = dotX;
      prevLiquidY = liqY;
      rotTransforms.add(rotT);
      streamDashOffsets.add(streamOff);

      // No fake precision invariants
      assert.match(document.getElementById('zen-timer-digits').textContent, /^\d{2}:\d{2}$/, 'Timer must stay MM:SS');
      assert.match(document.getElementById('zen-target-water').textContent, /^\d+$/, 'Target water must stay integer grams');
      assert.match(document.getElementById('zen-curve-flow-rate').textContent, /^\d+\.\d$/, 'Flow rate must stay 1 decimal place');
    }

    assert.ok(rotTransforms.size >= 8, `Choreography rotation must animate continuously (got ${rotTransforms.size} unique poses)`);
    assert.ok(streamDashOffsets.size >= 5, `Cutaway stream dashoffset must animate continuously (got ${streamDashOffsets.size} unique offsets)`);
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 4: Pause / Resume / Reset / Skip / Overtime / Complete invariants
// ---------------------------------------------------------------------------
runTest('4. Pause freezes all 3 visuals identically; Resume continues without jump; Reset & Complete clean', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;
    vm.runInContext(`
      selectRoast('medium');
      selectMethod('four_six');
      selectBrewMode('hot');
      onDoseCommit(15);
      openZenBaristaMode();
      startBrewTimerNow();
    `, ctx);

    // Run to 5.25s then pause
    clock.advance(5250, 50);
    vm.runInContext(`toggleTimer();`, ctx);

    assert.equal(vm.runInContext(`timerRunning`, ctx), false);
    assert.equal(clock.activeRafCount(), 0, 'Pause must stop brewClockRAF');
    assert.equal(clock.activeIntervalCount(), 0);

    const snapPaused = {
      elapsed: vm.runInContext(`timerElapsedSec`, ctx),
      cx: document.getElementById('zen-curve-playhead-dot').getAttribute('cx'),
      liqY: document.getElementById('zen-morph-liquid').getAttribute('y'),
      rot: document.getElementById('zen-choreo-rot').getAttribute('transform'),
      rad: document.getElementById('zen-choreo-rad').getAttribute('transform'),
      streamOff: document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset'),
      ringOff: document.getElementById('zen-progress-ring-arc').getAttribute('stroke-dashoffset'),
    };
    assert.equal(document.getElementById('zen-dripper-host').classList.contains('timer-paused'), true);
    assert.equal(document.getElementById('zen-choreography-host').classList.contains('timer-paused'), true);

    // Advance virtual clock 20 seconds while paused -> NOTHING may move!
    clock.advance(20000, 200);
    assert.equal(vm.runInContext(`timerElapsedSec`, ctx), snapPaused.elapsed);
    assert.equal(document.getElementById('zen-curve-playhead-dot').getAttribute('cx'), snapPaused.cx);
    assert.equal(document.getElementById('zen-morph-liquid').getAttribute('y'), snapPaused.liqY);
    assert.equal(document.getElementById('zen-choreo-rot').getAttribute('transform'), snapPaused.rot);
    assert.equal(document.getElementById('zen-choreo-rad').getAttribute('transform'), snapPaused.rad);
    assert.equal(document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset'), snapPaused.streamOff);
    assert.equal(document.getElementById('zen-progress-ring-arc').getAttribute('stroke-dashoffset'), snapPaused.ringOff);

    // Resume -> continues from exact 5.25s with ZERO 20s jump!
    vm.runInContext(`toggleTimer();`, ctx);
    assert.equal(vm.runInContext(`timerRunning`, ctx), true);
    assert.equal(clock.activeRafCount(), 1);
    clock.stepFrame(50);
    const resumedElapsed = vm.runInContext(`timerElapsedSec`, ctx);
    assert.ok(Math.abs(resumedElapsed - (snapPaused.elapsed + 0.05)) < 0.005,
      `Expected resumed elapsed ~${snapPaused.elapsed + 0.05}, got ${resumedElapsed}`);

    // Skip to next step & verify synchronous jump
    const step1Start = vm.runInContext(`currentStepsCache[1].startSec`, ctx);
    vm.runInContext(`skipToNextStep();`, ctx);
    assert.equal(vm.runInContext(`timerSeconds`, ctx), step1Start);
    assert.equal(document.getElementById('zen-choreography-label').textContent, '螺旋繞圈');
    assert.equal(document.getElementById('zen-choreo-rot').getAttribute('transform'), 'rotate(0.00 60 60)');

    // Jump to completion + 3s overtime
    const totalSec = vm.runInContext(`totalBrewSeconds`, ctx);
    vm.runInContext(`
      timerElapsedSec = totalBrewSeconds - 1;
      timerSeconds = totalBrewSeconds - 1;
      timerStartTime = getBrewClockNowMs() - timerElapsedSec * 1000;
    `, ctx);
    clock.advance(4000, 50);
    assert.equal(vm.runInContext(`timerSeconds`, ctx), totalSec + 3);
    assert.equal(document.getElementById('zen-step-indicator').textContent, '萃取完成');
    assert.equal(document.getElementById('zen-choreography-label').textContent, '萃取完成');
    assert.equal(document.getElementById('zen-progress-ring-arc').getAttribute('stroke'), '#34D399');
    assert.equal(document.getElementById('zen-complete-actions').classList.contains('hidden'), false);

    // Reset -> returns cleanly to idle and stops rAF
    vm.runInContext(`resetTimer();`, ctx);
    assert.equal(vm.runInContext(`timerRunning`, ctx), false);
    assert.equal(vm.runInContext(`timerSeconds`, ctx), 0);
    assert.equal(vm.runInContext(`timerElapsedSec`, ctx), 0);
    assert.equal(clock.activeRafCount(), 0);
    assert.equal(document.getElementById('zen-timer-digits').textContent, '00:00');
    assert.equal(document.getElementById('zen-target-water').textContent, '0');
    assert.equal(document.getElementById('zen-choreography-label').textContent, '等待注水');
    assert.equal(document.getElementById('zen-morph-kettle').style.opacity, '0');
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 5: Countdown cancel & Zen close/reopen while running + background visibilitychange
// ---------------------------------------------------------------------------
runTest('5. Countdown cancel, Zen close/reopen & background tab visibilitychange sync cleanly', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;

    // Cancel mid-countdown
    vm.runInContext(`toggleTimer();`, ctx);
    clock.advance(500, 50);
    vm.runInContext(`cancelBrewCountdown();`, ctx);
    assert.equal(vm.runInContext(`brewCountdownActive`, ctx), false);
    assert.equal(clock.activeRafCount(), 0, 'Cancelling countdown must stop rAF');

    // Start brewing, close Zen modal while running, advance 5s, reopen Zen -> instant sync
    vm.runInContext(`startBrewTimerNow();`, ctx);
    clock.advance(2000, 50);
    vm.runInContext(`closeZenBaristaMode();`, ctx);
    assert.equal(vm.runInContext(`isZenModeOpen`, ctx), false);
    assert.equal(vm.runInContext(`timerRunning`, ctx), true);
    clock.advance(5000, 50);
    assert.equal(vm.runInContext(`timerSeconds`, ctx), 7);
    vm.runInContext(`openZenBaristaMode();`, ctx);
    assert.equal(document.getElementById('zen-timer-digits').textContent, '00:07');

    // Simulate tab going hidden -> stops rAF, enables background audio fallback interval
    document.hidden = true;
    document.visibilityState = 'hidden';
    document.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(clock.activeRafCount(), 0, 'Hidden tab should pause rAF');
    assert.equal(clock.activeIntervalCount(), 1, 'Hidden tab should enable single bg audio fallback');

    // Advance 3s while hidden -> timer still tracks accurately
    clock.advance(3000, 250);
    assert.equal(vm.runInContext(`timerSeconds`, ctx), 10);

    // Return to foreground -> clears bg interval, resumes single rAF, syncs Zen visuals immediately
    document.hidden = false;
    document.visibilityState = 'visible';
    document.dispatchEvent({ type: 'visibilitychange' });
    assert.equal(clock.activeIntervalCount(), 0, 'Returning visible must clear bg fallback interval');
    assert.equal(clock.activeRafCount(), 1, 'Returning visible must resume single rAF');
    assert.equal(document.getElementById('zen-timer-digits').textContent, '00:10');
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 6: prefers-reduced-motion: reduce freezes motion while timer/progress keep syncing
// ---------------------------------------------------------------------------
runTest('6. prefers-reduced-motion freezes cyclic motion while keeping timer & progress synced', () => {
  const { app, clock } = bootApp({ reducedMotion: true });
  try {
    const { ctx, document } = app;
    vm.runInContext(`
      selectRoast('medium');
      selectMethod('four_six');
      selectBrewMode('hot');
      onDoseCommit(15);
      openZenBaristaMode();
      startBrewTimerNow();
    `, ctx);

    clock.advance(4000, 100);
    // Timer, water target, curve playhead & liquid level MUST still progress
    assert.equal(document.getElementById('zen-timer-digits').textContent, '00:04');
    assert.ok(parseInt(document.getElementById('zen-target-water').textContent, 10) > 0);
    assert.ok(parseFloat(document.getElementById('zen-curve-playhead-dot').getAttribute('cx')) > 10);

    // Cyclic animations MUST stay frozen at canonical static pose
    assert.equal(document.getElementById('zen-choreo-rot').getAttribute('transform'), 'rotate(0 60 60)');
    assert.equal(document.getElementById('zen-choreo-rad').getAttribute('transform'), 'translate(0 -4)');
    assert.equal(document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset'), '0');
    assert.equal(document.getElementById('zen-morph-drip').getAttribute('stroke-dashoffset'), '0');
    assert.equal(document.getElementById('zen-morph-bloom-path').getAttribute('transform'), null);
    assert.equal(document.getElementById('zen-morph-steam-0').getAttribute('transform'), null);

    // Live toggle reduced-motion OFF -> immediately resumes clock-driven motion at current elapsedSec!
    app.setReducedMotion(false);
    clock.stepFrame(100);
    assert.notEqual(document.getElementById('zen-choreo-rot').getAttribute('transform'), 'rotate(0 60 60)');
    assert.notEqual(document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset'), '0');

    // Live toggle reduced-motion back ON -> immediately returns to canonical static pose!
    app.setReducedMotion(true);
    assert.equal(document.getElementById('zen-choreo-rot').getAttribute('transform'), 'rotate(0 60 60)');
    assert.equal(document.getElementById('zen-morph-stream').getAttribute('stroke-dashoffset'), '0');
    assert.equal(app.errors.length, 0);
  } finally {
    app.destroy();
  }
});

// ---------------------------------------------------------------------------
// Test 7: All 6 methods x hot/iced sweep + SVG element density parity
// ---------------------------------------------------------------------------
runTest('7. All 6 methods × hot/iced full-step sweep & v1.x SVG element density preserved', () => {
  const { app, clock } = bootApp({ reducedMotion: false });
  try {
    const { ctx, document } = app;
    const methods = ['four_six', 'single_pour', 'three_stage', 'hoffmann', 'matsuya', 'immersion'];
    const modes = ['hot', 'iced'];

    for (const method of methods) {
      for (const brewMode of modes) {
        vm.runInContext(`
          resetTimer();
          selectRoast('medium');
          selectMethod(${JSON.stringify(method)});
          selectBrewMode(${JSON.stringify(brewMode)});
          onDoseCommit(15);
          openZenBaristaMode();
        `, ctx);

        // Verify v1.x cutaway SVG density (exact element count, zero added/removed)
        const dripperCounts = countSvgPrimitives(document.getElementById('zen-dripper-host'));
        assert.equal(dripperCounts.svg, 1, `${method}/${brewMode} cutaway svg count`);
        assert.equal(dripperCounts.rect, 5, `${method}/${brewMode} cutaway rect count (1 liquid + 3 ice + 1 valve)`);
        assert.equal(dripperCounts.circle, 2, `${method}/${brewMode} cutaway circle count (2 drips)`);
        assert.equal(dripperCounts.line, 5, `${method}/${brewMode} cutaway line count (3 scale + 1 stand + 1 lever)`);

        // Sample start, mid-pour, post-pour, and end of every step via single clock
        const steps = vm.runInContext(`getIntegratedFlowTrack().map(s => ({
          startSec: s.step.startSec,
          endSec: s.step.endSec,
          effPour: s.effectivePourSec,
          animType: s.step.animType,
        }))`, ctx);

        vm.runInContext(`startBrewTimerNow();`, ctx);
        for (const st of steps) {
          const sampleTimes = [st.startSec + 0.5];
          if (st.effPour > 0.6) {
            sampleTimes.push(st.startSec + st.effPour * 0.5);
            if (st.startSec + st.effPour + 0.5 < st.endSec) {
              sampleTimes.push(st.startSec + st.effPour + 0.5);
            }
          }
          for (const tSec of sampleTimes) {
            vm.runInContext(`
              timerElapsedSec = ${tSec};
              timerSeconds = Math.floor(${tSec});
              timerStartTime = getBrewClockNowMs() - (${tSec} * 1000);
              syncBrewModeFromClock({ elapsedSec: ${tSec}, forceChrome: false });
            `, ctx);
            const snap = vm.runInContext(`({
              inPour: lastBrewFrameSnapshot.directive.inPourWindow,
              profilePhase: lastBrewFrameSnapshot.profile.statusPhase,
            })`, ctx);
            if (st.effPour > 0 && tSec < st.startSec + st.effPour) {
              assert.equal(snap.profilePhase, 'pouring', `${method}/${brewMode} t=${tSec} curve pouring`);
              assert.equal(snap.inPour, true, `${method}/${brewMode} t=${tSec} directive inPourWindow`);
            } else {
              assert.notEqual(snap.profilePhase, 'pouring', `${method}/${brewMode} t=${tSec} curve not pouring`);
              assert.equal(snap.inPour, false, `${method}/${brewMode} t=${tSec} directive not inPourWindow`);
            }
          }
        }

        // Verify iced mode ice cubes visibility
        const iceOp = document.getElementById('zen-morph-ice-cubes').style.opacity;
        if (brewMode === 'iced') {
          assert.equal(iceOp, '1', `${method}/iced must show ice cubes`);
        }

        // Verify immersion valve visibility
        const valveOp = document.getElementById('zen-morph-valve').style.opacity;
        assert.equal(valveOp, method === 'immersion' ? '1' : '0', `${method}/${brewMode} valve visibility`);
      }
    }

    assert.equal(app.errors.length, 0, `App errors during sweep: ${app.errors.join('; ')}`);
  } finally {
    app.destroy();
  }
});

if (!process.exitCode) {
  console.log('\nPASS: All 7 Single Brew Clock verification suites passed (0 app errors)');
}
