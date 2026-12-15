// Ephemeral test-only fixtures. Do not enroll these keys for any actual workflow.
import {generateKeyPairSync,sign} from 'node:crypto';
import {canonical,digest} from './gate.mjs';
export function fake(){
 const binding={scope:'SHOGI-SEE-AB-240-v1',repo:'tetsujisugimori-coder/Shogi-App',head:'a'.repeat(40),tree:'b'.repeat(40),plan:'c'.repeat(64),fixtures:'d'.repeat(64),schedule:'e'.repeat(64),conditions:'f'.repeat(64),host:'fixture-only',calibration:'1'.repeat(64),custody:'2'.repeat(64),ci:'3'.repeat(64),runId:'fake-01'};
 const now=1797379200000;
 const privateKeys=['custodian','independent-reviewer','operator'].map((role,i)=>({role,subject:'ephemeral-'+i,...generateKeyPairSync('ed25519')}));
 const identities=privateKeys.map(x=>({role:x.role,subject:x.subject,key:x.publicKey}));
 const grants=privateKeys.map(x=>{const grant={role:x.role,subject:x.subject,binding:digest(binding),decision:'PASS',issued:now-1000,expires:now+1000};return {grant,signature:sign(null,Buffer.from(canonical(grant)),x.privateKey).toString('base64url')};});
 return {request:{binding:structuredClone(binding),grants},observer:structuredClone(binding),
 authority:{now,identities,expected:structuredClone(binding),verifiedCI:true,verifiedCustody:true,
 hostQualified:true,grantUnused:true,readyForDurableWrite:true,verifiedSource:true,approvedResearchScope:true}};
}
