export const inject = ['nodes','figma']

// 先核对每条链接再传递素材选择。手工修改链接后不能默默扩大原本限定的导出范围。
function selectedBoards(urls,parts) {
  if (!parts?.trim()) return urls.map(url=>({url}))
  try {
    const filters=JSON.parse(parts)
    if (!filters||typeof filters!=='object'||Array.isArray(filters)) throw new Error()
    for (const [url,keys] of Object.entries(filters)) {
      if (!urls.includes(url)||!Array.isArray(keys)||keys.some(key=>typeof key!=='string')) throw new Error()
    }
    return urls.map(url=>Object.hasOwn(filters,url)?{url,parts:filters[url],mode:'plugin'}:{url})
  } catch { throw new Error('请检查素材范围与选区链接是否一致，或从设计工作区重新创建工作流。') }
}

function result(item) {
  const { mode,layers,texts,icons,images,warnings,directory }=item
  return { directory,framePath:item.framePath??'',resourcesPath:item.resourcesPath??'',mode,layers,texts,icons,images,warnings }
}

// 节点和页面复用主机的串行导出与检查点。工作流只记录路径、统计、错误码，不写入图层正文。
export function apply(ctx) {
  const { z }=ctx.nodes
  const fields={
    directory:z.string().describe('快照目录'),
    framePath:z.string().describe('图层 JSON 路径，未导出时为空'),
    resourcesPath:z.string().describe('资源 JSON 路径，未导出时为空'),
    mode:z.string().describe('提取来源'),
    layers:z.number().describe('图层数量'),
    texts:z.number().describe('文字图层数量'),
    icons:z.number().describe('实际保存图标数，网页未提供独立图标清单'),
    images:z.number().describe('已保存切图数量'),
    warnings:z.array(z.string()).describe('限制和缺失项'),
  }
  const batch={
    batchId:z.string().describe('本机批次 ID'),
    batchPath:z.string().describe('整批资源清单路径'),
  }
  ctx.nodes.register({
    name:'figma.export',title:'Figma · 导出选区',effect:'external',
    description:'导出一个选区的图层、资源和素材。',
    help:'优先使用当前文件的配套插件，未配对时使用已登录的网页。请检查 warnings。',
    input:z.object({url:z.string().trim().min(1).describe('含 node-id 的选区链接')}),
    output:z.object({...fields,...batch}),
    async execute(input,exec) {
      const item=await ctx.figma.exportSelection(input,exec.signal)
      return {...result(item),batchId:item.batchId,batchPath:item.batchPath}
    },
  })
  ctx.nodes.register({
    name:'figma.requirements',title:'Figma · 从需求导出',effect:'external',
    description:'从文本或文档提取画板链接，去重后批量导出。',
    help:'正文和本地路径二选一。可使用 {{prev.description}}。支持 Markdown、TXT、HTML、JSON、DOCX。仅解析链接。格式留空导出全部，独立切图需要编辑器。',
    input:z.object({
      text:z.string().optional().describe('需求正文或多个选区链接'),
      path:z.string().optional().describe('需求文件绝对路径'),
      formats:z.string().optional().describe('格式，用逗号分隔 json,svg,png,assets'),
      parts:z.string().optional().describe('素材范围，工作区生成的链接和素材编号映射，须配对编辑器'),
    }),
    output:z.object({
      ...batch,items:z.array(z.object(fields)).describe('已保存的快照'),
      skipped:z.number().describe('跳过的链接数'),
      failures:z.array(z.object({ position:z.number(),code:z.string() })).describe('失败序号和原因'),
    }),
    async execute(input,exec) {
      const {signal}=exec
      signal.throwIfAborted()
      const {urls,skipped}=await ctx.figma.requirements(input,signal)
      if (!urls.length) throw new Error('请提供至少一个含选区的 Figma 链接。')
      const formats=input.formats?.trim()?input.formats.split(',').map(value=>value.trim()):undefined
      const rows=selectedBoards(urls,input.parts)
      const completed=await ctx.figma.exportBatch({rows,skipped,formats},signal)
      const items=[],failures=[]
      for (const row of completed.rows) {
        if (row.item) items.push(result(row.item))
        else failures.push({ position:row.position,code:row.code??'FAILED' })
      }
      return {batchId:completed.id,batchPath:completed.path,items,skipped,failures}
    },
  })
}
