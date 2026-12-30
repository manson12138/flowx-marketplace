import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { merge, safety, select } from '../.github/market-approval.ts'

const base = 'a'.repeat(40)
const head = 'b'.repeat(40)
const user = { id: 41, login: 'alice' }
const repo = { id: 80, owner: user }
const times = [0, 1, 2, 3, 4].map(i => new Date(i * 1000).toISOString())
const pull = {
  number: 15, state: 'open', draft: false, user, created_at: times[1],
  base: { ref: 'main', repo: { full_name: 'wwog/flowx-marketplace' } },
  head: { ref: 'submit/demo', sha: head, repo }, labels: [] as { name: string }[],
  mergeable: true, mergeable_state: 'clean',
}
const run = {
  id: 51, run_attempt: 1, event: 'pull_request', path: '.github/workflows/marketplace.yml',
  head_sha: head, head_branch: pull.head.ref, head_repository: repo, actor: user,
  status: 'completed', conclusion: 'success', created_at: times[2], pull_requests: [] as { number: number }[],
}
const check = {
  id: 61, app: { id: 347564 }, name: 'CodeRabbit / abc-123', output: { title: 'Flowx plugin safety' },
  head_sha: head, started_at: times[2], completed_at: times[3], status: 'completed', conclusion: 'success',
  pull_requests: [] as { number: number }[],
}
const expected = { number: 15, head, author: user.id, login: user.login, run: 51, attempt: 1, check: 61 }

function fixture() {
  const ctx = structuredClone({
    pr: pull, workflow: { created_at: times[0] }, checks: [check], runs: [run], main: base,
    reviews: [] as { user: typeof user; state: string }[], writes: [] as object[],
  })
  const api = async (path: string, body?: object) => {
    if (body) {
      assert.equal(path, 'pulls/15/merge')
      ctx.writes.push(body)
      return { merged: true }
    }
    if (path === 'pulls?state=open&base=main&per_page=100') return [ctx.pr]
    if (path === 'actions/workflows/market-approval.yml') return ctx.workflow
    if (path === 'actions/workflows/marketplace.yml/runs?event=pull_request&head_sha=' + head + '&per_page=100') {
      return { workflow_runs: ctx.runs }
    }
    if (path === 'commits/' + head + '/check-runs?app_id=347564&filter=all&per_page=100') {
      return { total_count: ctx.checks.length, check_runs: ctx.checks }
    }
    if (path === 'pulls/15') return ctx.pr
    if (path === 'pulls/15/reviews?per_page=100') return ctx.reviews
    if (path === 'git/ref/heads/main') return { object: { type: 'commit', sha: ctx.main } }
    assert.fail(path)
  }
  return { ctx, api }
}

test('both completion orders can merge a new fork without approvals, even with a translation warning', async () => {
  for (const event of [{ workflow_run: run }, { check_run: check }]) {
    const { ctx, api } = fixture()
    ctx.checks.push({ ...check, id: 63, name: 'CodeRabbit / i18n',
      output: { title: 'Flowx UI translation reminder' }, conclusion: 'neutral' })
    ctx.reviews.push({ user, state: 'COMMENTED' })
    ctx.pr.mergeable_state = 'unstable'
    const ticket = await select(event, api)
    assert.deepEqual(ticket, expected)
    assert.deepEqual(ctx.writes, [])
    assert.equal(await merge(ticket!, base, api), true)
    assert.deepEqual(ctx.writes, [{ sha: head, merge_method: 'merge' }])
  }
})

test('a submission finishing first waits for the safety result, never for an advisory review', async () => {
  const { ctx, api } = fixture()
  ctx.checks = []
  let pauses = 0
  const ticket = await select({ workflow_run: run }, api, 2, async () => {
    pauses++
    ctx.checks = [check]
  })
  assert.equal(pauses, 1)
  assert.deepEqual(ticket, expected)
  ctx.runs = []
  assert.equal(await select({ check_run: check }, api), undefined)
  ctx.runs = [{ ...run, conclusion: 'failure' }, run]
  assert.equal(await select({ check_run: check }, api), undefined)
})

test('old PRs stay excluded after reopening, updates or re-running successful checks', async () => {
  for (const number of [1, 11, 12, 13, 14]) {
    const { ctx, api } = fixture()
    ctx.pr.number = number
    for (const event of [{ workflow_run: run }, { check_run: check }]) assert.equal(await select(event, api), undefined)
    assert.equal(await merge({ ...expected, number }, base, api), false)
  }
  const { ctx, api } = fixture()
  ctx.workflow.created_at = times[2]
  assert.equal(await select({ check_run: check }, api), undefined)
})

