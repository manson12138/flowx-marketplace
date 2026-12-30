import {indexCanonicalNodes} from './lib.mjs'
export function candidatesFromSemantic(canonical,materialized){
 const by=indexCanonicalNodes(canonical.root),out=[];
 function walk(n,system=false){
  system=system||/^system-/.test(n.role||'');
  if(!system&&['icon','image'].includes(n.kind)){
   const source=by.get(n.primarySourceId||n.sourceNodeIds[0]);
   if(source?.visibility?.effective){out.push({nodeId:source.id,semanticId:n.semanticId,role:n.role,name:source.name,reason:'Semantic '+n.kind+' boundary'});return;}
  }
  for(const c of n.children||[])walk(c,system);
 }
 walk(materialized.root);return {schemaVersion:'figma-asset-candidates/v1',source:canonical.source,assets:out};
}
