#!/usr/bin/env node
/** Bloom v2.19.4 timeline start-end linkage test */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { loadBrewCraftApp } from './app-harness.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
function runSuite(name, fn){try{fn();console.log(`  PASS  ${name}`);return true;}catch(e){console.error(`  FAIL  ${name}\n        ${e.stack||e.message}`);return false;}}
function withApp(fn){const app=loadBrewCraftApp();try{const run=(c)=>vm.runInContext(c,app.ctx);fn(app,run);assert.equal(app.errors.length,0,JSON.stringify(app.errors));}finally{app.destroy();}}
const probe=(run,method,dose)=>{const r=run(`(()=>{selectMethod(${JSON.stringify(method)});onDoseCommit(${dose});const c=document.getElementById('steps-timeline-container');return {raw:(c?.children||[]).map(el=>el.innerHTML||'').join(' '),total:document.getElementById('total-time-estimate')?.textContent||'',scale:document.getElementById('steps-rhythm-scale-end')?.textContent||'',steps:currentStepsCache.map(s=>({startSec:s.startSec,endSec:s.endSec,durationSec:s.durationSec}))};})()`);r.times=[...r.raw.matchAll(/timeline-step-time-(\d)"[^>]*>(?:約 )?([0-9]+:[0-9]{2})<span[^>]*>–([0-9]+:[0-9]{2})<\/span>/g)].sort((a,b)=>a[1]-b[1]).map(m=>m[2]+'–'+m[3]);return r;};
console.log('Running Bloom v2.20.0 timeline-tail suite...\n');
const results=[];
results.push(runSuite('1. three_stage 29g guardrail + tail shows linked end',()=>withApp((a,run)=>{const r=probe(run,'three_stage',29);assert.deepEqual(r.times,['0:00–0:40','0:40–1:50','1:50–3:10']);assert.equal(r.total,'3:10');assert.equal(r.scale,'3:10');assert.equal(r.steps[2].durationSec,80);assert.match(r.raw,/約 0:00/);})));
results.push(runSuite('2. three_stage 15g baseline end 2:30, dose change relinks',()=>withApp((a,run)=>{assert.equal(probe(run,'three_stage',15).times[2],'1:35–2:30');assert.equal(probe(run,'three_stage',29).times[2],'1:50–3:10');assert.equal(probe(run,'three_stage',10).times[2],'1:25–2:10');})));
results.push(runSuite('3. single_pour tail moves drain end',()=>withApp((a,run)=>{assert.equal(probe(run,'single_pour',15).times[2],'1:45–2:20');assert.equal(probe(run,'single_pour',30).times[2],'2:05–3:10');})));
results.push(runSuite('4. version sync & no 帶外',()=>{const pkg=JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8'));const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');const readme=fs.readFileSync(path.join(ROOT,'README.md'),'utf8');assert.equal(pkg.version,'2.23.4');assert.match(sw,/const APP_VERSION = '2.23.4';/);assert.equal((html.match(/>v2.23.4</g)||[]).length,3);assert.match(readme,/^# Bloom · 手沖調配器 \(v2.23.4\)/m);assert.ok(!html.includes('帶外'));}));
if(results.includes(false))process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.19.4 suites passed (0 app errors)`);
