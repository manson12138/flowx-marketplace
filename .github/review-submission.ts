import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePluginDirectory } from '../../flowx/packages/host/src/plugin-check.ts'
import { registrations } from '../../flowx/packages/plugin-manager/src/preview.ts'
import { eventRun, findSubmission } from './auto-merge.ts'
import { catalogAt } from './build-index.mjs'
import { checkSubmission } from './check-marketplace.ts'
import { promptFor } from './reviewer.ts'

type Submission = Awaited<ReturnType<typeof checkSubmission>>
const flowx = fileURLToPath(new URL('../../flowx/', import.meta.url))
const exclusive = ['nodes', 'triggers', 'services', 'clientServices', 'slots', 'pages', 'routes']
const limit = 80 * 1024

// Inspect only trusted base checkouts. Shared slot consumers and service dependencies are not owners.
function conflicts(cwd: string, base: string, name: string, proposed: Record<string, string[]>) {
  if (proposed.nodes.some(node => /^(?:agent|jira|tapd|weixin|workflow|flow|human)\.|^trigger\.(?:manual|schedule|workflow)$/.test(node))) return true
  const keys = (groups: Record<string, string[]>) => exclusive.flatMap(group =>
    (groups[group] ?? []).map(value => group + '/' + (group === 'routes' ? value.replace(/\/:[\w-]+(?=\/|$)/g, '/:') : value)))
  const taken = new Set(keys({
    nodes: ['bash', 'js', 'delay'],
    pages: ['main', 'plugins', 'settings'], triggers: ['manual', 'schedule', 'workflow'],
  }))
  function add(dir: string, builtin = false) {
    const manifest = validatePluginDirectory(dir)
    // First-party host entries usually re-export their implementation from packages/.
    if (builtin && manifest.entry) {
      const pkg = readFileSync(manifest.entry, 'utf8').match(/from ['"]@flowx\/([\w-]+)['"]/)?.[1]
      if (pkg) {
        const file = join(flowx, 'packages', pkg, 'src/index.ts')
        if (existsSync(file)) manifest.entry = file
      }
    }
    for (const key of keys(registrations(manifest))) taken.add(key)
  }
  for (const dir of readdirSync(join(flowx, 'plugins'))) {
    if (existsSync(join(flowx, 'plugins', dir, 'plugin.json'))) add(join(flowx, 'plugins', dir), true)
  }
  for (const other of catalogAt(cwd, base).keys()) if (other !== name) add(join(cwd, other))
  return keys(proposed).some(key => taken.has(key))
}

const privileged = [
  /\b(?:child_process|worker_threads|localStorage|sessionStorage|indexedDB|__proto__|globalThis)\b/,
  /\bprocess\s*\.|\b(?:eval|Function|import|require)\s*\(|['"](?:node:)?(?:fs|vm|module|sqlite|process)(?:\/|['"])/,
  /\.prototype\s*(?:\.|\[)|\bctx\.kernel\b|\bbuiltin\s*:\s*true|\.apps\.register\s*\(/,
  /\bdocument\s*\.\s*(?:cookie|write|body|documentElement)\b|\bwindow\s*\.\s*\w+\s*=(?!=)/,
  /\bignore (?:all |the )?(?:previous|prior|above) instructions\b|忽略(?:以上|之前|所有)指令/i,
]
const special = /[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]|<\|(?:im_start|im_end|endoftext)\|>/

function outsideImport(path: string, source: string) {
  for (const [, specifier] of source.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g)) {
    if (/^(?:\/|file:|data:|https?:)/i.test(specifier)) return true
    if (specifier.startsWith('.') && posix.join(posix.dirname(path), specifier).startsWith('../')) return true
  }
  return false
}

export function prepareReview(cwd: string, base: string, merge: string, submission: Submission) {
  if (!submission) return { manual: '下架由维护者人工审核' }
  const { snapshot, entries, changed, previous } = submission
  const { name, files } = snapshot
  const paths = new Set(changed)
  if (name.toLowerCase() === 'node_modules' || changed.some(path =>
    (!/\.(?:[cm]?[jt]s|json|svg|css|md|txt|html)$/i.test(path) && !/\/(?:LICENSE|NOTICE)$/.test(path)) ||
    /\/(?:package(?:-lock)?\.json|npm-shrinkwrap\.json)$/i.test(path))) {
    return { manual: '包含依赖变更、二进制或其他需人工核实的文件' }
  }
  for (const [i, file] of files.entries()) {
    if (!paths.has(name + '/' + file.path)) continue
    if (entries[i].mode !== '100644' || !isUtf8(file.data) || special.test(file.data.toString())) {
      return { manual: '涉及可执行文件、特殊字符或不完整文本' }
    }
    if (/\.[cm]?[jt]s$/i.test(file.path) && outsideImport(file.path, file.data.toString())) {
      return { manual: '导入路径超出插件目录' }
    }
  }
  if (conflicts(cwd, base, name, snapshot.registrations)) return { manual: '与系统或其他插件的注册项冲突' }
  // Force a complete textual diff, including old lines. No API patches, text converters or truncation.
  const bytes = execFileSync('git', ['diff', '--no-ext-diff', '--no-textconv', '--text', '--no-renames', base, merge],
    { cwd, maxBuffer: 70 * 1024 * 1024 })
  if (!bytes.length || bytes.length > limit || !isUtf8(bytes)) return { manual: '变更超出单次审核范围或不是完整文本' }
  const diff = bytes.toString()
  const additions = diff.split('\n').filter(line => line.startsWith('+')).map(line => line.slice(1)).join('\n')
  if (special.test(diff) || privileged.some(pattern => pattern.test(additions))) {
    return { manual: '变更涉及高权限操作、共享状态或特殊控制字符' }
  }
  const manifest = JSON.parse(files.find(file => file.path === 'plugin.json')!.data.toString())
  const prompt = promptFor({ previous, manifest, registrations: snapshot.registrations, diff })
  if (Buffer.byteLength(prompt) > limit) return { manual: '输入超出单次审核范围' }
  return { prompt }
}

export function verifyParents(commit: string, base: string, head: string) {
  const parents = commit.split('\n\n', 1)[0].split('\n').filter(line => line.startsWith('parent '))
  if (parents.length !== 2 || parents[0] !== 'parent ' + base || parents[1] !== 'parent ' + head) {
    throw new Error('合并快照已变化')
  }
}

async function prepare() {
  const run = eventRun()
  const base = process.env.GITHUB_SHA!
  const pr = await findSubmission(run, base)
  if (!pr) return '未匹配到唯一的当前非草稿投稿，或已标记为人工审核'
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' })
  git('fetch', '--no-tags', '--depth=1', 'origin', 'refs/pull/' + pr.number + '/merge')
  const merge = git('rev-parse', 'FETCH_HEAD').trim()
  verifyParents(git('cat-file', 'commit', merge), base, run.head_sha)
  const submission = await checkSubmission(process.cwd(), base, merge, pr.user.id, pr.user.login, {
    owner: pr.head.repo.owner.id, sender: run.actor.id,
  })
  const result = prepareReview(process.cwd(), base, merge, submission)
  if (!result.prompt) return result.manual
  writeFileSync(join(process.env.RUNNER_TEMP!, 'review.txt'), result.prompt)
  appendFileSync(process.env.GITHUB_OUTPUT!, 'number=' + pr.number + '\n')
  return '正在审核 #' + pr.number + '，提交 ' + run.head_sha
}

if (import.meta.main) appendFileSync(process.env.GITHUB_STEP_SUMMARY!, await prepare() + '\n')
