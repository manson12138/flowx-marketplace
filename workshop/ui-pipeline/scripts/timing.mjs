import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {performance} from 'node:perf_hooks';

const context = new AsyncLocalStorage();
const VERSION = 'figma-timing/v1';
const disabled = () => process.env.FIGMA_UI_TIMING === '0';
const scopeId = value => crypto.createHash('sha256').update(path.resolve(value)).digest('hex').slice(0,24);
const safeStage = value => typeof value === 'string' && /^[a-z][a-z0-9.-]{0,79}$/.test(value);
const stamp = () => new Date().toISOString();
export const timingDirectory = projectRoot => path.join(path.resolve(projectRoot), '.figma-ui', 'timings');

/** Instrumentation must never change a return value, exception, exit code or manifest. */
export function timingOptions(options = {}) {
  try {
    const run = options['run-dir'] || options['batch-dir'];
    let projectRoot = options['project-root'];
    if (!projectRoot && run) {
      const name = options['run-dir'] ? 'run-manifest.json' : 'batch-manifest.json';
      projectRoot = JSON.parse(fs.readFileSync(path.join(run,name),'utf8')).projectRoot;
    }
    return {projectRoot:path.resolve(projectRoot || process.cwd()), scope:scopeId(run || options.raw || options.snapshot || projectRoot || process.cwd())};
  } catch { return {projectRoot:process.cwd(), scope:scopeId(process.cwd())}; }
}

function append(projectRoot, event) {
  if (disabled()) return false;
  try {
    const directory = timingDirectory(projectRoot), file = path.join(directory,'events.jsonl');
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    // One append per event, no lock, network, new subprocess or workflow dependency.
    fs.appendFileSync(file,JSON.stringify(event)+'\n',{mode:0o600});
    return true;
  } catch { return false; }
}

export function setTimingScope(directory) {
  try { const current = context.getStore(); if (current) current.scope = scopeId(directory); } catch {}
}

export function measureTiming(stage, fn, options = {}) {
  if (disabled() || !safeStage(stage)) return fn();
  const parent = context.getStore();
  const current = {projectRoot:options.projectRoot || parent?.projectRoot || process.cwd(),
    scope:options.scope || parent?.scope || scopeId(process.cwd()), id:crypto.randomUUID()};
  const start = performance.now(), startedAt = stamp();
  const finish = (outcome,value) => {
    try {
      append(current.projectRoot,{schemaVersion:VERSION,id:current.id,parentId:parent?.id || null,
        scope:current.scope,runtime:'node',kind:options.kind || 'operation',stage,startedAt,
        durationMs:Math.max(0,performance.now()-start),outcome:outcome==='error'?'error':(options.getOutcome?.() || (value?.ok===false?'review':outcome)),
        ...(typeof value?.status==='string' && /^[a-z_-]{1,40}$/.test(value.status)?{status:value.status}:{})});
    } catch {}
  };
  return context.run(current,()=>{
    try {
      const value = fn();
      if (value && typeof value.then === 'function') return Promise.resolve(value).then(
        result=>{finish('ok',result);return result;}, error=>{finish('error');throw error;});
      finish('ok',value);return value;
    } catch(error) { finish('error');throw error; }
  });
}

const agentStages = new Set(['semantic.author','critic.author','architecture.author','implementation']);
export function startAgentTiming(options) {
  if (disabled()) return {ok:true,recorded:false};
  try {
    if (!agentStages.has(options.stage)) return {ok:true,recorded:false,reason:'Unsupported timing stage'};
    const config = timingOptions(options), id = crypto.randomUUID();
    const record = {schemaVersion:VERSION,id,parentId:null,scope:config.scope,runtime:'agent',kind:'agent_wall',
      stage:options.stage,startedAt:stamp(),boot:os.uptime(),bootEpochMs:Date.now()-os.uptime()*1000};
    const directory = path.join(timingDirectory(config.projectRoot),'open');
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(directory,id+'.json'),JSON.stringify(record),{mode:0o600,flag:'wx'});
    return {ok:true,recorded:true,spanId:id};
  } catch { return {ok:true,recorded:false}; }
}

export function endAgentTiming(options) {
  if (disabled()) return {ok:true,recorded:false};
  try {
    const config = timingOptions(options), id = options['span-id'];
    if (!/^[0-9a-f-]{36}$/.test(id || '')) return {ok:true,recorded:false};
    const file = path.join(timingDirectory(config.projectRoot),'open',id+'.json');
    const record = JSON.parse(fs.readFileSync(file,'utf8'));
    // OS uptime spans CLI processes; reboot/clock anomalies stay incomplete, not fabricated.
    const elapsed = os.uptime()-record.boot;
    if (!agentStages.has(record.stage) || elapsed < 0 || record.scope!==config.scope ||
      Math.abs(Date.now()-os.uptime()*1000-record.bootEpochMs)>10000) return {ok:true,recorded:false};
    const {boot,bootEpochMs,...event} = record;
    const recorded = append(config.projectRoot,{...event,durationMs:elapsed*1000,outcome:options.outcome==='error'?'error':'ok'});
    if (recorded) fs.unlinkSync(file);
    return {ok:true,recorded,durationMs:elapsed*1000};
  } catch { return {ok:true,recorded:false}; }
}

