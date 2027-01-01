#!/usr/bin/env node
/** Bloom v2.19.4 why line total-time reason test */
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
const probe=(run,method,roast,dose)=>run(`(()=>{selectMethod(${JSON.stringify(method)});selectRoast(${JSON.stringify(roast)});onDoseCommit(${dose});return document.getElementById('finetune-why-line')?.textContent||'';})()`);
console.log('Running Bloom v2.19.4 why-time suite...\n');
const results=[];
results.push(runSuite('1. immersion 46g grind + guardrail why',()=>withApp((a,run)=>{const w=probe(run,'immersion','light',46);assert.match(w,/調粗/);assert.match(w,/流速略提/);assert.ok(w.length<=18,w);})));
results.push(runSuite('2. three_stage 30g guardrail why',()=>withApp((a,run)=>assert.match(probe(run,'three_stage','medium',30),/調粗1階、流速略提/))));
results.push(runSuite('3. single_pour 10g grind shift why',()=>withApp((a,run)=>assert.match(probe(run,'single_pour','medium',10),/10g 研磨調細1階/))));
results.push(runSuite('4. original methods fixed-time or guardrail reason',()=>withApp((a,run)=>{assert.match(probe(run,'four_six','medium',40),/已最粗、流速略提/);assert.match(probe(run,'hoffmann','medium',30),/原版近沸 96°C，依落乾為準/);assert.match(probe(run,'matsuya','medium',30),/已最粗、流速略提/);})));
results.push(runSuite('5. version sync & no 帶外',()=>{const pkg=JSON.parse(fs.readFileSync(path.join(ROOT,'package.json'),'utf8'));const sw=fs.readFileSync(path.join(ROOT,'sw.js'),'utf8');const readme=fs.readFileSync(path.join(ROOT,'README.md'),'utf8');assert.equal(pkg.version,'2.23.4');assert.match(sw,/const APP_VERSION = '2.23.4';/);assert.equal((html.match(/>v2.23.4</g)||[]).length,3);assert.match(readme,/^# Bloom · 手沖調配器 \(v2.23.4\)/m);assert.ok(!html.includes('帶外'));}));
if(results.includes(false))process.exit(1);
console.log(`\nPASS: All ${results.length} Bloom v2.19.4 suites passed (0 app errors)`);
