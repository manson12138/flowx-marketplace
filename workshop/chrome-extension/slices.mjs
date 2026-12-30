// Shared selection policy. Recomputed from the immutable frame on import.
const valid=id=>typeof id==='string'&&id.length<=512&&/^I?\d+:\d+(?:;\d+:\d+)*$/.test(id)
const visible=n=>n.visible!==false&&n.opacity!==0
const bounds=n=>n?.absoluteBoundingBox
const same=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a?.[k]-b?.[k])<0.01)
const overlap=(a,b)=>a.x<b.x+b.width&&a.y<b.y+b.height&&a.x+a.width>b.x&&a.y+a.height>b.y
const usable=b=>b&&[b.x,b.y,b.width,b.height].every(Number.isFinite)&&b.width>0&&b.height>0
export function sliceTargets(frame){
  const root=bounds(frame),rows=[],explicit=[],ids=new Set()
  if(!usable(root))return []
  function visit(n,parent,clips){
    if(!visible(n))return
    const box=bounds(n),slice=n.type==='SLICE'
    if(n!==frame&&(slice||Array.isArray(n.exportSettings)&&n.exportSettings.length)&&
       usable(box)&&clips.every(c=>overlap(c,box))){
      if(!valid(n.id)||ids.has(n.id))throw Error('切图图层 ID 无效或重复')
      ids.add(n.id)
      const match=slice&&(parent.children||[]).filter(s=>s.type!=='SLICE'&&visible(s)&&same(bounds(s),box))
      const aligned=slice&&parent!==frame&&same(bounds(parent),box)
      const controlId=!slice?n.id:aligned?parent.id:match.length===1?match[0].id:''
      const {x,y,width,height}=box
      const row={nodeId:n.id,name:String(n.name||'icon').trim().slice(0,128),kind:slice?'SLICE':'EXPORT',
        controlId:valid(controlId)?controlId:'',rect:{x:x-root.x,y:y-root.y,width,height}}
      if(slice)rows.push(row)
      else explicit.push(row)
    }
    const next=n.clipsContent&&usable(box)?[...clips,box]:clips
    for(const child of n.children||[])visit(child,n,next)
  }
  visit(frame,null,[root])
  const marked=new Set(rows.map(s=>s.controlId))
  return rows.concat(explicit.filter(r=>!marked.has(r.nodeId)))
}

// Clipboard IDs inside an instance describe a component path. The live
// browser assigns temporary GUIDs, so anchor to the stable outer instance
// and check every ordered child against this same clipboard snapshot.
export function sliceLocator(frame){
  const parents=new Map()
  function index(node){
    const children=node.children||[]
    children.forEach((child,i)=>{
      parents.set(child.id,{parent:node.id,index:i,count:children.length,type:child.type})
      index(child)
    })
  }
  index(frame)
  return id=>{
    if(!id?.startsWith('I'))return
    const root=id.slice(1).split(';')[0],steps=[]
    for(let current=id;current!==root;){
      const part=parents.get(current)
      if(!part||steps.length>=128)throw Error('实例切图路径不完整，请重新采集画板')
      steps.unshift({index:part.index,count:part.count,type:part.type})
      current=part.parent
    }
    if(!steps.length)throw Error('无法核对实例切图层级')
    return {root,steps,parent:parents.get(id).parent}
  }
}

export async function collectSlices(item,render,signal,progress,budget){
  const targets=sliceTargets(item.document)
  if(!targets.length)return 0
  const locate=sliceLocator(item.document)
  let used=0
  item.slices=[]
  for(const [i,target] of targets.entries()){
    signal.throwIfAborted()
    const {nodeId,rect}=target
    progress('正在导出切图 '+(i+1)+'/'+targets.length,'export',{unit:'切图',current:i+1,total:targets.length})
    const record={nodeId}
    try{
      if(i>=256||rect.width>1024||rect.height>1024||budget-used<1024)throw Error('切图超过单稿数量、尺寸或整批容量限制')
      const output=await render(target,locate)
      signal.throwIfAborted()
      const size=output.files.reduce((n,f)=>n+f.base64.length,0)
      if(size+512>budget-used)throw Error('切图超出整批容量限制')
      if(output.files.some(f=>f.base64.length>5592408))throw Error('切图超过 4 MiB')
      if(output.svg&&size+output.svg.length+512>budget-used){
        delete output.svg
        output.svgError='SVG 超出本批容量'
      }
      Object.assign(record,output)
      used+=size+(output.svg?.length||0)
    }catch(error){
      signal.throwIfAborted()
      if(/文件已变化|页面来源变化|PAGE_LOGIN|PAGE_BACKGROUND/.test(error.message))throw error
      record.error=String(error.message).split('\n')[0].slice(0,150)||'导出失败'
    }
    used+=512
    item.slices.push(record)
  }
  return used
}
