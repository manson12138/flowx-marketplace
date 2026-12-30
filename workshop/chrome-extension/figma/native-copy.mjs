/** Receive Figma's public Copy output inside its own tab, without relying on the OS clipboard/focus. */
export async function copyUI(action){
 const key='__figmaUICopy_v1';
 if(action==='start'){
  if(window[key])throw Error('复制接收器已在运行');
  const state={html:null,error:null,setData:DataTransfer.prototype.setData,write:navigator.clipboard.write};
  state.accept=html=>{if(typeof html==='string'&&html.includes('<!--(figma)'))state.html=html;};
  state.setWrapper=function(type,value){if(type==='text/html')state.accept(value);return state.setData.apply(this,arguments);};
  state.writeWrapper=async function(items){for(const item of items)if(item.types.includes('text/html'))state.accept(await(await item.getType('text/html')).text());try{return await state.write.apply(this,arguments);}catch(error){if(!state.html)state.error=error.message;}};
  DataTransfer.prototype.setData=state.setWrapper;navigator.clipboard.write=state.writeWrapper;window[key]=state;return true;
 }
 const state=window[key];if(!state)throw Error('复制接收器尚未连接');
 if(action==='read')return {html:state.html,error:state.error};
 if(action==='finish'){if(DataTransfer.prototype.setData===state.setWrapper)DataTransfer.prototype.setData=state.setData;if(navigator.clipboard.write===state.writeWrapper)navigator.clipboard.write=state.write;state.html=null;delete window[key];return true;}
 throw Error('未知复制接收操作');
}
