import fs from "node:fs";
import { fileSha256, normalizeNodeId, sha256 } from "./lib.mjs";

/** 把扩展导出的 JSON 接到已有 raw 入口；预览图不参与转换。 */
export function adaptChromeRaw(raw, options = {}) {
  const evidence = raw.chromeEvidence;
  if (evidence?.kind !== "figma-clipboard" || evidence.coordinateSpace !== "selected-root") {
    throw new Error("Chrome JSON must contain figma-clipboard evidence in selected-root coordinates");
  }
  const fileKey = raw.fileKey;
  if (typeof fileKey !== "string" || !/^[A-Za-z0-9]+$/.test(fileKey)) throw new Error("Chrome JSON has no valid fileKey; copy the Frame again");
  if (options.fileKey && options.fileKey !== fileKey) throw new Error("--file-key does not match the Chrome JSON");
  const ids = Object.keys(raw.nodes ?? {});
  if (!options.nodeId && ids.length !== 1) throw new Error("Copy one Frame, or select a root explicitly with --node-id");
  const nodeId = normalizeNodeId(options.nodeId || ids[0] || "");
  const entry = Object.entries(raw.nodes ?? {}).find(([id]) => normalizeNodeId(id) === nodeId)?.[1];
  if (entry?.document?.id !== nodeId) throw new Error("Chrome source node does not match its document");
  if (!/^local-[a-f0-9]{64}$/.test(raw.version ?? "")) throw new Error("Chrome JSON must retain its exported local content version");

  // 用户另外提供原生对照图时，只核对格式和倍率，不把扩展预览当作原生图。
  if (options.golden) {
    const png = fs.readFileSync(options.golden);
    const scale = options.golden.endsWith("@3x.png") ? 3 : 2;
    const box = entry.document.absoluteBoundingBox;
    if (png.length < 33 || png.subarray(0,8).toString("hex") !== "89504e470d0a1a0a" || png.toString("ascii",12,16) !== "IHDR") {
      throw new Error("Chrome input golden must be a Figma-exported 2x or 3x PNG");
    }
    if (!(box?.width > 0 && box?.height > 0) || Math.abs(png.readUInt32BE(16)-box.width*scale)>2 || Math.abs(png.readUInt32BE(20)-box.height*scale)>2) {
      throw new Error("Golden PNG dimensions do not match the selected Frame at declared scale");
    }
  }
  // 原生对照图变更或从有图变成无图时，使用独立运行目录，避免复用旧校验结果。
  const captureHash = sha256(JSON.stringify(raw));
  const goldenHash = options.golden ? fileSha256(options.golden) : null;
  const version = `local-${sha256(JSON.stringify({captureHash,goldenHash}))}`;
  const issues = evidence.materialization?.issues ?? [];
  const gaps = evidence.gaps ?? [];
  const warnings = ["Local Chrome clipboard JSON: local-* identifies content, not the latest Figma cloud version."];
  if (issues.length || gaps.length) warnings.push(`Chrome capture has ${issues.length} materialization issue(s) and ${gaps.length} data gap(s); see chrome-source.json. Preview limitations are separate.`);
  return {
    fileKey, nodeId, raw: {...raw,version}, warnings,
    provenance: {
      schemaVersion:"figma-chrome-source/v1", kind:"figma-clipboard", fileKey, nodeId,
      exportVersion:raw.version, inputVersion:version, captureHash, geometrySHA256:evidence.geometrySHA256,
      coordinateSpace:evidence.coordinateSpace, cloudVersionKnown:false,
      goldenSource:options.golden ? "user-supplied-PNG" : "unavailable", goldenSHA256:goldenHash,
      colors:evidence.colors ?? [], bindings:evidence.bindings ?? [],
      fonts:(evidence.fonts ?? []).map(font=>({nodeId:font.nodeId,styleName:font.styleName,styleReferences:font.styleReferences})),
      materialization:evidence.materialization ?? {}, gaps
    }
  };
}
