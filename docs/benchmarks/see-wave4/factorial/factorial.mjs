// Research-only capture sub-order. Never changes legal move generation, PV, or quiet slots.
export const configs=Object.freeze([['F00',false,false],['F10',true,false],['F01',false,true],['F11',true,true]].map(Object.freeze));
export function factorial(moves,{moveId,isCapture,isPromotion,see}){
  if (!Array.isArray(moves)||![moveId,isCapture,isPromotion,see].every(x=>typeof x==='function'))throw TypeError('adapter required');
  const ids=new Set();
  const base=moves.map((move,index)=>{
    const id=moveId(move), capture=isCapture(move), promote=isPromotion(move);
    if(typeof id!=='string'||id.length===0||ids.has(id)||typeof capture!=='boolean'||typeof promote!=='boolean')throw TypeError('invalid move');
    ids.add(id);return {move,index,id,capture,promote};
  });
  return Object.fromEntries(configs.map(([label,S,C])=>{
    const groups=[[],[]];let calls=0;
    base.filter(m=>m.capture).forEach(m=>groups[C?0:(m.promote?0:1)].push(m));
    const ordered=groups.flatMap(g=>{
      if(!S||g.length<2)return g;
      return g.map(m=>{const score=see(m.move);calls++;
        if(!Number.isFinite(score))throw TypeError('non-finite SEE');return {...m,score};
      }).sort((a,b)=>b.score-a.score||a.index-b.index);
    });
    let p=0;return [label,{captureGroups:groups.map(g=>g.map(m=>m.id)),seeCalls:calls,order:base.map(x=>x.capture?ordered[p++].id:x.id)}];
  }));
}
export function contrasts(y){
  for(const k of ['F00','F10','F01','F11'])if(!Number.isFinite(y[k]))throw TypeError('four finite outcomes required');
  const seeLegacy=y.F10-y.F00,seeCombined=y.F11-y.F01,classNoSEE=y.F01-y.F00,classSEE=y.F11-y.F10;
  return {seeLegacy,seeCombined,classNoSEE,classSEE,interaction:seeCombined-seeLegacy};
}