function readEvents(file) {
  try {
    return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).flatMap(line=>{
      try {const event=JSON.parse(line);return event.schemaVersion===VERSION && safeStage(event.stage) &&
        Number.isFinite(event.durationMs) && event.durationMs>=0 && Number.isFinite(Date.parse(event.startedAt)) ? [event] : [];}catch{return [];}
    });
  } catch { return []; }
}

export function summarizeTimings(events) {
  const unique=[...new Map(events.map(event=>[event.id,event])).values()], groups=new Map();
  const children=new Map();
  for(const event of unique)if(event.parentId){const list=children.get(event.parentId)||[];list.push(event);children.set(event.parentId,list);}
  for (const event of unique) {
    const start=Date.parse(event.startedAt),end=start+event.durationMs;
    const intervals=(children.get(event.id)||[]).map(child=>[Math.max(start,Date.parse(child.startedAt)),Math.min(end,Date.parse(child.startedAt)+child.durationMs)]).filter(([a,b])=>b>a).sort((a,b)=>a[0]-b[0]);
    let covered=0,last=-Infinity;
    for(const [a,b] of intervals){covered+=Math.max(0,b-Math.max(a,last));last=Math.max(last,b);}
    const key=event.runtime+'|'+event.kind+'|'+event.stage;
    const group=groups.get(key)||{runtime:event.runtime,kind:event.kind,stage:event.stage,count:0,errorCount:0,totalMs:0,selfMs:0,samples:[]};
    group.count++;group.errorCount+=event.outcome==='error'?1:0;group.totalMs+=event.durationMs;group.selfMs+=Math.max(0,event.durationMs-covered);group.samples.push(event.durationMs);groups.set(key,group);
  }
  return [...groups.values()].map(({samples,...group})=>{samples.sort((a,b)=>a-b);const middle=Math.floor(samples.length/2);return {...group,medianMs:samples.length%2?samples[middle]:(samples[middle-1]+samples[middle])/2,p95Ms:samples[Math.ceil(samples.length*.95)-1]};}).sort((a,b)=>b.selfMs-a.selfMs);
}

export function timingReport(options) {
  const config=timingOptions(options),directory=timingDirectory(config.projectRoot);
  const events=readEvents(path.join(directory,'events.jsonl'));
  if(options['bridge-log'])events.push(...readEvents(path.resolve(options['bridge-log'])));
  if(options['browser-log']) {
    try {const report=JSON.parse(fs.readFileSync(path.resolve(options['browser-log']),'utf8'));if(Array.isArray(report.events))for(const event of report.events){if(event.schemaVersion===VERSION&&safeStage(event.stage)&&Number.isFinite(event.durationMs)&&event.durationMs>=0&&Number.isFinite(Date.parse(event.startedAt)))events.push(event);}}catch{}
  }
  const since=options.since?Date.parse(options.since):-Infinity;
  const filtered=events.filter(event=>Date.parse(event.startedAt)>=since && (!options.scope || event.scope===options.scope));
  const incomplete=[];
  try {for(const file of fs.readdirSync(path.join(directory,'open'))){try{const item=JSON.parse(fs.readFileSync(path.join(directory,'open',file),'utf8'));if(Date.parse(item.startedAt)>=since&&(!options.scope||item.scope===options.scope))incomplete.push({id:item.id,stage:item.stage,startedAt:item.startedAt,scope:item.scope});}catch{}}}catch{}
  const report={schemaVersion:'figma-timing-report/v1',eventCount:filtered.length,stages:summarizeTimings(filtered),incomplete,
    limits:['Inclusive stage totals overlap. selfMs subtracts recorded direct child intervals only; never add Chrome, bridge, Node and agent totals as one elapsed time.',
      'Agent intervals include reading/writing, tool waits and interruptions; they are not model inference or token timing.',
      'Unrecorded intervals, queue-to-agent-start latency, killed processes and browser restarts are not inferred. No events means no measurements, not zero cost.']};
  if(options.write!==true)return {ok:true,...report};
  try {
    fs.mkdirSync(directory,{recursive:true,mode:0o700});
    fs.writeFileSync(path.join(directory,'report.json'),JSON.stringify(report,null,2)+'\n',{mode:0o600});
    const rows=report.stages.map(s=>`| ${s.runtime} | ${s.kind} | ${s.stage} | ${s.count} | ${s.errorCount} | ${(s.totalMs/1000).toFixed(3)} | ${(s.selfMs/1000).toFixed(3)} | ${(s.p95Ms/1000).toFixed(3)} |`);
    fs.writeFileSync(path.join(directory,'report.md'),['# Figma 阶段耗时','',`Events: ${report.eventCount}; incomplete agent intervals: ${incomplete.length}`,'',
      '| 端 | 类型 | 阶段 | 次数 | 错误 | 累计含子阶段 s | 自身 s | P95 s |','| --- | --- | --- | --- | --- | --- | --- | --- |',...rows,'',...report.limits.map(line=>'- '+line),''].join('\n'),{mode:0o600});
    return {ok:true,...report,reportFile:path.join(directory,'report.md')};
  } catch { return {ok:true,...report,written:false}; }
}
