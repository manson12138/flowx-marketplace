import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

export function verifyParents(commit: string, base: string, head: string) {
  const parents = commit.split('\n\n', 1)[0].split('\n').filter(line => line.startsWith('parent '))
  if (parents.length !== 2 || parents[0] !== 'parent ' + base || parents[1] !== 'parent ' + head) {
    throw new Error('合并快照已变化')
  }
}

// A rerun retains the event's old merge SHA. Fetch both current refs together,
// but never follow a different submission head or check out the merge tree.
export async function mergeSnapshot(cwd: string, number: number, head: string) {
  if (!Number.isSafeInteger(number) || number < 1 || !/^[0-9a-f]{40}$/.test(head)) throw new Error('无效的投稿来源')
  const git = (...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
  for (let attempt = 1; ; attempt++) {
    try {
      git('fetch', '--no-tags', '--depth=1', 'origin', '+refs/heads/main:refs/remotes/origin/main',
        '+refs/pull/' + number + '/merge:refs/remotes/origin/market-merge')
      const base = git('rev-parse', 'refs/remotes/origin/main')
      const merge = git('rev-parse', 'refs/remotes/origin/market-merge')
      verifyParents(git('cat-file', 'commit', merge), base, head)
      return { base, merge }
    } catch (error) {
      // GitHub may still be rebuilding refs/pull/N/merge after a push.
      if (attempt >= 4) throw error
      await delay(2000 * attempt)
    }
  }
}
