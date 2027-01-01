#!/usr/bin/env node
/**
 * Bloom v2.19.1 Fixes Verification Suite
 *
 *   1. Persistent why line (no transient chip), updates on roast/dose, 0 normal chips
 *   2. Total time bar visible by default (no is-primary-only)
 *   3. Inspiration: mood switch returns to front face, no auto draw, apply disabled until draw
 *   4. Version sync & forbidden wording
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');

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
    console.error(`        ${err.stack || err.message}`);
    return false;
  }
}

function withApp(fn, opts = {}) {
  const app = loadBrewCraftApp(opts);
  try {
    const run = (code) => vm.runInContext(code, app.ctx);
    fn(app, run);
    assert.equal(app.errors.length, 0, `app errors: ${JSON.stringify(app.errors)}`);
  } finally {
    app.destroy();
  }
}

console.log('Running Bloom v2.19.1 Fixes test suite...\n');
const results = [];

// 1. Persistent why line
results.push(runSuite('1. Persistent why line: no transient chip, updates on roast/dose, 0 normal chips', () => {
  assert.equal(/setTransientWhyChip|transientWhyChip|is-transient/.test(html), false, 'transient machinery must be removed');
  const chipsIdx = html.indexOf('id="finetune-why-chips"');
  const lineIdx = html.indexOf('id="finetune-why-line"');
  const hostIdx = html.indexOf('id="honest-range-bars-host"');
  assert.ok(chipsIdx > 0 && lineIdx > chipsIdx && lineIdx < hostIdx, 'why line sits after chips and before range bars');
  assert.match(html, /\.finetune-why-line\s*\{[^}]*margin:\s*0;[^}]*font-size:\s*12px;[^}]*line-height:\s*1\.45;[^}]*color:\s*var\(--muted\);/);

  const clock = createVirtualClock(1000);
  withApp((app, run) => {
    const { document } = app;
    const line = () => document.getElementById('finetune-why-line').textContent;
    const chips = () => (document.getElementById('finetune-why-chips')?.querySelectorAll('.finetune-why-chip') || []).length;

    run(`selectMethod('three_stage'); selectRoast('medium'); onDoseCommit(15);`);
    assert.ok(line().length > 0, 'why line present initially');
    assert.equal(chips(), 0, 'normal state 0 chips');

    run(`selectRoast('light');`);
    const aL = run(`getMethodAnchor('three_stage','light',3,15)`);
    assert.equal(line(), `淺焙難萃取，建議 ${aL.baseTemp}°C`);
    assert.match(line(), /淺焙/);
    assert.match(line(), /\d+°C/);
    assert.ok(line().length <= 18);
    assert.equal(chips(), 0);
    clock.advance(10000);
    assert.equal(line().includes('淺焙'), true, 'why line persists after 10s');
    assert.equal(chips(), 0);

    run(`selectRoast('dark');`);
    assert.match(line(), /深焙易萃取，建議 \d+°C/);
    run(`selectRoast('medium');`);
    assert.match(line(), /中焙基準/);

    // dose: 30g -> grind shift or tail delta clause
    run(`onDoseCommit(30);`);
    const a30 = run(`getMethodAnchor('three_stage','medium',3,30)`);
    assert.ok(line().includes(`30g`), 'dose clause updates');
    if (a30.grindShift !== 0) assert.match(line(), /調(粗|細)1階/);
    else if (a30.tailDeltaSec !== 0) assert.match(line(), /尾段\+?-?\d+s/);
    else assert.match(line(), /30g/);
    assert.ok(line().length <= 18, `"${line()}" <= 18 chars`);
    clock.advance(10000);
    assert.ok(line().includes('30g'), 'dose line persists after 10s');

    run(`onDoseCommit(10);`);
    assert.ok(line().includes('10g'));
    assert.match(line(), /尾段-\d+s|調細1階/);

    // method clauses (use anchor dose so method clause is primary)
    run(`selectMethod('hoffmann'); onDoseCommit(30);`);
    assert.match(line(), /^原版近沸 \d+°C/);
    run(`selectMethod('matsuya'); onDoseCommit(18);`);
    assert.match(line(), /^傳承 96°C/);

    // every method × roast × dose keeps <=18 chars (v2.23.0 concise why-line)
    for (const m of ['four_six', 'three_stage', 'single_pour', 'hoffmann', 'matsuya', 'immersion']) {
      for (const r of ['light', 'medium_light', 'medium', 'medium_dark', 'dark']) {
        for (const d of [10, 15, 20, 30]) {
          run(`selectMethod('${m}'); selectRoast('${r}'); onDoseCommit(${d});`);
          assert.ok(line().length > 0 && line().length <= 18, `${m}/${r}/${d}: "${line()}" (${line().length})`);
        }
      }
    }
  }, { clock, reducedMotion: false });
}));

// 2. Total time visible by default
results.push(runSuite('2. Total time bar visible by default (no is-primary-only)', () => {
  assert.equal(html.includes('is-primary-only'), false, 'is-primary-only must be gone from index.html');
  assert.doesNotMatch(html, /honest-range-item\[data-range-item="time"\]\s*\{\s*display:\s*none/);
  assert.match(html, /<div id="honest-range-bars-host" class="p-3\.5/);
  withApp((app, run) => {
    const { document } = app;
    const host = document.getElementById('honest-range-bars-host');
    assert.equal(run(`finetuneMoreOpen`), false, 'More closed');
    assert.equal(host.classList.contains('is-primary-only'), false);
    assert.ok(host.innerHTML.includes('data-range-item="time"'), 'time row in DOM before More');
    run(`toggleFineTuneMore();`);
    assert.equal(host.classList.contains('is-primary-only'), false);
    assert.equal(document.getElementById('finetune-more-panel').classList.contains('hidden'), false, 'More still expands panel');
    assert.ok(host.innerHTML.includes('data-range-item="time"'));
    run(`toggleFineTuneMore();`);
    assert.equal(document.getElementById('finetune-more-panel').classList.contains('hidden'), true);
  });
}));

// 3. Inspiration reset to front
results.push(runSuite('3. Inspiration: mood switch back to front face, no auto draw, apply disabled until draw', () => {
  assert.match(html, /#mood-apply-btn:disabled\s*\{\s*opacity:\s*\.45;\s*cursor:\s*not-allowed;\s*\}/);
  assert.match(html, /id="mood-apply-btn" disabled /);
  const clock = createVirtualClock(1000);
  withApp((app, run) => {
    const { document } = app;
    const flipEl = document.getElementById('inspire-flip-card');
    const applyBtn = document.getElementById('mood-apply-btn');
    assert.equal(applyBtn.disabled, true, 'apply initially disabled');

    run(`openMoodMatcherModal();`);
    assert.equal(flipEl.classList.contains('is-flipped'), false);
    assert.equal(run(`currentMoodMatch`), null);
    assert.equal(applyBtn.disabled, true);

    run(`rollMoodMatch();`);
    assert.equal(flipEl.classList.contains('is-flipped'), true, 'click draw flips');
    assert.equal(applyBtn.disabled, false, 'apply enabled after draw');
    assert.notEqual(run(`currentMoodMatch`), null);

    run(`selectMoodPreset('rainy_cozy');`);
    assert.equal(flipEl.classList.contains('is-flipped'), false, 'switch mood returns to front');
    assert.equal(run(`currentMoodMatch`), null, 'currentMoodMatch cleared');
    assert.equal(applyBtn.disabled, true, 'apply disabled after switch');
    clock.advance(1000);
    assert.equal(flipEl.classList.contains('is-flipped'), false, 'no auto flip');
    assert.equal(run(`currentMoodMatch`), null, 'no auto draw');
    assert.equal(document.querySelector('button[data-mood="rainy_cozy"]').getAttribute('aria-pressed'), 'true');

    // apply does nothing without a draw
    const before = run(`JSON.stringify({m: state.method, r: state.roast, d: state.dose, dr: state.dripper})`);
    run(`applyMoodMatch();`);
    assert.equal(run(`JSON.stringify({m: state.method, r: state.roast, d: state.dose, dr: state.dripper})`), before, 'apply without match is a no-op');
    assert.equal(run(`currentMoodMatch`), null);

    // draw after switch flips and enables apply
    run(`rollMoodMatch();`);
    clock.advance(400);
    assert.equal(flipEl.classList.contains('is-flipped'), true);
    assert.equal(applyBtn.disabled, false);

    // switch while a re-flip timer is pending: timer cleared, stays on front
    run(`rollMoodMatch();`);
    run(`selectMoodPreset('morning_bright');`);
    clock.advance(1000);
    assert.equal(flipEl.classList.contains('is-flipped'), false, 'pending flip timer cleared by reset');
    assert.equal(run(`currentMoodMatch`), null);

    // reopen modal resets too
    run(`rollMoodMatch(); closeMoodMatcherModal(); openMoodMatcherModal();`);
    assert.equal(flipEl.classList.contains('is-flipped'), false);
    assert.equal(run(`currentMoodMatch`), null);
    assert.equal(applyBtn.disabled, true);
  }, { clock, reducedMotion: false });
}));

// 4. Version sync & wording
results.push(runSuite('4. Version 2.19.4 sync across files, no 帶外', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8'));
  const sw = fs.readFileSync(path.join(REPO_ROOT, 'sw.js'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_ROOT, 'README.md'), 'utf8');
  assert.equal(pkg.version, '2.23.4');
  assert.match(sw, /const APP_VERSION = '2.23.4';/);
  assert.match(html, /const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g) || []).length, 3);
  assert.equal(html.includes('>v2.19.0<'), false);
  assert.match(readme, /^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(readme.indexOf('**v2.19.1**') > 0 && readme.indexOf('**v2.19.1**') < readme.indexOf('**v2.19.0**'));
  assert.equal(html.includes('帶外'), false);
  assert.equal(readme.includes('帶外'), false);
  withApp((app) => {
    assert.equal(app.getAppVersion(), '2.23.4');
    assert.equal(app.document.getElementById('settings-app-version')?.textContent, 'v2.23.4');
  });
}));

const failed = results.filter((r) => !r).length;
console.log('');
if (failed > 0) {
  console.error(`FAIL: ${failed}/${results.length} suites failed.`);
  process.exit(1);
}
console.log(`PASS: All ${results.length} Bloom v2.19.1 Fixes suites passed (0 app errors)`);
