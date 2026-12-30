import { eventRun, failedSubmission, github } from './auto-merge.ts'

// The write job never reads artifacts. Model text is only displayed as
// bounded, inert text. The link and the destination come from trusted IDs.
function plain(encoded = '') {
  return Buffer.from(encoded, 'base64').toString('utf8').slice(0, 750)
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('@', '＠').replaceAll('\x60', '｀').replaceAll('#', '＃')
}

export function report(head: string, env: NodeJS.ProcessEnv) {
  const { GITHUB_RUN_ID: id, MERGE_STATUS: status, PARTS: parts, ARCHIVES: archives } = env
  if (!/^[a-f0-9]{40}$/.test(head) || !id || !/^\d+$/.test(id)) throw new Error('无效的审核记录')
  const notes = [plain(env.HOLD), plain(env.AI_MESSAGE), plain(env.MERGE_ERROR)].filter(Boolean)
  if (status === 'stale') notes.push('主分支再次变化，审核结论已失效，请重新运行 Marketplace submission。')
  else if (env.PREPARE_RESULT !== 'success') notes.push('未能完成当前提交和主分支的校验，请查看运行记录。')
  else if (parts && env.SUMMARY_RESULT !== 'success') notes.push('AI 推理或分块汇总未完成，未自动合并。')
  else if (env.APPROVED === 'true' && !env.HOLD && status !== 'merged' && !env.MERGE_ERROR) {
    notes.push('AI 审核通过，合并前复核或 GitHub 合并条件未满足。')
  }
  if (!notes.length) notes.push('未取得完整审核结果，请查看运行记录。')
  const count = Number(parts)
  const scope = count > 0 ? ' · ' + count + ' 个审核分块' + (Number(archives) > 0 ? ' · ZIP 内 ' + Number(archives) + ' 个文件' : '') : ''
  const title = status === 'merged' ? '已自动合并' : '未自动合并，需人工复核'
  return '**Flowx 市场审核 · ' + title + '**\n\n提交 \x60' + head.slice(0, 12) + '\x60' + scope +
    '\n\n<pre>' + notes.join('\n') + '</pre>\n\n[查看审核记录](https://github.com/wwog/flowx-marketplace/actions/runs/' + id + ')'
}

export async function comment(run: ReturnType<typeof eventRun>, env: NodeJS.ProcessEnv, request = github) {
  const number = Number(env.PR_NUMBER)
  if (!Number.isSafeInteger(number) || number <= 11 || run.event !== 'pull_request' ||
      run.path !== '.github/workflows/marketplace.yml' || run.conclusion !== 'success') throw new Error('无效的审核对象')
  const pr = await request('pulls/' + number)
  if (pr.number !== number || pr.head.sha !== run.head_sha || pr.head.repo?.id !== run.head_repository.id ||
      pr.head.ref !== run.head_branch || pr.user.id !== run.actor.id || pr.base.ref !== 'main' ||
      (pr.state !== 'open' && env.MERGE_STATUS !== 'merged')) return
  await request('issues/' + number + '/comments', { body: report(run.head_sha, env) }, 'POST')
}

export async function explainFailure(run: ReturnType<typeof eventRun>, request = github) {
  const pr = await failedSubmission(run, request)
  if (!pr || !Number.isSafeInteger(run.id)) return
  const reason = run.conclusion === 'timed_out' ? '投稿校验超时' : '投稿校验未通过'
  const body = '**Flowx 市场审核 · 未自动合并**\n\n提交 \x60' + run.head_sha.slice(0, 12) +
    '\x60 的' + reason + '，尚未进入 AI 审核。请查看[校验记录](https://github.com/wwog/flowx-marketplace/actions/runs/' + run.id + ')。'
  await request('issues/' + pr.number + '/comments', { body }, 'POST')
}

if (import.meta.main) {
  const run = eventRun()
  if (process.argv[2] === 'failure') await explainFailure(run)
  else await comment(run, process.env)
}
