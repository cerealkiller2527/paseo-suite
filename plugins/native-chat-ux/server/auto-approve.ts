import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHookPayload } from "@getpaseo/plugin/server";

type AgentPermissionRequest = PluginHookPayload<"agent.permission.before">["request"];

export interface ScopedAutoApproveInput {
  request: AgentPermissionRequest;
  childCwd: string;
  allowedRoots: readonly string[];
}

export interface ScopedAutoApproveDecision {
  allow: boolean;
  reason: string;
}

interface ShellRule {
  prefix: string;
  flags: readonly string[];
  flagPatterns?: readonly RegExp[];
}

// Only git status and git log, flags from an allowlist (git accepts abbreviated
// long options like --outp=), and no positional args: a path or revision
// argument is how git diff --no-index and friends read files outside the root.
// Test runners and npm scripts run project code, so they always bubble.
const SAFE_SHELL_RULES: readonly ShellRule[] = [
  {
    prefix: "git status",
    flags: ["-s", "--short", "-b", "--branch", "-sb", "--porcelain"],
  },
  {
    prefix: "git log",
    flags: [
      "--oneline",
      "--stat",
      "--graph",
      "--decorate",
      "--all",
      "--name-only",
      "--name-status",
      "--no-merges",
      "--reverse",
      "--no-color",
    ],
    flagPatterns: [/^-n?\d+$/, /^--max-count=\d+$/],
  },
];

function isAllowedShellToken(token: string, rule: ShellRule): boolean {
  return (
    rule.flags.includes(token) ||
    (rule.flagPatterns?.some((pattern) => pattern.test(token)) ?? false)
  );
}

