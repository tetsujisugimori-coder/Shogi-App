import assert from 'node:assert/strict';

// This research revision cannot start a formal benchmark merely because a local
// JSON file says PASS. An independently verified approval and a reviewed
// activation revision are required before providing an executable start path.
export function requireIndependentStart(): void {
  throw new Error('HOLD: independent exact-plan approval, host calibration, and preservation route are not verified');
}

export function assertPlannedInventory(entries: { name:string; regular:boolean }[], trialIds: number[]) {
  const allowed = new Set(['manifest.json','summary.json',...trialIds.map(id=>'trial-'+id+'.json')]);
  const seen = new Set<string>();
  for(const e of entries){
    assert.ok(e.regular && allowed.has(e.name) && !seen.has(e.name),'nonregular, duplicate, or off-plan entry: '+e.name);
    seen.add(e.name);
  }
  assert.ok(seen.has('manifest.json'),'manifest required');
}
