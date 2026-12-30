import { normalizeNodeId, round, stripEmpty, walkNode } from "./lib.mjs";

function byte(value) {
  return Math.max(0, Math.min(255, Math.round((value ?? 0) * 255)));
}

function hexByte(value) {
  return value.toString(16).padStart(2, "0").toUpperCase();
}

function normalizeColor(color, opacity = 1) {
  if (!color) return null;
  const r = byte(color.r);
  const g = byte(color.g);
  const b = byte(color.b);
  return {
    hex: `#${hexByte(r)}${hexByte(g)}${hexByte(b)}`,
    alpha: round((color.a ?? 1) * opacity, 4),
    rgba: { r, g, b, a: round((color.a ?? 1) * opacity, 4) }
  };
}

function variableId(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  if (value.type === "VARIABLE_ALIAS") return value.id ?? null;
  return null;
}

function normalizePaintTransform(transform) {
  if (!transform || typeof transform !== "object") return null;
  const keys = ["m00", "m01", "m02", "m10", "m11", "m12"];
  if (!keys.every((key) => Number.isFinite(transform[key]))) return null;
  return [
    [round(transform.m00, 6), round(transform.m01, 6), round(transform.m02, 6)],
    [round(transform.m10, 6), round(transform.m11, 6), round(transform.m12, 6)]
  ];
}

function normalizePaint(paint) {
  const base = {
    type: String(paint.type ?? "UNKNOWN").toLowerCase(),
    visible: paint.visible !== false,
    blendMode: paint.blendMode ?? "NORMAL"
  };
  if (paint.type === "SOLID") {
    return stripEmpty({
      ...base,
      color: normalizeColor(paint.color, paint.opacity ?? 1),
      variableId: variableId(paint.boundVariables?.color)
    });
  }
  if (String(paint.type).startsWith("GRADIENT")) {
    return stripEmpty({
      ...base,
      gradientType: String(paint.type).replace("GRADIENT_", "").toLowerCase(),
      transform: normalizePaintTransform(paint.transform),
      handles: paint.gradientHandlePositions?.map((point) => ({
        x: round(point.x),
        y: round(point.y)
      })),
      stops: paint.gradientStops?.map((stop) => ({
        position: round(stop.position, 4),
        color: normalizeColor(stop.color, paint.opacity ?? 1)
      }))
    });
  }
  if (paint.type === "IMAGE") {
    return stripEmpty({
      ...base,
      imageRef: paint.imageRef,
      imageTransform: normalizeTransform(paint.imageTransform),
      filters: paint.filters,
      scalingFactor: round(paint.scalingFactor),
      scaleMode: paint.scaleMode,
      rotation: round(paint.rotation ?? 0),
      opacity: round(paint.opacity ?? 1, 4)
    });
  }
  return stripEmpty({ ...base, opacity: round(paint.opacity ?? 1, 4) });
}

function normalizeEffects(effects) {
  return (effects ?? []).map((effect) => stripEmpty({
    type: String(effect.type ?? "UNKNOWN").toLowerCase(),
    visible: effect.visible !== false,
    radius: round(effect.radius),
    spread: round(effect.spread),
    color: normalizeColor(effect.color),
    secondaryColor: normalizeColor(effect.secondaryColor),
    offset: effect.offset ? { x: round(effect.offset.x), y: round(effect.offset.y) } : null,
    blendMode: effect.blendMode,
    blurMode: effect.blurOpType ? String(effect.blurOpType).toLowerCase() : null,
    startRadius: round(effect.startRadius),
    startOffset: effect.startOffset ? { x: round(effect.startOffset.x), y: round(effect.startOffset.y) } : null,
    endOffset: effect.endOffset ? { x: round(effect.endOffset.x), y: round(effect.endOffset.y) } : null,
    showShadowBehindNode: effect.showShadowBehindNode,
    refractionRadius: round(effect.refractionRadius),
    refractionIntensity: round(effect.refractionIntensity),
    specularAngle: round(effect.specularAngle),
    specularIntensity: round(effect.specularIntensity),
    chromaticAberration: round(effect.chromaticAberration),
    splay: round(effect.splay),
    noiseSize: effect.noiseSize ? { x: round(effect.noiseSize.x), y: round(effect.noiseSize.y) } : null,
    seed: round(effect.seed),
    density: round(effect.density),
    noiseType: effect.noiseType ? String(effect.noiseType).toLowerCase() : null,
    opacity: round(effect.opacity, 4),
    bevelSize: round(effect.bevelSize),
    reflectionDistance: round(effect.reflectionDistance)
  }));
}

