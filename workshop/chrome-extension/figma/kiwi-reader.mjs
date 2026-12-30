/** 读取内嵌 Kiwi 定义和消息，不把字段定义编译成 JavaScript。 */
export class Reader {
  constructor(data) {
    this.data = data; // 待读取字节。
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength); // 小端数值视图。
    this.offset = 0; // 下一字节的位置。
  }
  /** 按长度读取原始字节。 */
  take(count) {
    if (!Number.isSafeInteger(count) || count < 0 || this.offset + count > this.data.length) throw new Error('数据长度越界');
    const result = this.data.subarray(this.offset, this.offset + count);
    this.offset += count;
    return result;
  }
  /** 读取一个字节。 */
  byte() { return this.take(1)[0]; }
  /** 读取四字节无符号整数。 */
  u32() { const at = this.offset; this.take(4); return this.view.getUint32(at, true); }
  /** 读取普通浮点坐标。 */
  f32() { const at = this.offset; this.take(4); const value = this.view.getFloat32(at, true); if (!Number.isFinite(value)) throw new Error('无效坐标'); return value; }
  /** 读取最多五字节的变长整数。 */
  uint() {
    let value = 0;
    for (let i = 0; i < 5; i++) { const b = this.byte(); if (i === 4 && b > 15) throw new Error('变长整数溢出'); value |= (b & 127) << (7 * i); if (!(b & 128)) return value >>> 0; }
    throw new Error('变长整数未结束');
  }
  /** 读取带符号变长整数。 */
  int() { const value = this.uint(); return (value >>> 1) ^ -(value & 1); }
  /** 按 Kiwi 的九字节格式读取大整数。 */
  bigint() {
    let value = 0n;
    for (let i = 0; i < 9; i++) { const b = this.byte(); value |= BigInt(i === 8 ? b : b & 127) << BigInt(i * 7); if (i === 8 || !(b & 128)) return value; }
  }
  /** 读取 Kiwi 的紧凑浮点数。 */
  float() {
    if (this.data[this.offset] === 0) { this.byte(); return 0; }
    const bits = this.u32();
    const buffer = new DataView(new ArrayBuffer(4));
    buffer.setUint32(0, (bits << 23) | (bits >>> 9), true);
    return buffer.getFloat32(0, true);
  }
  /** 读取以零字节结尾的 UTF-8 文字。 */
  string() {
    const start = this.offset;
    while (this.byte() !== 0) { if (this.offset - start > 4 * 1024 * 1024) throw new Error('文字过长'); }
    return new TextDecoder('utf-8', {fatal: true}).decode(this.data.subarray(start, this.offset - 1));
  }
}

/** 读取本次载荷自带的类型和字段定义。 */
function readSchema(bytes) {
  const r = new Reader(bytes);
  const count = r.uint();
  if (count > 4000) throw new Error('类型定义过多');
  const definitions = [];
  const safeName = name => /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) && !['__proto__','prototype','constructor'].includes(name);
  for (let i = 0; i < count; i++) {
    const name = r.string(), kind = r.byte(), length = r.uint();
    if (!safeName(name) || kind > 2 || length > 6000) throw new Error('类型定义无效');
    const fields = [];
    for (let j = 0; j < length; j++) {
      const fieldName = r.string(), type = r.int(), flags = r.byte(), value = r.uint();
      if (!safeName(fieldName)) throw new Error('字段名称无效');
      fields.push({name: fieldName, type, isArray: !!(flags & 1), value});
    }
    definitions.push({name, kind, fields});
  }
  if (r.offset !== bytes.length) throw new Error('字段定义还有未读取字节');
  return definitions;
}

/** 按字段表解释消息，保留字段缺失状态和二进制块。 */
export function decodeKiwi(schemaBytes, messageBytes) {
  const definitions = readSchema(schemaBytes);
  const r = new Reader(messageBytes);
  const fieldMaps = definitions.map(d => new Map(d.fields.map(f => [f.value, f])));
  function value(type, depth) {
    if (depth > 160) throw new Error('设计数据层级过深');
    if (type < 0) {
      switch (~type) {
        case 0: return !!r.byte(); case 1: return r.byte(); case 2: return r.int(); case 3: return r.uint();
        case 4: return r.float(); case 5: return r.string(); case 6: { const n = r.bigint(); return (n >> 1n) ^ -(n & 1n); }
        case 7: return r.bigint(); default: throw new Error('未知基础字段类型');
      }
    }
    const definition = definitions[type];
    if (!definition) throw new Error('字段引用了不存在的类型');
    if (definition.kind === 0) { const n = r.uint(); const f = fieldMaps[type].get(n); if (!f) throw new Error('未知枚举值'); return f.name; }
    const result = {};
    function read(field) {
      if (!field.isArray) return value(field.type, depth + 1);
      const length = r.uint();
      if (field.type === -2) return r.take(length).slice();
      // 逐项读取，损坏的长度由字节检查报错，不提前分配整块数组。
      const items = [];
      for (let i = 0; i < length; i++) items.push(value(field.type, depth + 1));
      return items;
    }
    if (definition.kind === 1) { for (const field of definition.fields) result[field.name] = read(field); }
    else for (;;) { const id = r.uint(); if (!id) break; const field = fieldMaps[type].get(id); if (!field) throw new Error('消息包含未知字段'); result[field.name] = read(field); }
    return result;
  }
  const messageType = definitions.findIndex(d => d.name === 'Message');
  if (messageType < 0) throw new Error('缺少 Message 类型');
  const message = value(messageType, 0);
  if (r.offset !== messageBytes.length) throw new Error('消息还有未读取字节');
  return {message, schemaTypes: definitions.length, consumedBytes: r.offset};
}
