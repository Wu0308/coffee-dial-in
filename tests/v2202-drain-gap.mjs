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
console.log('Running Bloom v2.20.2 drain-gap suite...\n');

// 1. 原版錨點與護欄大粉量：六手法皆不警告（無誤報）
results.push(runSuite('1. anchors & guardrail doses: no drain-gap warning',()=>withApp((_a,run)=>{
  const out=run(`(()=>{
    const anchors={four_six:20,hoffmann:30,matsuya:18,single_pour:15,three_stage:15,immersion:15};
    const res={};
    for(const [m,d] of Object.entries(anchors)){
      selectMethod(m); onDoseCommit(d);
      res[m+'_anchor']=getNoDrainGapWarning(currentStepsCache);
      onDoseCommit(50);
      res[m+'_50g']=getNoDrainGapWarning(currentStepsCache);
      onDoseCommit(8);
      res[m+'_8g']=getNoDrainGapWarning(currentStepsCache);
    }
    return res;
  })()`);
  for(const [k,v] of Object.entries(out)) assert.equal(v,null,`${k} must not warn, got: ${v}`);
})));

// 2. 自訂總時間壓縮：注水＋落水 > 段長 → 警告且併入沖煮前彈窗理由
results.push(runSuite('2. compressed custom total time warns',()=>withApp((_a,run)=>{
  const w=run(`(()=>{selectMethod('three_stage');onDoseCommit(15);state.customTotalTimeSec=90;calculateAndRender();return getExtremeBrewWarning();})()`);
  assert.match(w,/落水空檔不足/);
  assert.match(w,/一直注到下一階段/);
  assert.match(w,/拉長總時間/);
})));

// 3. 自訂步驟改大水量／縮短秒數 → 警告；改回合理值 → 不警告
results.push(runSuite('3. custom step amount/duration edits warn, sane values pass',()=>withApp((_a,run)=>{
  const out=run(`(()=>{
    selectMethod('four_six'); onDoseCommit(20);
    state.isCustomSteps=true;
    state.customStepsData=JSON.parse(JSON.stringify(currentStepsCache));
    state.customStepsData[0].amount=300;
    state.customStepsData[0].durationSec=20;
    calculateAndRender();
    const bad=getExtremeBrewWarning();
    state.customStepsData[0].amount=60;
    state.customStepsData[0].durationSec=45;
    calculateAndRender();
    const good=getNoDrainGapWarning(currentStepsCache);
    return {bad,good};
  })()`);
  assert.match(out.bad,/落水空檔不足|沒有落水空檔/);
  assert.equal(out.good,null);
})));

// 4. 連續注水段（落水間隔 0）注不完 → 警告；bypass／純等待段不偵測
results.push(runSuite('4. continuous pour overflow warns; bypass/drain excluded',()=>withApp((_a,run)=>{
  const out=run(`(()=>{
    const cont=getNoDrainGapWarning([{name:'持續細水',amount:650,durationSec:70,flowType:'gentle',guardRate:3.6,drainIntervalSec:0}]);
    const bypass=getNoDrainGapWarning([{name:'稀釋',amount:500,durationSec:10,flowType:'bypass',guardRate:12,drainIntervalSec:0}]);
    const drain=getNoDrainGapWarning([{name:'滴濾',amount:0,durationSec:5,flowType:'drain'}]);
    const exact=getNoDrainGapWarning([{name:'第 1 注',amount:60,durationSec:45,flowType:'medium',guardRate:3.3,drainIntervalSec:15}]);
    return {cont,bypass,drain,exact};
  })()`);
  assert.match(out.cont,/沒有落水空檔/);
  assert.equal(out.bypass,null);
  assert.equal(out.drain,null);
  assert.equal(out.exact,null,'60/3.3+15=33.2 <= 45 must pass');
})));

// 5. 彈窗仍為改參數／仍要沖，不強制禁止；版號同步、無禁用詞
results.push(runSuite('5. popup choices & version sync',()=>{
  assert.match(html,/title: '參數難以達成'/);
  assert.match(html,/confirmText: '仍要沖'/);
  assert.match(html,/cancelText: '改參數'/);
  const pkg=JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8'));
  const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');
  const readme=fs.readFileSync(path.join(ROOT,'README.md'),'utf8');
  assert.equal(pkg.version,'2.23.4');
  assert.match(sw,/const APP_VERSION = '2.23.4';/);
  assert.equal((html.match(/>v2.23.4</g)||[]).length,3);
  assert.match(readme,/^# Bloom · 手沖調配器 \(v2.23.4\)/m);
  assert.ok(readme.includes('**v2.20.2**'));
  assert.ok(!html.includes('帶外'));
}));
if(results.includes(false))process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.20.2 suites passed (0 app errors)`);
