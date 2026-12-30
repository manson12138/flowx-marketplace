import {stopwatch} from './timing.mjs'
import {verifier} from './verify.mjs'
import { parseTarget, figmaFile, modes, chunkSize } from './scope.mjs'

const second = 1000
const lifetime = { approval:120*second, running:15*60*second, result:5*60*second }
const requireValue = (value, message) => { if (!value) throw Error(message) }
function ownerOf(sender) {
  const from = new URL(sender.url)
  requireValue(Number.isInteger(sender.tab?.id) && sender.frameId === 0 &&
    from.protocol === 'http:' && ['127.0.0.1','localhost'].includes(from.hostname) &&
    sender.origin === from.origin, '仅接受本机 Flowx 顶层页面的请求')
  return { origin:from.origin, tabId:sender.tab.id, windowId:sender.tab.windowId }
}
const same = (a,b) => a?.origin === b.origin && a.tabId === b.tabId
const brief = error => String(error?.message || '采集失败').split('\n')[0].slice(0,320)

function status(job) {
  const { state, message, parts, requestId } = job
  const chunks = state === 'ready' ? parts.length : 0
  return { ok:true, state, message, chunks, requestId, report:job.timer.snapshot() }
}

function read(job, index) {
  requireValue(job.state === 'ready', '资料包尚未就绪')
  const chunks = job.parts.length
  requireValue(Number.isInteger(index) && index >= 0 && index < chunks, '分块索引无效')
  return { ok:true, text:job.parts[index] }
}

// Only one transient batch exists. No disk-backed browser storage or credentials.
export function createSession({ authorize, collect, now = Date.now, publicKey='', update = ()=>{} }) {
  const trust=verifier(publicKey,now)
  let job, busy = false
  function terminate(state, message) {
    if (!job) return
    job.controller.abort()
    job.parts = null
    job.nonce = null
    job.message = message
    job.state = state
    job.expires = now()+lifetime.result
    update(job.state)
  }
  function sweep() {
    if (!job || job.expires > now()) return
    if (job.state === 'running') terminate('failed', '采集或授权超时，请重新发起')
    else { job = undefined; update('idle') }
  }
  function start({ owner, requestId, mode, source, asset, tabId, reuse, scale }) {
    requireValue(!busy && job?.state !== 'running', '已有采集正在进行，请先完成或取消')
    requireValue(!job || job.state !== 'ready', '请先结束上一批资料传输或在扩展中清除')
    requireValue(modes.includes(mode), '未知的采集模式')
    job = {
      owner, requestId, mode, source, asset, tabId, reuse, scale, controller:new AbortController(),timer:stopwatch(now),
      state:'running', message:'等待扩展窗口授权', expires:now()+lifetime.approval,
      nonce:owner ? crypto.randomUUID() : null,
    }
    update(job.state)
    return job
  }
  async function run(task) {
    busy = true
    task.nonce = null
    task.expires = now()+lifetime.running
    task.timer.move('loading')
    task.message = '正在准备采集'
    const signal = task.controller.signal
    try {
      const result = await collect({
        source:task.source, mode:task.mode, tabId:task.tabId, windowId:task.owner?.windowId, reuse:task.reuse, scale:task.scale, asset:task.asset, signal,
        progress(message,stage,count) {
          if(signal.aborted)return
          if(message)task.message=message
          task.timer.move(stage,count)
        },
      })
      sweep()
      signal.throwIfAborted()
      task.state = 'ready'
      // A message must not end with half of a surrogate pair.
      task.parts = []
      for (let begin=0; begin<result.json.length;) {
        let end=Math.min(begin+chunkSize,result.json.length)
        if (end < result.json.length && /[\uD800-\uDBFF]/.test(result.json[end-1])) end--
        task.parts.push(result.json.slice(begin,end))
        begin=end
      }
      task.timer.move(null,null)
      task.message = result.summary
      task.expires = now()+lifetime.result
      update(task.state)
    } catch (error) {
      if (!signal.aborted && task === job) terminate('failed', brief(error))
    } finally {
      busy = false
    }
  }
  function cancel() {
    if (job?.state === 'running' || job?.state === 'ready') terminate('cancelled', '已取消采集')
  }
  function release() {
    cancel()
    job = undefined
    update('idle')
    return { ok:true }
  }
  function external(message, sender) {
    sweep()
    const owner = ownerOf(sender)
    requireValue(message?.channel === 'workshop/1', '不支持此协议')
    const { type, requestId, url, mode = 'auto', index } = message
    if (type === 'ping') return { ok:true,page:true,busy:busy||job?.state==='running'||job?.state==='ready',version:'0.10.0',...trust.challenge(owner) }
    requireValue(typeof requestId === 'string' && /^[a-zA-Z0-9_.:-]{1,180}$/.test(requestId), '请求 ID 无效')
    const matches = job?.requestId === requestId && same(job.owner,owner)
    if (type === 'start') {
      const source = parseTarget(url)
      if (matches) {
        requireValue(job.source.url === source.url && job.mode === mode, '重复请求的设计目标已变化')
        return status(job)
      }
      const task = start({ owner, requestId, mode, source, reuse:message.reuse, scale:message.scale })
      if(message.ticket){
        task.message='正在验证本机工作流授权'
        task.nonce=null
        trust.verify(owner,task,message.ticket).then(()=>{
          if(job===task && !task.controller.signal.aborted)void run(task)
        }).catch(error=>{if(job===task && !task.controller.signal.aborted)terminate('failed',brief(error))})
        return status(task)
      }
      Promise.resolve().then(()=>authorize(task.nonce)).then(tabId=>{
        if (job === task && task.nonce) task.confirmationTab = tabId
      }).catch(error=>{ if (job === task && task.nonce) terminate('failed',brief(error)) })
      return status(task)
    }
    requireValue(matches, '本页没有该任务，可能已过期或扩展已重启')
    if (type === 'chunk') return read(job,index)
    if (type === 'cancel') cancel()
    else if (type === 'release') return release()
    else if (type !== 'status') throw Error('未知请求类型')
    return status(job)
  }
  function confirm(nonce, decision, tabId) {
    sweep()
    requireValue(nonce && nonce === job?.nonce && job.state === 'running','授权已过期或已撤销')
    if (Number.isInteger(tabId)) job.confirmationTab = tabId
    if (decision === undefined) return {
      ok:true, origin:job.owner.origin, target:job.source.url, mode:job.mode,
    }
    if (decision === true) void run(job)
    else cancel()
    return { ok:true }
  }
  function manual({ mode, tabId, url, asset, link }) {
    sweep()
    const source = link ? parseTarget(link) : { fileKey:figmaFile(url) }
    const task = start({ requestId:crypto.randomUUID(), source, mode, tabId:link ? undefined:tabId, asset:!!asset })
    void run(task)
    return status(task)
  }
  function panel({ type, requestId, index }) {
    sweep()
    if (type === 'status') return job ? { ...status(job), external:!!job.owner } : { ok:true, state:'idle' }
    requireValue(job && job.requestId === requestId,'任务已结束或发生变化')
    if (type === 'cancel') cancel()
    else if (type === 'release') return release()
    else if (type === 'chunk') return read(job,index)
    else throw Error('未知请求类型')
    return status(job)
  }
  function close(tabId) {
    trust.close(tabId)
    if (job?.owner?.tabId === tabId) release()
    else if (job?.nonce && job.confirmationTab === tabId) cancel()
  }
  return { external, confirm, manual, panel, close, sweep }
}
