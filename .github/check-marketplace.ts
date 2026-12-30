import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES } from '../../flowx/packages/plugin-manager/src/transfer.ts'
import { checkReservation, delisting } from '../../flowx/packages/marketplace/src/delisting.ts'
import { inspectFiles, publication, publicationFiles, syntaxCheck } from '../../flowx/packages/marketplace/src/publication.ts'
import { catalogAt } from './build-index.mjs'
import { mergeSnapshot } from './merge-snapshot.ts'

type PullSource = { owner: number; sender: number }

// Run only code from the base checkout. Read proposed files as Git blobs, never as a workspace.
export async function checkSubmission(cwd: string, base: string, head: string, author: number, login: string, source?: PullSource) {
  if (![base, head].every(value => /^[a-f0-9]{40}$/.test(value)) || !Number.isSafeInteger(author) || author <= 0 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,38}$/.test(login)) {
    throw new Error('Missing pull request identity or revision')
  }
  const git = (...args: string[]) => execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd, maxBuffer: MAX_UPLOAD_BYTES + 1024 * 1024,
  })
  function text(data: Buffer) {
    if (!isUtf8(data)) throw new Error('文件名和市场索引必须使用 UTF-8')
    return data.toString()
  }
  const changed = text(git('diff', '--no-renames', '--ignore-submodules=none', '--name-only', '-z', base, head)).split('\0').filter(Boolean)
  if (source && (source.owner !== author || source.sender !== author)) {
    throw new Error('投稿分支所有者、推送人和 PR 作者必须为同一 GitHub 账号')
  }
  if (changed.some(path => path === 'index.jsonl' || path === 'listings' || path.startsWith('listings/'))) {
    throw new Error('listings/ 和 index.jsonl 只能由 GitHub Actions 生成')
  }
  const manifests = changed.filter(path => /^[a-zA-Z0-9][a-zA-Z0-9._-]*\/plugin\.json$/.test(path))
  if (manifests.length !== 1) throw new Error('每个 PR 必须修改一个插件的 plugin.json')
  const name = manifests[0].split('/')[0]
  const prefix = name + '/'
  const archivePath = '.delisted/' + name + '.json'
  const removing = changed.includes(archivePath)
  if (changed.some(path => path !== archivePath && !path.startsWith(prefix))) throw new Error('投稿修改了其他目录')
  const old = catalogAt(cwd, base)
  const before = [...old.values()].map(item => JSON.stringify(item) + '\n').join('')
  function tree(ref: string, dir: string) {
    return text(git('ls-tree', '-rzl', ref, '--', dir || '.')).split('\0').filter(Boolean).map(line => {
      const match = /^(\d{6}) (?:blob|commit) ([a-f0-9]{40}) +(\d+|-)\t(.+)$/s.exec(line)
      if (!match || !match[4].startsWith(dir)) throw new Error('无效的市场文件')
      return { mode: match[1], sha: match[2], size: Number(match[3]), path: match[4] }
    })
  }
  const read = (sha: string) => git('cat-file', 'blob', sha)
  const baseFiles = tree(base, '')
  if (removing) {
    const version = old.get(name)?.version
    if (!version || git('ls-tree', head, '--', name).length) throw new Error('下架必须完整删除目标目录并提交下架记录')
    const [archive] = tree(head, archivePath)
    if (archive?.path !== archivePath || archive.mode !== '100644' || archive.size > 8192) throw new Error('下架记录无效')
    const content = text(read(archive.sha))
    const { category, reason } = JSON.parse(content)
    // Recursive ls-tree omits directories. Bind the request to the exact original tree too.
    const folder = git('ls-tree', base, '--', name).toString().match(/^040000 tree ([a-f0-9]{40})\t/)
    if (!folder) throw new Error('原插件目录无效')
    baseFiles.push({ path: name, sha: folder[1], mode: '040000', size: 0 })
    const plan = await delisting(before, author, { name, version, category, reason }, baseFiles, async sha => read(sha))
    if (content !== plan.archive.content) throw new Error('下架记录与原作者、版本、目录或说明不一致')
    return
  }

  const entries = tree(head, prefix)
  let size = 0
  if (entries.length > MAX_UPLOAD_FILES) throw new Error('文件数超过上限')
  const files = entries.map(file => {
    if (!['100644', '100755'].includes(file.mode)) throw new Error('不能包含链接、子模块或特殊文件')
    if ((size += file.size) > MAX_UPLOAD_BYTES) throw new Error('插件大小超过上限')
    return { path: file.path.slice(prefix.length), data: read(file.sha) }
  })
  const snapshot = inspectFiles(files, readdirSync(new URL('../../flowx/plugins/', import.meta.url)), true)
  const item = catalogAt(cwd, head).get(name)
  if (!item || snapshot.name !== name) throw new Error('清单名称与插件目录不一致')
  const expected = publication(before, author, snapshot, {
    title: item.title || '', description: item.description, types: item.types || [],
    image: item.image?.slice(item.name.length + 1) || '', notes: '',
  }, login)
  if (JSON.stringify(item) !== JSON.stringify(expected.entry)) {
    throw new Error('请核对投稿人的账号和署名，禁止改动维护者或推荐文案')
  }
  if (!expected.previous) await checkReservation(item.name, snapshot.version, author, baseFiles, async sha => read(sha))
  const { changes } = await publicationFiles(snapshot, expected.previous, baseFiles, read)
  for (const [i, change] of changes.entries()) {
    if (change.previousSha && change.mode !== entries[i].mode) throw new Error('禁止修改已有文件权限')
  }
  await syntaxCheck(snapshot)
  // The working tree need not be the old revision. Read the provider's original
  // implementation from the same trusted tree used to verify its ownership.
  const previousSnapshot = () => expected.previous ? inspectFiles(baseFiles
    .filter(file => file.path.startsWith(prefix))
    .map(file => ({ path: file.path.slice(prefix.length), data: read(file.sha) })), []) : undefined
  return { snapshot, entries, changed, previous: expected.previous, previousSnapshot }
}

if (import.meta.main) {
  const { PR_NUMBER, HEAD_SHA, AUTHOR_ID, AUTHOR_LOGIN, OWNER_ID, SENDER_ID } = process.env
  const { base, merge } = await mergeSnapshot(process.cwd(), Number(PR_NUMBER), HEAD_SHA || '')
  await checkSubmission(process.cwd(), base, merge, Number(AUTHOR_ID), AUTHOR_LOGIN || '', {
    owner: Number(OWNER_ID), sender: Number(SENDER_ID),
  })
}
