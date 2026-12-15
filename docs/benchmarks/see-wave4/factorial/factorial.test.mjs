import test from 'node:test';import assert from 'node:assert/strict';import {factorial,contrasts} from './factorial.mjs';
const a=(id,capture,promote,score)=>({id,capture,promote,score});
const f=[a('Q',false,false,100),a('N1',true,false,1),a('P1',true,true,4),a('N2',true,false,9),a('P2',true,true,5),a('N3',true,false,9)];
const adapter={moveId:m=>m.id,isCapture:m=>m.capture,isPromotion:m=>m.promote,see:m=>m.score};
test('four distinct conditional design cells, no fabricated computed rates',()=>{
 const r=factorial(f,adapter);
 assert.deepEqual(Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v.order])),{F00:['Q','P1','P2','N1','N2','N3'],F10:['Q','P2','P1','N2','N3','N1'],F01:['Q','N1','P1','N2','P2','N3'],F11:['Q','N2','N3','P2','P1','N1']});
 assert.deepEqual(Object.values(r).map(v=>v.seeCalls),[0,5,0,5]);
});
test('ties stable, quiet positions unchanged, board objects unmodified',()=>{const b=structuredClone(f);const r=factorial(f,{...adapter,see:()=>0});assert.deepEqual(f,b);assert.deepEqual(r.F10.order,r.F00.order);assert.equal(r.F11.order[0],'Q');});
test('singletons skip SEE within independent capture class',()=>{let calls=0;const r=factorial([f[0],f[1],f[2]],{...adapter,see:m=>{calls++;return m.score}});assert.equal(calls,2);assert.deepEqual(Object.values(r).map(x=>x.seeCalls),[0,0,0,2]);});
test('empty class and no captures do not call SEE',()=>{const r=factorial([f[0]],{...adapter,see:()=>{throw Error('unexpected')}});assert.deepEqual(Object.values(r).map(x=>x.order),Array(4).fill(['Q']));});
test('reject nonfinite score, bad move identity and missing outcomes',()=>{assert.throws(()=>factorial(f,{...adapter,see:()=>NaN}));assert.throws(()=>factorial([f[0],f[0]],adapter));assert.throws(()=>contrasts({F11:0}));assert.deepEqual(contrasts({F00:10,F10:14,F01:13,F11:21}),{seeLegacy:4,seeCombined:8,classNoSEE:3,classSEE:7,interaction:4});});