function normalizeBox(box) {
  if (!box) return null;
  return {
    x: round(box.x),
    y: round(box.y),
    width: round(box.width),
    height: round(box.height)
  };
}

function normalizeTransform(transform) {
  if (!Array.isArray(transform) || transform.length !== 2) return null;
  return transform.map((row) => row.map((value) => round(value, 6)));
}

function normalizePathGeometry(paths) {
  return (paths ?? []).filter((entry) => typeof entry?.path === "string" && entry.path.trim()).map((entry) => stripEmpty({
    path: entry.path,
    windingRule: String(entry.windingRule ?? "NONZERO").toLowerCase(),
    transform: normalizeTransform(entry.transform),
    styleId: entry.styleId
  }));
}

function relativeFrame(node, absoluteFrame, parentAbsoluteFrame, isRoot) {
  if (!absoluteFrame) return null;
  if (isRoot) {
    return { x: 0, y: 0, width: round(node.size?.x ?? absoluteFrame.width), height: round(node.size?.y ?? absoluteFrame.height) };
  }
  const transform = node.relativeTransform;
  return {
    x: round(transform?.[0]?.[2] ?? absoluteFrame.x - (parentAbsoluteFrame?.x ?? 0)),
    y: round(transform?.[1]?.[2] ?? absoluteFrame.y - (parentAbsoluteFrame?.y ?? 0)),
    width: round(node.size?.x ?? absoluteFrame.width),
    height: round(node.size?.y ?? absoluteFrame.height)
  };
}

function normalizeSizing(value) {
  const mapping = { FILL: "fill", HUG: "hug", FIXED: "fixed" };
  return mapping[value] ?? "unspecified";
}

function normalizeAlignment(value) {
  const mapping = {
    MIN: "start",
    CENTER: "center",
    MAX: "end",
    SPACE_BETWEEN: "space-between",
    BASELINE: "baseline"
  };
  return mapping[value] ?? "unspecified";
}

function normalizeLayout(node) {
  // 子项可以有 Fill/Hug/min/max，而自身并不是 Auto Layout 容器。
  if (!node.layoutMode && !['layoutSizingHorizontal','layoutSizingVertical','layoutGrow','layoutAlign','layoutPositioning','minWidth','maxWidth','minHeight','maxHeight'].some(key=>node[key]!==undefined)) return null;
  return stripEmpty({
    type: node.layoutMode ? "stack" : "item",
    axis: node.layoutMode === "HORIZONTAL" ? "horizontal" : node.layoutMode === "VERTICAL" ? "vertical" : "none",
    gap: round(node.itemSpacing ?? 0),
    padding: {
      top: round(node.paddingTop ?? 0),
      right: round(node.paddingRight ?? 0),
      bottom: round(node.paddingBottom ?? 0),
      left: round(node.paddingLeft ?? 0)
    },
    primaryAlignment: normalizeAlignment(node.primaryAxisAlignItems),
    counterAlignment: normalizeAlignment(node.counterAxisAlignItems),
    horizontalSizing: normalizeSizing(node.layoutSizingHorizontal),
    verticalSizing: normalizeSizing(node.layoutSizingVertical),
    grow: round(node.layoutGrow ?? 0),
    alignSelf: node.layoutAlign?.toLowerCase(),
    positioning: node.layoutPositioning?.toLowerCase() ?? "auto",
    wrap: node.layoutWrap === "WRAP",
    minWidth: round(node.minWidth),
    maxWidth: round(node.maxWidth),
    minHeight: round(node.minHeight),
    maxHeight: round(node.maxHeight)
  });
}

function normalizeBorder(node) {
  const strokes = node.strokes ?? [];
  if (strokes.length === 0) return null;
  const individual = node.individualStrokeWeights;
  const all = round(node.strokeWeight ?? 0);
  const weights = individual
    ? {
        top: round(individual.top ?? 0),
        right: round(individual.right ?? 0),
        bottom: round(individual.bottom ?? 0),
        left: round(individual.left ?? 0)
      }
    : { top: all, right: all, bottom: all, left: all };
  const hasWeight = Object.values(weights).some((value) => value > 0);
  if (!hasWeight) return null;
  return {
    weights,
    placement: String(node.strokeAlign ?? "INSIDE").toLowerCase(),
    cap: node.strokeCap ? String(node.strokeCap).toLowerCase() : null,
    join: node.strokeJoin ? String(node.strokeJoin).toLowerCase() : null,
    dashPattern: Array.isArray(node.dashPattern) ? node.dashPattern.map((value) => round(value)) : null,
    paints: strokes.map(normalizePaint)
  };
}

