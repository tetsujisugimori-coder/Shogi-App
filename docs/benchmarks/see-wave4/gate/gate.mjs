import { createHash, verify } from 'node:crypto';

const keys=(record, names)=>record!==null && typeof record==='object' && !Array.isArray(record) &&
  [Object.prototype,null].includes(Object.getPrototypeOf(record)) &&
  Object.keys(record).sort().join(',')===names.split(' ').sort().join(',');
const s=(v)=>typeof v==='string' && /^[A-Za-z0-9_.:/@-]{1,160}$/.test(v);
const hex=(v,n)=>typeof v==='string' && v.length===n && /^[a-f0-9]+$/.test(v);
const distinct=(a)=>new Set(a).size===a.length;
export function canonical(x) {
  if (Array.isArray(x)) return '['+x.map(canonical).join(',')+']';
  if (x && typeof x==='object') return '{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+canonical(x[k])).join(',')+'}';
  if (typeof x==='string'||typeof x==='boolean'||(typeof x==='number'&&Number.isSafeInteger(x))||x===null)
    return JSON.stringify(x);
  throw Error('type-not-canonical');
}
export const digest=(x)=>createHash('sha256').update(canonical(x)).digest('hex');
const bindingKeys='scope repo head tree plan fixtures schedule conditions host calibration custody ci runId';
const checkBinding=(b)=>keys(b,bindingKeys)&&b.scope==='SHOGI-SEE-AB-240-v1'&&
 b.repo==='tetsujisugimori-coder/Shogi-App'&&
 hex(b.head,40)&&hex(b.tree,40)&&
 ['plan','fixtures','schedule','conditions','calibration','custody','ci'].every(k=>hex(b[k],64))&&s(b.host)&&s(b.runId);
const deny=(code)=>Object.freeze({eligible:false,status:'HOLD',code,launch:false});

/** Trusted observers supply snapshot and verifier keys separately from the request.
 * Returns an eligibility result, not an authority to launch a process.
 * This prototype never enrolls real trust or provides a formal process launcher.
 */
export function inspect(request,observer,{
  now, identities=[], expected={}, verifiedCI=false, verifiedCustody=false,
  hostQualified=false, grantUnused=false, readyForDurableWrite=false,
  verifiedSource=false, approvedResearchScope=false
}={}) {
  try {
    if(!Number.isSafeInteger(now)||now<1) return deny('clock_not_observed');
    if(!keys(request,'binding grants')||!checkBinding(request.binding))return deny('bad_request');
    if(verifiedSource!==true || !checkBinding(observer) || !checkBinding(expected))return deny('source_identity_unverified');
    for(const k of bindingKeys.split(' ')) if(request.binding[k]!==observer[k] ||
      expected[k]!==observer[k])return deny('binding_changed:'+k);
    if (approvedResearchScope!==true) return deny('scope_not_authorized');
    if (hostQualified!==true) return deny('host_not_qualified');
    if (verifiedCI!==true) return deny('formal_ci_unverified');
    if (verifiedCustody!==true || readyForDurableWrite!==true) return deny('custody_not_ready');
    if (grantUnused!==true) return deny('grant_use_not_confirmed');
    if(!Array.isArray(request.grants)||request.grants.length!==3||
      !Array.isArray(identities)||identities.length!==3)return deny('independent_roles_unverified');
    const acceptedRoles=['custodian','independent-reviewer','operator'];
    if(!identities.every(t=>keys(t,'role subject key')&&acceptedRoles.includes(t.role)&&s(t.subject)&&
      t.key?.type==='public'&&t.key.asymmetricKeyType==='ed25519') ||
      !distinct(identities.map(x=>x.role))||!distinct(identities.map(x=>x.subject))||
      !distinct(identities.map(x=>x.key.export({type:'spki',format:'der'}).toString('hex'))))
        return deny('independent_roles_unverified');
    const bound=digest(observer);const seen=new Set();
    for(const envelope of request.grants){
      if(!keys(envelope,'grant signature')||!keys(envelope.grant,'role subject binding decision issued expires')||
       typeof envelope.signature!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(envelope.signature))
         return deny('grant_invalid');
      const g=envelope.grant;const t=identities.find(x=>x.role===g.role&&x.subject===g.subject);
      if(!t||seen.has(t.role)||g.decision!=='PASS'||g.binding!==bound)return deny('grant_binding_invalid');
      if(!Number.isSafeInteger(g.issued)||!Number.isSafeInteger(g.expires)||g.expires<=g.issued||
       g.expires-g.issued>86400000||g.issued>now||now>=g.expires)return deny('grant_outside_validity');
      const sig=Buffer.from(envelope.signature,'base64url');
      if(sig.toString('base64url')!==envelope.signature||!verify(null,Buffer.from(canonical(g)),t.key,sig))
         return deny('grant_signature_invalid');
      seen.add(t.role);
    }
    return Object.freeze({eligible:true,status:'TEST_ELIGIBILITY_ONLY',bindingDigest:bound,launch:false});
  } catch { return deny('verification_exception'); }
}
/** Fail-closed formal entry: the separate research build has no approved online
 * observers, no registry, no durable single-use reservation, no runner hook.
 */
export function formalEntry(){return deny('research_entry_not_connected_to_approved_observers');}
