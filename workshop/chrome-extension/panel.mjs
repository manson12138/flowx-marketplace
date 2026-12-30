const byId = id=>document.getElementById(id)
let current, saving = false
const showError = error=>{ byId('error').textContent = error.message }
const call = async (type, data={})=>{
  const result = await chrome.runtime.sendMessage({type,...data})
  if (!result?.ok) throw Error(result?.error || '扩展服务已停止，请重试')
  return result
}
function show(job) {
  current = job
  const {state,external} = job
  byId('form').hidden = state !== 'idle'
  byId('progress').hidden = state === 'idle'
  byId('title').textContent = { running:'采集中', ready:'采集结果', failed:'采集失败', cancelled:'已取消' }[state] || ''
  byId('message').textContent = job.message || ''
  byId('cancel').hidden = state !== 'running'
  byId('clear').hidden = state === 'running'
  byId('save').hidden = state !== 'ready' || external
  byId('hint').textContent = external ? '由本机 workshop 发起。请回到发起页面查看。清除会停止传输。' :
    '仅在扩展内存暂存，请及时下载。扩展休眠、关闭浏览器或超过五分钟后可能无法恢复。'
}
async function refresh() {
  try { show(await call('status')) } catch (e) { showError(e) }
}
byId('extension').value = chrome.runtime.id
byId('copy').onclick = async()=>{
  const input = byId('extension')
  input.select()
  try {
    await navigator.clipboard.writeText(input.value)
    byId('copy').textContent = '已复制'
  } catch { byId('copy').textContent = '请手动复制' }
}
byId('start').onclick = async()=>{
  byId('error').textContent = ''
  const choice = byId('mode').value
  byId('start').disabled = true
  try {
    show(await call('capture',{link:byId('url').value.trim(),mode:choice==='asset'?'single':choice,asset:choice==='asset'}))
  } catch (error) { showError(error) }
  finally { byId('start').disabled = false }
}
async function stop(type) {
  byId('error').textContent = ''
  try { await call(type,{requestId:current.requestId}); await refresh() }
  catch (error) { showError(error) }
}
byId('cancel').onclick = ()=>stop('cancel')
byId('clear').onclick = ()=>stop('release')
byId('save').onclick = async()=>{
  const {chunks,requestId} = current
  saving = byId('save').disabled = true
  try {
    const parts = []
    for (let index=0; index<chunks; index++) parts.push((await call('chunk',{requestId,index})).text)
    const href = URL.createObjectURL(new Blob([parts.join('')],{type:'application/json'}))
    const link = document.createElement('a')
    link.href = href
    link.download = 'workshop-design-' + requestId + '.json'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(href),10000)
  } catch (error) { showError(error) }
  finally { saving = byId('save').disabled = false }
}
await refresh()
setInterval(()=>{ if (!saving) void refresh() },1000)
