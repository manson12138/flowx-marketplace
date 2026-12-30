import { inflateSync } from './vendor/fflate.mjs';
import { Decompress } from './vendor/fzstd.mjs';
import { Reader, decodeKiwi } from './kiwi-reader.mjs';
import { materializeRoots } from './materialize-instances.mjs';

// 解析在 Worker 里进行；主页面还会限制运行时长。
const limit = 64 * 1024 * 1024;
export const guid = g => `${g.sessionID}:${g.localID}`;

/** 解码严格的 base64，避免把损坏的复制内容当作完整输入。 */
function fromBase64(text) {
  const encoded = text.replace(/\s/g, '');
  const raw = atob(encoded);
  if (btoa(raw) !== encoded) throw new Error('复制数据的 base64 不完整');
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

/** 解压本次容器块，不访问任何网络。 */
function unpack(bytes) {
  if (bytes[0] !== 0x28 || bytes[1] !== 0xb5 || bytes[2] !== 0x2f || bytes[3] !== 0xfd) {
    const data = inflateSync(bytes);
    if (data.length > limit) throw new Error('解压块超过 64 MiB');
    return {data, codec: 'deflate-raw'};
  }
  const pieces = [];
  let length = 0;
  new Decompress(piece => {
    length += piece.length;
    if (length > limit) throw new Error('解压块超过 64 MiB');
    pieces.push(piece.slice());
  }).push(bytes, true);
  const data = new Uint8Array(length);
  let offset = 0;
  for (const piece of pieces) { data.set(piece, offset); offset += piece.length; }
  return {data, codec: 'zstd'};
}

/** 遍历节点中的原始属性，只提取明确携带的变量引用。 */
function aliases(value, path = '', result = []) {
  if (!value || typeof value !== 'object' || value instanceof Uint8Array) return result;
  for (const [key, item] of Object.entries(value)) {
    const next = path ? `${path}.${key}` : key;
    if (key === 'alias' && item?.assetRef?.key) result.push({path: next, assetKey: item.assetRef.key});
    aliases(item, next, result);
  }
  return result;
}

/** 从正常复制的 HTML 恢复消息、选区层级、颜色变量和字体证据。 */
export function decodeFrame(html) {
  if (typeof html !== 'string' || html.length > 24 * 1024 * 1024) throw new Error('复制内容为空或超过 24 MiB 字符上限');
  const payload = html.match(/<!--\(figma\)([A-Za-z0-9+/=\s]+)\(\/figma\)-->/);
  if (!payload) throw new Error('没有找到 Figma 节点数据，请在画布选中 Frame 后正常复制，再粘贴。');
  const bytes = fromBase64(payload[1]);
  const r = new Reader(bytes);
  if (new TextDecoder().decode(r.take(8)) !== 'fig-kiwi') throw new Error('不是 fig-kiwi 容器');
  const version = r.u32();
  const chunks = [];
  while (r.offset < bytes.length) { if (chunks.length >= 2) throw new Error('本次仅支持两个容器块'); const size = r.u32(); if (!size) throw new Error('空容器块'); chunks.push({...unpack(r.take(size)), compressedBytes: size}); }
  if (chunks.length !== 2) throw new Error('容器缺少字段定义或设计数据块');
  const decoded = decodeKiwi(chunks[0].data, chunks[1].data);
  const message = decoded.message;
  const records = message.nodeChanges || [];
  if (!records.length) throw new Error('复制内容中没有节点记录');
  const index = new Map(), children = new Map();
  for (const node of records) {
    const id = guid(node.guid);
    if (index.has(id)) throw new Error('节点编号重复，不能直接恢复层级');
    index.set(id, node);
    if (node.parentIndex) {
      const parent = guid(node.parentIndex.guid);
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(id);
    }
  }
  for (const ids of children.values()) ids.sort((a,b) => {
    const x = index.get(a).parentIndex.position, y = index.get(b).parentIndex.position;
    return x < y ? -1 : x > y ? 1 : 0;
  });
  const selected = (message.clipboardSelectionRegions || []).flatMap(region => (region.nodes || []).map(guid));
  if (!selected.length || selected.some(id => !index.has(id))) throw new Error('没有找到完整的复制选区根节点');
  const materialized = materializeRoots(selected,index,children);
  const roots = materialized.roots;
  const selectedNodes = materialized.nodes;
  const assets = new Map(records.filter(n => n.key).map(n => [n.key, n]));
  const variables = records.filter(n => n.type === 'VARIABLE');
  const colors = variables.map(n => {
    const collection = assets.get(n.variableSetID?.assetRef?.key);
    return {name: n.name, suffixCandidate: n.name.split('/').at(-1), assetKey: n.key,
      resolvedType: n.variableResolvedType, collectionName: collection?.name || null,
      modes: (n.variableDataValues?.entries || []).map(entry => ({
        modeId: guid(entry.modeID), modeName: collection?.variableSetModes?.find(mode => guid(mode.id) === guid(entry.modeID))?.name || guid(entry.modeID),
        value: entry.variableData.value, dataType: entry.variableData.dataType
      })), projectBindingConfirmed: false};
  });
  const byKey = new Map(colors.map(c => [c.assetKey, c]));
  const bindings = selectedNodes.flatMap(node => aliases(node.raw).map(a => ({nodeId: node.id, ...a, variableName: byKey.get(a.assetKey)?.name || null})));
  const fonts = selectedNodes.filter(node=>node.type==='TEXT').map(node=>{const n=node.raw;return ({
    nodeId: node.id, text: n.textData?.characters, fontName: n.fontName, fontSize: n.fontSize,
    lineHeight: n.lineHeight, letterSpacing: n.letterSpacing, projectFontKey: null,
    styleName: assets.get(n.styleIdForText?.assetRef?.key)?.name || null,
    styleReferences: Object.fromEntries(['inheritTextStyleID','styleIdForText','sharedStyleReference'].filter(k => n[k] !== undefined).map(k => [k,n[k]]))
  });});
  let metadata = null;
  const meta = html.match(/<!--\(figmeta\)([A-Za-z0-9+/=\s]+)\(\/figmeta\)-->/);
  if (meta) { try { metadata = JSON.parse(new TextDecoder().decode(fromBase64(meta[1]))); } catch { /* 元数据失败不替代消息里的真实选区。 */ } }
  return {schema: 'figma-chrome-decoded/v1', version, metadata, message, roots, colors, fonts, bindings,
    source: {fileKey: message.pasteFileKey, rootIds: selected},
    stats: {records: records.length, selectedNodes: selectedNodes.length, expandedInstances: materialized.expanded.length, schemaTypes: decoded.schemaTypes, consumedBytes: decoded.consumedBytes,
      chunks: chunks.map(c => ({codec: c.codec, compressedBytes: c.compressedBytes, uncompressedBytes: c.data.length}))},
    materialization: {issues: materialized.issues,instances:materialized.expanded,slots:materialized.slots,scaledInstances:materialized.scaled},
    pipelineReady: false};
}
