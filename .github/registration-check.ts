import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePluginDirectory } from '../../flowx/packages/host/src/plugin-check.ts'
import type { Snapshot } from '../../flowx/packages/marketplace/src/publication.ts'
import { registrations } from '../../flowx/packages/plugin-manager/src/preview.ts'
import { catalogAt } from './build-index.mjs'

const flowx = fileURLToPath(new URL('../../flowx/', import.meta.url))
// Use the pinned validator's parser, never module resolution from the submitted directory.
const { typescriptLanguage } = createRequire(join(flowx, 'package.json'))('@codemirror/lang-javascript') as
  typeof import('../../flowx/node_modules/@codemirror/lang-javascript/dist/index.js')
const exclusive = ['nodes', 'triggers', 'services', 'clientServices', 'slots', 'pages']
const dependencies = [['services', 'requires'], ['clientServices', 'clientRequires'], ['slots', 'views']]

// Reserve entire first-party namespaces, including handlers registered via
// wrappers, variables, loops, event streams and additional source modules.
const systemPaths = ['/', '/flowx/*', '/hooks/*', ...[
  'agent', 'apps', 'definitions', 'device-link', 'events', 'festivals', 'file-picker', 'marketplace',
  'nodes', 'plugins', 'resources', 'runs', 'status', 'storage', 'triggers', 'waits', 'workflows',
].map(name => '/api/' + name + '/*')].map(path => path.split('/').filter(Boolean))

export function route(value: string) {
  const match = /^([a-z]+)\s+(\S+)$/i.exec(value)
  if (!match || /[?#\\%]/.test(match[2])) return
  const parts = match[2].split('/').filter(Boolean)
  if (parts.some((part, i) => part === '.' || part === '..' || (part === '*' && i !== parts.length - 1))) return
  return { method: match[1].toUpperCase(), parts, reserved: systemPaths.some(root => overlap(root, parts)) }
}

// Match the server's segment semantics. A literal can overlap a named
// parameter; a terminal wildcard also matches zero remaining segments.
function overlap(a: string[], b: string[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] === '*' || b[i] === '*') return true
    if (!a[i] || !b[i]) return false
    if (a[i] !== b[i] && !a[i].startsWith(':') && !b[i].startsWith(':')) return false
  }
  return true
}

type Groups = Record<string, string[]>

