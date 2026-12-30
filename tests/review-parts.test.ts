import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { inspectShard, summarize } from '../.github/review-parts.ts'
import { promptsFor } from '../.github/review-plan.ts'
import { readZip } from '../.github/review-zip.ts'
import { report } from '../.github/review-comment.ts'

const { zipSync } = createRequire(new URL('../../flowx/package.json', import.meta.url))('fflate')
const zip = (files: Record<string, string>) => Buffer.from(zipSync(Object.fromEntries(
  Object.entries(files).map(([name, text]) => [name, Buffer.from(text)]))))
const budget = () => ({ remaining: 2_000_000, entries: 100 })

test('bounded ZIP reader rejects unsafe, ambiguous, tampered and oversized entries', () => {
  const valid = zip({ 'src/demo.mjs': 'export function apply() {}' })
  assert.equal(readZip(valid, budget()).get('src/demo.mjs'), 'export function apply() {}')
  for (const name of ['../demo.js', '/demo.js', 'src//demo.js', 'C:\\file.js', 'src/../demo.js']) {
    assert.throws(() => readZip(zip({ [name]: 'abc' }), budget()))
  }
  for (const files of [
    { 'A.js': '1', 'a.js': '2' }, { 'a.js': 'a\u0000b' }, { 'a.js': 'x'.repeat(100000) },
  ] as Record<string, string>[]) assert.throws(() => readZip(zip(files), budget()))
  assert.throws(() => readZip(valid, { remaining: 1, entries: 100 }))
  assert.throws(() => readZip(valid, { remaining: 200, entries: 0 }))
  assert.throws(() => readZip(valid.subarray(0, -1), budget()))
  const central = valid.readUInt32LE(valid.length - 6)
  for (const [at, value] of [[central + 40, 0o120777], [central + 8, 1], [central + 16, 4],
    [central + 24, 1], [30, 0], [central + 10, 99]]) {
    const bad = Buffer.from(valid)
    bad.writeUInt16LE(value, at)
    assert.throws(() => readZip(bad, budget()))
  }
})

test('reassembling a long Unicode line from model prompts reproduces the entire input', () => {
  const text = '中文𝄞"\\\u0001'.repeat(42000)
  const prompts = promptsFor({ previous: '1' }, [{ text, source: 'lib/main.js' }], {})
  assert.ok(prompts.length > 10)
  let seen = ''
  for (const prompt of prompts) {
    assert.ok(Buffer.byteLength(prompt) <= 28 * 1024)
    const raw = prompt.split('<|im_start|>user\n')[1].split('<|im_end|>')[0]
    const diff = JSON.parse(raw).diff
    const prefix = '\n--- lib/main.js @ byte ' + Buffer.byteLength(seen) + '\n'
    assert.ok(diff.startsWith(prefix))
    seen += diff.slice(prefix.length)
  }
  assert.equal(seen, text)
})

const plan = { prompts: ['file one', 'file two', 'file three'], context: {}, workers: 2 }
const pass = { approved: true, reason: '局部修改', core: 'safe', security: 'safe', otherPlugins: 'safe' }
const risk = { ...pass, approved: false, reason: '路径未限制', security: 'uncertain' }
test('all parts must pass, and cross-part synthesis can still veto approval', () => {
  const batches = [0, 1].map(i => inspectShard(plan, 'digest', i, () => pass))
  assert.deepEqual(batches[0].entries.map(e => e.part), [0, 2])
  assert.equal(summarize(plan, 'digest', batches, () => pass).approved, true)
  assert.equal(summarize(plan, 'digest', batches, () => risk).approved, false)
  for (const broken of [
    batches.slice(1), batches.concat(batches[0]), [{ ...batches[0], digest: 'old' }, batches[1]],
    [{ ...batches[0], entries: [] }, batches[1]],
    [batches[0], { ...batches[1], entries: [{ part: 1, finding: { ...risk, approved: true } }] }],
  ]) assert.throws(() => summarize(plan, 'digest', broken, () => pass))
  const mixed = [batches[0], inspectShard(plan, 'digest', 1, () => risk)]
  const result = summarize(plan, 'digest', mixed, () => assert.fail('must not override a risk'))
  assert.equal(result.approved, false)
  assert.match(result.reason, /第 2 块.*路径未限制/)
})

test('comment text is inert and distinguishes manual, failed, stale and merged outcomes', () => {
  const message = (env: NodeJS.ProcessEnv) => report('a'.repeat(40), {
    GITHUB_RUN_ID: '123', PREPARE_RESULT: 'success', ...env,
  })
  const encoded = Buffer.from('</pre>\n@org [link](https://example.org) #123').toString('base64')
  const manual = message({ HOLD: encoded })
  assert.match(manual, /人工复核/)
  assert.doesNotMatch(manual, /@org|#123|<pre><\/pre>/)
  assert.match(message({ MERGE_STATUS: 'stale' }), /已失效/)
  assert.match(message({ PARTS: '10', SUMMARY_RESULT: 'failure' }), /未完成/)
  assert.match(message({ MERGE_STATUS: 'merged', AI_MESSAGE: encoded }), /已自动合并/)
})
