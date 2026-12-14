import { describe, expect, it } from 'vitest';
import { assertPlannedInventory, requireIndependentStart } from '../../scripts/benchmarks/seePhase2Safety';
const plain=(name:string)=>({name, regular:true});
describe('SEE exact-plan integrity gates',()=>{
 it('does not activate the research revision with a local receipt',()=>expect(requireIndependentStart).toThrow('HOLD'));
 it('accepts a partial in-plan inventory; missing trials are classified later',()=>expect(()=>assertPlannedInventory([plain('manifest.json'),plain('trial-1.json')],[1,2])).not.toThrow());
 it('rejects extra trial, duplicate and symlink',()=>{
  for(const extra of [[plain('trial-3.json')],[plain('trial-1.json'),plain('trial-1.json')],[{name:'trial-1.json',regular:false}]])expect(()=>assertPlannedInventory([plain('manifest.json'),...extra],[1,2])).toThrow();
 });
 it('rejects archive with no manifest',()=>expect(()=>assertPlannedInventory([plain('trial-1.json')],[1])).toThrow());
});
