import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (!token.startsWith("--")) {
      throw new Error(`Unexpected argument: ${token}`);
    }
    const key = token.slice(2);
    const next = rest[index + 1];
    if (!next || next.startsWith("--")) {
      options[key] = true;
    } else {
      options[key] = next;
      index += 1;
    }
  }
  return { command, options };
}

export function requireOption(options, name) {
  const value = options[name];
  if (value === undefined || value === true || value === "") {
    throw new Error(`Missing required option --${name}`);
  }
  return value;
}

export function ensureDir(directory) {
  fs.mkdirSync(directory, { recursive: true });
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

export function readLooseJson(file) {
  const source = fs.readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "")
    .replace(/,\s*([}\]])/g, "$1");
  return JSON.parse(source);
}

export function deepSort(value) {
  if (Array.isArray(value)) {
    return value.map(deepSort);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort((left, right) => left.localeCompare(right))
        .map((key) => [key, deepSort(value[key])])
    );
  }
  return value;
}

export function writeJson(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, `${JSON.stringify(deepSort(value), null, 2)}\n`);
}

export function writeText(file, value) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, value);
}

export function copyFile(source, destination) {
  ensureDir(path.dirname(destination));
  fs.copyFileSync(source, destination);
}

export function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function fileSha256(file) {
  return sha256(fs.readFileSync(file));
}

export function round(value, precision = 3) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

export function stripEmpty(value) {
  if (Array.isArray(value)) {
    return value.map(stripEmpty);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .filter(([, child]) => child !== null && child !== undefined)
      .map(([key, child]) => [key, stripEmpty(child)])
      .filter(([, child]) => {
        if (Array.isArray(child)) return child.length > 0;
        if (child && typeof child === "object") return Object.keys(child).length > 0;
        return true;
      });
    return Object.fromEntries(entries);
  }
  return value;
}

export function normalizeNodeId(value) {
  const decoded = decodeURIComponent(String(value)).trim();
  if (/^\d+-\d+$/.test(decoded)) return decoded.replace("-", ":");
  return decoded;
}

export function safeNodeId(value) {
  return normalizeNodeId(value).replaceAll(":", "-").replaceAll("/", "-");
}

export function parseFigmaUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Input is not a valid URL");
  }
  if (!/(^|\.)figma\.com$/i.test(url.hostname)) {
    throw new Error("URL host must be figma.com");
  }
  const parts = url.pathname.split("/").filter(Boolean);
  const fileKindIndex = parts.findIndex((part) => ["design", "file", "board", "proto"].includes(part));
  const fileKey = fileKindIndex >= 0 ? parts[fileKindIndex + 1] : null;
  const rawNodeId = url.searchParams.get("node-id") ?? url.searchParams.get("node_id");
  if (!fileKey) throw new Error("Figma URL does not contain a file key");
  if (!rawNodeId) throw new Error("Figma URL does not contain node-id");
  return { fileKey, nodeId: normalizeNodeId(rawNodeId), url: url.toString() };
}

export function walkNode(node, visitor, ancestors = []) {
  visitor(node, ancestors);
  for (const child of node.children ?? []) {
    walkNode(child, visitor, [...ancestors, node]);
  }
}

export function flattenNode(root) {
  const result = [];
  walkNode(root, (node) => result.push(node));
  return result;
}

export function findCanonicalNode(root, id) {
  let result = null;
  walkNode(root, (node) => {
    if (node.id === id) result = node;
  });
  return result;
}

export function indexCanonicalNodes(root) {
  const result = new Map();
  walkNode(root, (node) => result.set(node.id, node));
  return result;
}

export function readManifest(runDir) {
  const file = path.join(runDir, "run-manifest.json");
  return fs.existsSync(file) ? readJson(file) : null;
}

export function updateManifest(runDir, patch) {
  const current = readManifest(runDir) ?? {};
  const next = {
    ...current,
    ...patch,
    artifacts: { ...(current.artifacts ?? {}), ...(patch.artifacts ?? {}) },
    iterations: { ...(current.iterations ?? {}), ...(patch.iterations ?? {}) },
    warnings: patch.warnings ?? current.warnings ?? []
  };
  writeJson(path.join(runDir, "run-manifest.json"), next);
  return next;
}

export function runRelative(runDir, file) {
  return path.relative(runDir, file) || path.basename(file);
}

export function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function listFiles(root, options = {}) {
  const excluded = new Set(options.excludedDirectories ?? []);
  const extensions = options.extensions ? new Set(options.extensions) : null;
  const result = [];
  function visit(directory) {
    if (!fs.existsSync(directory)) return;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith(".") && entry.name !== ".agents") continue;
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!excluded.has(entry.name)) visit(fullPath);
      } else if (!extensions || extensions.has(path.extname(entry.name))) {
        result.push(fullPath);
      }
    }
  }
  visit(root);
  return result.sort((left, right) => left.localeCompare(right));
}

export function rgbaFromHex(value) {
  if (typeof value !== "string") return null;
  const hex = value.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return {
      r: parseInt(hex.slice(0, 2), 16),
      g: parseInt(hex.slice(2, 4), 16),
      b: parseInt(hex.slice(4, 6), 16),
      a: 1
    };
  }
  if (/^[0-9a-fA-F]{8}$/.test(hex)) {
    return {
      a: round(parseInt(hex.slice(0, 2), 16) / 255, 4),
      r: parseInt(hex.slice(2, 4), 16),
      g: parseInt(hex.slice(4, 6), 16),
      b: parseInt(hex.slice(6, 8), 16)
    };
  }
  return null;
}

export function rgbaDistance(left, right) {
  if (!left || !right) return Number.POSITIVE_INFINITY;
  return Math.max(
    Math.abs(left.r - right.r) / 255,
    Math.abs(left.g - right.g) / 255,
    Math.abs(left.b - right.b) / 255,
    Math.abs((left.a ?? 1) - (right.a ?? 1))
  );
}

export function objectAtPath(value, dottedPath) {
  return dottedPath.split(".").reduce((current, key) => current?.[key], value);
}

export function unique(values) {
  return [...new Set(values)];
}
