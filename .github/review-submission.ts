import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { eventRun, findSubmission } from './auto-merge.ts'
import { checkSubmission } from './check-marketplace.ts'
import { mergeSnapshot } from './merge-snapshot.ts'
import { checkRegistrations } from './registration-check.ts'
import { promptsFor, reviewSources } from './review-plan.ts'

type Submission = Awaited<ReturnType<typeof checkSubmission>>
type Prepared = { manual?: string; prompts?: string[]; archiveFiles?: number; context?: object }

export function prepareReview(cwd: string, base: string, merge: string, submission: Submission): Prepared {
  if (!submission) return { manual: '下架由维护者人工审核' }
  const { snapshot, entries, changed, previous } = submission
  const { name, files } = snapshot
  if (name.toLowerCase() === 'node_modules') return { manual: '目录名需人工核实' }
  const old = submission.previousSnapshot()
  let source
  try {
    source = reviewSources(cwd, base, merge, snapshot, entries, changed, old)
  } catch (error) {
    // Never expose subprocess output or untrusted paths in step outputs.
    const reason = error instanceof Error ? error.message : ''
    return { manual: /^[\u4e00-\u9fffA-Za-z0-9 ，、-]{1,100}$/.test(reason) ? reason : '无法完整读取或验证投稿文件与 ZIP' }
  }
  const { sections, archiveFiles, capabilities, hold } = source
  const result = checkRegistrations(cwd, base, snapshot, old)
  const manual = 'manual' in result ? result.manual : hold
  // A known collision/removal is final. For ambiguous registrations or
  // high-risk calls, collect advisory findings but never lift the hold.
  if (manual && /冲突|移除/.test(manual)) return { manual, archiveFiles }
  const manifest = JSON.parse(files.find(file => file.path === 'plugin.json')!.data.toString())
  const context = { name, previous, version: snapshot.version, description: snapshot.description, capabilities, archiveFiles }
  const metadata = { ...context, manifest, registrations: snapshot.registrations, ...result }
  const prompts = promptsFor(metadata, sections, context)
  return { manual: manual || undefined, prompts, archiveFiles, context }
}

function output(key: string, value: string | number) {
  appendFileSync(process.env.GITHUB_OUTPUT!, key + '=' + value + '\n')
}

async function prepare() {
  const run = eventRun()
  const pr = await findSubmission(run)
  if (!pr) return '未匹配到唯一的当前非草稿投稿，或已标记为人工审核'
  output('number', pr.number)
  const { base, merge } = await mergeSnapshot(process.cwd(), pr.number, run.head_sha)
  const checkout = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  // Pull-list base.sha may be the fork point, not the current main tip.
  // Both the trusted checkout and the candidate must use the fetched main.
  if (base !== checkout) {
    output('status', 'stale')
    return '主分支已更新，跳过旧快照。'
  }
  output('base', base)
  const submission = await checkSubmission(process.cwd(), base, merge, pr.user.id, pr.user.login, {
    owner: pr.head.repo.owner.id, sender: run.actor.id,
  })
  const { manual, prompts, archiveFiles, context } = prepareReview(process.cwd(), base, merge, submission)
  if (manual) output('hold', Buffer.from(manual).toString('base64'))
  if (!prompts?.length) return manual || '无法生成完整审核计划'
  if (!manual) output('eligible', 'true')
  const workers = Math.min(16, prompts.length)
  const data = JSON.stringify({ prompts, workers, context, base, head: run.head_sha, number: pr.number })
  writeFileSync(join(process.env.RUNNER_TEMP!, 'plan.json'), data)
  output('digest', createHash('sha256').update(data).digest('hex'))
  output('shards', JSON.stringify(Array.from({ length: workers }, (_, i) => i)))
  output('parts', prompts.length)
  output('archives', archiveFiles || 0)
  return '#' + pr.number + '，提交 ' + run.head_sha + '，基于 ' + base + '。共 ' + prompts.length +
    ' 个分块，含 ' + archiveFiles + ' 个 ZIP 文件条目。' + (manual ? '保留人工复核要求。' : '')
}

if (import.meta.main) appendFileSync(process.env.GITHUB_STEP_SUMMARY!, await prepare() + '\n')
