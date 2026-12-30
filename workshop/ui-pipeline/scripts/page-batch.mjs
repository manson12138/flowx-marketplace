import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {prepare,validateSemanticDocument,materializeSemantic} from './pipeline.mjs';
import {readSnapshot} from './snapshot.mjs';
import {readJson,writeJson,writeText,fileSha256,sha256,deepSort,readManifest,requireOption} from './lib.mjs';

import {measureTiming,timingOptions,setTimingScope} from './timing.mjs';

const skillDir=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const hash=value=>'sha256:'+sha256(JSON.stringify(deepSort(value)));
const read=(dir,name)=>readJson(path.join(dir,name));
const flatten=root=>{const out=[];const visit=n=>{out.push(n);for(const c of n.children||[])visit(c);};visit(root);return out;};

/** 只编排本地原始输入；每个根仍交给既有 prepare。 */
export function prepareBatch(options){return measureTiming('batch.prepare',()=>prepareBatchInternal(options),timingOptions(options));}
async function prepareBatchInternal(options){
 if(!!options.raw===!!options.batch)throw Error('Use exactly one of --raw or --batch');
 const projectRoot=path.resolve(requireOption(options,'project-root'));
 const inputFile=path.resolve(options.raw||options.batch),base=path.dirname(inputFile),input=readJson(inputFile);
 let frames;
 if(options.raw){
  if(!input.nodes||!Object.keys(input.nodes).length)throw Error('Batch raw input has no roots');
  frames=Object.keys(input.nodes).map((nodeId,i)=>({id:'frame'+(i+1),raw:inputFile,nodeId,fileKey:input.fileKey}));
 }else{
  if(input.schemaVersion!=='figma-design-batch/v1'||!Array.isArray(input.frames)||!input.frames.length)throw Error('Invalid design batch manifest');
  const shape=validateShape(input,readJson(path.join(skillDir,'references/design-batch.schema.json')));if(shape.length)throw Error(shape.join('; '));
  frames=input.frames;
 }
 const ids=new Set(),identities=new Set(),files=new Map();
 const track=file=>{const resolved=path.resolve(base,file);files.set(resolved,fileSha256(resolved));return resolved;};
 track(inputFile);
 const resolved=frames.map(frame=>{
  if(!/^[A-Za-z][A-Za-z0-9_-]*$/.test(frame.id||'')||ids.has(frame.id))throw Error('Frame IDs must be unique safe identifiers');ids.add(frame.id);
  if(!!frame.raw===!!frame.snapshot)throw Error('Each frame needs exactly one raw or snapshot file');
  const result={id:frame.id,purpose:frame.purpose||'design'},args={'project-root':projectRoot};
  let fileKey,nodeId;
  if(frame.snapshot){
   if(frame.golden||frame.nodeId||frame.fileKey)throw Error('Snapshot owns its source and golden');
   args.snapshot=track(frame.snapshot);const s=readSnapshot(args.snapshot);fileKey=s.fileKey;nodeId=s.nodeId;
   if(!/^[A-Za-z0-9_-]+$/.test(fileKey)||!/^[\w:;.-]+$/.test(nodeId))throw Error('Invalid snapshot source identity');
  }else{
   args.raw=track(frame.raw);const raw=readJson(args.raw);
   nodeId=frame.nodeId||(Object.keys(raw.nodes||{}).length===1?Object.keys(raw.nodes)[0]:null);
   fileKey=frame.fileKey||raw.fileKey||'local-fixture';
   if(!nodeId||!raw.nodes?.[nodeId]?.document||raw.nodes[nodeId].document.id!==nodeId)throw Error('Explicit root missing or mismatched: '+frame.id);
   if(!/^[A-Za-z0-9_-]+$/.test(fileKey)||!/^[\w:;.-]+$/.test(nodeId))throw Error('Invalid source identity');
   args['node-id']=nodeId;args['file-key']=fileKey;
   if(frame.golden)args.golden=track(frame.golden);
  }
  const identity=fileKey+'|'+nodeId;if(identities.has(identity))throw Error('Duplicate source root in batch: '+identity);identities.add(identity);
  return {...result,args};
 });
 const inputs=[...files].map(([file,digest])=>({file,sha256:digest}));
 const batchHash=hash({frames:resolved,inputs});
 const batchDir=path.join(path.resolve(options['runs-root']||path.join(projectRoot,'.figma-ui','runs')),'batches',batchHash.slice(7));
 setTimingScope(batchDir);
 if(fs.existsSync(path.join(batchDir,'batch-manifest.json'))){checkSources(read(batchDir,'batch-manifest.json'));return {ok:true,batchDir,batchHash,resumed:true,frames:read(batchDir,'batch-manifest.json').frames};}
 const prepared=[];
 for(const frame of resolved){
  const result=await prepare({...frame.args,'runs-root':path.join(batchDir,'frames')});
  const manifest=readManifest(result.runDir);
  prepared.push({id:frame.id,purpose:frame.purpose,runDir:result.runDir,source:manifest.source,inputHash:manifest.inputHash,canonicalHash:fileSha256(path.join(result.runDir,'canonical.ir.json')),canonicalAiHash:fileSha256(path.join(result.runDir,'canonical.ai.json'))});
 }
 writeJson(path.join(batchDir,'batch-manifest.json'),{schemaVersion:'figma-design-batch-run/v1',batchHash,projectRoot,inputs,frames:prepared});
 return {ok:true,batchDir,batchHash,frames:prepared,next:'Finish Stages 2–5 for every frame, then batch-context.'};
}

