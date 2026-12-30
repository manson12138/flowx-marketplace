import { appendFileSync, readFileSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'

const repository = 'wwog/flowx-marketplace'
const submission = '.github/workflows/marketplace.yml'
const lastExisting = 14
const revision = /^[a-f0-9]{40}$/
const rabbit = 347564 // https://api.github.com/apps/coderabbitai
const title = 'Flowx plugin safety'

type Api = (path: string, body?: object) => Promise<any>
type Link = { number: number }
type Pull = {
  number: number; state: string; created_at: string; draft: boolean; user: { id: number; login: string }
  base: { ref: string; repo: { full_name: string } }
  head: { ref: string; sha: string; repo?: { id: number; owner: { id: number } } }
  labels: { name: string }[]; mergeable: boolean | null; mergeable_state: string
}
type Run = {
  id: number; run_attempt: number; path: string; event: string; status: string; conclusion: string | null
  head_sha: string; head_repository?: { id: number }; head_branch: string; actor: { id: number }
  pull_requests: Link[]; created_at: string
}
type Check = {
  id: number; name: string; app?: { id: number }; head_sha: string; status: string; conclusion: string | null
  started_at: string | null; completed_at: string | null; output?: { title?: string }; pull_requests: Link[]
}
type Event = { workflow_run?: Run; check_run?: Check }
type Ticket = { number: number; head: string; author: number; login: string; run: number; attempt: number; check: number }

async function github(path: string, body?: object) {
  const res = await fetch('https://api.github.com/repos/' + repository + '/' + path, {
    headers: { Authorization: 'Bearer ' + process.env.GITHUB_TOKEN, 'Content-Type': 'application/json' },
    method: body ? 'PUT' : 'GET', body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(20_000),
  })
  if (!res.ok) throw new Error('GitHub ' + res.status + ' ' + path.split('?')[0])
  return res.json()
}

function eligible(pr: Pull, head: string) {
  return Number.isSafeInteger(pr.number) && pr.number > lastExisting && pr.state === 'open' && pr.draft === false &&
    pr.base.repo.full_name === repository && pr.base.ref === 'main' && pr.head.sha === head &&
    pr.head.repo?.owner.id === pr.user.id && !pr.labels.some(label => label.name.toLowerCase() === 'manual-review')
}

// GitHub omits PR links for forks. In that case require a unique open head
// and bind the submission run to the same author, repository and branch.
function linked(links: Link[], pr: Pull) {
  return links.length === 0 || links.some(item => item.number === pr.number)
}

function matches(run: Run, pr: Pull) {
  return run.event === 'pull_request' && run.path === submission && run.head_sha === pr.head.sha &&
    run.head_repository?.id === pr.head.repo?.id && run.head_branch === pr.head.ref &&
    linked(run.pull_requests, pr) && Date.parse(run.created_at) >= Date.parse(pr.created_at)
}

function passed(run: Run, pr: Pull) {
  return matches(run, pr) && run.actor.id === pr.user.id && run.status === 'completed' && run.conclusion === 'success'
}

function fromRabbit(check: Check) {
  return check.app?.id === rabbit && /^CodeRabbit \/ \S/.test(check.name)
}

// Directory checks have an opaque name. The definition's name is in
// output.title. A normal green "CodeRabbit" status can also mean skipped.
export function safety(checks: Check[], pr: Pull) {
  const current = checks.filter(c => fromRabbit(c) && c.head_sha === pr.head.sha)
  const named = current.filter(c => c.output?.title === title)
  if (!named.length) return 'waiting'
  const names = new Set(named.map(c => c.name))
  if (names.size !== 1) return 'blocked'
  // A replacement run may not have an output title until it completes.
  const latest = current.filter(c => names.has(c.name)).sort((a, b) => b.id - a.id)[0]
  if (latest.status !== 'completed') return 'waiting'
  if (latest.output?.title !== title || latest.conclusion !== 'success' || !linked(latest.pull_requests, pr) ||
      !(Date.parse(latest.started_at || '') >= Date.parse(pr.created_at)) ||
      !(Date.parse(latest.completed_at || '') >= Date.parse(latest.started_at || ''))) return 'blocked'
  return latest.id
}

async function checksFor(head: string, api: Api) {
  return api('commits/' + head + '/check-runs?app_id=' + rabbit + '&filter=all&per_page=100')
}

async function readSafety(pr: Pull, api: Api) {
  const result = await checksFor(pr.head.sha, api)
  if (result.total_count !== result.check_runs.length) return 'blocked'
  return safety(result.check_runs, pr)
}

async function latestSubmission(pr: Pull, api: Api): Promise<Run | undefined> {
  const result = await api('actions/workflows/marketplace.yml/runs?event=pull_request&head_sha=' + pr.head.sha + '&per_page=100')
  return result.workflow_runs.find((r: Run) => matches(r, pr))
}

export async function select(event: Event, api: Api, retries = 0, pause = () => sleep(15_000)): Promise<Ticket | undefined> {
  const { workflow_run: run, check_run: check } = event
  const head = run?.head_sha ?? check?.head_sha
  if (!head || !revision.test(head) || (check && (!fromRabbit(check) || check.conclusion !== 'success'))) return
  const pulls: Pull[] = await api('pulls?state=open&base=main&per_page=100')
  const candidates = pulls.filter(p => p.head.sha === head)
  if (candidates.length !== 1 || !eligible(candidates[0], head)) return
  const pr = candidates[0]
  // Also exclude PRs opened between taking the initial census and deployment.
  const workflow = await api('actions/workflows/market-approval.yml')
  if (!(Date.parse(pr.created_at) > Date.parse(workflow.created_at))) return
  const source = run ?? await latestSubmission(pr, api)
  if (!source || !passed(source, pr)) return
  for (let i = 0; ; i++) {
    const id = await readSafety(pr, api)
    if (typeof id === 'number') return {
      number: pr.number, head, author: pr.user.id, login: pr.user.login, run: source.id, attempt: source.run_attempt, check: id,
    }
    if (id === 'blocked' || !run || i >= retries) {
      console.log('#' + pr.number + ' 未取得当前提交的安全检查通过结果，保留原有人工流程。')
      return
    }
    await pause()
  }
}

async function reviewerBlocked(number: number, api: Api) {
  const reviews = await api('pulls/' + number + '/reviews?per_page=100')
  if (!Array.isArray(reviews) || reviews.length >= 100) return true
  const decisions = new Map<number, string>()
  for (const review of reviews) {
    if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)) decisions.set(review.user.id, review.state)
  }
  return [...decisions.values()].includes('CHANGES_REQUESTED')
}