function normalizeCornerRadius(node) {
  if (Array.isArray(node.rectangleCornerRadii)) {
    const [topLeft, topRight, bottomRight, bottomLeft] = node.rectangleCornerRadii;
    return {
      topLeft: round(topLeft),
      topRight: round(topRight),
      bottomRight: round(bottomRight),
      bottomLeft: round(bottomLeft)
    };
  }
  if (node.cornerRadius === undefined) return null;
  const value = round(node.cornerRadius);
  return { topLeft: value, topRight: value, bottomRight: value, bottomLeft: value };
}

function normalizeText(node, styles) {
  if (node.type !== "TEXT") return null;
  const style = node.style ?? {};
  const styleId = node.styles?.text ?? null;
  return stripEmpty({
    content: node.characters ?? "",
    case: style.textCase,
    decoration: style.textDecoration,
    fontFeatures: style.fontFeatures,
    styleId,
    styleName: styleId ? styles?.[styleId]?.name ?? null : null,
    font: {
      family: style.fontFamily,
      postScriptName: style.fontPostScriptName,
      style: style.fontStyle,
      weight: style.fontWeight,
      size: round(style.fontSize),
      lineHeight: round(style.lineHeightPx),
      letterSpacing: round(style.letterSpacing ?? 0),
      paragraphSpacing: round(style.paragraphSpacing ?? 0)
    },
    alignment: {
      horizontal: String(style.textAlignHorizontal ?? "LEFT").toLowerCase(),
      vertical: String(style.textAlignVertical ?? "TOP").toLowerCase()
    },
    resize: String(style.textAutoResize ?? "NONE").toLowerCase(),
    overflow: style.textTruncation === "ENDING" ? "ellipsis-end" : "clip",
    maximumLines: style.maxLines,
    lineTypes: node.lineTypes,
    characterStyleOverrides: node.characterStyleOverrides,
    styleOverrideTable: node.styleOverrideTable
  });
}

function normalizeAppearance(node) {
  return stripEmpty({
    opacity: round(node.opacity ?? 1, 4),
    blendMode: node.blendMode,
    clipsContent: node.clipsContent ?? false,
    fills: (node.fills ?? []).map(normalizePaint),
    border: normalizeBorder(node),
    cornerRadius: normalizeCornerRadius(node),
    cornerSmoothing: round(node.cornerSmoothing),
    effects: normalizeEffects(node.effects)
  });
}

function hasVisiblePaint(paints) {
  return (paints ?? []).some((paint) => paint.visible !== false);
}

function isCoverageRequired(node, isRoot) {
  if (!node.visibility.effective || node.type === "SLICE") return false;
  if (isRoot || node.type === "TEXT") return true;
  if (hasVisiblePaint(node.appearance?.fills)) return true;
  if (hasVisiblePaint(node.appearance?.border?.paints)) return true;
  if ((node.appearance?.effects ?? []).some((effect) => effect.visible !== false)) return true;
  return (node.children ?? []).filter((child) => child.visibility.effective).length === 0;
}