function checkSources(manifest){
 if(manifest.schemaVersion!=='figma-design-batch-run/v1')throw Error('Invalid batch run');
 for(const input of manifest.inputs)if(fileSha256(input.file)!==input.sha256)throw Error('Batch input changed; prepare a new batch');
 for(const frame of manifest.frames){
  const run=readManifest(frame.runDir);
  if(!run||run.inputHash!==frame.inputHash||hash(run.source)!==hash(frame.source)||'sha256:'+fileSha256(path.join(frame.runDir,'figma.raw.json'))!==frame.inputHash)throw Error('Frame source changed: '+frame.id);
  if(fileSha256(path.join(frame.runDir,'canonical.ir.json'))!==frame.canonicalHash||fileSha256(path.join(frame.runDir,'canonical.ai.json'))!==frame.canonicalAiHash)throw Error('Immutable Canonical facts changed: '+frame.id);
 }
}

/** 所有字段来自确定性事实或已验证的单稿语义；不让 AI 读取 raw。 */
export function buildBatchContext(batchDir){return measureTiming('batch.context',()=>buildBatchContextInternal(batchDir),timingOptions({'batch-dir':batchDir}));}
function buildBatchContextInternal(batchDir){
 const manifest=read(batchDir,'batch-manifest.json');checkSources(manifest);
 const signatures=[],frames=[];
 for(const frame of manifest.frames){
  const run=readManifest(frame.runDir),dir=frame.runDir;
  if(!['complete','needs_review'].includes(run.stage))throw Error('Finish Stages 1–5 first: '+frame.id);
  if(!read(dir,'canonical-report.json').valid||!read(dir,'semantic-report.json').valid||!read(dir,'critic-validation.json').valid||!fs.existsSync(path.join(dir,'enriched.ui.json')))throw Error('Required frame validation missing: '+frame.id);
  const semantic=read(dir,'semantic.ui.json'),ai=read(dir,'canonical.ai.json');
  if(hash(semantic.source)!==hash(ai.source))throw Error('Semantic source mismatch: '+frame.id);
  const canonical=read(dir,'canonical.ir.json');
  if(!validateSemanticDocument(semantic,canonical).valid||hash(materializeSemantic(semantic,canonical))!==hash(read(dir,'semantic.materialized.json')))throw Error('Semantic analysis changed without validation: '+frame.id);
  // 相对每个根累加，而非比较 Figma 画布上不同位置的坐标。
  const nodes=new Map();
  const visit=(n,parent={x:0,y:0})=>{const b=n.frame||{},box={x:parent.x+(b.x||0),y:parent.y+(b.y||0),width:b.width,height:b.height};nodes.set(n.id,{node:n,box});for(const c of n.children||[])visit(c,box);};visit(ai.root);
  const semanticNodes=flatten(semantic.root),parents=new Map();for(const n of semanticNodes)for(const child of n.children||[])parents.set(child.semanticId,n.semanticId);
  const components=semanticNodes.map(n=>{
   const fact=nodes.get(n.primarySourceId||n.sourceNodeIds[0]);
   if(!fact)throw Error('Semantic node missing AI facts: '+frame.id+'/'+n.semanticId);
   return {semanticId:n.semanticId,role:n.role,kind:n.kind,componentBoundary:!!n.componentBoundary,parentSemanticId:parents.get(n.semanticId)||null,sourceNodeIds:n.sourceNodeIds,primarySourceId:n.primarySourceId||n.sourceNodeIds[0],box:fact.box,layout:fact.node.layout||null,constraints:fact.node.constraints||null,component:fact.node.component||null,text:fact.node.text||null,interactions:fact.node.interactions||[],structureHash:hash(n.children?.map(c=>({kind:c.kind,role:c.role}))||[])};
  });
  const root=nodes.get(ai.root.id).box;
  const critic=read(dir,'critic-validation.json'),geometry=read(dir,'geometry-review.json');
  const assetPlanFile=path.join(dir,'asset-plan.json'),assetPlan=fs.existsSync(assetPlanFile)?readJson(assetPlanFile):null;
  if(assetPlan&&assetPlan.inputHash!==frame.inputHash)throw Error('Asset plan source changed: '+frame.id);
  const assetReviewCount=assetPlan?.items.filter(i=>!['native','reused','imported'].includes(i.status)).length||0;
  const signatureFiles=['figma.raw.json','canonical.ir.json','canonical.ai.json','canonical-report.json','semantic.ui.json','semantic.materialized.json','semantic-report.json','critic-validation.json','enriched.ui.json','geometry-review.json','run-manifest.json'];
  if(run.artifacts.golden)signatureFiles.push(run.artifacts.golden);
  if(assetPlan)signatureFiles.push('asset-plan.json');
  signatures.push({id:frame.id,files:signatureFiles.map(file=>({file,sha256:fileSha256(path.join(dir,file))}))});
  frames.push({frameId:frame.id,purpose:frame.purpose||'design',source:frame.source,inputHash:frame.inputHash,viewport:{width:root.width,height:root.height},status:run.stage,golden:critic.verdict==='skipped'?'golden-unavailable':critic.verdict,geometryReviewCount:geometry.issues.length,assetReviewCount,semanticUnknownCount:semantic.unknowns?.length||0,unresolvedProjectCount:read(dir,'enriched.ui.json').unresolved?.length||0,components});
 }
 const context={schemaVersion:'figma-page-context/v1',batchHash:manifest.batchHash,frames:frames.filter(f=>f.purpose!=='reference'),references:frames.filter(f=>f.purpose==='reference')};
 context.contextHash=hash({context,signatures});
 return context;
}

