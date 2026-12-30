#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  copyFile,
  ensureDir,
  fileSha256,
  indexCanonicalNodes,
  isFile,
  normalizeNodeId,
  parseArgs,
  readJson,
  readManifest,
  requireOption,
  round,
  safeNodeId,
  stripEmpty,
  updateManifest,
  writeJson,
  writeText
} from "./lib.mjs";
import { normalizeFigmaResponse, validateCanonical } from "./normalize.mjs";
import { reviewGeometry } from "./geometry-review.mjs";
import { candidatesFromSemantic } from "./assets.mjs";
import { buildProjectIndex, enrichSemantic, loadProjectConfig } from "./project.mjs";

import { readSnapshot } from "./snapshot.mjs";
import { adaptChromeRaw } from "./chrome-input.mjs";
import {measureTiming,timingOptions,setTimingScope,startAgentTiming,endAgentTiming,timingReport} from "./timing.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const skillDir = path.dirname(scriptDir);

function print(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function sanitizeVersion(value) {
  return String(value ?? "unknown").replace(/[^a-zA-Z0-9._-]/g, "-");
}

function defaultRunRoot(projectRoot, options) {
  return path.resolve(options["runs-root"] || path.join(projectRoot, ".figma-ui", "runs"));
}

export function prepare(options) {
  return measureTiming("prepare",()=>prepareInternal(options),timingOptions(options));
}

async function prepareInternal(options) {
  const projectRoot = path.resolve(options["project-root"] || process.cwd());
  let fileKey;
  let nodeId;
  let sourceUrl = null;
  let raw;
  let variables = null;
  const warnings = [];
  let snapshot = null;
  let chromeInput = null;
  if ([options.url, options.raw, options.snapshot].filter(Boolean).length !== 1) {
    throw new Error("prepare requires exactly one of --url, --raw, or --snapshot");
  }
  if (options.snapshot && ["golden", "file-key", "node-id", "skip-image", "skip-variables"].some(key => options[key] !== undefined)) {
    throw new Error("A snapshot supplies its own source, variables and golden; do not override them");
  }

  if (options.snapshot) {
    snapshot = readSnapshot(path.resolve(options.snapshot));
    ({ fileKey, nodeId, raw, variables } = snapshot);
    warnings.push(...snapshot.warnings);
  } else if (options.raw) {
    raw = readJson(path.resolve(options.raw));
    if (raw.clipboard && !raw.nodes) throw new Error("This is a Chrome debug report. Use the extension's 导出适配输入 JSON button for UI Skill input.");
    if (raw.chromeEvidence) {
      chromeInput = adaptChromeRaw(raw, {
        fileKey: options["file-key"], nodeId: options["node-id"],
        golden: options.golden ? path.resolve(options.golden) : null
      });
      ({ fileKey, nodeId, raw } = chromeInput);
      warnings.push(...chromeInput.warnings);
    } else {
      fileKey = options["file-key"] || raw.fileKey || "local-fixture";
      if(!options['node-id']&&Object.keys(raw.nodes??{}).length>1)throw new Error('Select one root with --node-id or use batch-prepare for joint analysis');
      nodeId = normalizeNodeId(options["node-id"] || Object.keys(raw.nodes ?? {})[0] || "");
      if (!nodeId) throw new Error("--node-id is required when the raw JSON has no nodes");
    }
  } else {
    throw new Error("prepare requires --url, --raw, or --snapshot");
  }

  const version = sanitizeVersion(raw.version ?? "unknown");
  const runDir = path.join(defaultRunRoot(projectRoot, options), fileKey, safeNodeId(nodeId), version);
  setTimingScope(runDir);
  ensureDir(runDir);
  const rawFile = path.join(runDir, "figma.raw.json");
  writeJson(rawFile, raw);
  if (chromeInput) writeJson(path.join(runDir, "chrome-source.json"), chromeInput.provenance);
  if (variables) writeJson(path.join(runDir, "figma.variables.json"), variables);

  const goldenFile = path.join(runDir, options.golden?.endsWith("@3x.png") ? "figma.golden@3x.png" : "figma.golden@2x.png");
  if (snapshot) {
    fs.writeFileSync(goldenFile, snapshot.png);
    writeJson(path.join(runDir, "snapshot-source.json"), snapshot.provenance);
  } else if (options.golden) {
    copyFile(path.resolve(options.golden), goldenFile);
  } else {
    warnings.push("No Figma golden image supplied; visual Critic must be explicitly skipped.");
  }

  const { canonical, ai } = measureTiming("canonical.normalize",()=>normalizeFigmaResponse(raw, fileKey, nodeId));
  const canonicalFile = path.join(runDir, "canonical.ir.json");
  const aiFile = path.join(runDir, "canonical.ai.json");
  writeJson(canonicalFile, canonical);
  writeJson(aiFile, ai);
  const canonicalReport = measureTiming("canonical.validate",()=>validateCanonical(canonical));
  writeJson(path.join(runDir, "canonical-report.json"), canonicalReport);
  if (!canonicalReport.valid) throw new Error(`Canonical validation failed: ${canonicalReport.errors.join("; ")}`);

  // 所有输入在标准化后进入同一检查，不依赖扩展是否提供诊断。
  const geometryReview = measureTiming("geometry.review",()=>reviewGeometry(canonical));
  writeJson(path.join(runDir, "geometry-review.json"), geometryReview);
  if (geometryReview.issues.length) {
    warnings.push(`Vector corner treatment requires review (${geometryReview.issues.length} node(s)): ${geometryReview.issues.map(issue => issue.sourceNodeId).join(", ")}; see geometry-review.json. Path baking is unknown; do not round automatically.`);
  }

  writeJson(path.join(runDir, "semantic.template.json"), {
    schemaVersion: "semantic-ui-ast/v1",
    source: canonical.source,
    root: null,
    suppressed: [],
    unknowns: []
  });

  updateManifest(runDir, {
    schemaVersion: "figma-ui-run/v1",
    stage: "prepared",
    projectRoot,
    runDir,
    source: { ...canonical.source, url: sourceUrl },
    inputHash: `sha256:${fileSha256(rawFile)}`,

    warnings,
    iterations: { semantic: 0, critic: 0 },
    artifacts: stripEmpty({
      raw: "figma.raw.json",
      snapshotSource: snapshot ? "snapshot-source.json" : null,
      chromeSource: chromeInput ? "chrome-source.json" : null,
      variables: variables ? "figma.variables.json" : null,
      golden: isFile(goldenFile) ? path.basename(goldenFile) : null,
      canonical: "canonical.ir.json",
      canonicalAi: "canonical.ai.json",
      canonicalReport: "canonical-report.json",
      geometryReview: "geometry-review.json",
      semanticTemplate: "semantic.template.json"
    })
  });
  return { ok: true, stage: "prepared", runDir, goldenAvailable: isFile(goldenFile), canonicalStats: canonical.stats, geometryReview: { status: geometryReview.status, issueCount: geometryReview.issues.length, report: "geometry-review.json" }, warnings };
}

function semanticNodes(root) {
  const result = [];
  function visit(node, parent = null) {
    if (!node || typeof node !== "object") return;
    result.push({ node, parent });
    for (const child of node.children ?? []) visit(child, node);
  }
  visit(root);
  return result;
}

export function validateSemanticDocument(semantic, canonical) {
  const errors = [];
  const warnings = [];
  if (semantic.schemaVersion !== "semantic-ui-ast/v1") errors.push("schemaVersion must be semantic-ui-ast/v1");
  if (!semantic.root) errors.push("root is required");
  if (semantic.source?.fileKey !== canonical.source.fileKey) errors.push("source.fileKey does not match Canonical IR");
  if (normalizeNodeId(semantic.source?.nodeId ?? "") !== canonical.source.nodeId) errors.push("source.nodeId does not match Canonical IR");
  const canonicalNodes = indexCanonicalNodes(canonical.root);
  const semanticIds = new Set();
  const usedSourceIds = new Set();
  const allowedKinds = new Set(["component", "container", "text", "image", "icon", "shape", "control", "metadata", "spacer", "unknown"]);
  const allowedContentKinds = new Set(["localized", "runtime", "literal", "none"]);

  for (const { node } of semanticNodes(semantic.root)) {
    if (!node.semanticId || typeof node.semanticId !== "string") errors.push("Every semantic node requires semanticId");
    else if (semanticIds.has(node.semanticId)) errors.push(`Duplicate semanticId: ${node.semanticId}`);
    else semanticIds.add(node.semanticId);
    if (!allowedKinds.has(node.kind)) errors.push(`Invalid kind for ${node.semanticId ?? "unknown"}`);
    if (!Array.isArray(node.sourceNodeIds) || node.sourceNodeIds.length === 0) errors.push(`sourceNodeIds required for ${node.semanticId ?? "unknown"}`);
    for (const sourceId of node.sourceNodeIds ?? []) {
      const source = canonicalNodes.get(sourceId);
      if (!source) errors.push(`Unknown source node ${sourceId} in ${node.semanticId}`);
      else if (!source.visibility?.effective) errors.push(`Hidden source node ${sourceId} used by ${node.semanticId}`);
      if (usedSourceIds.has(sourceId)) errors.push(`Source node used more than once: ${sourceId}`);
      usedSourceIds.add(sourceId);
    }
    if (node.primarySourceId && !(node.sourceNodeIds ?? []).includes(node.primarySourceId)) {
      errors.push(`primarySourceId must be included in sourceNodeIds for ${node.semanticId}`);
    }
    if (typeof node.confidence !== "number" || node.confidence < 0 || node.confidence > 1) errors.push(`confidence must be 0...1 for ${node.semanticId}`);
    if (!Array.isArray(node.evidence) || node.evidence.length === 0) errors.push(`evidence is required for ${node.semanticId}`);
    const primary = canonicalNodes.get(node.primarySourceId ?? node.sourceNodeIds?.[0]);
    if (primary?.type === "TEXT" && !allowedContentKinds.has(node.contentKind)) errors.push(`contentKind is required for text node ${node.semanticId}`);
  }

  const rootSources = new Set(semantic.root?.sourceNodeIds ?? []);
  if (!rootSources.has(canonical.root.id)) errors.push("Semantic root must reference the Canonical root node");

  const classified = new Map();
  for (const entry of semantic.suppressed ?? []) {
    if (!entry.sourceNodeId || !canonicalNodes.has(entry.sourceNodeId)) errors.push(`Invalid suppressed source node: ${entry.sourceNodeId}`);
    if (classified.has(entry.sourceNodeId) || usedSourceIds.has(entry.sourceNodeId)) errors.push(`Source node classified more than once: ${entry.sourceNodeId}`);
    classified.set(entry.sourceNodeId, "suppressed");
    if (!entry.reason) errors.push(`Suppression reason required: ${entry.sourceNodeId}`);
  }
  for (const entry of semantic.unknowns ?? []) {
    if (!entry.sourceNodeId || !canonicalNodes.has(entry.sourceNodeId)) errors.push(`Invalid unknown source node: ${entry.sourceNodeId}`);
    if (classified.has(entry.sourceNodeId) || usedSourceIds.has(entry.sourceNodeId)) errors.push(`Source node classified more than once: ${entry.sourceNodeId}`);
    classified.set(entry.sourceNodeId, "unknown");
    if (!entry.question) errors.push(`Unknown question required: ${entry.sourceNodeId}`);
  }
  const missingCoverage = (canonical.coverageRequiredIds ?? []).filter((id) => !usedSourceIds.has(id) && !classified.has(id));
  if (missingCoverage.length) errors.push(`Missing required source coverage: ${missingCoverage.join(", ")}`);
  if ((semantic.unknowns ?? []).length) warnings.push(`${semantic.unknowns.length} semantic unknown(s) require review`);
  return {
    schemaVersion: "semantic-report/v1",
    valid: errors.length === 0,
    status: errors.length ? "invalid" : warnings.length ? "needs_review" : "valid",
    errors,
    warnings,
    coverage: {
      required: canonical.coverageRequiredIds?.length ?? 0,
      used: [...usedSourceIds].filter((id) => canonical.coverageRequiredIds?.includes(id)).length,
      suppressed: [...classified.values()].filter((value) => value === "suppressed").length,
      unknown: [...classified.values()].filter((value) => value === "unknown").length,
      missing: missingCoverage
    }
  };
}

function unionBounds(nodes) {
  const frames = nodes.map((node) => node?.geometry?.absoluteFrame).filter(Boolean);
  if (!frames.length) return null;
  const left = Math.min(...frames.map((frame) => frame.x));
  const top = Math.min(...frames.map((frame) => frame.y));
  const right = Math.max(...frames.map((frame) => frame.x + frame.width));
  const bottom = Math.max(...frames.map((frame) => frame.y + frame.height));
  return { x: left, y: top, width: round(right - left), height: round(bottom - top) };
}

export function materializeSemantic(semantic, canonical) {
  const canonicalNodes = indexCanonicalNodes(canonical.root);
  function sourceFacts(source) {
    return stripEmpty({
      sourceNodeId: source.id,
      sourceName: source.name,
      sourceType: source.type,
      geometry: source.geometry,
      layout: source.layout,
      appearance: source.appearance,
      text: source.text,
      component: source.component,
      constraints: source.constraints
    });
  }
  function materialize(node, parentBounds = null) {
    const sources = (node.sourceNodeIds ?? []).map((id) => canonicalNodes.get(id)).filter(Boolean);
    const primary = canonicalNodes.get(node.primarySourceId) ?? sources[0] ?? null;
    const bounds = primary?.geometry?.absoluteFrame ?? unionBounds(sources);
    const frame = bounds ? {
      x: round(bounds.x - (parentBounds?.x ?? bounds.x)),
      y: round(bounds.y - (parentBounds?.y ?? bounds.y)),
      width: bounds.width,
      height: bounds.height
    } : null;
    return stripEmpty({
      semanticId: node.semanticId,
      role: node.role,
      kind: node.kind,
      componentBoundary: node.componentBoundary ?? false,
      contentKind: node.contentKind,
      dataBinding: node.dataBinding,
      confidence: node.confidence,
      evidence: node.evidence,
      sourceNodeIds: node.sourceNodeIds,
      primarySourceId: node.primarySourceId ?? primary?.id,
      facts: primary ? {
        sourceName: primary.name,
        sourceType: primary.type,
        frame,
        absoluteFrame: bounds,
        geometry: primary.geometry,
        layout: primary.layout,
        appearance: primary.appearance,
        text: primary.text,
        component: primary.component,
        constraints: primary.constraints
      } : { frame, absoluteFrame: bounds },
      sourceFacts: sources.length > 1 ? sources.map(sourceFacts) : null,
      children: (node.children ?? []).map((child) => materialize(child, bounds))
    });
  }
  return {
    schemaVersion: "semantic-ui-materialized/v1",
    source: canonical.source,
    status: (semantic.unknowns ?? []).length ? "needs_review" : "valid",
    root: materialize(semantic.root),
    suppressed: semantic.suppressed ?? [],
    unknowns: semantic.unknowns ?? []
  };
}

function validateSemantic(options) {
  const runDir = path.resolve(requireOption(options, "run-dir"));
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error("run-manifest.json not found");
  const attempts = (manifest.iterations?.semantic ?? 0) + 1;
  if (attempts > 2) throw new Error("Semantic validation attempt limit exceeded (2)");
  const canonical = readJson(path.join(runDir, "canonical.ir.json"));
  const semanticFile = path.join(runDir, "semantic.ui.json");
  if (!isFile(semanticFile)) throw new Error("semantic.ui.json not found; create it from canonical.ai.json first");
  const semantic = readJson(semanticFile);
  const report = measureTiming("semantic.validate",()=>validateSemanticDocument(semantic, canonical));
  writeJson(path.join(runDir, "semantic-report.json"), report);
  const artifacts = { semantic: "semantic.ui.json", semanticReport: "semantic-report.json" };
  if (report.valid) {
    writeJson(path.join(runDir, "semantic.materialized.json"), measureTiming("semantic.materialize",()=>materializeSemantic(semantic, canonical)));
    artifacts.semanticMaterialized = "semantic.materialized.json";
  }
  updateManifest(runDir, {
    stage: report.valid ? (report.status === "needs_review" ? "semantic_needs_review" : "semantic_validated") : "semantic_invalid",
    iterations: { semantic: attempts },
    artifacts
  });
  print({ ok: report.valid, stage: report.status, attempts, report: "semantic-report.json", errors: report.errors, warnings: report.warnings });
  if (!report.valid) process.exitCode = 2;
}

function validateCriticDocument(report, goldenAvailable) {
  const errors = [];
  if (report.schemaVersion !== "semantic-critic/v1") errors.push("schemaVersion must be semantic-critic/v1");
  if (!["pass", "revise", "skipped"].includes(report.verdict)) errors.push("verdict must be pass, revise, or skipped");
  if (!Array.isArray(report.issues)) errors.push("issues must be an array");
  if (report.verdict === "pass" && report.issues?.some((issue) => issue.severity === "error")) errors.push("pass verdict cannot contain error issues");
  if (goldenAvailable && report.verdict === "skipped") errors.push("Critic cannot be skipped when figma.golden@2x.png exists");
  if (!goldenAvailable && report.verdict !== "skipped") errors.push("Critic must be skipped when no golden image exists");
  if (report.verdict === "skipped" && !report.reason) errors.push("Skipped Critic requires reason");
  return { valid: errors.length === 0, errors };
}

function validateCritic(options) {
  const runDir = path.resolve(requireOption(options, "run-dir"));
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error("run-manifest.json not found");
  const iterations = (manifest.iterations?.critic ?? 0) + 1;
  if (iterations > 2) throw new Error("Critic iteration limit exceeded (2)");
  const reportFile = path.join(runDir, "critic-report.json");
  const goldenAvailable = !!manifest.artifacts.golden && isFile(path.join(runDir, manifest.artifacts.golden));
  if (!isFile(reportFile) && !goldenAvailable) {
    writeJson(reportFile, {
      schemaVersion: "semantic-critic/v1",
      iteration: iterations,
      verdict: "skipped",
      reason: "golden-unavailable",
      issues: [],
      summary: "The official Figma golden image is unavailable; visual semantic critique was not performed."
    });
  }
  if (!isFile(reportFile)) throw new Error("critic-report.json not found; AI Critic must create it from the official golden image");
  const report = readJson(reportFile);
  if (report.iteration !== iterations) throw new Error(`critic-report iteration must be ${iterations}`);
  const validation = validateCriticDocument(report, goldenAvailable);
  writeJson(path.join(runDir, "critic-validation.json"), {
    schemaVersion: "critic-validation/v1",
    ...validation,
    verdict: report.verdict,
    iteration: iterations
  });
  const stage = !validation.valid
    ? "critic_invalid"
    : report.verdict === "pass"
      ? "critic_passed"
      : report.verdict === "skipped"
        ? "critic_skipped"
        : "critic_revision_requested";
  updateManifest(runDir, {
    stage,
    iterations: { critic: iterations },
    artifacts: { criticReport: "critic-report.json", criticValidation: "critic-validation.json" }
  });
  print({ ok: validation.valid, stage, iteration: iterations, verdict: report.verdict, errors: validation.errors, issues: report.issues?.length ?? 0 });
  if (!validation.valid) process.exitCode = 2;
}

function enrich(options) {
  const runDir = path.resolve(requireOption(options, "run-dir"));
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error("run-manifest.json not found");
  const projectRoot = path.resolve(options["project-root"] || manifest.projectRoot || process.cwd());
  const semanticFile = path.join(runDir, "semantic.materialized.json");
  if (!isFile(semanticFile)) throw new Error("semantic.materialized.json not found; validate semantics first");
  const canonical = readJson(path.join(runDir, "canonical.ir.json"));
  const materialized = readJson(semanticFile);
  const config = loadProjectConfig(skillDir);
  const projectIndex = measureTiming("project.index",()=>buildProjectIndex(projectRoot, config));
  writeJson(path.join(runDir, "project.index.json"), projectIndex);
  const overrideFile = options.overrides
    ? path.resolve(options.overrides)
    : path.join(projectRoot, ".figma-ui", "binding-overrides.json");
  const overrides = isFile(overrideFile) ? readJson(overrideFile) : {};
  const { candidateReport, enriched: enrichedSpec } = measureTiming("project.resolve",()=>enrichSemantic(materialized, canonical, projectIndex, overrides));
  writeJson(path.join(runDir, "binding-candidates.json"), candidateReport);
  writeJson(path.join(runDir, "enriched.ui.json"), enrichedSpec);
  const assetCandidates = candidatesFromSemantic(canonical, materialized);
  writeJson(path.join(runDir, "asset-candidates.json"), assetCandidates);
  updateManifest(runDir, {
    stage: candidateReport.unresolved.length ? "binding_review" : "enriched",
    projectRoot,
    artifacts: {
      assetCandidates: "asset-candidates.json",
      projectIndex: "project.index.json",
      bindingCandidates: "binding-candidates.json",
      enriched: "enriched.ui.json"
    }
  });
  print({
    ok: true,
    stage: candidateReport.status,
    projectStats: projectIndex.stats,
    assetCandidateCount: assetCandidates.assets.length,
    warningCount: projectIndex.warnings.length,
    unresolvedCount: candidateReport.unresolved.length,
    unresolved: candidateReport.unresolved
  });
}

function finalize(options) {
  const runDir = path.resolve(requireOption(options, "run-dir"));
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error("run-manifest.json not found");
  const canonicalReport = readJson(path.join(runDir, "canonical-report.json"));
  const semanticReport = isFile(path.join(runDir, "semantic-report.json")) ? readJson(path.join(runDir, "semantic-report.json")) : null;
  const criticValidation = isFile(path.join(runDir, "critic-validation.json")) ? readJson(path.join(runDir, "critic-validation.json")) : null;
  const enriched = isFile(path.join(runDir, "enriched.ui.json")) ? readJson(path.join(runDir, "enriched.ui.json")) : null;
  // 旧运行目录也重新检查统一 IR；不信任采集端提示或过期的检查结果。
  const geometryReview = reviewGeometry(readJson(path.join(runDir, "canonical.ir.json")));
  writeJson(path.join(runDir, "geometry-review.json"), geometryReview);
  const blockers = [];
  if (!canonicalReport.valid) blockers.push("Canonical IR validation failed");
  if (!semanticReport?.valid) blockers.push("Semantic AST validation has not passed");
  if (!criticValidation?.valid || !["pass", "skipped"].includes(criticValidation?.verdict)) blockers.push("Visual Critic has not passed or been explicitly skipped");
  if (!enriched) blockers.push("Project enrichment has not run");
  const unresolved = enriched?.unresolved ?? [];
  const semanticUnknowns = isFile(path.join(runDir, "semantic.ui.json")) ? readJson(path.join(runDir, "semantic.ui.json")).unknowns ?? [] : [];
  const assetPlan = isFile(path.join(runDir, "asset-plan.json")) ? readJson(path.join(runDir, "asset-plan.json")) : null;
  const assetReviews = assetPlan ? assetPlan.items.filter(item => !["native", "reused", "imported"].includes(item.status) || (item.resource && [...item.resource.files,...(item.resource.metadata || [])].some(file => {
    try { return fileSha256(path.resolve(manifest.projectRoot, file.path)) !== file.sha256; } catch { return true; }
  }))) : [];
  if (assetPlan && assetPlan.inputHash !== manifest.inputHash) blockers.push("Asset plan does not match source input");
  const status = blockers.length || unresolved.length || semanticUnknowns.length || geometryReview.issues.length || assetReviews.length ? "needs_review" : "complete";
  const lines = [
    "# Figma UI Pipeline Report",
    "",
    `- Status: ${status}`,
    `- File key: ${manifest.source?.fileKey ?? "unknown"}`,
    `- Node ID: ${manifest.source?.nodeId ?? "unknown"}`,
    `- Figma version: ${manifest.source?.figmaVersion ?? "unknown"}`,
    `- Golden image: ${manifest.artifacts?.golden ? "available" : "unavailable"}`,
    `- Semantic attempts: ${manifest.iterations?.semantic ?? 0}`,
    `- Critic iterations: ${manifest.iterations?.critic ?? 0}`,
    `- Unresolved project mappings: ${unresolved.length}`,
    `- Semantic unknowns: ${semanticUnknowns.length}`,
    `- Geometry fidelity review items: ${geometryReview.issues.length}`
  ];
  if (blockers.length) {
    lines.push("", "## Blockers", "", ...blockers.map((item) => `- ${item}`));
  }
  if (unresolved.length) {
    lines.push("", "## Unresolved mappings", "");
    for (const item of unresolved) lines.push(`- ${item.semanticId}: ${item.category}${item.target ? ` (${item.target})` : ""} — ${item.status}`);
  }
  if (geometryReview.issues.length) {
    lines.push("", "## Geometry fidelity review", "", "These are implementation review items, not Canonical validity errors. Path baking remains unknown; inspect the source properties and avoid omitted or duplicate rounding.", "");
    for (const issue of geometryReview.issues) lines.push(`- ${issue.sourceNodeId} (${issue.sourceType}): ${issue.code}; radius=${JSON.stringify(issue.radiusValues)}, overrideRadius=${JSON.stringify(issue.overrideRadiusValues)}; ${issue.message}`);
  }
  if (assetPlan) {
    lines.push("", "## Native asset resolution", "", `- Asset decisions: ${assetPlan.items.length}`, `- Resource review items: ${assetReviews.length}`);
    for (const item of assetPlan.items) lines.push(`- ${item.semanticId || item.nodeId}: ${item.status}${item.resource ? " → " + item.resource.name : ""}${item.message ? " — " + item.message : ""}`);
  }
  if (semanticUnknowns.length) {
    lines.push("", "## Semantic unknowns", "", ...semanticUnknowns.map((item) => `- ${item.sourceNodeId}: ${item.question}`));
  }
  writeText(path.join(runDir, "final-report.md"), `${lines.join("\n")}\n`);
  updateManifest(runDir, { stage: status, artifacts: { finalReport: "final-report.md", geometryReview: "geometry-review.json" } });
  print({ ok: status === "complete", status, runDir, blockers, unresolvedCount: unresolved.length, semanticUnknownCount: semanticUnknowns.length, geometryReviewCount: geometryReview.issues.length, assetReviewCount: assetReviews.length, report: "final-report.md" });
}

function status(options) {
  const runDir = path.resolve(requireOption(options, "run-dir"));
  const manifest = readManifest(runDir);
  if (!manifest) throw new Error("run-manifest.json not found");
  print(manifest);
}

function usage(){ return {runtime:"workshop"} }
async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  if(command==="timing-start"){print(startAgentTiming(options));return;}
  if(command==="timing-end"){print(endAgentTiming(options));return;}
  if(command==="timings"){print(timingReport(options));return;}
  if(!command||["help","status"].includes(command))return executeCommand(command,options);
  return measureTiming("command."+command,()=>executeCommand(command,options),{...timingOptions(options),kind:"command",getOutcome:()=>process.exitCode?"error":"ok"});
}

async function executeCommand(command,options) {
  if(command?.startsWith('batch-')) {
    const {runBatchCommand}=await import('./page-batch.mjs');
    const result=await runBatchCommand(command,options);if(result.batchDir)setTimingScope(result.batchDir);print(result);if(!result.ok)process.exitCode=1;return;
  }
  switch (command) {
    case "prepare": {const result=await prepare(options);setTimingScope(result.runDir);print(result);break;}
    case "validate-semantic": validateSemantic(options); break;
    case "validate-critic": validateCritic(options); break;
    case "enrich": enrich(options); break;
    case "finalize": finalize(options); break;
    case "status": status(options); break;
    case "help":
    case undefined: print(usage()); break;
    default: throw new Error(`Unknown command: ${command}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    print({ ok: false, error: error.message });
    process.exitCode = 1;
  });
}
