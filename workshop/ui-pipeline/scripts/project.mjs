import fs from "node:fs";
import path from "node:path";
import {
  indexCanonicalNodes,
  listFiles,
  readJson,
  readLooseJson,
  rgbaDistance,
  rgbaFromHex,
  round,
  stripEmpty,
  unique
} from "./lib.mjs";

function relative(projectRoot, file) {
  return path.relative(projectRoot, file);
}

function readProjectFile(projectRoot, configuredPath) {
  const file = path.resolve(projectRoot, configuredPath);
  if (!fs.existsSync(file)) return null;
  return file;
}

function parseThemes(projectRoot, config) {
  const themes = {};
  const warnings = [];
  for (const configuredPath of config.themeFiles ?? []) {
    const file = readProjectFile(projectRoot, configuredPath);
    if (!file) {
      warnings.push(`Missing theme file: ${configuredPath}`);
      continue;
    }
    let document;
    try {
      document = readLooseJson(file);
    } catch (error) {
      warnings.push(`Invalid theme file ${configuredPath}: ${error.message}`);
      continue;
    }
    const themeName = path.basename(file, path.extname(file));
    themes[themeName] = { source: relative(projectRoot, file), modes: {} };
    for (const [mode, tokens] of Object.entries(document)) {
      if (!tokens || typeof tokens !== "object") continue;
      themes[themeName].modes[mode] = {};
      for (const [key, value] of Object.entries(tokens)) {
        const rgba = rgbaFromHex(value);
        if (!rgba) continue;
        themes[themeName].modes[mode][key] = { raw: value, rgba };
      }
    }
  }
  return { themes, warnings };
}

function fontTarget(mapName) {
  if (/^mac/i.test(mapName)) return { platform: "macOS", locale: "any" };
  if (/^cn/i.test(mapName)) return { platform: "iOS", locale: "zh" };
  if (/^en/i.test(mapName)) return { platform: "iOS", locale: "en" };
  return { platform: "unknown", locale: "any" };
}

function parseFontMaps(projectRoot, config) {
  const fonts = {};
  const warnings = [];
  for (const configuredPath of config.fontFiles ?? []) {
    const file = readProjectFile(projectRoot, configuredPath);
    if (!file) {
      warnings.push(`Missing font file: ${configuredPath}`);
      continue;
    }
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    let mapName = null;
    let currentKey = null;
    for (const line of lines) {
      const mapMatch = line.match(/^\s*let\s+(\w*FontMap)\b/);
      if (mapMatch) {
        mapName = mapMatch[1];
        currentKey = null;
        continue;
      }
      if (!mapName) continue;
      const keyMatch = line.match(/^\s*"([^"]+)"\s*:\s*\[/);
      if (keyMatch) {
        currentKey = keyMatch[1];
        const target = fontTarget(mapName);
        fonts[currentKey] ??= { key: currentKey, variants: [] };
        fonts[currentKey].variants.push({
          mapName,
          platform: target.platform,
          locale: target.locale,
          source: relative(projectRoot, file),
          ladder: []
        });
      }
      if (currentKey) {
        const pairs = [...line.matchAll(/\((\d+)\s*,\s*(\d+)\)/g)].map((match) => ({
          size: Number(match[1]),
          lineHeight: Number(match[2])
        }));
        const variants = fonts[currentKey]?.variants;
        if (pairs.length && variants?.length) variants[variants.length - 1].ladder.push(...pairs);
        if (line.includes("]")) currentKey = null;
      }
      if (/^\s*]\s*$/.test(line) && !currentKey) mapName = null;
    }
  }
  for (const entry of Object.values(fonts)) {
    const seen = new Set();
    entry.variants = entry.variants.filter((variant) => {
      const signature = `${variant.mapName}:${variant.source}`;
      if (seen.has(signature)) return false;
      seen.add(signature);
      return true;
    });
  }
  return { fonts, warnings };
}

