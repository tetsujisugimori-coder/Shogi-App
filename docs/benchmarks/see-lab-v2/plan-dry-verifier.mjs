import {registerHooks} from 'node:module';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
registerHooks({resolve(spec,ctx,next){
 if(spec.startsWith('.')&&ctx.parentURL&&!/\.(?:tsx?|m?js|json)$/.test(spec)){
  for(const suffix of ['.ts','/index.ts']){const u=new URL(spec+suffix,ctx.parentURL);if(existsSync(u))return next(u.href,ctx);}
 }return next(spec,ctx)
}});
const source={head:'4ff37873d085bc93c987a9e5d842d9cac0c6b872',tree:'1003ef30db9a43b66aa160690b8d0392e9911a46'};
const {comparisonPositions,buildPlan,summarize}=await import('./scripts/benchmarks/seeComparison.ts');
const {valueHash}=await import('./scripts/benchmarks/journalIO.ts');
const {requireIndependentStart,assertPlannedInventory}=await import('./scripts/benchmarks/seePhase2Safety.ts');
const fixture=JSON.parse(readFileSync('docs/benchmarks/see-comparison-phase2/Fixed-SEE-Positions.json','utf8'));
const positions=comparisonPositions();
const plan=buildPlan(source,positions), planHash=valueHash(plan);
assert.equal(positions.length,12);assert.equal(plan.trials.length,240);
for(const p of positions)assert.equal(valueHash(p.state),fixture.positions.find(f=>f.id===p.id).fixtureStateSha256,p.id);
assert.equal(valueHash(buildPlan(fixture.source,positions)),fixture.planHash,'historical plan reproduction');
const idSet=new Set(plan.trials.map(x=>x.id));assert.equal(idSet.size,240);
for(const kind of ['fixed','timed'])for(const ordering of ['standard','static-exchange'])assert.equal(plan.trials.filter(x=>x.kind===kind&&x.ordering===ordering).length,60);
const group = new Map();
for(const t of plan.trials){const key=t.position.id+'/'+t.kind+'/'+t.repetition;if(!group.has(key))group.set(key,[]);group.get(key).push(t);}
assert.equal(group.size,120);assert.equal([...group.values()].filter(g=>g[0].ordering==='standard').length,60);
for(const ts of group.values()){assert.equal(ts.length,2);assert.notEqual(ts[0].ordering,ts[1].ordering);}
const entries=[{name:'manifest.json',regular:true}];assertPlannedInventory(entries,plan.trials.map(t=>t.id));
for(const extra of [{name:'trial-241.json',regular:true},{name:'trial-1.json',regular:false},{name:'manifest.json',regular:true}])assert.throws(()=>assertPlannedInventory([...entries,extra],plan.trials.map(t=>t.id)));
assert.throws(()=>assertPlannedInventory([],plan.trials.map(t=>t.id)));
assert.throws(requireIndependentStart,/HOLD: independent exact-plan approval, host calibration, and preservation route are not verified/);
const empty=summarize(plan,positions,[]);writeFileSync('dry-plan.json',JSON.stringify({planHash,plan,historicalHash:fixture.planHash,empty},null,2));
console.log(JSON.stringify({planHash,historicalHash:fixture.planHash,identity:'12/12 full state original code',schedule:'240/240 unique, 120 balanced pairs 60/60 starts',formalRuns:0,empty,startGate:'HOLD',safeMode:'original imported pure plan builder only; no runner or worker command'}));