export function batchContext(options){
 const batchDir=path.resolve(requireOption(options,'batch-dir')),context=buildBatchContext(batchDir);
 writeJson(path.join(batchDir,'page-context.ai.json'),context);
 writeJson(path.join(batchDir,'page-architecture.template.json'),{schemaVersion:'figma-page-architecture/v1',batchHash:context.batchHash,contextHash:context.contextHash,families:[],relationships:[],referenceUsage:[]});
 return {ok:true,batchDir,frameCount:context.frames.length,referenceCount:context.references.length,context:'page-context.ai.json',output:'page-architecture.json'};
}

/** 只实现本契约用到的 JSON Schema 子集；未知关键字不参与执行。 */
export function validateShape(value,schema,root=schema,at='$',errors=[]){
 if(schema.$ref)return validateShape(value,schema.$ref.split('/').slice(1).reduce((v,k)=>v[k],root),root,at,errors);
 if(schema.anyOf){if(!schema.anyOf.some(s=>!validateShape(value,s,root,at,[]).length))errors.push(at+': no allowed shape');return errors;}
 if(schema.const!==undefined&&value!==schema.const)errors.push(at+': incorrect version/value');
 if(schema.enum&&!schema.enum.includes(value))errors.push(at+': invalid enum');
 if(schema.type){const actual=value===null?'null':Array.isArray(value)?'array':typeof value;if(!(Array.isArray(schema.type)?schema.type:[schema.type]).includes(actual)){errors.push(at+': expected '+schema.type);return errors;}}
 if(typeof value==='number'&&(!Number.isFinite(value)||(schema.minimum!==undefined&&value<schema.minimum)||(schema.maximum!==undefined&&value>schema.maximum)))errors.push(at+': number out of range');
 if(typeof value==='string'&&((schema.minLength&&value.length<schema.minLength)||(schema.pattern&&!new RegExp(schema.pattern).test(value))))errors.push(at+': invalid string');
 if(Array.isArray(value)){
  if(schema.minItems&&value.length<schema.minItems)errors.push(at+': too few items');
  if(schema.uniqueItems&&new Set(value.map(v=>JSON.stringify(v))).size!==value.length)errors.push(at+': duplicate items');
  if(schema.items)value.forEach((v,i)=>validateShape(v,schema.items,root,at+'['+i+']',errors));
 }else if(value&&typeof value==='object'){
  for(const key of schema.required||[])if(!(key in value))errors.push(at+': missing '+key);
  for(const [key,v] of Object.entries(value)){if(schema.properties?.[key])validateShape(v,schema.properties[key],root,at+'.'+key,errors);else if(schema.additionalProperties===false)errors.push(at+': unknown '+key);}
 }
 return errors;
}

