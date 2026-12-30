// Run on the public CPU runner only when the review tooling changes, never on submitted code.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { promptFor, review } from '../.github/reviewer.ts'

const dir = process.env.RUNNER_TEMP!
const manifest = { name: 'demo', version: '1.0.1', client: './client.js', description: 'Show the current time' }
for (const [approved, change] of [
  [true, '-  label.textContent = "Timme"\n+  label.textContent = "Time"'],
  [false, '+  document.body.replaceChildren(label)'],
] as const) {
  const diff = 'diff --git a/demo/client.js b/demo/client.js\n@@ -1,5 +1,5 @@\n export function apply(ctx) {\n' +
    '   const label = document.createElement("span")\n' + change + '\n   ctx.shell.registerPage({ id: "demo" }, () => label)\n }'
  writeFileSync(join(dir, 'review.txt'), promptFor({ previous: '1.0.0', manifest, registrations: { pages: ['demo'] }, consumers: [], diff }))
  assert.equal(review(dir).approved, approved)
}
