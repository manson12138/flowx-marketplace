// Shared vocabulary. The extension measures short phases at source, even
// when a phase finishes before the next browser poll.
export const phases={
  queue:'等待领取',approval:'等待授权',loading:'加载 Figma',scope:'识别范围',
  structure:'复制与解析 JSON',export:'导出 PNG',verify:'复核选区',
  transfer:'传输资料',save:'校验与保存'
}
export const extensionStages=['approval','loading','scope','structure','export','verify']
export function stopwatch(now=()=>performance.now()){
  let stage='approval',since=now(),count
  const spent={}
  function snapshot(){
    const totals={...spent}
    if(stage)totals[stage]=(totals[stage]||0)+Math.max(0,now()-since)
    return {stage:stage||'transfer',durations:Object.fromEntries(
      Object.entries(totals).map(([key,ms])=>[key,Math.round(ms)])),...(count?{count}:{})}
  }
  function move(next,progress){
    if(progress!==undefined)count=progress
    if(next===stage||next===undefined)return
    const t=now()
    if(stage)spent[stage]=(spent[stage]||0)+Math.max(0,t-since)
    since=t
    stage=next
  }
  return {snapshot,move}
}