export async function merge(ticket: Ticket, base: string, api: Api) {
  const { number, head } = ticket
  if (!Number.isSafeInteger(number) || number <= lastExisting || !revision.test(head) || !revision.test(base)) return false
  const path = 'pulls/' + number
  const pr: Pull = await api(path)
  if (pr.number !== number || !eligible(pr, head) || pr.user.id !== ticket.author || pr.user.login !== ticket.login) return false
  if (pr.mergeable !== true || !['clean', 'unstable', 'has_hooks'].includes(pr.mergeable_state)) return false
  const source = await latestSubmission(pr, api)
  if (!source || source.id !== ticket.run || source.run_attempt !== ticket.attempt || !passed(source, pr)) return false
  if (await reviewerBlocked(number, api) || await readSafety(pr, api) !== ticket.check) return false
  const ref = await api('git/ref/heads/main')
  if (ref.object?.type !== 'commit' || ref.object.sha !== base) return false
  const result = await api(path + '/merge', { sha: head, merge_method: 'merge' })
  if (result.merged !== true) throw new Error('GitHub 未完成合并')
  return true
}

if (import.meta.main) {
  if (process.env.GITHUB_REPOSITORY !== repository) throw new Error('无效的市场仓库')
  const output = (key: string, value: string) => appendFileSync(process.env.GITHUB_OUTPUT!, key + '=' + value + '\n')
  if (process.argv[2] === 'verify-access') {
    const workflow = await github('actions/workflows/market-approval.yml')
    const checks = await checksFor(process.env.GITHUB_SHA!, github)
    if (!Number.isFinite(Date.parse(workflow.created_at)) || !Array.isArray(checks.check_runs)) {
      throw new Error('无法确认部署时间或检查权限')
    }
    console.log('已确认新 PR 起始时间和检查读取权限', workflow.created_at)
  } else if (process.argv[2] === 'select') {
    const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH!, 'utf8'))
    const ticket = await select(event, github, 40)
    if (ticket) output('ticket', JSON.stringify(ticket))
  } else if (process.argv[2] === 'merge') {
    const merged = await merge(JSON.parse(process.env.TICKET!), process.env.BASE_SHA!, github)
    output('merged', String(merged))
    console.log(merged ? '已合并，继续发布市场索引。' : 'PR、校验结果、主分支或合并条件已变化，未合并。')
  } else throw new Error('未知操作')
}
