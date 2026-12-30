import { appendFileSync, readFileSync } from 'node:fs'

const repository = 'wwog/flowx-marketplace'
// Never opt older PRs into automation on a rerun, reopen or force-push.
const lastExistingPull = 11
const revision = /^[0-9a-f]{40}$/
type User = { id: number; login: string }
type Repo = { id: number; full_name: string; owner: User }
type Run = {
  id: number; run_attempt: number; path: string; event: string; status: string; conclusion: string
  actor: User; head_repository: Repo; head_branch: string; head_sha: string
  pull_requests: { number: number; base: { sha: string } }[]
}
type Branch = { ref: string; sha: string; repo: Repo }
type Pull = {
  number: number; state: string; draft: boolean; user: User; base: Branch; head: Branch
  labels: { name: string }[]; mergeable: boolean; mergeable_state: string
}
type Request = (path: string, body?: object) => Promise<any>

export async function github(path: string, body?: object, method = body ? 'PUT' : 'GET') {
  const response = await fetch('https://api.github.com/repos/' + repository + '/' + path, {
    headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, 'Content-Type': 'application/json' },
    method, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error('GitHub request failed (HTTP ' + response.status + ')')
  return response.json()
}

export function eventRun(): Run {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'))
  if (process.env.GITHUB_EVENT_NAME !== 'workflow_run' || event.repository.full_name !== repository ||
      event.repository.private !== false) throw new Error('Unexpected workflow context')
  return event.workflow_run
}

function matches(pr: Pull, run: Run) {
  return Number.isSafeInteger(pr.number) && pr.number > lastExistingPull && pr.state === 'open' && pr.draft === false &&
    pr.base.repo.full_name === repository && pr.base.ref === 'main' && revision.test(pr.base.sha) &&
    pr.head.sha === run.head_sha && pr.head.ref === run.head_branch && pr.head.repo?.id === run.head_repository.id &&
    pr.user.id === pr.head.repo.owner.id && pr.user.id === run.actor.id &&
    !pr.labels.some(label => label.name.toLowerCase() === 'manual-review') &&
    // A queued review may start on a newer base. Verify both live merge parents on every attempt.
    (!run.pull_requests.length || run.pull_requests.some(p => p.number === pr.number))
}

function submissionRun(run: Run) {
  return run.event === 'pull_request' && run.path === '.github/workflows/marketplace.yml' &&
    run.status === 'completed' && revision.test(run.head_sha)
}

function successful(run: Run) {
  return submissionRun(run) && run.conclusion === 'success'
}

// Fork runs often have an empty pull_requests list. Never take a PR number from an artifact.
export async function findSubmission(run: Run, request: Request = github) {
  if (successful(run)) return currentPull(run, request)
}

export async function failedSubmission(run: Run, request: Request = github) {
  if (submissionRun(run) && ['failure', 'timed_out'].includes(run.conclusion)) return currentPull(run, request)
}

async function currentPull(run: Run, request: Request) {
  if (!run.head_repository?.owner || !run.head_branch) return
  const head = encodeURIComponent(run.head_repository.owner.login + ':' + run.head_branch)
  const pulls: Pull[] = await request('pulls?state=open&base=main&head=' + head)
  if (pulls.length === 1 && matches(pulls[0], run)) return pulls[0]
}

export async function mergeSubmission(run: Run, base: string, number: number, request: Request = github) {
  if (!successful(run) || !revision.test(base) || !Number.isSafeInteger(number) || number <= lastExistingPull) {
    throw new Error('Invalid review')
  }
  const path = 'pulls/' + number
  const runs = await request('actions/workflows/marketplace.yml/runs?event=pull_request&head_sha=' + run.head_sha + '&per_page=100')
  const latest = runs.workflow_runs.find((r: Run) => r.head_repository?.id === run.head_repository.id &&
    r.head_branch === run.head_branch && r.head_sha === run.head_sha)
  if (latest?.id !== run.id || latest.run_attempt !== run.run_attempt || !successful(latest)) {
    throw new Error('市场检查已变化，停止自动合并')
  }
  const reviews = await request(path + '/reviews?per_page=100')
  const decisions = new Map<number, string>()
  if (!Array.isArray(reviews) || reviews.length >= 100) throw new Error('请人工核对审核记录')
  for (const review of reviews) {
    if (['CHANGES_REQUESTED', 'APPROVED', 'DISMISSED'].includes(review.state)) decisions.set(review.user.id, review.state)
  }
  if ([...decisions.values()].includes('CHANGES_REQUESTED')) throw new Error('审核人已要求修改')
  const pr: Pull = await request(path)
  if (pr.number !== number || !matches(pr, run)) throw new Error('投稿已变化，停止自动合并')
  // The base snapshot embedded in a PR can lag behind main on reruns.
  // Validate the destination branch above and read its live tip separately.
  const ref = await request('git/ref/heads/main')
  if (ref.object?.type !== 'commit' || !revision.test(ref.object.sha)) throw new Error('无法确认当前主分支')
  if (ref.object.sha !== base) return 'stale'
  if (pr.mergeable !== true || pr.mergeable_state !== 'clean') throw new Error('GitHub 合并条件未满足')
  const result = await request(path + '/merge', { sha: run.head_sha, merge_method: 'squash' })
  if (result.merged !== true) throw new Error('GitHub 未完成合并')
  return 'merged'
}

if (import.meta.main) {
  try {
    const status = await mergeSubmission(eventRun(), process.env.REVIEW_BASE!, Number(process.env.PR_NUMBER))
    appendFileSync(process.env.GITHUB_OUTPUT!, 'status=' + status + '\n')
    if (status === 'stale') appendFileSync(process.env.GITHUB_STEP_SUMMARY!, '主分支已更新，本次审核结论作废。\n')
  } catch (error) {
    const message = error instanceof Error && /^(市场检查|审核人|请人工|投稿已|GitHub |无法确认)/.test(error.message)
      ? error.message : '合并前复核或 GitHub 请求失败'
    appendFileSync(process.env.GITHUB_OUTPUT!, 'error=' + Buffer.from(message).toString('base64') + '\n')
    throw error
  }
}
