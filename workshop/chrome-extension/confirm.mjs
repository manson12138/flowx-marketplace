const byId = id=>document.getElementById(id)
async function call(message) {
  try {
    const result = await chrome.runtime.sendMessage(message)
    if (!result?.ok) throw Error(result?.error || '请求不可用')
    return result
  } catch (error) {
    byId('error').textContent = error.message
    byId('allow').disabled = true
  }
}
byId('deny').onclick = async()=>{ await call({decision:false}); window.close() }
byId('allow').onclick = async()=>{
  byId('allow').disabled = true
  if (await call({decision:true})) window.close()
}
const info = await call({})
if (info) {
  byId('origin').textContent = info.origin
  byId('target').textContent = info.target
  byId('mode').textContent = {smart:'智能识别 · 标题条将检查同页图层名及附近相关画板，读取候选结构和原图',auto:'自动识别',single:'仅所选节点',container:'展开容器'}[info.mode]
  byId('allow').disabled = false
}
