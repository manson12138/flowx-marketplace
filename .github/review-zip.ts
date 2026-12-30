import { isUtf8 } from 'node:buffer'
import { crc32, inflateRawSync } from 'node:zlib'

// Only read ordinary stored/deflated text entries. No path supplied by an
// archive is ever materialized on disk or passed to a shell.
export type Budget = { remaining: number; entries: number }
export function readZip(data: Buffer, budget: Budget) {
  const invalid = () => { throw new Error('ZIP 结构、文件类型或解压限制需人工核实') }
  const end = data.length - 22
  if (end < 0 || data.readUInt32LE(end) !== 0x06054b50 || data.readUInt16LE(end + 20) ||
      data.readUInt32LE(end + 4)) invalid()
  const count = data.readUInt16LE(end + 10)
  let offset = data.readUInt32LE(end + 16)
  const central = offset
  if (!count || count > budget.entries || data.readUInt16LE(end + 8) !== count ||
      offset + data.readUInt32LE(end + 12) !== end) invalid()
  budget.entries -= count
  // Common timestamps and Unix owner metadata do not change names or data.
  function skipExtra(start: number, length: number) {
    const stop = start + length
    while (start < stop) {
      if (start + 4 > stop || ![0x5455, 0x7875, 0x000a, 0x5855].includes(data.readUInt16LE(start))) invalid()
      const bytes = data.readUInt16LE(start + 2)
      if (bytes > 64) invalid()
      start += 4 + bytes
    }
    if (start !== stop) invalid()
    return stop
  }
  const names = new Set<string>()
  const files = new Map<string, string>()
  let local = 0
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || data.readUInt32LE(offset) !== 0x02014b50) invalid()
    const flags = data.readUInt16LE(offset + 8)
    const method = data.readUInt16LE(offset + 10)
    const crc = data.readUInt32LE(offset + 16)
    const packed = data.readUInt32LE(offset + 20)
    const size = data.readUInt32LE(offset + 24)
    const length = data.readUInt16LE(offset + 28)
    const mode = data.readUInt16LE(offset + 40)
    if (flags & ~0x080e || ![0, 8].includes(method) || length > 400 || size > budget.remaining ||
        size > 2 * 1024 * 1024 || size > 200 * packed || data.readUInt16LE(offset + 34) ||
        data.readUInt32LE(offset + 42) !== local || data.readUInt16LE(offset + 32)) invalid()
    budget.remaining -= size
    const name = data.subarray(offset + 46, offset + 46 + length)
    const path = name.toString()
    const dir = path.endsWith('/')
    const key = path.replace(/\/$/, '').normalize().toLowerCase()
    if (!isUtf8(name) || !key || /[\x00-\x1f\x7f\\:\u202a-\u202e\u2066-\u2069]/.test(path) ||
        key.split('/').some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part)) ||
        names.has(key) || (mode & 0o170000) && (mode & 0o170000) !== (dir ? 0o040000 : 0o100000) ||
        (!dir && mode & 0o111) || (dir && size !== 0)) invalid()
    names.add(key)
    offset = skipExtra(offset + 46 + length, data.readUInt16LE(offset + 30))
    if (local + 30 > central || data.readUInt32LE(local) !== 0x04034b50 ||
        data.readUInt16LE(local + 6) !== flags || data.readUInt16LE(local + 8) !== method ||
        data.readUInt16LE(local + 26) !== length ||
        !name.equals(data.subarray(local + 30, local + 30 + length))) invalid()
    const sizesMatch = (at: number) => data.readUInt32LE(at) === crc &&
      data.readUInt32LE(at + 4) === packed && data.readUInt32LE(at + 8) === size
    if (!(flags & 8) && !sizesMatch(local + 14)) invalid()
    local = skipExtra(local + 30 + length, data.readUInt16LE(local + 28))
    if (local + packed > central) invalid()
    const bytes = data.subarray(local, local + packed)
    local += packed
    if (flags & 8) {
      if (data.readUInt32LE(local) === 0x08074b50) local += 4
      if (!sizesMatch(local)) invalid()
      local += 12
    }
    let content = bytes
    if (method === 8) {
      const result = inflateRawSync(bytes, { maxOutputLength: Math.max(1, size), info: true }) as unknown as
        { buffer: Buffer; engine: { bytesWritten: number } }
      if (result.engine.bytesWritten !== packed) invalid()
      content = result.buffer
    }
    if (content.length !== size || crc32(content) !== crc || !isUtf8(content) || content.includes(0)) invalid()
    if (!dir) files.set(path, content.toString())
  }
  if (offset !== end || local !== central || !files.size) invalid()
  return files
}
