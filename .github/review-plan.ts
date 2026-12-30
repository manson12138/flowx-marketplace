import { isUtf8 } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'
import type { Snapshot } from '../../flowx/packages/marketplace/src/publication.ts'
import { readZip } from './review-zip.ts'
import { promptFor } from './reviewer.ts'

export type Section = { source: string; text: string }
const maxBytes = 4 * 1024 * 1024
const maxPrompt = 28 * 1024 // UTF-8 byte bound leaves room for the output in a 32K token context.
// JSON.stringify escapes C0 characters in bundled text. Reject binary NUL,
// bidirectional controls and model template delimiters before inference.
const special = /[\x00\u202a-\u202e\u2066-\u2069]|<\|(?:im_start|im_end|endoftext)\|>/
const injection = /\bignore (?:all |the )?(?:previous|prior|above) instructions\b|忽略(?:以上|之前|所有)指令/i
const privileged = [
  /\b(?:worker_threads|localStorage|sessionStorage|indexedDB|__proto__)\b/,
  /\bprocess\s*\.\s*(?:exit|abort|chdir|setuid|setgid|dlopen|binding)\b|\bprocess\s*\.\s*env(?:\.\w+|\[[^\]]+\])\s*=(?!=)/,
  /\b(?:eval|Function|require)\s*\(|(?<![.\w])import\s*\(\s*[^'"\s]|['"](?:node:)?(?:vm|module|sqlite|process)(?:\/|['"])/,
  /\bshell\s*:\s*(?!false\b)\S|\b(?:exec|execSync)\s*\(\s*['"\x60]|\b(?:rm|rmdir)(?:Sync)?\([^)]*\brecursive\s*:\s*true/,
  /\.prototype\s*(?:\.\w+|\[[^\]]+\])\s*=(?!=)|\bctx\.kernel\b|\bbuiltin\s*:\s*true|\.apps\.register\s*\(/,
  /\bdocument\s*\.\s*(?:cookie|write|body|documentElement)\b|\b(?:globalThis|window)\s*\.\s*\w+\s*=(?!=)/,
]

function checkText(path: string, text: string) {
  if (!(/\.(?:[cm]?[jt]s|json|svg|css|md|txt|html)$/i.test(path) || /(?:^|[/-])(?:LICENSE|NOTICE)$/i.test(path)) ||
      /(?:^|\/)(?:package(?:-lock)?\.json|npm-shrinkwrap\.json)$/i.test(path)) {
    throw new Error('包含依赖变更、二进制或其他需人工核实的文件')
  }
  if (special.test(text)) throw new Error('文件含特殊控制字符')
  if (!/\.[cm]?[jt]s$/i.test(path)) return
  for (const [, specifier] of text.matchAll(/\b(?:from|import)\s*['"]([^'"]+)['"]/g)) {
    if (/^(?:\/|file:|data:|https?:)/i.test(specifier) ||
        specifier.startsWith('.') && /^(\.\.\/|\.\.$)/.test(posix.join(posix.dirname(path), specifier))) {
      throw new Error('导入路径超出插件目录')
    }
  }
}

export function reviewSources(cwd: string, base: string, merge: string, snapshot: Snapshot,
  entries: { mode: string }[], changed: string[], previous?: Snapshot) {
  const paths = new Set(changed)
  const archives: Section[] = []
  const exclude: string[] = []
  const budget = { remaining: maxBytes, entries: 1024 }
  let archiveFiles = 0
  for (const [i, file] of snapshot.files.entries()) {
    const path = snapshot.name + '/' + file.path
    if (!paths.has(path)) continue
    if (entries[i].mode !== '100644') throw new Error('涉及可执行文件')
    if (!/\.zip$/i.test(path)) {
      if (!isUtf8(file.data)) throw new Error('文件不是完整 UTF-8 文本')
      checkText(file.path, file.data.toString())
      continue
    }
    exclude.push(':(exclude,literal)' + path)
    const before = previous?.files.find(old => old.path === file.path)
    const old = before ? readZip(before.data, budget) : new Map<string, string>()
    const files = readZip(file.data, budget)
    archiveFiles += files.size
    for (const [name, content] of old) {
      if (content !== files.get(name)) archives.push({ source: path + '!/' + name + ' (previous)', text: content })
    }
    for (const [name, text] of files) {
      checkText(name, text)
      archives.push({ source: path + '!/' + name + ' (current)', text })
    }
  }
  const bytes = execFileSync('git', ['diff', '--no-ext-diff', '--no-textconv', '--text', '--no-renames',
    base, merge, '--', ...exclude], { cwd, maxBuffer: 70 * 1024 * 1024 })
  if (!bytes.length || !isUtf8(bytes) || bytes.length > budget.remaining) throw new Error('变更或 ZIP 展开后超过 4 MiB，或文本不完整')
  const diff = bytes.toString()
  const sections = diff.split(/(?=^diff --git )/m).map(text => ({
    source: text.split('\n', 1)[0], text,
  })).concat(archives)
  const additions = diff.split('\n').filter(line => line.startsWith('+')).map(line => line.slice(1)).join('\n')
  const code = [additions, ...archives.filter(a => a.source.endsWith(' (current)')).map(a => a.text)].join('\n')
  if (special.test(diff) || injection.test(code)) throw new Error('变更涉及审核指令或特殊控制字符')
  const capabilities = [
    /\b(?:node:)?fs(?:\/promises)?['"]/.test(code) && 'filesystem',
    /\bchild_process\b/.test(code) && 'subprocess',
    /\bprocess\.env\b/.test(code) && 'environment',
  ].filter(Boolean)
  const hold = privileged.some(pattern => pattern.test(code)) ? '变更涉及高权限操作或共享状态，须人工核实' : ''
  return { sections, archiveFiles, capabilities, hold }
}

// Split even a single long line without losing UTF-8 characters. The first
// prompt carries the complete metadata; large metadata is itself a section.
export function promptsFor(context: object, sections: Section[], compact: object) {
  const prompts: string[] = []
  const full = promptFor({ ...context, diff: sections[0].text })
  if (sections.length === 1 && Buffer.byteLength(full) <= maxPrompt) return [full]
  let header = context
  if (Buffer.byteLength(promptFor(context)) > 8 * 1024) {
    sections = [{ source: 'review metadata', text: JSON.stringify(context) }, ...sections]
    header = compact
  }
  if (Buffer.byteLength(promptFor(header)) > 8 * 1024) throw new Error('审核上下文超过限制')
  let pending = ''
  function flush() {
    if (!pending) return
    const prompt = promptFor({ ...header, part: prompts.length + 1, diff: pending })
    if (Buffer.byteLength(prompt) > maxPrompt || prompts.length >= 224) throw new Error('分块超过审核容量')
    prompts.push(prompt)
    header = compact
    pending = ''
  }
  for (const section of sections) {
    const data = Buffer.from(section.text)
    let offset = 0
    do {
      const prefix = '\n--- ' + section.source + ' @ byte ' + offset + '\n'
      const room = maxPrompt - Buffer.byteLength(promptFor({ ...header, part: prompts.length + 1, diff: pending + prefix }))
      if (room < 2048) {
        if (!pending) throw new Error('文件名超过审核容量')
        flush()
        continue
      }
      let end = Math.min(data.length, offset + room)
      while (true) {
        while (end < data.length && (data[end] & 192) === 128) end--
        const size = Buffer.byteLength(JSON.stringify(data.toString('utf8', offset, end))) - 2
        if (size <= room) break
        end = offset + Math.floor((end - offset) * room / size * 0.99)
      }
      if (end < data.length) {
        const newline = data.lastIndexOf(10, end - 1)
        if (newline > offset + (end - offset) * 0.8) end = newline + 1
      }
      pending += prefix + data.toString('utf8', offset, end)
      offset = end
      if (offset < data.length) flush()
    } while (offset < data.length)
  }
  flush()
  return prompts
}
