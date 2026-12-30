export function registerQueue(ctx) {
  const { z } = ctx.nodes
  const ticket = z.object({
    app: z.enum(['jira', 'tapd']), project: z.string().min(1), site: z.string(), id: z.string().min(1),
    reason: z.enum(['assigned', 'returned']), snapshot: z.string().regex(/^[a-f0-9]{64}$/),
    event: z.string().regex(/^[a-f0-9]{64}$/),
  })
  ctx.nodes.register({
    name: 'trigger.bugfix', title: 'Bug 修复 · 收到任务', effect: 'pure',
    description: '每个缺陷事件启动一次独立的修复运行。',
    input: z.object({}), output: z.object({ scan: z.boolean(), ticket }),
    execute() { throw new Error('仅用于接收修复任务') },
  })
  ctx.nodes.register({
    name: 'bugfix.dispatch', title: 'Bug 修复 · 去重入队', effect: 'idempotent',
    description: '根据分配或打回事件去重，启动本工作流的修复入口。',
    help: '连接扫描我的缺陷的 items。需要启用自动触发，并连接一个「收到任务」入口。重复扫描和重启沿用事件编号，失败或中断的修复需核实后再处理。',
    input: z.object({ items: z.array(ticket).meta({ title: '待修缺陷' }) }),
    output: z.object({ started: z.array(z.string()), skipped: z.number() }),
    async execute({ items }, exec) {
      const id = exec.workflow?.definitionId
      const record = id && ctx.definitions.get(id)
      if (!record || !ctx.definitions.triggersEnabled(id)) throw new Error('请先开启该工作流的自动触发')
      const { triggers, graph } = ctx.definitions.load(record)
      const targets = triggers.filter(t => t.type === 'bugfix' && graph.edges.some(e => e.from === t.id))
      if (targets.length !== 1) throw new Error('请连接一个「收到任务」入口')
      const started = []
      for (const ticket of items) {
        exec.signal.throwIfAborted()
        const runId = 'bugfix-' + ticket.event
        if (ctx.storage.get(runId)) continue
        if (ctx.definitions.get(id)?.revision !== record.revision || !ctx.definitions.triggersEnabled(id)) throw new Error('工作流配置已变化或自动触发已关闭')
        try {
          // The journal's unique run ID closes the crash window before storage.set.
          await ctx.workflows.start(id, { scan: false, ticket }, {
            runId, trigger: { type: 'bugfix', triggerId: targets[0].id },
          })
          started.push(runId)
        } catch (error) {
          if (error.code !== 'RUN_ALREADY_EXISTS') throw error
        }
        ctx.storage.set(runId, true)
      }
      return { started, skipped: items.length - started.length }
    },
  })
  return ticket
}
