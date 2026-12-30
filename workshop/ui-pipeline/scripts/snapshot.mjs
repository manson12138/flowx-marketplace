import { readJson, sha256 } from './lib.mjs';

/** 检查插件快照并转成原有 REST 输入，后续分析和校验不需要知道数据来自哪里。 */
export function readSnapshot(file) {
  const snapshot = readJson(file);
  if (snapshot.schemaVersion !== 'figma-ui-snapshot/v1') throw new Error('Unsupported snapshot schemaVersion');
  const source = snapshot.source;
  if (!source || !/^[A-Za-z0-9_-]+$/.test(source.fileKey || '')) throw new Error('Snapshot fileKey is invalid');
  if (typeof source.nodeId !== 'string' || !/^[A-Za-z0-9:;_-]+$/.test(source.nodeId)) throw new Error('Snapshot nodeId is invalid');
  const entry = snapshot.raw?.nodes?.[source.nodeId];
  if (!entry?.document || entry.document.id !== source.nodeId) throw new Error('Snapshot source does not match its document');
  if (!Array.isArray(snapshot.warnings) || snapshot.warnings.some(v => typeof v !== 'string')) throw new Error('Snapshot warnings must be strings');
  const golden = snapshot.golden;
  if (golden?.format !== 'PNG' || golden.scale !== 2 || typeof golden.base64 !== 'string'
      || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(golden.base64)) {
    throw new Error('Snapshot must contain a base64 PNG at scale 2');
  }
  // 检查图片头和尺寸，避免把空文件、其他格式或不对应的画框送入视觉检查。
  const png = Buffer.from(golden.base64, 'base64');
  if (png.length < 33 || png.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
      || png.toString('ascii', 12, 16) !== 'IHDR') throw new Error('Snapshot PNG header is invalid');
  const box = entry.document.absoluteBoundingBox;
  if (!box || !Number.isFinite(box.width) || !Number.isFinite(box.height) || box.width <= 0 || box.height <= 0) {
    throw new Error('Snapshot root has no valid bounds');
  }
  if (Math.abs(png.readUInt32BE(16) - box.width * 2) > 2
      || Math.abs(png.readUInt32BE(20) - box.height * 2) > 2) {
    throw new Error('Snapshot PNG dimensions do not match the selected node at scale 2');
  }
  // 时间不参与版本计算；相同设计可以重复使用，图像和变量变化则生成不同版本。
  const hash = sha256(JSON.stringify({ fileKey: source.fileKey, nodeId: source.nodeId,
    raw: snapshot.raw, variables: snapshot.variables ?? null, golden, warnings: snapshot.warnings }));
  const version = `local-${hash}`;
  const raw = { ...snapshot.raw, version };
  return { fileKey: source.fileKey, nodeId: source.nodeId, raw, png,
    variables: snapshot.variables ?? null,
    warnings: [...snapshot.warnings, 'Local editor snapshot: local-* is a content hash, not a Figma cloud version.'],
    provenance: { kind: 'figma-plugin', schemaVersion: snapshot.schemaVersion, ...source,
      snapshotHash: `sha256:${hash}`, goldenSource: 'plugin-exportAsync-PNG', goldenScale: 2 } };
}