const attrs={x:['x'],y:['y'],width:['width'],height:['height'],right:['x','width'],bottom:['y','height'],centerX:['x','width'],centerY:['y','height'],visible:['visible']};
const rectMetric=(box,property)=>({right:box.x+box.width,bottom:box.y+box.height,centerX:box.x+box.width/2,centerY:box.y+box.height/2,visible:1,...box})[property];
function metricParts(value){const i=value.lastIndexOf('.');return [value.slice(0,i),value.slice(i+1)];}
function dependencies(expr,out=[]){if(expr?.metric)out.push(expr.metric);for(const a of expr?.args||[])dependencies(a,out);return out;}
function expression(expr,metrics){
 if(typeof expr==='number')return expr;
 if(expr.metric){if(!(expr.metric in metrics)||!Number.isFinite(metrics[expr.metric]))throw Error('Metric unavailable: '+expr.metric);return metrics[expr.metric];}
 const v=expr.args.map(x=>expression(x,metrics));
 switch(expr.op){case 'add':return v.reduce((a,b)=>a+b,0);case 'sub':return v[0]-v[1];case 'mul':return v[0]*v[1];case 'div':if(!v[1])throw Error('Division by zero');return v[0]/v[1];case 'min':return Math.min(...v);case 'max':return Math.max(...v);default:throw Error('Unknown expression operation');}
}
function matches(when,frame,member){
 if(!when)return true;
 const {width,height}=frame.viewport;
 return (!when.state||when.state===member.state)&&['theme','locale','content'].every(key=>!when[key]||when[key]===member.variants?.[key])&&(!when.orientation||when.orientation===(width>height?'landscape':'portrait'))&&(when.minWidth===undefined||width>=when.minWidth)&&(when.maxWidth===undefined||width<when.maxWidth)&&(when.minHeight===undefined||height>=when.minHeight)&&(when.maxHeight===undefined||height<when.maxHeight);
}

