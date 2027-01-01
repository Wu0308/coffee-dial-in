#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const results = [];
function runSuite(name, fn){try{fn();console.log(`  PASS  ${name}`);return true;}catch(e){console.error(`  FAIL  ${name}\n${e.stack}`);return false;}}
function withApp(fn){const app=loadBrewCraftApp();try{const run=(c)=>JSON.parse(JSON.stringify(vm.runInContext(c,app.ctx)));fn(app,run);assert.equal(app.errors.length,0,app.errors.join(';'));}finally{app.destroy();}}
console.log('Running Bloom v2.20.1 extreme-warning suite...\n');
results.push(runSuite('1. normal & guardrail doses do not warn',()=>withApp((_a,run)=>{
  assert.equal(run(`(()=>{selectMethod('three_stage');onDoseCommit(15);return getExtremeBrewWarning();})()`),null);
  assert.equal(run(`(()=>{onDoseCommit(50);return getExtremeBrewWarning();})()`),null,'50g 1:15 guardrail achievable, no popup');
})));
results.push(runSuite('2. 50g x 1:20 warns total water',()=>withApp((_a,run)=>{
  const w=run(`(()=>{selectMethod('three_stage');state.customRatio=20;state.ratioAdjust=5;onDoseCommit(50);return getExtremeBrewWarning();})()`);
  assert.match(w,/1000g/);assert.match(w,/分兩壺/);
})));
results.push(runSuite('3. compressed custom time warns flow',()=>withApp((_a,run)=>{
  const w=run(`(()=>{selectMethod('three_stage');state.customRatio=20;state.ratioAdjust=5;onDoseCommit(30);state.customTotalTimeSec=60;calculateAndRender();return getExtremeBrewWarning();})()`);
  assert.match(w,/g\/s/);
})));
results.push(runSuite('4. popup gates fresh start only, still-can-brew',()=>{
  assert.match(html,/title: '參數難以達成'/);
  assert.match(html,/confirmText: '仍要沖'/);
  assert.match(html,/cancelText: '改參數'/);
  assert.match(html,/extremeBrewConfirmPending/);
}));
results.push(runSuite('5. version sync & no forbidden word',()=>{
  const pkg=JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8'));
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  const readme=fs.readFileSync(path.join(ROOT,'README.md'),'utf8');
  assert.equal(pkg.version,'2.23.4');
  assert.match(sw,/const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g)||[]).length,3);
  assert.match(readme,/^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(!html.includes('帶外'));
}));
if(results.includes(false))process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.20.1 suites passed (0 app errors)`);