function normalizeNode(node, context, parentAbsoluteFrame, parentVisible, isRoot = false) {
  const declared = node.visible !== false;
  const effective = parentVisible && declared;
  const absoluteFrame = normalizeBox(node.absoluteBoundingBox);
  const normalized = {
    id: node.id,
    name: node.name ?? "",
    type: node.type ?? "UNKNOWN",
    visibility: { declared, effective },
    geometry: stripEmpty({
      frame: relativeFrame(node, absoluteFrame, parentAbsoluteFrame, isRoot),
      absoluteFrame,
      renderBounds: normalizeBox(node.absoluteRenderBounds),
      size: node.size ? { width: round(node.size.x), height: round(node.size.y) } : null,
      relativeTransform: normalizeTransform(node.relativeTransform),
      rotation: round(node.rotation ?? 0),
      paths: stripEmpty({
        fill: normalizePathGeometry(node.fillGeometry),
        stroke: normalizePathGeometry(node.strokeGeometry)
      }),
      booleanOperation: node.booleanOperation ? String(node.booleanOperation).toLowerCase() : null,
      isMask: node.isMask === true ? true : null,
      maskType: node.maskType ? String(node.maskType).toLowerCase() : null,
      vectorStyleOverrides: node.vectorStyleOverrides,
      arcData: node.arcData,
      pointCount: node.pointCount,
      innerRadius: node.innerRadius
    }),
    layout: normalizeLayout(node),
    constraints: node.constraints ?? null,
    appearance: normalizeAppearance(node),
    text: normalizeText(node, context.styles),
    component: stripEmpty({
      componentId: node.componentId,
      componentName: node.componentId ? context.components?.[node.componentId]?.name : null,
      properties: node.componentProperties,
      propertyReferences: node.componentPropertyReferences,
      exposedInstances: node.exposedInstances,
      overrides: node.overrides
    }),
    bindings: stripEmpty({
      variables: node.boundVariables,
      explicitVariableModes: node.explicitVariableModes,
      styles: node.styles,
      pluginData: node.pluginData,
      sharedPluginData: node.sharedPluginData
    }),
    interactions: node.interactions ?? [],
    children: []
  };
  normalized.children = (node.children ?? []).map((child) =>
    normalizeNode(child, context, absoluteFrame, effective, false)
  );
  normalized.coverageRequired = isCoverageRequired(normalized, isRoot);
  return stripEmpty(normalized);
}

function aiAppearance(appearance) {
  if (!appearance) return null;
  const compact = stripEmpty({
    opacity: appearance.opacity !== 1 ? appearance.opacity : null,
    clipsContent: appearance.clipsContent ? true : null,
    fills: appearance.fills?.map((paint) => stripEmpty({
      type: paint.type,
      visible: paint.visible === false ? false : null,
      blendMode: paint.blendMode !== "NORMAL" ? paint.blendMode : null,
      color: paint.color,
      stops: paint.stops,
      handles: paint.handles,
      transform: paint.transform,
      imageRef: paint.imageRef,
      imageTransform: normalizeTransform(paint.imageTransform),
      filters: paint.filters,
      scalingFactor: round(paint.scalingFactor),
      variableId: paint.variableId
    })),
    border: appearance.border,
    cornerRadius: appearance.cornerRadius,
    effects: appearance.effects
  });
  return Object.keys(compact).length ? compact : null;
}

function aiLayout(layout) {
  if (!layout) return null;
  const padding = layout.padding;
  const compact = stripEmpty({
    axis: layout.axis !== "none" ? layout.axis : null,
    wrap: layout.wrap ? true : null,
    gap: layout.gap !== 0 ? layout.gap : null,
    padding: padding && Object.values(padding).some((value) => value !== 0) ? padding : null,
    primaryAlignment: layout.primaryAlignment !== "unspecified" ? layout.primaryAlignment : null,
    counterAlignment: layout.counterAlignment !== "unspecified" ? layout.counterAlignment : null,
    horizontalSizing: layout.horizontalSizing !== "unspecified" ? layout.horizontalSizing : null,
    verticalSizing: layout.verticalSizing !== "unspecified" ? layout.verticalSizing : null,
    grow: layout.grow !== 0 ? layout.grow : null,
    alignSelf: layout.alignSelf,
    positioning: layout.positioning === "absolute" ? "absolute" : null,
    minWidth: layout.minWidth,
    maxWidth: layout.maxWidth,
    minHeight: layout.minHeight,
    maxHeight: layout.maxHeight
  });
  return Object.keys(compact).length ? compact : null;
}

function aiText(value) {
  if (!value) return null;
  return stripEmpty({
    content: value.content,
    styleId: value.styleId,
    styleName: value.styleName,
    font: value.font,
    alignment: value.alignment,
    resize: value.resize,
    overflow: value.overflow,
    maximumLines: value.maximumLines
  });
}

