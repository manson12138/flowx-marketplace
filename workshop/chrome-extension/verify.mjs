// One challenge per connected top-level tab. Only the local host has the signing key.
export function verifier(publicKey,now=Date.now){
  const challenges=new Map()
  function challenge(owner){
    if(!publicKey)return {}
    const nonce=crypto.randomUUID()
    challenges.set(owner.tabId,{origin:owner.origin,nonce,until:now()+60000})
    return {publicKey,challenge:nonce}
  }
  const decode=value=>Uint8Array.from(atob(value),c=>c.charCodeAt(0))
  async function verify(owner,task,ticket){
    const slot=challenges.get(owner.tabId)
    challenges.delete(owner.tabId)
    const deny=()=>{throw Error('自动采集凭据无效或过期，请重新下载本机配对扩展并连接')}
    if(!publicKey||!slot||slot.origin!==owner.origin||slot.until<now()||
      !Number.isSafeInteger(ticket?.expires)||ticket.expires<now()||ticket.expires>now()+30000)deny()
    const bytes=JSON.stringify(['workshop/auto/1',owner.origin,slot.nonce,task.requestId,task.source.url,task.mode,ticket.expires])
    const key=await crypto.subtle.importKey('spki',decode(publicKey),'Ed25519',false,['verify'])
    if(!await crypto.subtle.verify('Ed25519',key,decode(ticket.signature),new TextEncoder().encode(bytes)))deny()
  }
  return {challenge,verify,close:id=>challenges.delete(id)}
}