function parseLocalizations(projectRoot, config) {
  const byKey = {};
  const byValue = {};
  const warnings = [];
  for (const configuredPath of config.localizationFiles ?? []) {
    const file = readProjectFile(projectRoot, configuredPath);
    if (!file) {
      warnings.push(`Missing localization file: ${configuredPath}`);
      continue;
    }
    let document;
    try {
      document = readLooseJson(file);
    } catch (error) {
      warnings.push(`Invalid localization file ${configuredPath}: ${error.message}`);
      continue;
    }
    const values = document.data && typeof document.data === "object" ? document.data : document;
    for (const [key, value] of Object.entries(values)) {
      if (typeof value !== "string") continue;
      byKey[key] ??= [];
      byKey[key].push({ value, source: relative(projectRoot, file) });
      byValue[value] ??= [];
      byValue[value].push({ key, source: relative(projectRoot, file) });
    }
  }
  return { byKey, byValue, warnings };
}

function increment(record, key) {
  if (!key) return;
  record[key] = (record[key] ?? 0) + 1;
}

function scanUsage(projectRoot, config) {
  const usage = { localization: {}, theme: {}, font: {} };
  const excludedDirectories = config.excludeDirectories ?? ["Pods", ".git", ".figma-ui", "build", "DerivedData"];
  for (const configuredRoot of config.sourceRoots ?? []) {
    const sourceRoot = path.resolve(projectRoot, configuredRoot);
    for (const file of listFiles(sourceRoot, { extensions: [".swift"], excludedDirectories })) {
      const source = fs.readFileSync(file, "utf8");
      for (const match of source.matchAll(/(?:NSLocalizedString\s*\(\s*|String\s*\(\s*localized\s*:\s*)"([^"]+)"/g)) increment(usage.localization, match[1]);
      for (const match of source.matchAll(/\.color\s*\([^\n]*?name\s*:\s*"([^"]+)"/g)) increment(usage.theme, match[1]);
      for (const match of source.matchAll(/\.font\s*\(\s*key\s*:\s*"([^"]+)"/g)) increment(usage.font, match[1]);
    }
  }
  return usage;
}

export function buildProjectIndex(projectRoot, config) {
  const themeResult = parseThemes(projectRoot, config);
  const fontResult = parseFontMaps(projectRoot, config);
  const localizationResult = parseLocalizations(projectRoot, config);
  const usage = scanUsage(projectRoot, config);
  const warnings = [
    ...themeResult.warnings,
    ...fontResult.warnings,
    ...localizationResult.warnings
  ];
  return {
    schemaVersion: "project-ui-index/v1",
    project: {
      root: projectRoot,
      defaultTheme: config.defaultTheme,
      defaultPlatform: config.defaultPlatform
    },
    themes: themeResult.themes,
    fonts: fontResult.fonts,
    localization: {
      byKey: localizationResult.byKey,
      byValue: localizationResult.byValue
    },
    usage,
    warnings,
    stats: {
      themeCount: Object.keys(themeResult.themes).length,
      fontKeyCount: Object.keys(fontResult.fonts).length,
      localizationKeyCount: Object.keys(localizationResult.byKey).length
    }
  };
}

function flattenSemantic(root) {
  const result = [];
  function visit(node) {
    result.push(node);
    for (const child of node.children ?? []) visit(child);
  }
  if (root) visit(root);
  return result;
}

function recognizedSharedBindings(value, result = {}) {
  if (value === null || value === undefined) return result;
  if (typeof value === "string") {
    try {
      return recognizedSharedBindings(JSON.parse(value), result);
    } catch {
      return result;
    }
  }
  if (Array.isArray(value)) {
    for (const item of value) recognizedSharedBindings(item, result);
    return result;
  }
  if (typeof value !== "object") return result;
  for (const [key, child] of Object.entries(value)) {
    const lowered = key.toLowerCase();
    if (["localizationkey", "i18nkey", "translationkey"].includes(lowered) && typeof child === "string") result.localizationKey = child;
    else if (["themekey", "colorkey"].includes(lowered) && typeof child === "string") result.themeKey = child;
    else if (lowered === "fontkey" && typeof child === "string") result.fontKey = child;
    else if (lowered === "databinding" && typeof child === "string") result.dataBinding = child;
    else recognizedSharedBindings(child, result);
  }
  return result;
}

function themePreference(sourceNode, target, key) {
  if (sourceNode.type === "TEXT") {
    if (key.startsWith("Text_")) return 3;
    if (key.startsWith("Brand_")) return 2;
  }
  if (target.startsWith("border")) {
    if (key.startsWith("Brand_") || key.startsWith("Normal_")) return 3;
  }
  if (target.startsWith("fill")) {
    if (key.startsWith("Backgrounds_") || key.startsWith("Fill_")) return 3;
    if (key.startsWith("Brand_")) return 2;
  }
  return 1;
}

function themeCandidates(sourceNode, target, paint, projectIndex, pluginBinding, override) {
  const color = paint?.color?.rgba;
  if (!color) return { status: "not_applicable", candidates: [] };
  const themeName = projectIndex.project.defaultTheme;
  const theme = projectIndex.themes?.[themeName];
  const grouped = new Map();
  for (const [mode, tokens] of Object.entries(theme?.modes ?? {})) {
    for (const [key, token] of Object.entries(tokens)) {
      const distance = rgbaDistance(color, token.rgba);
      if (distance > 0.012) continue;
      const current = grouped.get(key) ?? { key, theme: themeName, matchedModes: [], maxDistance: 0 };
      current.matchedModes.push(mode);
      current.maxDistance = Math.max(current.maxDistance, round(distance, 4));
      grouped.set(key, current);
    }
  }
  let candidates = [...grouped.values()].map((candidate) => ({
    ...candidate,
    usageCount: projectIndex.usage.theme[candidate.key] ?? 0,
    preference: themePreference(sourceNode, target, candidate.key)
  }));
  candidates.sort((left, right) =>
    right.preference - left.preference ||
    right.matchedModes.length - left.matchedModes.length ||
    right.usageCount - left.usageCount ||
    left.key.localeCompare(right.key)
  );
  const forced = override ?? pluginBinding;
  if (forced) {
    return {
      status: "resolved",
      selected: { key: forced, theme: themeName, confidence: override ? 1 : 0.99, evidence: override ? "confirmed-override" : "shared-plugin-data" },
      candidates
    };
  }
  if (candidates.length === 1 || (candidates[0] && candidates[1] && candidates[0].preference > candidates[1].preference)) {
    return {
      status: "resolved",
      selected: { key: candidates[0].key, theme: themeName, confidence: candidates.length === 1 ? 0.92 : 0.88, evidence: "exact-rgba-project-match" },
      candidates
    };
  }
  return { status: candidates.length ? "needs_review" : "unresolved", candidates };
}

function fontBinding(sourceNode, projectIndex, pluginBinding, override) {
  if (!sourceNode.text) return { status: "not_applicable", candidates: [] };
  const styleName = sourceNode.text.styleName ?? "";
  const inferredKey = styleName.includes("/") ? styleName.split("/").at(-1) : null;
  const forced = override ?? pluginBinding;
  if (forced) {
    return {
      status: "resolved",
      selected: { key: forced, weight: sourceNode.text.font?.weight, confidence: override ? 1 : 0.99, evidence: override ? "confirmed-override" : "shared-plugin-data" },
      candidates: []
    };
  }
  const candidates = [];
  if (inferredKey && projectIndex.fonts[inferredKey]) {
    candidates.push({
      key: inferredKey,
      variants: projectIndex.fonts[inferredKey].variants,
      usageCount: projectIndex.usage.font[inferredKey] ?? 0
    });
  }
  if (candidates.length === 1) {
    return {
      status: "resolved",
      selected: { key: candidates[0].key, weight: sourceNode.text.font?.weight, confidence: 0.98, evidence: "figma-style-name-project-key" },
      candidates
    };
  }
  return { status: candidates.length ? "needs_review" : "unresolved", candidates };
}

function localizationBinding(semanticNode, sourceNode, projectIndex, pluginBinding, override) {
  if (!sourceNode.text || semanticNode.contentKind !== "localized") {
    return { status: "not_applicable", candidates: [] };
  }
  const content = sourceNode.text.content ?? "";
  const candidates = (projectIndex.localization.byValue[content] ?? []).map((candidate) => ({
    ...candidate,
    usageCount: projectIndex.usage.localization[candidate.key] ?? 0
  })).sort((left, right) => right.usageCount - left.usageCount || left.key.localeCompare(right.key));
  const forced = override ?? pluginBinding;
  if (forced) {
    return {
      status: "resolved",
      selected: { key: forced, confidence: override ? 1 : 0.99, evidence: override ? "confirmed-override" : "shared-plugin-data" },
      candidates
    };
  }
  if (candidates.length === 1) {
    return {
      status: "resolved",
      selected: { key: candidates[0].key, confidence: 0.9, evidence: "unique-exact-localization-value" },
      candidates
    };
  }
  return { status: candidates.length ? "needs_review" : "unresolved", candidates };
}

function collectSolidPaintTargets(sourceNode) {
  const result = [];
  for (const [index, paint] of (sourceNode.appearance?.fills ?? []).entries()) {
    if (paint.type === "solid" && paint.visible !== false) result.push({ target: `fill.${index}`, paint });
  }
  for (const [index, paint] of (sourceNode.appearance?.border?.paints ?? []).entries()) {
    if (paint.type === "solid" && paint.visible !== false) result.push({ target: `border.${index}`, paint });
  }
  return result;
}

export function enrichSemantic(materialized, canonical, projectIndex, overrides = {}) {
  const canonicalNodes = indexCanonicalNodes(canonical.root);
  const bySemanticId = overrides.bySemanticId ?? {};
  const bindings = {};
  const unresolved = [];
  for (const semanticNode of flattenSemantic(materialized.root)) {
    const sourceId = semanticNode.primarySourceId ?? semanticNode.sourceNodeIds?.[0];
    const sourceNode = canonicalNodes.get(sourceId);
    if (!sourceNode) continue;
    const shared = recognizedSharedBindings(sourceNode.bindings?.sharedPluginData);
    const override = bySemanticId[semanticNode.semanticId] ?? {};
    const entry = {
      sourceNodeId: sourceId,
      font: fontBinding(sourceNode, projectIndex, shared.fontKey, override.fontKey),
      localization: localizationBinding(semanticNode, sourceNode, projectIndex, shared.localizationKey, override.localizationKey),
      dataBinding: override.dataBinding ?? shared.dataBinding ?? semanticNode.dataBinding ?? null,
      themes: {}
    };
    for (const { target, paint } of collectSolidPaintTargets(sourceNode)) {
      entry.themes[target] = themeCandidates(
        sourceNode,
        target,
        paint,
        projectIndex,
        shared.themeKey,
        override.themeKeys?.[target] ?? override.themeKey
      );
    }
    bindings[semanticNode.semanticId] = stripEmpty(entry);
    for (const [category, binding] of [["font", entry.font], ["localization", entry.localization]]) {
      if (["needs_review", "unresolved"].includes(binding.status)) {
        unresolved.push({ semanticId: semanticNode.semanticId, category, status: binding.status, candidates: binding.candidates });
      }
    }
    for (const [target, binding] of Object.entries(entry.themes)) {
      if (["needs_review", "unresolved"].includes(binding.status)) {
        unresolved.push({ semanticId: semanticNode.semanticId, category: "theme", target, status: binding.status, candidates: binding.candidates });
      }
    }
  }
  const candidateReport = {
    schemaVersion: "project-binding-candidates/v1",
    status: unresolved.length ? "needs_review" : "resolved",
    bindings,
    unresolved
  };
  const enriched = {
    schemaVersion: "enriched-ui-spec/v1",
    source: materialized.source,
    status: unresolved.length ? "needs_review" : "complete",
    root: materialized.root,
    projectBindings: bindings,
    unresolved
  };
  return { candidateReport, enriched };
}

export function loadProjectConfig(skillDir) {
  return readJson(path.join(skillDir, "references", "project-config.json"));
}