const SHELL_METACHARS = /[;\n\r\0|&`<>]|\$\(|\$\{/;

// Realpath the deepest existing ancestor so a symlinked directory cannot
// smuggle a not-yet-created file out of the workspace.
function realpathOrParent(target: string): string | null {
  try {
    return fs.realpathSync.native(target);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") return null;
  }
  try {
    fs.lstatSync(target);
    // The entry exists but cannot be resolved: a dangling symlink.
    return null;
  } catch {
    const parent = path.dirname(target);
    if (parent === target) return null;
    const realParent = realpathOrParent(parent);
    return realParent ? path.join(realParent, path.basename(target)) : null;
  }
}

interface ResolvedPath {
  lexical: string;
  real: string;
}

function resolveTargetPath(rawPath: string, baseCwd: string): ResolvedPath | null {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes("\0")) {
    return null;
  }
  // The OS resolves ".." after following symlinks, path.resolve does not.
  if (trimmed.split(/[\\/]+/).includes("..")) {
    return null;
  }
  if (!path.isAbsolute(trimmed) && (!baseCwd || !path.isAbsolute(baseCwd))) {
    return null;
  }
  const lexical = path.resolve(baseCwd, trimmed);
  const real = realpathOrParent(lexical);
  return real ? { lexical, real } : null;
}

function isBroadRoot(resolved: string): boolean {
  const home = path.resolve(os.homedir());
  return (
    resolved === path.parse(resolved).root ||
    resolved === home ||
    resolved === realpathOrParent(home)
  );
}

function normalizeRoots(allowedRoots: readonly string[]): string[] {
  const out: string[] = [];
  for (const root of allowedRoots) {
    const trimmed = root.trim();
    if (!trimmed || trimmed.includes("\0") || !path.isAbsolute(trimmed)) {
      continue;
    }
    const lexical = path.resolve(trimmed);
    const real = realpathOrParent(lexical);
    // A whole filesystem or home directory is never a workspace.
    if (!real || isBroadRoot(lexical) || isBroadRoot(real)) {
      continue;
    }
    if (!out.includes(real)) out.push(real);
  }
  return out;
}

function isInsideAnyRoot(resolvedPath: string, roots: readonly string[]): boolean {
  for (const root of roots) {
    const rel = path.relative(root, resolvedPath);
    if (
      rel === "" ||
      (rel !== ".." &&
        !rel.startsWith(`..${path.sep}`) &&
        !rel.startsWith("../") &&
        !path.isAbsolute(rel))
    ) {
      return true;
    }
  }
  return false;
}

function isSensitiveFilename(name: string): boolean {
  const lower = name.toLowerCase();
  if (lower.startsWith(".env")) return true;
  if (lower.startsWith("si-secret-")) return true;
  if (lower === ".npmrc" || lower === ".netrc") return true;
  if (/\.(pem|key|p12|pfx)$/i.test(lower)) return true;
  if (/^id_(rsa|ed25519|ecdsa|dsa)/i.test(lower)) return true;
  return false;
}

function isBlockedPath(resolvedPath: string): boolean {
  if (isSensitiveFilename(path.basename(resolvedPath))) {
    return true;
  }
  const allSegments = resolvedPath.split(/[\\/]+/).filter(Boolean);
  for (const segment of allSegments) {
    const lower = segment.toLowerCase();
    if (lower.startsWith("si-secret-") || lower === ".ssh") {
      return true;
    }
  }
  return false;
}

const INPUT_PATH_KEY = /path|file|dir|cwd/i;
const GLOB_CHARS = /[*?[\]{}]/;

// Every path the raw tool input names, or null when one is not a plain string.
function collectInputPaths(input: AgentPermissionRequest["input"]): string[] | null {
  const out: string[] = [];
  for (const [key, value] of Object.entries(input ?? {})) {
    if (!INPUT_PATH_KEY.test(key)) continue;
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item !== "string") return null;
      if (item.trim()) out.push(item);
    }
  }
  return out;
}

// All candidates must resolve to one real path inside the roots; anything
// covering several files or nothing we can pin down bubbles.
function evaluateSingleTarget(
  candidates: readonly string[],
  childCwd: string,
  roots: readonly string[],
  verb: string,
): ScopedAutoApproveDecision {
  let target: ResolvedPath | null = null;
  for (const candidate of candidates) {
    const resolved = resolveTargetPath(candidate, childCwd);
    if (!resolved || (target && resolved.real !== target.real)) {
      return { allow: false, reason: `The ${verb} request must name exactly one path.` };
    }
    if (isBlockedPath(resolved.lexical)) {
      return { allow: false, reason: `Sensitive path blocked: ${candidate}` };
    }
    target ??= resolved;
  }
  if (!target) {
    return { allow: false, reason: `Missing path for ${verb} request.` };
  }
  if (!isInsideAnyRoot(target.real, roots)) {
    return { allow: false, reason: `Path escapes allowed workspace roots: ${candidates[0]}` };
  }
  if (isBlockedPath(target.real)) {
    return { allow: false, reason: `Sensitive path blocked: ${candidates[0]}` };
  }
  return { allow: true, reason: `Allowed scoped ${verb} inside workspace roots.` };
}

function evaluateReadTool(
  request: AgentPermissionRequest,
  filePath: string,
  childCwd: string,
  roots: readonly string[],
): ScopedAutoApproveDecision {
  const inputPaths = collectInputPaths(request.input);
  if (!inputPaths || typeof filePath !== "string" || GLOB_CHARS.test(filePath)) {
    return { allow: false, reason: "Read target could not be pinned to one file." };
  }
  return evaluateSingleTarget([filePath, ...inputPaths], childCwd, roots, "read");
}

function evaluateSearchTool(
  request: AgentPermissionRequest,
  detail: Extract<NonNullable<AgentPermissionRequest["detail"]>, { type: "search" }>,
  childCwd: string,
  roots: readonly string[],
): ScopedAutoApproveDecision {
  // Content search reads every file under its path, .env included, and no
  // provider tells us it skips them. Only filename globs are auto-approved.
  if (detail.toolName !== "glob") {
    return { allow: false, reason: "Only filename globs are auto-approved." };
  }
  const query = detail.query.trim();
  if (
    query.startsWith("/") ||
    query.startsWith("~") ||
    /(^|[\\/])\.\.([\\/]|$)/.test(query) ||
    isSensitiveFilename(path.basename(query))
  ) {
    return { allow: false, reason: "Glob pattern targets outside roots or sensitive files." };
  }
  const inputPaths = collectInputPaths(request.input);
  if (!inputPaths || inputPaths.length === 0) {
    return { allow: false, reason: "Glob has no input path to check against the roots." };
  }
  return evaluateSingleTarget(inputPaths, childCwd, roots, "search");
}

function evaluateShellTool(
  detail: Extract<NonNullable<AgentPermissionRequest["detail"]>, { type: "shell" }>,
  childCwd: string,
  roots: readonly string[],
): ScopedAutoApproveDecision {
  const effectiveCwd = detail.cwd ?? childCwd;
  const resolvedCwd = resolveTargetPath(effectiveCwd, childCwd);
  if (!resolvedCwd || !isInsideAnyRoot(resolvedCwd.real, roots)) {
    return { allow: false, reason: "Shell working directory is outside allowed workspace roots." };
  }

  const rawCommand = detail.command;
  if (typeof rawCommand !== "string" || rawCommand.trim().length === 0) {
    return { allow: false, reason: "Missing shell command." };
  }
  if (SHELL_METACHARS.test(rawCommand)) {
    return { allow: false, reason: "Shell metacharacters or newlines are not auto-approved." };
  }

  const normalized = rawCommand.trim().replace(/[ \t]+/g, " ");
  const rule = SAFE_SHELL_RULES.find(
    (candidate) => normalized === candidate.prefix || normalized.startsWith(`${candidate.prefix} `),
  );
  if (!rule) {
    return { allow: false, reason: "Only read-only git commands are auto-approved." };
  }

  const args = normalized.slice(rule.prefix.length).split(" ").filter(Boolean);
  const badArg = args.find((arg) => !isAllowedShellToken(arg, rule));
  if (badArg !== undefined) {
    return {
      allow: false,
      reason: `Argument "${badArg}" is not on the safe list for ${rule.prefix}.`,
    };
  }

  return { allow: true, reason: `Allowed safe shell command (${rule.prefix}).` };
}

export function evaluateScopedAutoApprove(
  input: ScopedAutoApproveInput,
): ScopedAutoApproveDecision {
  const { request, childCwd, allowedRoots } = input;
  if (request.kind !== "tool") {
    return { allow: false, reason: `Request kind "${request.kind}" requires manual approval.` };
  }
  if (!request.detail) {
    return { allow: false, reason: "Missing tool call detail." };
  }

  const roots = normalizeRoots(allowedRoots);
  if (roots.length === 0) {
    return { allow: false, reason: "No valid allowed workspace roots." };
  }

  const detail = request.detail;
  switch (detail.type) {
    case "read":
      return evaluateReadTool(request, detail.filePath, childCwd, roots);
    case "search":
      return evaluateSearchTool(request, detail, childCwd, roots);
    case "shell":
      return evaluateShellTool(detail, childCwd, roots);
    // Edits and writes always bubble: every "safe file" list we tried leaked.
    default:
      return {
        allow: false,
        reason: `Tool type "${detail.type}" requires manual approval.`,
      };
  }
}
