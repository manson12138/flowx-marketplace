import { Reader } from './kiwi-reader.mjs';

/** 读取一个矢量网络块，保留所有原始顶点和区域信息。 */
export function readNetwork(bytes) {
  const r = new Reader(bytes);
  const nv = r.u32(), ns = r.u32(), nr = r.u32();
  if (nv > 100000 || ns > 100000 || nr > 100000 || 12 + 12 * nv + 28 * ns > bytes.length) throw new Error('网络数量越界');
  const vertices = Array.from({length: nv}, () => [r.u32(), r.f32(), r.f32()]);
  const segments = Array.from({length: ns}, () => [r.u32(), r.u32(), r.f32(), r.f32(), r.u32(), r.f32(), r.f32()]);
  if (segments.some(s => s[1] >= nv || s[4] >= nv)) throw new Error('矢量边引用了不存在的顶点');
  const regions = [];
  for (let i = 0; i < nr; i++) {
    const flags = r.u32(), count = r.u32();
    if (count > bytes.length / 4) throw new Error('区域数量越界');
    const loops = [];
    for (let j = 0; j < count; j++) {
      const length = r.u32();
      if (length > bytes.length / 4) throw new Error('区域路径过长');
      const loop = Array.from({length}, () => r.u32());
      if (loop.some(edge => edge >= ns)) throw new Error('区域引用了不存在的边');
      loops.push(loop);
    }
    regions.push({flags, loops});
  }
  if (r.offset !== bytes.length) throw new Error('矢量块还有未读取字节');
  return {vertices, segments, regions};
}

/** 将边按记录顺序和实际连接方向转为 SVG。 */
function edgePath(network, edges, closed) {
  if (!edges.length) return '';
  for (const reversed of [false, true]) {
    let current = null, first = null, valid = true;
    const commands = [];
    for (let i = 0; i < edges.length; i++) {
      let [, a, tx, ty, b, ux, uy] = network.segments[edges[i]];
      if ((i === 0 && reversed) || (i > 0 && current === b && current !== a)) [a,b,tx,ty,ux,uy] = [b,a,ux,uy,tx,ty];
      if (current !== null && current !== a) { valid = false; break; }
      const [, ax, ay] = network.vertices[a], [, bx, by] = network.vertices[b];
      if (!i) { commands.push(`M ${ax} ${ay}`); first = a; }
      commands.push(tx === 0 && ty === 0 && ux === 0 && uy === 0 ? `L ${bx} ${by}` : `C ${ax+tx} ${ay+ty} ${bx+ux} ${by+uy} ${bx} ${by}`);
      current = b;
    }
    if (valid && (!closed || current === first)) return commands.join(' ') + (closed ? ' Z' : '');
  }
  throw new Error('无法按网络记录连接路径');
}

/** 优先恢复显式区域，没有区域时按连通关系恢复简单轮廓。 */
export function networkPaths(network) {
  if (network.regions.length) return network.regions.map(region => ({
    d: region.loops.map(loop => edgePath(network, loop, true)).join(' '), rule: region.flags & 1 ? 'nonzero' : 'evenodd', styleID: region.flags >>> 1
  }));
  const pending = new Set(network.segments.map((_,i) => i)), paths = [];
  while (pending.size) {
    const counts = new Map();
    for (const i of pending) for (const v of [network.segments[i][1], network.segments[i][4]]) counts.set(v, (counts.get(v) || 0) + 1);
    const first = pending.values().next().value;
    const start = [...counts].find(([,count]) => count === 1)?.[0] ?? network.segments[first][1];
    let current = start;
    const edges = [];
    for (;;) {
      const edge = [...pending].find(i => network.segments[i][1] === current || network.segments[i][4] === current);
      if (edge === undefined) break;
      pending.delete(edge); edges.push(edge);
      const s = network.segments[edge]; current = current === s[1] ? s[4] : s[1];
      if (current === start) break;
    }
    paths.push({d: edgePath(network, edges, current === start), rule: 'nonzero', styleID: 0});
  }
  return paths;
}

/** 把字形命令转换为 SVG 路径，未知命令明确报错。 */
export function glyphPath(bytes) {
  const r = new Reader(bytes), commands = [];
  while (r.offset < bytes.length) {
    const op = r.byte(), count = [0,2,2,4,6][op];
    if (count === undefined) throw new Error(`未知字形命令 ${op}`);
    const values = Array.from({length: count}, () => r.f32());
    if (op || commands.length) commands.push(['Z','M','L','Q','C'][op] + ' ' + values.join(' '));
  }
  return commands.join(' ');
}