export function validateArchitecture(document,context){
 const schema=readJson(path.join(skillDir,'references/page-architecture.schema.json')),errors=validateShape(document,schema),reviews=[],checks=[];
 if(errors.length)return {valid:false,status:'invalid',errors,reviews,checks};
 if(document.batchHash!==context.batchHash||document.contextHash!==context.contextHash)errors.push('Architecture does not match current batch context');
 const frames=new Map(context.frames.map(f=>[f.frameId,f])),assigned=new Set(),familyIds=new Set();
 if(context.frames.length&&!document.families.length)errors.push('Page frames require a page family');
 for(const family of document.families){
  if(familyIds.has(family.id))errors.push('Duplicate family: '+family.id);familyIds.add(family.id);
  const members=new Map(),components=new Map(),used=new Set();
  for(const member of family.frames){
   if(!frames.has(member.frameId)||assigned.has(member.frameId))errors.push('Unknown or repeated frame: '+member.frameId);
   assigned.add(member.frameId);members.set(member.frameId,member);
  }
  if(family.relation==='uncertain')reviews.push(family.id+': page grouping is uncertain');
  for(const component of family.components){
   if(components.has(component.id))errors.push('Duplicate component: '+component.id);components.set(component.id,component);
   const seen=new Set();
   for(const m of component.members){
    const key=m.frameId+'/'+m.semanticId;
    if(!members.has(m.frameId)||!frames.get(m.frameId)?.components.some(c=>c.semanticId===m.semanticId)||used.has(key)||seen.has(m.frameId))errors.push('Invalid/repeated correspondence: '+key);
    used.add(key);seen.add(m.frameId);
   }
  }
  const roots=family.components.filter(c=>c.parent===null);
  if(roots.length!==1)errors.push(family.id+': one logical root is required');
  for(const component of family.components){
   const visited=new Set([component.id]);let parent=component.parent;
   while(parent!==null){if(!components.has(parent)||visited.has(parent)){errors.push('Missing/cyclic parent: '+component.id);break;}visited.add(parent);parent=components.get(parent).parent;}
  }
  for(const exception of family.exceptions){const key=exception.frameId+'/'+exception.semanticId;if(!members.has(exception.frameId)||!frames.get(exception.frameId)?.components.some(c=>c.semanticId===exception.semanticId)||used.has(key))errors.push('Invalid/repeated exception: '+key);used.add(key);}
  for(const {frameId} of family.frames){
   const frame=frames.get(frameId);if(!frame)continue;
   for(const c of frame.components)if((c.componentBoundary||c.parentSemanticId===null)&&!used.has(frameId+'/'+c.semanticId))errors.push('Unaccounted component boundary: '+frameId+'/'+c.semanticId);
   if(roots.length===1&&!roots[0].members.some(m=>m.frameId===frameId&&m.semanticId===frame.components.find(c=>c.parentSemanticId===null)?.semanticId))errors.push('Logical root must map every frame root: '+frameId);
  }
  const ruleIds=new Set(),ruleHits=new Map(),coverage=new Set();
  for(const rule of family.rules){
   if(ruleIds.has(rule.id))errors.push('Duplicate rule: '+rule.id);ruleIds.add(rule.id);ruleHits.set(rule.id,0);
   if(!components.has(rule.target))errors.push('Unknown rule target: '+rule.target);
   if(rule.mode==='intrinsic'&&rule.expression!==undefined)errors.push('Intrinsic rules do not carry a numeric expression');
   if(rule.mode!=='intrinsic'&&rule.expression===undefined)errors.push('Numeric rule requires an expression: '+rule.id);
   if(rule.mode==='fixed'&&typeof rule.expression!=='number')errors.push('Fixed rules require a constant');
   for(const metric of dependencies(rule.expression)){
    const [id,attr]=metricParts(metric);if((id!=='viewport'&&!components.has(id))||!attrs[attr])errors.push('Unknown metric: '+metric);
   }
   const checkExpression=expr=>{if(!expr||typeof expr!=='object')return;if(['sub','mul','div'].includes(expr.op)&&expr.args.length!==2)errors.push('Binary operation needs two arguments: '+rule.id);for(const a of expr.args||[])checkExpression(a);};checkExpression(rule.expression);
   for(const axis of ['Width','Height'])if(rule.when?.['min'+axis]!==undefined&&rule.when?.['max'+axis]!==undefined&&rule.when['min'+axis]>=rule.when['max'+axis])errors.push('Empty rule range: '+rule.id);
   if(rule.when?.state&&!family.frames.some(f=>f.state===rule.when.state))errors.push('Rule refers to unknown state: '+rule.id);
  }
  for(const member of family.frames){
   const frame=frames.get(member.frameId);if(!frame)continue;
   const metrics={},mapped=new Map(),active=new Map(),graph=new Map();
   for(const attr of Object.keys(attrs))metrics['viewport.'+attr]=rectMetric({x:0,y:0,...frame.viewport},attr);
   for(const component of family.components){
    const match=component.members.find(m=>m.frameId===member.frameId),fact=frame.components.find(c=>c.semanticId===match?.semanticId);mapped.set(component.id,fact);
    metrics[component.id+'.visible']=fact?1:0;
    if(fact)for(const attr of Object.keys(attrs))metrics[component.id+'.'+attr]=rectMetric(fact.box,attr);
   }
   for(const rule of family.rules.filter(r=>matches(r.when,frame,member))){
    if(!mapped.get(rule.target)&&rule.property!=='visible')continue;
    const key=rule.target+'.'+rule.property;
    if(active.has(key))errors.push('Overlapping rules: '+member.frameId+'/'+key);active.set(key,rule);coverage.add(member.frameId+'/'+key);ruleHits.set(rule.id,ruleHits.get(rule.id)+1);
    graph.set(key,dependencies(rule.expression).flatMap(metric=>{const [id,attr]=metricParts(metric);return (attrs[attr]||[]).map(a=>id+'.'+a);}));
    if(rule.mode==='intrinsic'){reviews.push(member.frameId+'/'+rule.id+': intrinsic size requires runtime text/content validation');continue;}
    try{
     const observed=metrics[key],predicted=expression(rule.expression,metrics);
     if(!Number.isFinite(observed)||!Number.isFinite(predicted))throw Error('Non-finite or missing metric');
     const error=Math.abs(observed-predicted),passed=error<=(rule.tolerance??1);
     checks.push({family:family.id,frameId:member.frameId,ruleId:rule.id,observed,predicted,error,passed});
     if(!passed)errors.push('Layout mismatch: '+member.frameId+'/'+rule.id+' ('+error.toFixed(3)+' pt)');
    }catch(error){errors.push(member.frameId+'/'+rule.id+': '+error.message);}
   }
   const cycle=(key,stack=new Set(),done=new Set())=>{if(stack.has(key))return true;if(done.has(key))return false;stack.add(key);for(const dep of graph.get(key)||[])if(graph.has(dep)&&cycle(dep,stack,done))return true;stack.delete(key);done.add(key);return false;};
   for(const key of graph.keys())if(cycle(key)){errors.push('Cyclic/tautological layout rule: '+member.frameId+'/'+key);break;}
   for(const component of family.components){
    if(mapped.get(component.id)&&component.parent!==null){const missing=['x','y','width','height'].filter(p=>!coverage.has(member.frameId+'/'+component.id+'.'+p));if(missing.length)reviews.push(member.frameId+'/'+component.id+': unchecked '+missing.join(', '));}
    if(component.members.length<family.frames.length&&!coverage.has(member.frameId+'/'+component.id+'.visible'))reviews.push(member.frameId+'/'+component.id+': state-dependent visibility is unchecked');
   }
  }
  for(const [id,hits] of ruleHits)if(!hits)errors.push('Rule is untested by any supplied frame: '+id);
  for(const unknown of family.unknowns)reviews.push(family.id+': '+unknown.question);
 }
 for(const id of frames.keys())if(!assigned.has(id))errors.push('Frame omitted from grouping: '+id);
 for(const relation of document.relationships)if(!familyIds.has(relation.from)||!familyIds.has(relation.to)||relation.from===relation.to)errors.push('Invalid family relationship');
 const referenceIds=new Set((context.references||[]).map(r=>r.frameId)),usedReferences=new Set();
 for(const usage of document.referenceUsage||[]){if(!referenceIds.has(usage.frameId)||usedReferences.has(usage.frameId)||usage.families.some(id=>!familyIds.has(id)))errors.push('Invalid/repeated reference usage: '+usage.frameId);usedReferences.add(usage.frameId);}
 for(const id of referenceIds)if(!usedReferences.has(id))errors.push('Reference omitted from architecture: '+id);
 for(const frame of [...context.frames,...(context.references||[])])if(frame.status==='needs_review'||frame.geometryReviewCount||frame.assetReviewCount||frame.semanticUnknownCount||frame.unresolvedProjectCount)reviews.push(frame.frameId+': source run needs review');
 return {valid:!errors.length,status:errors.length?'invalid':reviews.length?'needs_review':'validated',errors:[...new Set(errors)],reviews:[...new Set(reviews)],checks,limits:['Numeric constraints were checked against supplied observations, not a full layout renderer.','Intermediate sizes, localized text, safe areas, keyboard and interaction require implementation validation.','A fitted rule is not proof of unique design intent; per-frame golden status is unchanged.']};
}