function toAiNode(node) {
  if (!node.visibility.effective) return null;
  return stripEmpty({
    id: node.id,
    name: node.name,
    type: node.type,
    coverageRequired: node.coverageRequired,
    frame: node.geometry?.frame,
    pathData: node.geometry?.paths ? stripEmpty({
      fillPathCount: node.geometry.paths.fill?.length,
      strokePathCount: node.geometry.paths.stroke?.length,
      booleanOperation: node.geometry.booleanOperation,
      isMask: node.geometry.isMask,
      maskType: node.geometry.maskType
    }) : null,
    layout: aiLayout(node.layout),
    constraints: node.constraints,
    interactions: node.interactions?.length ? node.interactions : null,
    appearance: aiAppearance(node.appearance),
    text: aiText(node.text),
    component: node.component ? {
      componentId: node.component.componentId,
      componentName: node.component.componentName,
      properties: node.component.properties,
      propertyReferences: node.component.propertyReferences
    } : null,
    sharedPluginData: node.bindings?.sharedPluginData,
    children: (node.children ?? []).map(toAiNode).filter(Boolean)
  });
}

export function normalizeFigmaResponse(raw, requestedFileKey, requestedNodeId) {
  const nodeId = normalizeNodeId(requestedNodeId);
  const nodeEntry = Object.entries(raw.nodes ?? {}).find(([key]) => normalizeNodeId(key) === nodeId)?.[1];
  if (!nodeEntry?.document) {
    throw new Error(`Figma response does not contain node ${nodeId}`);
  }
  const context = {
    styles: nodeEntry.styles ?? {},
    components: nodeEntry.components ?? {},
    componentSets: nodeEntry.componentSets ?? {}
  };
  const root = normalizeNode(nodeEntry.document, context, null, true, true);
  const requiredIds = [];
  let visibleCount = 0;
  let hiddenCount = 0;
  let nodeCount = 0;
  walkNode(root, (node) => {
    nodeCount += 1;
    if (node.visibility.effective) visibleCount += 1;
    else hiddenCount += 1;
    if (node.coverageRequired) requiredIds.push(node.id);
  });
  const source = {
    platform: "figma",
    fileKey: requestedFileKey,
    nodeId,
    nodeName: nodeEntry.document.name,
    fileName: raw.name,
    figmaVersion: String(raw.version ?? "unknown"),
    lastModified: raw.lastModified ?? null
  };
  const canonical = stripEmpty({
    schemaVersion: "canonical-figma-ir/v1",
    source,
    stats: { nodeCount, visibleCount, hiddenCount, coverageRequiredCount: requiredIds.length },
    dictionaries: {
      styles: context.styles,
      components: context.components,
      componentSets: context.componentSets
    },
    coverageRequiredIds: requiredIds,
    root
  });
  const ai = stripEmpty({
    schemaVersion: "canonical-figma-ai/v1",
    source,
    instructions: {
      factsImmutable: true,
      semanticOutputSchema: "semantic-ui-ast/v1",
      requiredSourceCoverage: "Every coverageRequiredId must be used, suppressed, or listed as unknown."
    },
    coverageRequiredIds: requiredIds,
    root: toAiNode(root)
  });
  return { canonical, ai };
}

export function validateCanonical(canonical) {
  const errors = [];
  if (canonical.schemaVersion !== "canonical-figma-ir/v1") errors.push("Unexpected schemaVersion");
  if (!canonical.source?.fileKey) errors.push("source.fileKey is required");
  if (!canonical.source?.nodeId) errors.push("source.nodeId is required");
  if (!canonical.root?.id) errors.push("root.id is required");
  const ids = new Set();
  if (canonical.root) {
    walkNode(canonical.root, (node) => {
      if (ids.has(node.id)) errors.push(`Duplicate node id: ${node.id}`);
      ids.add(node.id);
      if (node.visibility?.effective === undefined) errors.push(`Missing effective visibility: ${node.id}`);
      const frame = node.geometry?.frame;
      if (frame && (frame.width < 0 || frame.height < 0)) errors.push(`Negative frame size: ${node.id}`);
      for (const path of [...(node.geometry?.paths?.fill ?? []), ...(node.geometry?.paths?.stroke ?? [])]) {
        if (typeof path.path !== "string" || !path.path.trim()) errors.push(`Invalid vector path: ${node.id}`);
      }
    });
  }
  for (const id of canonical.coverageRequiredIds ?? []) {
    if (!ids.has(id)) errors.push(`coverageRequiredId is missing from tree: ${id}`);
  }
  return {
    schemaVersion: "canonical-report/v1",
    valid: errors.length === 0,
    errors,
    stats: canonical.stats ?? {}
  };
}
