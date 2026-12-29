#!/usr/bin/env node
/**
 * BrewCraft Golden Matrix QA Harness
 *
 * Evaluates the full 240-case brewing parameter matrix:
 *   6 methods × 5 roasts × 4 doses (10, 15, 20, 30g) × 2 brew modes (hot, iced)
 *
 * Modes:
 *   Diff (default): node tests/golden-matrix.mjs [--diff] [--golden <path>] [--html <path>] [--json] [--verbose]
 *   Generate:       node tests/golden-matrix.mjs --update  (or `generate`)
 *
 * Exit codes:
 *   0  - All 240 cases match golden with 0 app errors / invariant failures
 *   1  - Mismatch, missing golden file, invariant violation, or app runtime error
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

export const MATRIX_METHODS = [
  'four_six',
  'single_pour',
  'three_stage',
  'hoffmann',
  'matsuya',
  'immersion',
];

export const MATRIX_ROASTS = [
  'light',
  'medium_light',
  'medium',
  'medium_dark',
  'dark',
];

export const MATRIX_DOSES = [10, 15, 20, 30];

export const MATRIX_BREW_MODES = ['hot', 'iced'];

function parseArgs(argv) {
  const opts = {
    mode: 'diff',
    goldenPath: path.join(__dirname, 'golden-matrix.json'),
    htmlPath: path.join(REPO_ROOT, 'index.html'),
    json: false,
    verbose: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === 'generate' || arg === 'update' || arg === '--generate' || arg === '--update' || arg === '-u') {
      opts.mode = 'generate';
    } else if (arg === 'diff' || arg === '--diff') {
      opts.mode = 'diff';
    } else if (arg === '--golden' && argv[i + 1]) {
      opts.goldenPath = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--html' && argv[i + 1]) {
      opts.htmlPath = path.resolve(process.cwd(), argv[++i]);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--verbose' || arg === '-v') {
      opts.verbose = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return opts;
}

function caseKey(combo) {
  return `${combo.method}|${combo.roast}|${combo.dose}g|${combo.brewMode}`;
}

function checkInvariants(key, snap) {
  const issues = [];

  if (!Number.isFinite(snap.waterTemp)) issues.push(`waterTemp is not finite (${snap.waterTemp})`);
  if (!Number.isFinite(snap.ratio)) issues.push(`ratio is not finite (${snap.ratio})`);
  if (!Number.isFinite(snap.totalWater) || snap.totalWater <= 0) {
    issues.push(`totalWater invalid (${snap.totalWater})`);
  }
  if (snap.brewMode === 'hot' && snap.iceWeight !== 0) {
    issues.push(`hot brew must have iceWeight=0, got ${snap.iceWeight}`);
  }
  if (snap.brewMode === 'iced' && (!Number.isFinite(snap.iceWeight) || snap.iceWeight <= 0)) {
    issues.push(`iced brew must have iceWeight>0, got ${snap.iceWeight}`);
  }
  if (snap.totalLiquidMass !== snap.totalWater + snap.iceWeight) {
    issues.push(`totalLiquidMass (${snap.totalLiquidMass}) !== totalWater (${snap.totalWater}) + iceWeight (${snap.iceWeight})`);
  }

  if (snap.domCheck) {
    if (snap.domCheck.tempText !== `${snap.waterTemp}°C`) {
      issues.push(`DOM param-temp mismatch: "${snap.domCheck.tempText}" vs "${snap.waterTemp}°C"`);
    }
    if (snap.domCheck.ratioText !== `1:${snap.ratio}`) {
      issues.push(`DOM param-ratio mismatch: "${snap.domCheck.ratioText}" vs "1:${snap.ratio}"`);
    }
    if (snap.domCheck.waterText !== `${snap.totalWater}g`) {
      issues.push(`DOM param-water mismatch: "${snap.domCheck.waterText}" vs "${snap.totalWater}g"`);
    }
  }

  if (!Array.isArray(snap.steps) || snap.steps.length === 0) {
    issues.push('steps array is empty');
    return issues;
  }

  let prevEnd = 0;
  let prevCum = 0;
  for (let i = 0; i < snap.steps.length; i++) {
    const st = snap.steps[i];
    if (st.startSec !== prevEnd) {
      issues.push(`steps[${i}].startSec (${st.startSec}) !== previous endSec (${prevEnd})`);
    }
    if (st.endSec !== st.startSec + st.durationSec) {
      issues.push(`steps[${i}].endSec (${st.endSec}) !== startSec+durationSec (${st.startSec + st.durationSec})`);
    }
    if (st.cumulative !== prevCum + st.amount) {
      issues.push(`steps[${i}].cumulative (${st.cumulative}) !== prevCum+amount (${prevCum + st.amount})`);
    }
    if (!Number.isFinite(st.flowRateGps) || st.flowRateGps < 0) {
      issues.push(`steps[${i}].flowRateGps invalid (${st.flowRateGps})`);
    }
    if (st.amount === 0 && st.flowRateGps !== 0) {
      issues.push(`steps[${i}] has amount=0 but flowRateGps=${st.flowRateGps}`);
    }
    prevEnd = st.endSec;
    prevCum = st.cumulative;
  }

  if (prevEnd !== snap.totalDurationSec) {
    issues.push(`last step endSec (${prevEnd}) !== totalDurationSec (${snap.totalDurationSec})`);
  }
  if (prevCum !== snap.totalWater) {
    issues.push(`last step cumulative (${prevCum}) !== totalWater (${snap.totalWater})`);
  }

  return issues.map((msg) => `[${key}] ${msg}`);
}

const GRIND_ORDER = [
  '極細研磨',
  '細研磨',
  '中細偏細',
  '中細研磨',
  '中度研磨',
  '中粗研磨',
  '偏粗研磨',
  '粗研磨',
];

function checkMatrixDirectionalInvariants(cases) {
  const issues = [];

  for (const method of MATRIX_METHODS) {
    for (const brewMode of MATRIX_BREW_MODES) {
      // 1. 比例不變式：同一手法跨所有烘焙與粉量，ratio 必須完全恆定
      const baseCase = cases[caseKey({ method, roast: 'medium', dose: 15, brewMode })];
      if (!baseCase) continue;
      const expectedRatio = baseCase.ratio;
      for (const roast of MATRIX_ROASTS) {
        for (const dose of MATRIX_DOSES) {
          const k = caseKey({ method, roast, dose, brewMode });
          const c = cases[k];
          if (!c) continue;
          if (c.ratio !== expectedRatio) {
            issues.push(`[DIRECTION][${k}] ratio invariant violated: got ${c.ratio}, expected ${expectedRatio}`);
          }
        }
      }

      // 2. 溫度隨烘焙單調不增（淺→深），且通用手法嚴格遞減、Hoffmann/松屋原版恆定 96°C、水溫不隨粉量變
      for (const dose of MATRIX_DOSES) {
        let prevTemp = Infinity;
        let prevRoast = null;
        for (const roast of MATRIX_ROASTS) {
          const k = caseKey({ method, roast, dose, brewMode });
          const c = cases[k];
          if (!c) continue;
          if (c.waterTemp > prevTemp) {
            issues.push(
              `[DIRECTION][${k}] waterTemp must be monotonically non-increasing with roast (${prevRoast}=${prevTemp} -> ${roast}=${c.waterTemp})`
            );
          }
          if ((method === 'hoffmann' || method === 'matsuya') && c.waterTemp !== 96) {
            issues.push(`[DIRECTION][${k}] original-locked ${method} waterTemp must remain 96°C, got ${c.waterTemp}`);
          }
          const refDoseCase = cases[caseKey({ method, roast, dose: MATRIX_DOSES[0], brewMode })];
          if (refDoseCase && c.waterTemp !== refDoseCase.waterTemp) {
            issues.push(
              `[DIRECTION][${k}] waterTemp must not change with dose (${MATRIX_DOSES[0]}g=${refDoseCase.waterTemp} vs ${dose}g=${c.waterTemp})`
            );
          }
          prevTemp = c.waterTemp;
          prevRoast = roast;
        }
        if (method === 'three_stage' || method === 'single_pour' || method === 'immersion') {
          const lightC = cases[caseKey({ method, roast: 'light', dose, brewMode })];
          const darkC = cases[caseKey({ method, roast: 'dark', dose, brewMode })];
          if (lightC && darkC && !(lightC.waterTemp > darkC.waterTemp)) {
            issues.push(
              `[DIRECTION][${method}|${dose}g|${brewMode}] generic method light temp (${lightC.waterTemp}) must be strictly higher than dark temp (${darkC.waterTemp})`
            );
          }
        }
      }

      // 3. 研磨隨粉量單調不減（10→15→20→30g），且烘焙不移階、與基準差封頂 ±1 階
      for (const roast of MATRIX_ROASTS) {
        let prevIdx = -1;
        let prevDose = null;
        for (const dose of MATRIX_DOSES) {
          const k = caseKey({ method, roast, dose, brewMode });
          const c = cases[k];
          if (!c) continue;
          const idx = GRIND_ORDER.indexOf(c.grind);
          if (idx === -1) {
            issues.push(`[DIRECTION][${k}] unknown grind "${c.grind}"`);
            continue;
          }
          if (idx < prevIdx) {
            issues.push(
              `[DIRECTION][${k}] grind must be monotonically non-decreasing with dose (${prevDose}g=${GRIND_ORDER[prevIdx]} -> ${dose}g=${c.grind})`
            );
          }
          const refRoastCase = cases[caseKey({ method, roast: 'medium', dose, brewMode })];
          if (refRoastCase && c.grind !== refRoastCase.grind) {
            issues.push(
              `[DIRECTION][${k}] roast must not shift grind step (medium=${refRoastCase.grind} vs ${roast}=${c.grind})`
            );
          }
          prevIdx = idx;
          prevDose = dose;
        }
      }

      // 4. 總時間隨粉量單調不減（通用滲濾尾段拉長、悶蒸不動；原版／浸泡計時不動）
      for (const roast of MATRIX_ROASTS) {
        let prevDur = -1;
        let prevDose = null;
        const firstBloom = cases[caseKey({ method, roast, dose: MATRIX_DOSES[0], brewMode })]?.steps?.[0]?.durationSec;
        for (const dose of MATRIX_DOSES) {
          const k = caseKey({ method, roast, dose, brewMode });
          const c = cases[k];
          if (!c) continue;
          if (c.totalDurationSec < prevDur) {
            issues.push(
              `[DIRECTION][${k}] totalDurationSec must be monotonically non-decreasing with dose (${prevDose}g=${prevDur}s -> ${dose}g=${c.totalDurationSec}s)`
            );
          }
          if (c.steps?.[0]?.durationSec !== firstBloom) {
            issues.push(
              `[DIRECTION][${k}] bloom step duration must not change with dose (${firstBloom}s vs ${c.steps?.[0]?.durationSec}s)`
            );
          }
          if (method === 'hoffmann' || method === 'four_six' || method === 'matsuya' || method === 'immersion') {
            const refTimeCase = cases[caseKey({ method, roast, dose: MATRIX_DOSES[0], brewMode })];
            if (refTimeCase && c.totalDurationSec !== refTimeCase.totalDurationSec) {
              issues.push(
                `[DIRECTION][${k}] ${method} schedule must stay fixed across doses (${refTimeCase.totalDurationSec}s vs ${c.totalDurationSec}s)`
              );
            }
          }
          prevDur = c.totalDurationSec;
          prevDose = dose;
        }
      }
    }
  }

  return issues;
}

function stripTransientFields(snap) {
  const { domCheck: _omit, ...persisted } = snap;
  return persisted;
}

function runMatrix(htmlPath) {
  const app = loadBrewCraftApp({ htmlPath });
  const meta = app.getMatrixMetadata();
  const invariantErrors = [];
  const cases = {};

  try {
    // Verify app's defined methods & roasts match expected matrix dimensions
    const missingMethods = MATRIX_METHODS.filter((m) => !meta.methods.includes(m));
    const missingRoasts = MATRIX_ROASTS.filter((r) => !meta.roasts.includes(r));
    if (missingMethods.length > 0) {
      invariantErrors.push(`Missing methods in index.html METHOD_CONFIGS: ${missingMethods.join(', ')}`);
    }
    if (missingRoasts.length > 0) {
      invariantErrors.push(`Missing roasts in index.html ROAST_CONFIGS: ${missingRoasts.join(', ')}`);
    }

    for (const method of MATRIX_METHODS) {
      for (const roast of MATRIX_ROASTS) {
        for (const dose of MATRIX_DOSES) {
          for (const brewMode of MATRIX_BREW_MODES) {
            const combo = { method, roast, dose, brewMode };
            const key = caseKey(combo);
            const rawSnap = app.evaluateCombination(combo);
            const issues = checkInvariants(key, rawSnap);
            if (issues.length > 0) invariantErrors.push(...issues);
            cases[key] = stripTransientFields(rawSnap);
          }
        }
      }
    }
    invariantErrors.push(...checkMatrixDirectionalInvariants(cases));
  } finally {
    app.destroy();
  }

  return {
    snapshot: {
      schemaVersion: 1,
      matrix: {
        methods: MATRIX_METHODS,
        roasts: MATRIX_ROASTS,
        doses: MATRIX_DOSES,
        brewModes: MATRIX_BREW_MODES,
        totalCases: Object.keys(cases).length,
      },
      cases,
    },
    appVersion: meta.appVersion,
    appErrors: app.errors,
    appWarnings: app.warnings,
    invariantErrors,
  };
}

function diffValues(expected, actual, prefix = '') {
  const diffs = [];

  if (expected === actual) return diffs;
  if (typeof expected !== typeof actual || expected === null || actual === null) {
    diffs.push({ path: prefix || '(root)', expected, actual });
    return diffs;
  }

  if (Array.isArray(expected) || Array.isArray(actual)) {
    if (!Array.isArray(expected) || !Array.isArray(actual)) {
      diffs.push({ path: prefix || '(root)', expected, actual });
      return diffs;
    }
    if (expected.length !== actual.length) {
      diffs.push({
        path: `${prefix}.length`,
        expected: expected.length,
        actual: actual.length,
      });
    }
    const maxLen = Math.max(expected.length, actual.length);
    for (let i = 0; i < maxLen; i++) {
      const p = `${prefix}[${i}]`;
      if (i >= expected.length) {
        diffs.push({ path: p, expected: undefined, actual: actual[i] });
      } else if (i >= actual.length) {
        diffs.push({ path: p, expected: expected[i], actual: undefined });
      } else {
        diffs.push(...diffValues(expected[i], actual[i], p));
      }
    }
    return diffs;
  }

  if (typeof expected === 'object') {
    const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
    for (const k of keys) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (!(k in expected)) {
        diffs.push({ path: p, expected: undefined, actual: actual[k] });
      } else if (!(k in actual)) {
        diffs.push({ path: p, expected: expected[k], actual: undefined });
      } else {
        diffs.push(...diffValues(expected[k], actual[k], p));
      }
    }
    return diffs;
  }

  diffs.push({ path: prefix || '(root)', expected, actual });
  return diffs;
}

function compareSnapshots(golden, actual) {
  const goldenCases = golden?.cases || {};
  const actualCases = actual?.cases || {};
  const allKeys = [...new Set([...Object.keys(goldenCases), ...Object.keys(actualCases)])];

  const mismatched = [];
  const missingInActual = [];
  const extraInActual = [];
  let matchedCount = 0;

  for (const key of allKeys) {
    const inGolden = Object.prototype.hasOwnProperty.call(goldenCases, key);
    const inActual = Object.prototype.hasOwnProperty.call(actualCases, key);

    if (inGolden && !inActual) {
      missingInActual.push(key);
      continue;
    }
    if (!inGolden && inActual) {
      extraInActual.push(key);
      continue;
    }

    const fieldDiffs = diffValues(goldenCases[key], actualCases[key]);
    if (fieldDiffs.length > 0) {
      mismatched.push({ key, diffs: fieldDiffs });
    } else {
      matchedCount++;
    }
  }

  return {
    totalExpected: Object.keys(goldenCases).length,
    totalActual: Object.keys(actualCases).length,
    matchedCount,
    mismatched,
    missingInActual,
    extraInActual,
  };
}

function printUsage() {
  console.log(`BrewCraft Golden Matrix QA Harness

Usage:
  node tests/golden-matrix.mjs [diff] [options]       Compare current index.html against golden (default)
  node tests/golden-matrix.mjs --update [options]     Regenerate golden snapshot JSON (alias: generate)

Options:
  --golden <path>   Golden JSON path (default: tests/golden-matrix.json)
  --html <path>     Target index.html path (default: ./index.html)
  --json            Emit machine-readable JSON report in diff mode
  --verbose, -v     Print extra details
  --help, -h        Show this help message
`);
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (opts.help) {
    printUsage();
    process.exit(0);
  }

  const startMs = Date.now();
  const result = runMatrix(opts.htmlPath);
  const elapsedMs = Date.now() - startMs;

  const hasRuntimeProblems = result.appErrors.length > 0 || result.invariantErrors.length > 0;

  if (opts.mode === 'generate') {
    if (hasRuntimeProblems) {
      console.error('Refusing to write golden snapshot due to app/invariant errors:');
      for (const e of result.appErrors) console.error(`  [APP ERROR] ${e}`);
      for (const e of result.invariantErrors) console.error(`  [INVARIANT] ${e}`);
      process.exit(1);
    }

    fs.mkdirSync(path.dirname(opts.goldenPath), { recursive: true });
    fs.writeFileSync(opts.goldenPath, JSON.stringify(result.snapshot, null, 2) + '\n', 'utf8');
    console.log(
      `Generated golden snapshot: ${path.relative(REPO_ROOT, opts.goldenPath)} ` +
        `(${result.snapshot.matrix.totalCases} cases, app v${result.appVersion || 'unknown'}, ${elapsedMs}ms, 0 app errors)`
    );
    if (opts.verbose && result.appWarnings.length > 0) {
      console.log(`Warnings (${result.appWarnings.length}):`);
      for (const w of result.appWarnings) console.log(`  [WARN] ${w}`);
    }
    process.exit(0);
  }

  // Diff mode
  if (!fs.existsSync(opts.goldenPath)) {
    console.error(
      `Golden snapshot not found at ${opts.goldenPath}.\n` +
        `Run \`node tests/golden-matrix.mjs --update\` first to generate it.`
    );
    process.exit(1);
  }

  const golden = JSON.parse(fs.readFileSync(opts.goldenPath, 'utf8'));
  const cmp = compareSnapshots(golden, result.snapshot);
  const passed =
    !hasRuntimeProblems &&
    cmp.mismatched.length === 0 &&
    cmp.missingInActual.length === 0 &&
    cmp.extraInActual.length === 0 &&
    cmp.totalActual === 240;

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          passed,
          elapsedMs,
          appVersion: result.appVersion,
          appErrors: result.appErrors,
          invariantErrors: result.invariantErrors,
          comparison: cmp,
        },
        null,
        2
      )
    );
    process.exit(passed ? 0 : 1);
  }

  if (passed) {
    console.log(
      `PASS: ${cmp.matchedCount}/${cmp.totalExpected} golden matrix cases matched ` +
        `(6 methods × 5 roasts × 4 doses × 2 brew modes, app v${result.appVersion || 'unknown'}, 0 app errors, ${elapsedMs}ms)`
    );
    if (opts.verbose) {
      const sampleKeys = Object.keys(result.snapshot.cases).slice(0, 3);
      for (const k of sampleKeys) {
        const c = result.snapshot.cases[k];
        console.log(
          `  sample ${k}: ${c.waterTemp}°C, ${c.ratioLabel}, water=${c.totalWater}g, ice=${c.iceWeight}g, steps=${c.steps.length}, total=${c.totalDurationSec}s`
        );
      }
    }
    process.exit(0);
  }

  console.error(
    `FAIL: Golden matrix diff failed ` +
      `(matched=${cmp.matchedCount}/${cmp.totalExpected}, mismatched=${cmp.mismatched.length}, ` +
      `missing=${cmp.missingInActual.length}, extra=${cmp.extraInActual.length}, ` +
      `appErrors=${result.appErrors.length}, invariantErrors=${result.invariantErrors.length})`
  );

  for (const err of result.appErrors) {
    console.error(`  [APP ERROR] ${err}`);
  }
  for (const err of result.invariantErrors) {
    console.error(`  [INVARIANT] ${err}`);
  }
  for (const key of cmp.missingInActual) {
    console.error(`  [MISSING CASE] ${key}`);
  }
  for (const key of cmp.extraInActual) {
    console.error(`  [EXTRA CASE] ${key}`);
  }
  for (const item of cmp.mismatched) {
    console.error(`  [DIFF] ${item.key}`);
    for (const d of item.diffs) {
      console.error(`    - ${d.path}: expected ${JSON.stringify(d.expected)}, actual ${JSON.stringify(d.actual)}`);
    }
  }

  process.exit(1);
}

main();
