import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promptFor, review, verdict } from './reviewer.ts'

type Finding = ReturnType<typeof verdict>
type Entry = { part: number; finding: Finding }
type Batch = { digest: string; shard: number; entries: Entry[] }
type Plan = { prompts: string[]; workers: number; context: object }

export function inspectShard(plan: Plan, digest: string, shard: number, infer: (text: string) => Finding): Batch {
  if (!Number.isSafeInteger(shard) || shard < 0 || shard >= plan.workers) throw new Error('无效的分块任务')
  const entries: Entry[] = []
  for (let part = shard; part < plan.prompts.length; part += plan.workers) {
    entries.push({ part, finding: infer(plan.prompts[part]) })
  }
  return { digest, shard, entries }
}

// Only exact, complete results from this attempt may contribute to approval.
// A synthesis can veto a set of approvals but never override a single risk.
export function summarize(plan: Plan, digest: string, batches: Batch[], synthesize: (text: string) => Finding) {
  const findings = new Map<number, Finding>()
  const seen = new Set<number>()
  for (const batch of batches) {
    if (batch.digest !== digest || seen.has(batch.shard) || !Number.isSafeInteger(batch.shard) ||
        batch.shard < 0 || batch.shard >= plan.workers) throw new Error('分块任务不匹配')
    seen.add(batch.shard)
    for (const { part, finding } of batch.entries) {
      if (!Number.isSafeInteger(part) || part < 0 || part >= plan.prompts.length || findings.has(part) ||
          part % plan.workers !== batch.shard) throw new Error('分块结果不匹配')
      const { approved, ...details } = finding
      const checked = verdict(JSON.stringify({ ...details, decision: approved === true ? 'approve' : 'manual' }) + ' [end of text]')
      if (checked.approved !== approved) throw new Error('分块结论不一致')
      findings.set(part, checked)
    }
  }
  if (!plan.prompts.length || seen.size !== plan.workers || findings.size !== plan.prompts.length) {
    throw new Error('缺少分块审核结果')
  }
  const ordered = plan.prompts.map((_, i) => findings.get(i)!)
  const risks = ordered.flatMap((finding, i) => finding.approved ? [] : ['第 ' + (i + 1) + ' 块 ' + finding.reason])
  if (risks.length) return {
    approved: false, reason: risks.length + ' 个分块需要复核。' + risks.slice(0, 3).join('；'),
  }
  if (ordered.length === 1) return ordered[0]
  const combined = promptFor({
    task: 'Final synthesis. Assess cross-file risks using all part findings. Require manual if context is insufficient.',
    context: plan.context, findings: ordered.map(f => f.reason),
  })
  if (Buffer.byteLength(combined) > 28 * 1024) return { approved: false, reason: '分块结论超出汇总容量，需人工核实' }
  return synthesize(combined)
}

if (import.meta.main) {
  const dir = process.env.RUNNER_TEMP!
  const bytes = readFileSync(join(dir, 'input', 'plan.json'))
  const digest = createHash('sha256').update(bytes).digest('hex')
  if (digest !== process.env.PLAN_DIGEST) throw new Error('审核计划校验失败')
  const plan: Plan = JSON.parse(bytes.toString())
  const infer = (text: string) => {
    writeFileSync(join(dir, 'review.txt'), text)
    return review(dir)
  }
  const mode = process.argv[2]
  if (mode === 'scan') {
    const shard = Number(process.env.SHARD)
    const batch = inspectShard(plan, digest, shard, text => {
      try {
        return infer(text)
      } catch {
        // Keep independent results, but never treat a missing verdict as safe.
        return { approved: false, reason: '本块推理失败或输出不完整', core: 'uncertain',
          otherPlugins: 'uncertain', security: 'uncertain' }
      }
    })
    writeFileSync(join(dir, 'result-' + shard + '.json'), JSON.stringify(batch))
  } else if (mode === 'summarize') {
    const results = join(dir, 'results')
    const batches = readdirSync(results).map(file => JSON.parse(readFileSync(join(results, file), 'utf8')))
    const { approved, reason } = summarize(plan, digest, batches, text => {
      execFileSync('bash', ['.github/install-reviewer.sh'], { stdio: 'inherit' })
      return infer(text)
    })
    const message = Buffer.from(reason).toString('base64')
    appendFileSync(process.env.GITHUB_OUTPUT!, 'approved=' + approved + '\nmessage=' + message + '\n')
    const plain = reason.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    appendFileSync(process.env.GITHUB_STEP_SUMMARY!, '分块汇总\n\n<pre>' + plain + '</pre>\n')
  } else throw new Error('未知审核任务')
}
