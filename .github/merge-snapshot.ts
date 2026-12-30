import { execFileSync } from 'node:child_process'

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
  const main = '+refs/heads/main:refs/remotes/origin/main'
  const pull = '+refs/pull/' + number
  try {
    git('fetch', '--no-tags', '--depth=1', 'origin', main, pull + '/merge:refs/remotes/origin/market-merge')
    const base = git('rev-parse', 'refs/remotes/origin/main')
    const merge = git('rev-parse', 'refs/remotes/origin/market-merge')
    verifyParents(git('cat-file', 'commit', merge), base, head)
    return { base, merge }
  } catch {
    // GitHub sometimes leaves the synthetic merge ref on an old base
    // indefinitely. Fetch the actual branch tips and complete history; a
    // conflict or unrelated history makes merge-tree exit nonzero.
    const shallow = git('rev-parse', '--is-shallow-repository') === 'true'
    git('fetch', '--no-tags', ...(shallow ? ['--unshallow'] : []), 'origin', main,
      pull + '/head:refs/remotes/origin/market-head')
    const base = git('rev-parse', 'refs/remotes/origin/main')
    if (git('rev-parse', 'refs/remotes/origin/market-head') !== head) throw new Error('投稿提交已变化')
    const merge = git('merge-tree', '--write-tree', base, head)
    if (!/^[0-9a-f]{40}$/.test(merge)) throw new Error('无法生成完整的合并树')
    return { base, merge }
  }
}