// The framework preview also includes manifest claims. Inspect actual calls
// independently so a stale declaration cannot hide a removed implementation.
function implementation(snapshot: Snapshot) {
  const manifest = JSON.parse(snapshot.files.find(f => f.path === 'plugin.json')!.data.toString())
  const found: Groups = { services: [], clientServices: [], routes: [] }
  let uncertain = false
  for (const { path, data } of snapshot.files) {
    if (!/\.[cm]?[jt]s$/i.test(path)) continue
    const text = data.toString()
    if (!/route|provide|server|import\s*\(|\\u/.test(text)) continue
    const client = path === manifest.client?.replace(/^\.\//, '')
    const host = path === manifest.entry?.replace(/^\.\//, '')
    const tree = typescriptLanguage.parser.parse(text)
    // Accept a simple module-level constant prefix only if it is never shadowed.
    const constants = new Map<string, string>()
    const definitions = new Map<string, number>()
    tree.iterate({ enter(ref) {
      if (ref.name !== 'VariableDefinition') return
      const key = text.slice(ref.from, ref.to)
      definitions.set(key, (definitions.get(key) ?? 0) + 1)
      const decl = ref.node.parent
      if (decl?.name !== 'VariableDeclaration' || decl.parent?.name !== 'Script') return
      const match = /^const\s+([A-Za-z_]\w*)\s*=\s*['"](\/[\w\/-]+)['"];?$/.exec(text.slice(decl.from, decl.to))
      if (match?.[1] === key) constants.set(key, match[2])
    } })
    tree.iterate({ enter(ref) {
      if (ref.type.isError || ref.name === 'DynamicImport') uncertain = true
      if (!['PropertyName', 'String', 'VariableDefinition', 'PropertyDefinition'].includes(ref.name)) return
      const key = text.slice(ref.from, ref.to)
      const node = ref.node
      if (key.includes('\\u') && (ref.name === 'PropertyName' || node.parent?.name === 'MemberExpression')) uncertain = true
      if (ref.name === 'String' && node.parent?.name === 'MemberExpression' && /^['"](?:route|provide)['"]$/.test(key)) {
        uncertain = true
      }
      if (key === 'server' && ref.name === 'PropertyName') {
        const access = node.parent?.parent
        if (access?.name !== 'MemberExpression' || access.lastChild?.name !== 'PropertyName') uncertain = true
      }
      if (key !== 'route' && key !== 'provide') return
      if (node.parent?.name === 'PatternProperty') uncertain = true
      if (ref.name !== 'PropertyName') return
      const call = node.parent?.parent
      const args = call?.name === 'CallExpression' && call.getChild('ArgList')
      if (!args) { uncertain = true; return }
      const values: string[] = []
      for (let arg = args.firstChild?.nextSibling; arg && values.length < (key === 'route' ? 2 : 1); arg = arg.nextSibling) {
        if ([',', 'LineComment', 'BlockComment'].includes(arg.name)) continue
        const raw = text.slice(arg.from, arg.to)
        if (key === 'route' && values.length === 1 && arg.name === 'TemplateString') {
          const match = /^\x60\$\{([A-Za-z_]\w*)\}(\/[\w/:.-]*)\x60$/.exec(raw)
          if (match && definitions.get(match[1]) === 1 && constants.has(match[1])) {
            values.push(constants.get(match[1])! + match[2])
            continue
          }
        }
        if (arg.name !== 'String' || raw.includes('\\')) { uncertain = true; return }
        values.push(raw.slice(1, -1))
      }
      if (key === 'route') found.routes.push(values.join(' '))
      else if (host || client) found[client ? 'clientServices' : 'services'].push(values[0])
      else uncertain = true
    } })
  }
  return { found, uncertain }
}

function builtinRegistrations() {
  const groups: Groups[] = [{
    nodes: ['bash', 'js', 'delay'], pages: ['main', 'plugins', 'settings'], triggers: ['manual', 'schedule', 'workflow'],
  }]
  for (const name of readdirSync(join(flowx, 'plugins'))) {
    const dir = join(flowx, 'plugins', name)
    if (!existsSync(join(dir, 'plugin.json'))) continue
    const manifest = validatePluginDirectory(dir)
    if (manifest.entry) {
      const pkg = readFileSync(manifest.entry, 'utf8').match(/from ['"]@flowx\/([\w-]+)['"]/)?.[1]
      if (pkg) {
        const file = join(flowx, 'packages', pkg, 'src/index.ts')
        if (existsSync(file)) manifest.entry = file
      }
    }
    groups.push(registrations(manifest))
  }
  return groups
}

function removed(before: Groups, after: Groups) {
  return Object.keys(before).some(group => !['requires', 'clientRequires', 'views'].includes(group) &&
    before[group].some(name => !after[group]?.includes(name)))
}

export function checkRegistrations(cwd: string, base: string, snapshot: Snapshot, previous?: Snapshot) {
  const conflict = { manual: '与系统或其他插件的注册项冲突' }
  const current = implementation(snapshot)
  const proposed = { ...snapshot.registrations }
  for (const [group, values] of Object.entries(current.found)) {
    proposed[group] = [...new Set([...proposed[group], ...values])]
  }
  if (proposed.nodes.some(node => /^(?:agent|jira|tapd|weixin|workflow|flow|human)\.|^trigger\.(?:manual|schedule|workflow)$/.test(node))) return conflict

  const owners = builtinRegistrations()
  const consumers: { plugin: string; group: string; names: string[] }[] = []
  for (const other of catalogAt(cwd, base).keys()) {
    if (other === snapshot.name) continue
    const groups = registrations(validatePluginDirectory(join(cwd, other)))
    owners.push(groups)
    for (const [group, requires] of dependencies) {
      const names = groups[requires].filter(key => proposed[group].includes(key) || previous?.registrations[group].includes(key))
      if (names.length) consumers.push({ plugin: other, group, names })
    }
  }
  for (const group of exclusive) {
    const taken = new Set(owners.flatMap(owner => owner[group] ?? []))
    if (proposed[group].some(name => taken.has(name))) return conflict
  }
  const routes = owners.flatMap(owner => owner.routes ?? []).map(route)
  for (const value of proposed.routes) {
    const next = route(value)
    if (next?.reserved && previous?.registrations.routes.includes(value)) {
      return { manual: '原插件使用系统保留路由，需核实权限范围 ' + value.slice(0, 140) }
    }
    if (!next || next.reserved || routes.some(other =>
      !other || (other.method === next.method && overlap(other.parts, next.parts)))) return conflict
  }
  if (previous) {
    const old = implementation(previous)
    if (removed(previous.registrations, proposed) || removed(old.found, current.found)) {
      return { manual: consumers.length ? '移除或改名公开注册项，存在其他插件依赖' : '移除或改名公开注册项，需核实已有使用方' }
    }
    if (old.uncertain) return { manual: '无法静态确认旧版注册项' }
  }
  if (current.uncertain) return { manual: '无法静态确认动态注册或模块加载' }
  return { registrations: proposed, consumers }
}