test('only the dedicated safety result for this PR, SHA and official app can pass', () => {
  assert.equal(safety([], pull), 'waiting')
  for (const change of [
    { app: { id: 123 } }, { name: 'CodeRabbit' }, { name: 'Flowx plugin safety' },
    { output: { title: 'Review completed' } }, { output: { title: 'Flowx UI translation reminder' } },
    { head_sha: base }, { started_at: times[0] }, { completed_at: null }, { pull_requests: [{ number: 14 }] },
    { status: 'in_progress' }, { conclusion: null }, { conclusion: 'action_required' }, { conclusion: 'failure' },
    { conclusion: 'skipped' }, { conclusion: 'neutral' }, { conclusion: 'cancelled' }, { conclusion: 'timed_out' },
  ]) assert.notEqual(typeof safety([{ ...check, ...change }], pull), 'number', JSON.stringify(change))
  assert.equal(safety([{ ...check, pull_requests: [{ number: 15 }] }], pull), check.id)
})

test('a newer rerun supersedes a green result even before it gets a title', () => {
  const pending = { ...check, id: 66, status: 'queued', output: undefined, conclusion: null }
  assert.equal(safety([check, pending], pull), 'waiting')
  const denied = { ...check, id: 66, conclusion: 'failure' }
  assert.equal(safety([denied, check], pull), 'blocked')
  assert.equal(safety([denied, { ...check, id: 67 }], pull), 67)
  assert.equal(safety([check, { ...check, id: 66, name: 'CodeRabbit / another' }], pull), 'blocked')
})

test('a different run, branch, author, repository, PR or failed validation cannot authorize merging', async () => {
  const { api } = fixture()
  for (const change of [
    { head_branch: 'other' }, { head_sha: base }, { path: '.github/workflows/other.yml' }, { event: 'push' },
    { actor: { id: 42 } }, { head_repository: { id: 88 } }, { pull_requests: [{ number: 13 }] },
    { conclusion: 'failure' }, { created_at: times[0] },
  ]) assert.equal(await select({ workflow_run: { ...run, ...change } }, api), undefined)
  assert.equal(await select({ workflow_run: run }, async () => [pull, pull]), undefined)
  assert.equal(await select({ check_run: { ...check, app: { id: 99 } } }, api), undefined)
})

test('a live change, conflict, draft, hold or withdrawn result stops the write', async () => {
  type State = ReturnType<typeof fixture>['ctx']
  const changes: ((s: State) => void)[] = [
    s => { s.main = head }, s => { s.pr.head.sha = base }, s => { s.pr.base.ref = 'other' },
    s => { s.pr.state = 'closed' }, s => { s.pr.draft = true }, s => { s.pr.mergeable = false },
    s => { s.pr.mergeable_state = 'blocked' }, s => { s.pr.labels.push({ name: 'manual-review' }) },
    s => { s.pr.head.repo.owner.id++ }, s => { s.runs[0].id++ }, s => { s.runs[0].run_attempt++ },
    s => { s.runs[0].conclusion = 'cancelled' }, s => { s.checks = [] }, s => { s.checks[0].id++ },
    s => { s.checks[0].conclusion = 'failure' }, s => { s.reviews.push({ user, state: 'CHANGES_REQUESTED' }) },
  ]
  for (const change of changes) {
    const { ctx, api } = fixture()
    change(ctx)
    assert.equal(await merge(expected, base, api), false, String(change))
    assert.equal(ctx.writes.length, 0)
  }
})

test('rules and workflow agree on blocking versus advisory results and publishing', () => {
  const read = (file: string) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const rules = '.coderabbit/pre-merge-checks/market-'
  assert.ok(read(rules + 'safety.md').includes('name: ' + check.output.title + '\nmode: error\nreport: platform'))
  assert.match(read(rules + 'i18n.md'), /mode: warning\nreport: coderabbit/)
  const finalize = read('.github/workflows/market-finalize.yml')
  assert.match(finalize, /needs\.merge\.outputs\.merged == 'true'/)
  assert.match(finalize, /uses: \.\/\.github\/workflows\/publish-index.yml/)
  assert.match(read('.github/workflows/publish-index.yml'), /workflow_call:/)
})
