/** Adapter identified by tracing native Export and the Plugin API bridge in the live Figma client. */
export const ENTRY_ADAPTER={
 id:'figma-web-tsnode-v1',moduleId:313302,
 // 2026-12-14 起场景基类依赖编号由 695102 改为 725396，入口其余内容相同。
 providerHash:'58c60b481255950fa059d98371a592f60546336c42f6ef2bef9c69d71e37befc',
 previousProviderHash:'3dca6c45fee828542ba599ca8a22f9f421c38404ba3ac69db5b55406bd656f65',
 methodHash:'f48f57f8ca8dd91b98a7cb5d0ba56b183eac09048292cc973c489c92c0ff5978',
 timeoutMs:30000,
};
/** Serialized into the owned Figma tab; all arguments are data, and the adapter comes from extension code. */
export async function nativeExportEntry(data,adapter){
 const match=location.pathname.match(/^\/(?:design|file)\/([^/]+)/);if(!['www.figma.com','figma.com'].includes(location.hostname)||match?.[1]!==data.fileKey)throw Error('原生导出所在文件与请求不一致');
 if(!/^I?\d+:\d+(?:;\d+:\d+)*$/.test(data.nodeId||''))throw Error('原生导出节点编号无效');
 const key='__figmaUINativeExportRuntime_v1';let runtime=window[key];
 if(!runtime){const chunks=window.rspackChunk_figma_web_bundler;if(!Array.isArray(chunks))throw Error('当前 Figma 客户端入口不受支持，需要重新追踪验证');let require;const id='figma-ui-export-'+crypto.randomUUID(),length=chunks.length;chunks.push([[id],{},r=>{require=r;}]);if(chunks.length===length+1&&chunks.at(-1)?.[0]?.[0]===id)chunks.pop();if(typeof require!=='function')throw Error('无法取得 Figma 运行时');runtime={require};Object.defineProperty(window,key,{value:runtime,configurable:true});}
 const factory=runtime.require.m?.[adapter.moduleId];if(typeof factory!=='function')throw Error('Figma 场景入口已变化，需要重新追踪验证');
 const digest=async text=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
 const providerHash=await digest(String(factory));
 if(providerHash!==adapter.providerHash&&providerHash!==adapter.previousProviderHash){
  throw Error('Figma 场景入口签名已变化，需要重新追踪验证');
 }
 const provider=runtime.require(adapter.moduleId),graph=provider.getActiveTSSceneGraph?.();
 const ids=[data.nodeId];
 if(data.nodeId.startsWith('I'))ids.push(data.nodeId.slice(1));
 let node;
 if(data.purpose==='slice'&&data.instancePath){
  const {root,steps,parent}=data.instancePath;
  if(!data.nodeId.startsWith('I'+root+';')||!/^\d+:\d+$/.test(root)||!steps.length||steps.length>128)throw Error('切图实例路径无效');
  node=graph?.get(root);
  if(node?.guid!==root||node.type!=='INSTANCE')throw Error('找不到请求节点的源实例');
  for(const [level,{count,index,type}] of steps.entries()){
   const children=Array.from(typeof node.childrenNodes==='function'?node.childrenNodes():node.childrenNodes||[]);
   // Variant overrides can remove only the leaf slice. The caller may then
   // export its already verified coextensive parent, recording that control ID.
   if(level===steps.length-1&&type==='SLICE'&&parent&&data.alignedParent===parent&&
      children.length===count-1&&!children.some(c=>c.type==='SLICE'))throw Error('找不到请求节点的切片层');
   if(children.length!==count||!Number.isInteger(index)||children[index]?.type!==type)throw Error('实例切图层级或类型发生变化，请重采');
   node=children[index];
  }
 }else for(const id of ids){
  try{const candidate=graph?.get(id);if(candidate&&ids.includes(candidate.guid)){node=candidate;break;}}catch{}
 }
 if(!node)throw Error('当前 Figma 文件中找不到请求节点');
 if(data.action==='ready')return {ready:true,nodeId:data.nodeId};
 if(typeof node.loadImagesAndExport!=='function')throw Error('Figma 当前节点没有原生图片导出方法。');
 // 缩略图按节点、PNG 尺寸和收集前后快照核对；资源导出仍要求已追踪的方法签名。
 const selectedScales=data.settings?.scales;
 const collectedFrame=/^[a-f0-9]{64}$/.test(data.key||'')&&Array.isArray(selectedScales)&&(
  (data.purpose==='draft-golden'&&selectedScales.length===1&&[2,3].includes(selectedScales[0]))||
  (data.purpose==='draft-frame-assets'&&selectedScales.length===2&&selectedScales[0]===2&&selectedScales[1]===3)||
  (data.purpose==='draft-frame-svg'&&data.settings.format==='SVG'&&selectedScales.length===1&&selectedScales[0]===1));
 // 右键选中的整张 Frame 在外层核对前后快照；远程请求的节点切图仍核对方法签名。
 if(data.purpose!=='thumbnail'&&!collectedFrame&&await digest(String(node.loadImagesAndExport))!==adapter.methodHash)throw Error('Figma 原生导出方法签名已变化，需要重新追踪验证');
 const settings=data.settings,scales=settings?.scales,canvas=data.descriptor?.canvas||data.descriptor?.size;
 const svg=settings?.format==='SVG'&&['draft-frame-svg','slice'].includes(data.purpose)&&scales?.length===1&&scales[0]===1;
 if((settings?.format!=='PNG'&&!svg)||settings.colorProfile!=='SRGB'||settings.preserveContainerBounds!==true||settings.contentsOnly!==true||settings.outlineText!==true||settings.svgSimplifyStroke!==false||!Array.isArray(scales)||!scales.length||new Set(scales).size!==scales.length||scales.some(s=>![1,2,3,4].includes(s))||!Number.isFinite(canvas?.width)||!Number.isFinite(canvas?.height)||canvas.width<=0||canvas.height<=0)throw Error('不支持的原生导出参数');
 const originalSettings=JSON.stringify(node.exportSettings??null),files=[];
 for(const scale of scales){
  const options={imageType:svg?'SVG':'PNG',suffix:'',contentsOnly:true,constraint:{type:'CONTENT_SCALE',value:scale},useAbsoluteBounds:true,svgOutlineText:true,svgForceStrokeMasks:true,svgIDMode:'IF_NEEDED',colorProfile:'SRGB',quality:1};let timer;
  const bytes=await Promise.race([node.loadImagesAndExport({exportSettings:[options]}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Figma 原生导出超时')),adapter.timeoutMs);})]).finally(()=>clearTimeout(timer));
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>20*1024*1024)throw Error('Figma 原生导出返回的数据无效');
  if(svg){
   const xml=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
   if(!/^\s*(?:<\?xml[^>]*\?>\s*)?<svg[\s>]/.test(xml))throw Error('Figma 原生导出没有返回有效 SVG');
  }else{
   if(bytes.length<24||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('Figma 原生导出没有返回有效 PNG');
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);if(Math.abs(view.getUint32(16)-canvas.width*scale)>1||Math.abs(view.getUint32(20)-canvas.height*scale)>1)throw Error('原生 PNG 的尺寸与源容器不一致');
  }
  if(JSON.stringify(node.exportSettings??null)!==originalSettings)throw Error('原生导出意外改变了节点的导出设置');
  let binary='';for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));files.push({filename:'asset__figmaauto_'+data.key.slice(0,16)+(svg?'.svg':'_'+scale+'x.png'),scale,format:svg?'SVG':'PNG',size:bytes.length,base64:btoa(binary)});
 }
 return {provider:'figma-web-runtime',adapter:adapter.id,entry:'TSSceneNode.loadImagesAndExport',nodeId:data.nodeId,originalExportSettingsUnchanged:true,files};
}
