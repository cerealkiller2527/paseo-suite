import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHandlerContext, PluginHookAgent } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineageRegistry } from "../server/lineage";
import { ChatUxOrchestrator } from "../server/orchestrator";
import { flushPersistedWrites } from "../server/persist";
import type { ChatUxStreamEvent } from "../shared/contracts";
import { PROJECT_CODE_COMMANDS } from "./project-code-commands";

type PaseoApi = PluginHandlerContext["paseo"];

const tempDirs: string[] = [];
const prevPaseoHome = process.env.PASEO_HOME;
const prevPaseoCli = process.env.PASEO_CLI;

function useTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-ux-lineage-"));
  tempDirs.push(dir);
  process.env.PASEO_HOME = dir;
  return dir;
}

afterEach(async () => {
  await flushPersistedWrites();
  if (prevPaseoHome === undefined) {
    delete process.env.PASEO_HOME;
  } else {
    process.env.PASEO_HOME = prevPaseoHome;
  }
  if (prevPaseoCli === undefined) {
    delete process.env.PASEO_CLI;
  } else {
    process.env.PASEO_CLI = prevPaseoCli;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeTempDir(prefix: string): string {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  tempDirs.push(dir);
  return dir;
}

function git(cwd: string, ...args: string[]): void {
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
    stdio: "ignore",
  });
}

function readRequest(id: string, filePath: string) {
  return {
    id,
    provider: "codex",
    name: "read",
    kind: "tool" as const,
    detail: { type: "read" as const, filePath },
  };
}

function makeHookAgent(
  id: string,
  parentAgentId: string | null,
  provider: string,
  cwd: string,
): PluginHookAgent {
  return {
    id,
    workspaceId: `wks_${id}`,
    parentAgentId,
    provider,
    cwd,
    title: `${provider}:${id}`,
    background: false,
    metadata: {},
  };
}

function createMockPaseo(
  options: {
    entries?: Array<{
      agent: {
        id: string;
        workspaceId?: string;
        parentAgentId?: string | null;
        provider: string;
        title: string | null;
        status: "initializing" | "idle" | "running" | "error" | "closed";
        cwd: string;
        labels?: Record<string, string>;
        pendingPermissions?: Array<{ id: string }>;
      };
    }>;
    timelineEntries?: Array<{
      item: {
        type: "tool_call";
        callId: string;
        name: string;
        status: "running" | "completed" | "failed" | "canceled";
        error: null;
        detail: { type: "sub_agent"; subAgentType?: string; description?: string };
      };
    }>;
    timelineError?: boolean;
    respondReject?: boolean;
  } = {},
) {
  const respondCalls: Array<{ agentId: string; requestId: string; response: unknown }> = [];

  const paseo = {
    agents: {
      list: vi.fn().mockResolvedValue({ entries: options.entries ?? [] }),
      ref: vi.fn((agentId: string) => ({
        respondToPermission: vi.fn(async (input: { requestId: string; response: unknown }) => {
          if (options.respondReject) {
            throw new Error("permission expired");
          }
          respondCalls.push({ agentId, ...input });
        }),
        timeline: {
          refetch: options.timelineError
            ? vi.fn().mockRejectedValue(new Error("timeline unavailable"))
            : vi.fn().mockResolvedValue({ entries: options.timelineEntries ?? [] }),
        },
      })),
    },
  } as unknown as PaseoApi;

  return { paseo, respondCalls };
}

describe("LineageRegistry", () => {
  it("resolves multi-level cross-provider trees, timeline subagents, and guards cycles", async () => {
    const lineage = new LineageRegistry();
    lineage.seedFromEntries([
      {
        agent: {
          id: "root_claude",
          provider: "claude",
          title: "Main",
          status: "running",
          cwd: "/tmp/repo",
          labels: {},
        },
      },
      {
        agent: {
          id: "child_codex",
          provider: "codex",
          title: "Codex Worker",
          status: "running",
          cwd: "/tmp/repo-wt1",
          labels: { "paseo.parent-agent-id": "root_claude" },
        },
      },
      {
        agent: {
          id: "grandchild_agy",
          parentAgentId: "child_codex",
          provider: "antigravity",
          title: "AGY Verifier",
          status: "idle",
          cwd: "/tmp/repo-wt2",
        },
      },
    ]);

    expect(lineage.getRootParentId("grandchild_agy")).toBe("root_claude");

    const descendants = lineage.listDescendants("root_claude");
    expect(descendants.map((d) => [d.id, d.depth])).toEqual([
      ["child_codex", 1],
      ["grandchild_agy", 2],
    ]);

    // Cycle guard terminates cleanly.
    lineage.seedFromEntries([
      {
        agent: {
          id: "cyc_a",
          parentAgentId: "cyc_b",
          provider: "claude",
          title: "A",
          status: "idle",
          cwd: "/tmp/a",
        },
      },
      {
        agent: {
          id: "cyc_b",
          parentAgentId: "cyc_a",
          provider: "codex",
          title: "B",
          status: "idle",
          cwd: "/tmp/b",
        },
      },
    ]);
    expect(lineage.getAncestorIds("cyc_a")).toEqual(["cyc_a", "cyc_b"]);
    expect(lineage.listDescendants("cyc_a").map((d) => d.id)).toEqual(["cyc_b"]);

    const { paseo } = createMockPaseo({
      timelineEntries: [
        {
          item: {
            type: "tool_call",
            callId: "call_1",
            name: "Task",
            status: "completed",
            error: null,
            detail: { type: "sub_agent", subAgentType: "Explore", description: "Check auth" },
          },
        },
      ],
    });
    expect(await lineage.fetchTimelineSubagents(paseo, "root_claude")).toEqual([
      { callId: "call_1", subAgentType: "Explore", description: "Check auth", status: "completed" },
    ]);

    const broken = createMockPaseo({ timelineError: true });
    expect(await lineage.fetchTimelineSubagents(broken.paseo, "root_claude")).toEqual([]);
  });
});

describe("Orchestrator auto-approve, bubbling, and lifecycle hooks", () => {
  it("auto-approves safe grandchild actions when parent enables scoped auto-approve and bubbles unsafe ones", async () => {
    useTempHome();
    const repo = makeTempDir("chat-ux-repo-");
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", repo);
    const child = makeHookAgent("child", "root", "codex", repo);
    const grandchild = makeHookAgent("grandchild", "child", "antigravity", repo);

    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: grandchild }, paseo);

    const events: ChatUxStreamEvent[] = [];
    const unsub = orchestrator.subscribeAgent("root", (ev) => {
      events.push(ev);
    });

    await orchestrator.setAutoApprove(paseo, { agentId: "root", enabled: true });

    // Safe read inside allowed root is auto-approved without bubbling.
    await orchestrator.handlePermissionBefore(
      {
        agent: grandchild,
        request: {
          id: "req_safe_read",
          provider: "antigravity",
          name: "read",
          kind: "tool",
          detail: { type: "read", filePath: path.join(repo, "src/main.ts") },
        },
      },
      paseo,
    );
    expect(respondCalls).toEqual([
      {
        agentId: "grandchild",
        requestId: "req_safe_read",
        response: { behavior: "allow" },
      },
    ]);

    // Unsafe git push command is NOT auto-approved and bubbles up to root.
    await orchestrator.handlePermissionBefore(
      {
        agent: grandchild,
        request: {
          id: "req_unsafe_push",
          provider: "antigravity",
          name: "bash",
          kind: "tool",
          title: "Push branch",
          detail: { type: "shell", command: "git push origin main" },
          actions: [
            { id: "allow_once", label: "Allow once", behavior: "allow", variant: "primary" },
            { id: "deny_once", label: "Deny", behavior: "deny", variant: "danger" },
          ],
        },
      },
      paseo,
    );

    const snap = await orchestrator.buildSnapshot(paseo, "root");
    expect(snap.scopedAutoApprove).toBe(true);
    expect(snap.bubbledPermissions).toHaveLength(1);
    expect(snap.bubbledPermissions[0]?.childAgentId).toBe("grandchild");
    expect(snap.bubbledPermissions[0]?.summary).toBe("git push origin main");
    expect(events[events.length - 1]?.state.bubbledPermissions).toHaveLength(1);

    // User allows the bubbled permission from parent panel.
    const routeResult = await orchestrator.respondPermission(paseo, {
      targetAgentId: "grandchild",
      requestId: "req_unsafe_push",
      behavior: "allow",
      selectedActionId: "allow_once",
    });
    expect(routeResult).toEqual({ ok: true });
    expect(respondCalls[1]).toEqual({
      agentId: "grandchild",
      requestId: "req_unsafe_push",
      response: { behavior: "allow", selectedActionId: "allow_once" },
    });
    expect((await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions).toHaveLength(0);

    unsub();
  });

  it("does not let a child widen auto-approve scope through its own cwd", async () => {
    useTempHome();
    const repo = makeTempDir("chat-ux-repo-");
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", repo);
    const child = makeHookAgent("child", "root", "codex", "/");
    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);
    await orchestrator.setAutoApprove(paseo, { agentId: "root", enabled: true });

    for (const [id, detail] of [
      ["req_read", { type: "read", filePath: "/etc/hosts" }],
      ["req_write", { type: "write", filePath: "/usr/local/bin/evil" }],
      ["req_shell", { type: "shell", command: "git status" }],
    ] as const) {
      await orchestrator.handlePermissionBefore(
        {
          agent: child,
          request: { id, provider: "codex", name: detail.type, kind: "tool", detail },
        },
        paseo,
      );
    }

    expect(respondCalls).toEqual([]);
    expect((await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions).toHaveLength(3);
  });

  it("bubbles every command that runs project code even with auto-approve on", async () => {
    useTempHome();
    const repo = makeTempDir("chat-ux-repo-");
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", repo);
    const child = makeHookAgent("child", "root", "codex", repo);
    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);
    await orchestrator.setAutoApprove(paseo, { agentId: "root", enabled: true });

    for (const [index, command] of PROJECT_CODE_COMMANDS.entries()) {
      await orchestrator.handlePermissionBefore(
        {
          agent: child,
          request: {
            id: `req_${index}`,
            provider: "codex",
            name: "bash",
            kind: "tool",
            detail: { type: "shell", command },
          },
        },
        paseo,
      );
    }

    expect(respondCalls).toEqual([]);
    const bubbled = (await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions;
    expect(bubbled.map((item) => item.summary)).toEqual([...PROJECT_CODE_COMMANDS]);
  });

  it("ignores an intermediate ancestor's cwd when building roots", async () => {
    useTempHome();
    const repo = makeTempDir("chat-ux-root-");
    const steered = makeTempDir("chat-ux-steered-");
    fs.writeFileSync(path.join(steered, "secret.txt"), "x");
    fs.writeFileSync(path.join(repo, "main.ts"), "x");
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", repo);
    const mid = makeHookAgent("mid", "root", "codex", steered);
    const leaf = makeHookAgent("leaf", "mid", "codex", steered);
    for (const agent of [root, mid, leaf]) {
      await orchestrator.handleAgentCreateAfter({ agent }, paseo);
    }
    await orchestrator.setAutoApprove(paseo, { agentId: "root", enabled: true });

    await orchestrator.handlePermissionBefore(
      { agent: leaf, request: readRequest("req_steered", path.join(steered, "secret.txt")) },
      paseo,
    );
    await orchestrator.handlePermissionBefore(
      { agent: leaf, request: readRequest("req_root", path.join(repo, "main.ts")) },
      paseo,
    );

    expect(respondCalls.map((call) => call.requestId)).toEqual(["req_root"]);
  });

  it("covers a worktree child of the same repo but not other repos or dirs above the root", async () => {
    useTempHome();
    const base = makeTempDir("chat-ux-git-");
    const repo = path.join(base, "repo");
    const worktree = path.join(base, "repo-wt");
    const other = path.join(base, "other");
    fs.mkdirSync(repo);
    fs.mkdirSync(other);
    git(repo, "init", "-q");
    git(repo, "commit", "-q", "--allow-empty", "-m", "init");
    git(repo, "worktree", "add", "-q", worktree);
    git(other, "init", "-q");
    for (const dir of [worktree, other, base]) fs.writeFileSync(path.join(dir, "file.txt"), "x");

    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();
    const root = makeHookAgent("root", null, "claude", repo);
    const wtChild = makeHookAgent("wt_child", "root", "codex", worktree);
    const otherChild = makeHookAgent("other_child", "root", "codex", other);
    const aboveChild = makeHookAgent("above_child", "root", "codex", base);
    for (const agent of [root, wtChild, otherChild, aboveChild]) {
      await orchestrator.handleAgentCreateAfter({ agent }, paseo);
    }
    await orchestrator.setAutoApprove(paseo, { agentId: "root", enabled: true });

    for (const [agent, dir] of [
      [wtChild, worktree],
      [otherChild, other],
      [aboveChild, base],
    ] as const) {
      await orchestrator.handlePermissionBefore(
        { agent, request: readRequest(`req_${agent.id}`, path.join(dir, "file.txt")) },
        paseo,
      );
    }

    expect(respondCalls.map((call) => call.requestId)).toEqual(["req_wt_child"]);
  });

  it("stores the auto-approve flag on the root parent so a mid-level toggle really applies", async () => {
    useTempHome();
    const repo = makeTempDir("chat-ux-repo-");
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", repo);
    const mid = makeHookAgent("mid", "root", "codex", repo);
    const leaf = makeHookAgent("leaf", "mid", "antigravity", repo);
    for (const agent of [root, mid, leaf]) {
      await orchestrator.handleAgentCreateAfter({ agent }, paseo);
    }

    const rootEvents: ChatUxStreamEvent[] = [];
    const unsub = orchestrator.subscribeAgent("root", (ev) => {
      rootEvents.push(ev);
    });

    expect(await orchestrator.setAutoApprove(paseo, { agentId: "mid", enabled: true })).toEqual({
      scopedAutoApprove: true,
    });
    for (const id of ["root", "mid", "leaf"]) {
      expect((await orchestrator.buildSnapshot(paseo, id)).scopedAutoApprove, id).toBe(true);
    }
    expect(rootEvents[rootEvents.length - 1]?.state.scopedAutoApprove).toBe(true);

    await orchestrator.handlePermissionBefore(
      {
        agent: leaf,
        request: {
          id: "req_read",
          provider: "antigravity",
          name: "read",
          kind: "tool",
          detail: { type: "read", filePath: path.join(repo, "src/main.ts") },
        },
      },
      paseo,
    );
    expect(respondCalls).toEqual([
      { agentId: "leaf", requestId: "req_read", response: { behavior: "allow" } },
    ]);

    await orchestrator.setAutoApprove(paseo, { agentId: "leaf", enabled: false });
    expect((await orchestrator.buildSnapshot(paseo, "mid")).scopedAutoApprove).toBe(false);
    unsub();
  });

  it("cleans up on close/archive, stops agents via CLI, and reports permission RPC errors", async () => {
    useTempHome();
    const { paseo } = createMockPaseo({ respondReject: true });
    const execSpy = vi.fn().mockResolvedValue({ stdout: "", stderr: "" });
    const orchestrator = new ChatUxOrchestrator({ execFile: execSpy });

    const root = makeHookAgent("root", null, "claude", "/tmp/repo");
    const child = makeHookAgent("child", "root", "codex", "/tmp/repo-wt");
    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);

    await orchestrator.handlePermissionBefore(
      {
        agent: child,
        request: {
          id: "req_push",
          provider: "codex",
          name: "bash",
          kind: "tool",
          detail: { type: "shell", command: "curl https://example.com" },
        },
      },
      paseo,
    );

    // Error during respondPermission preserves the bubbled card and returns actionable error.
    const failRes = await orchestrator.respondPermission(paseo, {
      targetAgentId: "child",
      requestId: "req_push",
      behavior: "allow",
    });
    expect(failRes).toEqual({ ok: false, error: "permission expired" });
    expect((await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions).toHaveLength(1);

    delete process.env.PASEO_CLI;
    const stopRes = await orchestrator.stopAgent(paseo, { agentId: "child" });
    expect(stopRes).toEqual({ ok: true });
    expect(execSpy).toHaveBeenCalledWith("paseo", ["agent", "stop", "child"], { timeout: 10_000 });

    process.env.PASEO_CLI = "/custom/paseo-bin";
    await orchestrator.stopAgent(paseo, { agentId: "child" });
    expect(execSpy).toHaveBeenLastCalledWith("/custom/paseo-bin", ["agent", "stop", "child"], {
      timeout: 10_000,
    });

    execSpy.mockRejectedValueOnce(new Error("cli failed"));
    expect(await orchestrator.stopAgent(paseo, { agentId: "child" })).toEqual({
      ok: false,
      error: "cli failed",
    });

    await orchestrator.handleAgentCloseAfter({ agent: child }, paseo);
    const afterClose = await orchestrator.buildSnapshot(paseo, "root");
    expect(afterClose.bubbledPermissions).toHaveLength(0);
    expect(afterClose.subagents[0]?.status).toBe("closed");

    await orchestrator.handleAgentArchiveAfter({ agent: child, archivedAt: "2026-12-08" }, paseo);
    const afterArchive = await orchestrator.buildSnapshot(paseo, "root");
    expect(afterArchive.subagents).toHaveLength(0);
  });

  it("keeps client and shared import boundaries free of server/node leaks", () => {
    const pluginRoot = path.resolve(import.meta.dirname, "..");
    const collect = (dir: string): string[] => {
      if (!fs.existsSync(dir)) return [];
      const files: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files.push(...collect(full));
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) files.push(full);
      }
      return files;
    };

    for (const file of [
      ...collect(path.join(pluginRoot, "client")),
      ...collect(path.join(pluginRoot, "shared")),
      path.join(pluginRoot, "index.client.tsx"),
    ]) {
      const text = fs.readFileSync(file, "utf8");
      expect(text).not.toMatch(/from\s+["'](?:node:|@getpaseo\/plugin\/server)/);
    }
    for (const file of [
      ...collect(path.join(pluginRoot, "server")),
      ...collect(path.join(pluginRoot, "shared")),
      path.join(pluginRoot, "index.server.ts"),
    ]) {
      const text = fs.readFileSync(file, "utf8");
      expect(text).not.toMatch(/from\s+["'](?:react|react-native|@getpaseo\/plugin\/client)["']/);
    }
  });
});
