import test from 'node:test';import assert from 'node:assert/strict';import {fake} from './fixtures.mjs';import {inspect,formalEntry} from './gate.mjs';
const invoke=x=>inspect(x.request,x.observer,x.authority);
function blocked(name,mut){test(name,()=>{const z=fake();mut(z);const got=invoke(z);assert.equal(got.eligible,false);assert.equal(got.launch,false);});}
test('synthetic eligibility only',()=>{const x=invoke(fake());assert.deepEqual([x.eligible,x.status,x.launch],[true,'TEST_ELIGIBILITY_ONLY',false]);});
for(const k of ['head','tree','plan','fixtures','schedule','conditions','host','calibration','custody','ci','runId'])
 blocked('replay/mutate '+k,x=>x.observer[k]=k==='host'||k==='runId'?'other':'0'.repeat(x.observer[k].length));
for(const k of ['verifiedSource','hostQualified','verifiedCI','verifiedCustody','readyForDurableWrite','grantUnused','approvedResearchScope']){
 blocked('required '+k,x=>x.authority[k]=false);
 blocked('strict boolean '+k,x=>x.authority[k]='true');
}
blocked('review URL is not receipt',x=>x.request.grants=['https://github.com/example/review']);
blocked('same operator/reviewer',x=>x.authority.identities[1].subject=x.authority.identities[2].subject);
blocked('same key in multiple roles',x=>x.authority.identities[1].key=x.authority.identities[2].key);
blocked('expired exactly at boundary',x=>x.authority.now+=1000);
blocked('not yet active',x=>x.authority.now-=1001);
blocked('altered expiry',x=>x.request.grants[1].grant.expires+=500);
blocked('changed approval scope',x=>x.request.binding.scope='FACTORIAL');
blocked('mere signature presence',x=>x.request.grants[0].signature='A'.repeat(86));
blocked('malformed time',x=>x.authority.now='now');
blocked('one role repeated',x=>x.request.grants[1]=x.request.grants[0]);
blocked('unknown field',x=>x.request.permit=true);
test('formal entry fixed HOLD',()=>{assert.deepEqual(formalEntry(),{eligible:false,status:'HOLD',code:'research_entry_not_connected_to_approved_observers',launch:false});});
