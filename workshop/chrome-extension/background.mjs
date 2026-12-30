import paired from './paired.mjs'
import { createSession } from './session.mjs'
import { capture } from './capture.mjs'

const session = createSession({
  publicKey:paired.publicKey,
  async authorize(nonce) {
    const popup = await chrome.windows.create({
      url:chrome.runtime.getURL('confirm.html#'+nonce), type:'popup',
      width:470, height:520, focused:true,
    })
    return popup.tabs?.[0]?.id
  },
  collect:options=>capture(chrome,options),
  update(state) {
    const text = { ready:'✓', failed:'!', running:'…' }[state] || ''
    void chrome.action.setBadgeText({text})
  },
})
setInterval(session.sweep,10000)
chrome.tabs.onRemoved.addListener(session.close)
function reply(action) {
  return (message, sender, respond) => {
    Promise.resolve().then(()=>action(message,sender))
      .then(respond,error=>respond({ok:false,error:String(error.message).slice(0,300)}))
    return true
  }
}
chrome.runtime.onMessageExternal.addListener(reply(session.external))
chrome.runtime.onMessage.addListener(reply(async (message,sender)=>{
  if (sender.id !== chrome.runtime.id) throw Error('拒绝未知请求')
  const url = new URL(sender.url)
  if (url.pathname === '/confirm.html') return session.confirm(url.hash.slice(1),message.decision,sender.tab?.id)
  if (url.pathname !== '/panel.html') throw Error('拒绝未知操作')
  if (message.type !== 'capture') return session.panel(message)
  const [tab] = await chrome.tabs.query({active:true,lastFocusedWindow:true})
  return session.manual({ mode:message.mode, tabId:tab?.id, url:tab?.url, link:message.link, asset:message.asset })
}))

const menuId = 'workshop-offline'
chrome.runtime.onInstalled.addListener(()=>{
  chrome.contextMenus.removeAll(()=>{
    chrome.contextMenus.create({
      id:menuId, title:'workshop · 采集当前选区到离线包', contexts:['all'],
      documentUrlPatterns:['https://www.figma.com/design/*','https://figma.com/design/*',
        'https://www.figma.com/file/*','https://figma.com/file/*'],
    })
  })
})
chrome.contextMenus.onClicked.addListener((info,tab)=>{
  if (info.menuItemId !== menuId || !tab?.active) return
  try { session.manual({ mode:'auto', tabId:tab.id, url:tab.url }) }
  catch { void chrome.action.setBadgeText({ text:'!' }) }
})
