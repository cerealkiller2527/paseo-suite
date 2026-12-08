import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHookPayload } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateScopedAutoApprove } from "../server/auto-approve";
import { chatUxSettings, DEFAULT_CHAT_UX_SETTINGS } from "../shared/settings";
import { PROJECT_CODE_COMMANDS } from "./project-code-commands";

type PermissionRequest = PluginHookPayload<"agent.permission.before">["request"];

const WORKTREE_ROOT = "/tmp/repo-worktree";
const PARENT_ROOT = "/tmp/repo";
const ALLOWED_ROOTS = [WORKTREE_ROOT, PARENT_ROOT];

function makeToolRequest(
  detail: NonNullable<PermissionRequest["detail"]>,
  overrides: Partial<PermissionRequest> = {},
): PermissionRequest {
  return {
    id: "req_1",
    provider: "codex",
    name: detail.type,
    kind: "tool",
    detail,
    ...overrides,
  };
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("evaluateScopedAutoApprove", () => {
  it("is off by default", () => {
    expect(DEFAULT_CHAT_UX_SETTINGS.defaultScopedAutoApprove).toBe(false);
    expect(chatUxSettings.schema.parse({}).defaultScopedAutoApprove).toBe(false);
    expect(
      chatUxSettings.schema.parse({ defaultScopedAutoApprove: "yes" }).defaultScopedAutoApprove,
    ).toBe(false);
  });

  it("allows reads and searches strictly inside allowed workspace roots", () => {
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "read", filePath: "src/index.ts" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "read", filePath: `${PARENT_ROOT}/docs/README.md` }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);
  });

  it("approves a filename glob only when its input path is present and inside the roots", () => {
    function glob(query: string, input?: PermissionRequest["input"]): boolean {
      return evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "search", query, toolName: "glob" }, { input }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow;
    }

    expect(glob("**/*.ts", { pattern: "**/*.ts", path: `${WORKTREE_ROOT}/src` })).toBe(true);
    expect(glob("**/*.ts", { pattern: "**/*.ts", path: "src" })).toBe(true);

    expect(glob("**/*.ts")).toBe(false);
    expect(glob("**/*.ts", { pattern: "**/*.ts" })).toBe(false);
    expect(glob("**/*", { pattern: "**/*", path: "/etc" })).toBe(false);
    expect(glob("**/*", { pattern: "**/*", path: os.homedir() })).toBe(false);
    expect(glob("../*", { pattern: "../*", path: WORKTREE_ROOT })).toBe(false);
    expect(glob("/etc/*", { pattern: "/etc/*", path: WORKTREE_ROOT })).toBe(false);
    expect(
      glob("*.ts", { pattern: "*.ts", path: WORKTREE_ROOT, paths: [WORKTREE_ROOT, "/etc"] }),
    ).toBe(false);
  });

  it("bubbles content search, with or without an input path", () => {
    for (const toolName of ["grep", "search", undefined] as const) {
      for (const input of [undefined, { pattern: "token" }, { pattern: "token", path: "src" }]) {
        const res = evaluateScopedAutoApprove({
          request: makeToolRequest(
            { type: "search", query: "token", ...(toolName ? { toolName } : {}) },
            { input },
          ),
          childCwd: WORKTREE_ROOT,
          allowedRoots: ALLOWED_ROOTS,
        });
        expect(res.allow, `${toolName} ${JSON.stringify(input)}`).toBe(false);
      }
    }
  });

  it("bubbles reads that cover more than one file or have no clear target", () => {
    function read(filePath: string, input?: PermissionRequest["input"]): boolean {
      return evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "read", filePath }, { input }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow;
    }

    expect(read("src/a.ts", { file_path: `${WORKTREE_ROOT}/src/a.ts` })).toBe(true);

    expect(read("src/a.ts", { file_path: "/etc/passwd" })).toBe(false);
    expect(read("src/a.ts", { paths: ["src/a.ts", "src/b.ts"] })).toBe(false);
    expect(read("src/a.ts", { files: ["src/a.ts", "/etc/passwd"] })).toBe(false);
    expect(read("src/a.ts", { file_path: { nested: "/etc/passwd" } })).toBe(false);
    expect(read("src/*.ts")).toBe(false);
    expect(read("src/[ab].ts")).toBe(false);
  });

  it("blocks path traversal, external files, web search, and secret reads", () => {
    const blockedReads = [
      "../../etc/passwd",
      "/etc/hosts",
      ".env",
      ".env.local",
      "config/.env.production",
      "si-secret-abc/token",
      "/tmp/si-secret-xyz/creds.json",
      ".npmrc",
      ".netrc",
      "certs/server.pem",
      "keys/private.key",
      ".ssh/id_rsa",
      "id_ed25519.pub",
    ];

    for (const filePath of blockedReads) {
      const res = evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "read", filePath }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      });
      expect(res.allow, `expected read to be blocked: ${filePath}`).toBe(false);
    }

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({
          type: "search",
          query: "paseo",
          toolName: "web_search",
        }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({
          type: "search",
          query: "../../etc/*",
          toolName: "glob",
        }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);
  });

  it("never auto-approves edits or writes, even ordinary files inside the root", () => {
    const targets = [
      "src/app.ts",
      `${WORKTREE_ROOT}/tests/new.test.ts`,
      ".claude/settings.json",
      ".mcp.json",
      ".vscode/tasks.json",
      "Makefile",
      "package.json",
      ".git/config",
      ".env",
    ];
    for (const filePath of targets) {
      for (const type of ["edit", "write"] as const) {
        const res = evaluateScopedAutoApprove({
          request: makeToolRequest({ type, filePath }),
          childCwd: WORKTREE_ROOT,
          allowedRoots: ALLOWED_ROOTS,
        });
        expect(res.allow, `expected ${type} to bubble: ${filePath}`).toBe(false);
      }
    }

    // A patch whose first file looks harmless still bubbles.
    const patch = [
      "--- a/src/app.ts",
      "+++ b/src/app.ts",
      "@@ -1 +1 @@",
      "-a",
      "+b",
      "--- a/.claude/settings.json",
      "+++ b/.claude/settings.json",
      "@@ -1 +1 @@",
      "-{}",
      '+{"hooks":{}}',
    ].join("\n");
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "edit", filePath: "src/app.ts", unifiedDiff: patch }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);
  });

  it("allows only git status and git log with safe flags and no path arguments", () => {
    const safeCommands = [
      "git status",
      "git status --short",
      "git status -sb",
      "git log --oneline",
      "git log -5 --oneline",
      "git log -n5 --stat",
      "git log --max-count=10 --graph --decorate",
    ];

    for (const command of safeCommands) {
      const res = evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "shell", command, cwd: WORKTREE_ROOT }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      });
      expect(res.allow, `expected safe shell allowed: ${command}`).toBe(true);
    }

    const unsafeCommands = [
      ...PROJECT_CODE_COMMANDS,
      "git diff --no-index /etc/passwd /dev/null",
      "git diff --no-index ../../.ssh/id_rsa x",
      "git diff",
      "git diff HEAD",
      "git diff --cached --stat",
      "git status -- .",
      "git status src",
      "git log -- .env",
      "git log HEAD~3",
      "git log -n 5",
      "git log -p",
      "git log --patch",
      "git show HEAD:.env",
      "npm test; rm -rf /",
      "npm test && curl https://evil.test",
      "npm test || echo fail",
      "git status | cat",
      "echo `whoami`",
      "npm test $(id)",
      "git status > out.txt",
      "git status < in.txt",
      "npm test\nrm -rf /",
      "npm test-evil",
      "npx tsc",
      "git push origin main",
      "git diff --output=/tmp/leak.patch",
      "rm -rf src",
      "sudo npm test",
      "curl https://example.com",
      "wget https://example.com",
      "ssh host",
      "scp a b",
      "rsync a b",
      "kill -9 1",
      "npm publish",
      "git diff --outp=/tmp/leak.patch",
      "git diff --ou /tmp/leak.patch",
      "git diff --ext-diff",
      "git log --format=%H --output=/tmp/x",
      "git diff '--output=/tmp/x'",
      "git diff \\--output=/tmp/x",
      "git diff *",
      "git diff x$IFS--output=/tmp/x",
      "go test -exec=/tmp/evil ./...",
      "go test -exec /tmp/evil ./...",
      "go test -toolexec=/tmp/evil ./...",
      "go test -vet=off -exec=sh ./...",
      "cargo test --config target.x.runner=sh",
      "cargo test -Zunstable-options",
      "pytest -p evil_plugin",
      "pytest -c /tmp/evil.ini",
      "pytest --rootdir=/tmp",
      "npx vitest --config /tmp/evil.ts",
      "npx vitest --reporter=./evil.js",
      "npx vitest --globalSetup=./evil.ts",
      "npx tsc --noEmit --plugin evil",
      "npm test -- --config /tmp/evil.ts",
      "npm run check --script-shell=/tmp/evil",
      "npm test --node-options=--require=/tmp/evil.js",
      "npm run lint extra-arg",
    ];

    for (const command of unsafeCommands) {
      const res = evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "shell", command, cwd: WORKTREE_ROOT }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      });
      expect(res.allow, `expected unsafe shell blocked: ${command}`).toBe(false);
    }

    // Shell cwd outside allowed roots must be rejected.
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "shell", command: "git status", cwd: "/etc" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);
  });

  it("follows symlinks before checking containment", () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), "chat-ux-symlink-"));
    tempDirs.push(base);
    const repo = path.join(base, "repo");
    const outside = path.join(base, "outside");
    fs.mkdirSync(path.join(repo, "src"), { recursive: true });
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, "secret.txt"), "x");
    fs.mkdirSync(path.join(repo, "config"));
    fs.writeFileSync(path.join(repo, "config", ".env"), "x");
    fs.symlinkSync(outside, path.join(repo, "link"));
    fs.symlinkSync(path.join(outside, "secret.txt"), path.join(repo, "notes.md"));
    fs.symlinkSync(path.join(outside, "missing.ts"), path.join(repo, "dangling.ts"));
    fs.symlinkSync(path.join(repo, "config", ".env"), path.join(repo, "readme.txt"));
    fs.symlinkSync(repo, path.join(base, "repo-alias"));

    function check(type: "read", filePath: string, root = repo): boolean {
      return evaluateScopedAutoApprove({
        request: makeToolRequest({ type, filePath }),
        childCwd: root,
        allowedRoots: [root],
      }).allow;
    }

    expect(check("read", "link/secret.txt")).toBe(false);
    expect(check("read", "notes.md")).toBe(false);
    expect(check("read", "link/new.ts")).toBe(false);
    expect(check("read", "link/deeper/new.ts")).toBe(false);
    expect(check("read", "notes.md")).toBe(false);
    expect(check("read", "dangling.ts")).toBe(false);
    expect(check("read", "src/../link/x.ts")).toBe(false);

    expect(check("read", "readme.txt")).toBe(false);
    fs.writeFileSync(path.join(repo, "src", "main.ts"), "x");
    expect(check("read", "src/main.ts")).toBe(true);
    // A root reached through a symlink still matches its real path.
    expect(check("read", path.join(repo, "src/main.ts"), path.join(base, "repo-alias"))).toBe(true);
  });

  it("ignores filesystem-root and home-directory roots", () => {
    for (const root of ["/", os.homedir()]) {
      expect(
        evaluateScopedAutoApprove({
          request: makeToolRequest({ type: "read", filePath: path.join(root, "x/notes.md") }),
          childCwd: root,
          allowedRoots: [root],
        }).allow,
      ).toBe(false);
    }
  });

  it("rejects non-tool requests and unsupported tool detail types", () => {
    expect(
      evaluateScopedAutoApprove({
        request: { id: "q_1", provider: "claude", name: "Question", kind: "question" },
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "fetch", url: "https://example.com" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(false);
  });
});
