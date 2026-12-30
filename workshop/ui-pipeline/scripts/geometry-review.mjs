import { walkNode } from "./lib.mjs";

const positive = value => typeof value === "number" && Number.isFinite(value) && value > 0;
const radiusValues = value => {
  const values = typeof value === "number" ? [value] : Object.values(value ?? {});
  return [...new Set(values.filter(positive))].sort((a,b) => a-b);
};

/** 从统一 IR 检查可见矢量，独立于采集端和预览；不修改或推断路径的展开状态。 */
export function reviewGeometry(canonical) {
  const issues = [];
  walkNode(canonical.root, node => {
    if (!node.visibility?.effective || !["VECTOR","BOOLEAN_OPERATION"].includes(node.type)) return;
    const radii = radiusValues(node.appearance?.cornerRadius);
    const overrides = Object.values(node.geometry?.vectorStyleOverrides ?? {});
    const overrideRadii = [...new Set(overrides.flatMap(style => radiusValues(style?.cornerRadius)))].sort((a,b) => a-b);
    if (!radii.length && !overrideRadii.length) return;
    issues.push({
      code: "vector-corner-treatment",
      severity: "warning",
      sourceNodeId: node.id,
      sourceName: node.name ?? "",
      sourceType: node.type,
      radiusValues: radii,
      overrideRadiusValues: overrideRadii,
      fillPathCount: node.geometry?.paths?.fill?.length ?? 0,
      strokePathCount: node.geometry?.paths?.stroke?.length ?? 0,
      pathBaking: "unknown",
      message: "Vertex radii require implementation review: verify whether they are already included in the contour; do not omit or apply them twice."
    });
  });
  return {
    schemaVersion: "figma-geometry-review/v1",
    source: canonical.source,
    status: issues.length ? "needs_review" : "clear",
    issues
  };
}