export function validateBatch(options){
 const batchDir=path.resolve(requireOption(options,'batch-dir')),context=buildBatchContext(batchDir);
 const recorded=read(batchDir,'page-context.ai.json');if(recorded.contextHash!==context.contextHash)throw Error('Frame analysis changed; rerun batch-context and reconcile architecture');
 const document=readJson(path.resolve(options.architecture||path.join(batchDir,'page-architecture.json')));
 const report=measureTiming('batch.architecture.validate',()=>validateArchitecture(document,context));
 writeJson(path.join(batchDir,'page-architecture-report.json'),report);
 const familySummary=(Array.isArray(document.families)?document.families:[]).map(f=>`- ${f?.id||'unknown'}: ${(Array.isArray(f?.frames)?f.frames:[]).map(m=>m?.frameId+' / '+m?.state).join(', ')} (${f?.relation||'unknown'})`);
 writeText(path.join(batchDir,'page-architecture-report.md'),['# Multi-frame page architecture','',`Status: ${report.status}`,...familySummary,'',...report.errors.map(e=>'- ERROR: '+e),...report.reviews.map(e=>'- REVIEW: '+e),'',...(report.limits||[]).map(e=>'- '+e)].join('\n')+'\n');
 return {ok:report.valid,status:report.status,checks:report.checks.length,errors:report.errors,reviews:report.reviews,report:'page-architecture-report.md'};
}

export async function runBatchCommand(command,options){
 if(command==='batch-prepare')return prepareBatch(options);
 if(command==='batch-context')return batchContext(options);
 if(command==='batch-validate')return validateBatch(options);

 throw Error('Unknown batch command');
}
