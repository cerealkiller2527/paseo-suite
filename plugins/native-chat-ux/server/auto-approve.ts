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
  flags?: readonly string[];
  flagPatterns?: readonly RegExp[];
  positionals?: boolean;
}

// Only read-only git. Test runners, npm scripts, and npx all execute project
// code an agent may have just edited, so they always need a human. Flags are
// an allowlist because git accepts abbreviated long options (--outp=).
const SAFE_SHELL_RULES: readonly ShellRule[] = [
  {
    prefix: "git status",
    flags: ["--", "-s", "--short", "-b", "--branch", "-sb", "--porcelain"],
    positionals: true,
  },
  {
    prefix: "git diff",
    flags: [
      "--",
      "--cached",
      "--staged",
      "--stat",
      "--shortstat",
      "--numstat",
      "--name-only",
      "--name-status",
      "--check",
      "--no-color",
      "--no-ext-diff",
    ],
    flagPatterns: [/^-U\d+$/, /^--unified=\d+$/],
    positionals: true,
  },
  {
    prefix: "git log",
    flags: [
      "--",
      "-n",
      "-p",
      "--patch",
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
    positionals: true,
  },
];

// No quotes, escapes, globs, or "$": what we split on is exactly what the shell runs.
const SAFE_SHELL_TOKEN = /^[\w./:=@,+%^-][\w./:=@,+%^~-]*$/;

function isAllowedShellToken(token: string, rule: ShellRule): boolean {
  if (!SAFE_SHELL_TOKEN.test(token)) return false;
  if (!token.startsWith("-")) return rule.positionals === true;
  return (
    (rule.flags?.includes(token) ?? false) ||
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

function evaluatePathTool(
  rawPath: unknown,
  childCwd: string,
  roots: readonly string[],
  verb: string,
): ScopedAutoApproveDecision {
  if (typeof rawPath !== "string" || rawPath.trim().length === 0) {
    return { allow: false, reason: `Missing file path for ${verb} request.` };
  }
  const resolved = resolveTargetPath(rawPath, childCwd);
  if (!resolved) {
    return { allow: false, reason: `Unable to resolve path for ${verb}.` };
  }
  if (!isInsideAnyRoot(resolved.real, roots)) {
    return { allow: false, reason: `Path escapes allowed workspace roots: ${rawPath}` };
  }
  if (isBlockedPath(resolved.real) || isBlockedPath(resolved.lexical)) {
    return { allow: false, reason: `Sensitive or protected path blocked: ${rawPath}` };
  }
  return { allow: true, reason: `Allowed scoped ${verb} inside workspace roots.` };
}

function evaluateSearchTool(
  detail: Extract<NonNullable<AgentPermissionRequest["detail"]>, { type: "search" }>,
  childCwd: string,
  roots: readonly string[],
): ScopedAutoApproveDecision {
  if (detail.toolName === "web_search") {
    return { allow: false, reason: "Web search is outside scoped workspace auto-approve." };
  }

  const candidatePaths: string[] = [];
  if (Array.isArray(detail.filePaths)) {
    for (const p of detail.filePaths) {
      if (typeof p === "string" && p.trim().length > 0) {
        candidatePaths.push(p);
      }
    }
  }
  const extraRecord = detail as Record<string, unknown>;
  for (const field of ["filePath", "path"]) {
    const val = extraRecord[field];
    if (typeof val === "string" && val.trim().length > 0) {
      candidatePaths.push(val);
    }
  }

  for (const candidate of candidatePaths) {
    const decision = evaluatePathTool(candidate, childCwd, roots, "search");
    if (!decision.allow) return decision;
  }

  const resolvedCwd = resolveTargetPath(childCwd, childCwd);
  if (!resolvedCwd || !isInsideAnyRoot(resolvedCwd.real, roots)) {
    return { allow: false, reason: "Search working directory is outside allowed roots." };
  }

  if (detail.toolName === "glob") {
    const query = detail.query.trim();
    if (
      query.startsWith("/") ||
      query.startsWith("~") ||
      /(^|[\\/])\.\.([\\/]|$)/.test(query) ||
      isSensitiveFilename(path.basename(query))
    ) {
      return { allow: false, reason: "Glob pattern targets outside roots or sensitive files." };
    }
  }

  return { allow: true, reason: "Allowed scoped workspace search." };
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
      return evaluatePathTool(detail.filePath, childCwd, roots, "read");
    case "search":
      return evaluateSearchTool(detail, childCwd, roots);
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
