import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHookPayload } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it } from "vitest";
import { evaluateScopedAutoApprove } from "../server/auto-approve";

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

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({
          type: "search",
          query: "useAgent",
          toolName: "grep",
          filePaths: ["src/client.tsx", `${PARENT_ROOT}/package.json`],
        }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);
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

  it("allows workspace edits/writes and rejects .git or secret/key paths", () => {
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "edit", filePath: "src/app.ts" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);

    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "write", filePath: `${WORKTREE_ROOT}/tests/new.test.ts` }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);

    // Dot-prefixed ordinary filenames inside root are allowed when not escaping root.
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "edit", filePath: "..notes.md" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);

    const blockedWrites = [
      WORKTREE_ROOT,
      "../outside/file.ts",
      "/tmp/other/file.ts",
      ".git/config",
      ".git/hooks/pre-commit",
      ".env",
      ".env.development",
      "si-secret-1/key.txt",
      "tls/cert.pem",
      "tls/priv.key",
      "id_rsa",
      "id_ed25519",
    ];

    for (const filePath of blockedWrites) {
      for (const type of ["edit", "write"] as const) {
        const res = evaluateScopedAutoApprove({
          request: makeToolRequest({ type, filePath }),
          childCwd: WORKTREE_ROOT,
          allowedRoots: ALLOWED_ROOTS,
        });
        expect(res.allow, `expected ${type} to be blocked: ${filePath}`).toBe(false);
      }
    }
  });

  it("blocks edits to files that control how test and check commands run", () => {
    const runnerFiles = [
      "package.json",
      "packages/app/package.json",
      ".npmrc",
      ".yarnrc.yml",
      ".pnpmfile.cjs",
      "vitest.config.ts",
      "vite.config.mjs",
      "vitest.workspace.ts",
      "jest.config.js",
      "tsconfig.json",
      "tsconfig.build.json",
      ".babelrc",
      "conftest.py",
      "tests/conftest.py",
      "pytest.ini",
      "pyproject.toml",
      "setup.cfg",
      "setup.py",
      "tox.ini",
      "sitecustomize.py",
      "Cargo.toml",
      "build.rs",
      ".cargo/config.toml",
      "go.mod",
      "go.work",
      ".husky/pre-commit",
      ".github/workflows/ci.yml",
      "node_modules/.bin/vitest",
      ".gitattributes",
    ];

    for (const filePath of runnerFiles) {
      for (const type of ["edit", "write"] as const) {
        const res = evaluateScopedAutoApprove({
          request: makeToolRequest({ type, filePath }),
          childCwd: WORKTREE_ROOT,
          allowedRoots: ALLOWED_ROOTS,
        });
        expect(res.allow, `expected ${type} to be blocked: ${filePath}`).toBe(false);
      }
    }

    // Reading them stays fine.
    expect(
      evaluateScopedAutoApprove({
        request: makeToolRequest({ type: "read", filePath: "package.json" }),
        childCwd: WORKTREE_ROOT,
        allowedRoots: ALLOWED_ROOTS,
      }).allow,
    ).toBe(true);
  });

  it("allows only safe test, lint, and read-only git commands without shell metacharacters", () => {
    const safeCommands = [
      "npm test",
      "npm test -- --run",
      "npm run test",
      "npm run check",
      "npm run lint",
      "npm run typecheck",
      "npx vitest run tests/a.test.ts",
      "npx tsc --noEmit",
      "pytest -q",
      "cargo test --lib",
      "go test ./...",
      "git status --short",
      "git diff HEAD",
      "git log -n 5 --oneline",
      "git log -3 --stat",
      "git diff --cached --stat",
      "git diff HEAD~1 -- src/app.ts",
      "git status -sb",
      "go test -v -race -count=1 ./pkg/...",
      "go test -run=TestFoo ./...",
      "pytest -q -x tests/test_app.py",
      "pytest -k smoke",
      "cargo test --workspace -- --nocapture",
      "npx vitest run src/a.test.ts",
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

    function check(type: "read" | "write" | "edit", filePath: string, root = repo): boolean {
      return evaluateScopedAutoApprove({
        request: makeToolRequest({ type, filePath }),
        childCwd: root,
        allowedRoots: [root],
      }).allow;
    }

    expect(check("read", "link/secret.txt")).toBe(false);
    expect(check("read", "notes.md")).toBe(false);
    expect(check("write", "link/new.ts")).toBe(false);
    expect(check("write", "link/deeper/new.ts")).toBe(false);
    expect(check("edit", "notes.md")).toBe(false);
    expect(check("write", "dangling.ts")).toBe(false);
    expect(check("write", "src/../link/x.ts")).toBe(false);

    expect(check("read", "readme.txt")).toBe(false);
    expect(check("write", "src/new.ts")).toBe(true);
    expect(check("write", "src/nested/new.ts")).toBe(true);
    // A root reached through a symlink still matches its real path.
    expect(check("write", path.join(repo, "src/new.ts"), path.join(base, "repo-alias"))).toBe(true);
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
