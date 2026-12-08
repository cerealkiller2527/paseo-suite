import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHandlerContext, PluginHookAgent } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineageRegistry } from "../server/lineage";
import { ChatUxOrchestrator } from "../server/orchestrator";
import { flushPersistedWrites, loadPersistedState, resolveStatePaths } from "../server/persist";
import { chatUxSettings, DEFAULT_CHAT_UX_SETTINGS } from "../shared/settings";
import type { ChatUxStreamEvent } from "../shared/contracts";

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

describe("Orchestrator bubbling and lifecycle hooks", () => {
  it("bubbles every grandchild action to the root parent and never answers on its own", async () => {
    useTempHome();
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();

    const root = makeHookAgent("root", null, "claude", "/tmp/repo");
    const child = makeHookAgent("child", "root", "codex", "/tmp/repo-wt");
    const grandchild = makeHookAgent("grandchild", "child", "antigravity", "/tmp/repo-wt");

    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: grandchild }, paseo);

    const events: ChatUxStreamEvent[] = [];
    const unsub = orchestrator.subscribeAgent("root", (ev) => {
      events.push(ev);
    });

    // Even a plain read inside the workspace goes to the parent.
    await orchestrator.handlePermissionBefore(
      {
        agent: grandchild,
        request: {
          id: "req_read",
          provider: "antigravity",
          name: "read",
          kind: "tool",
          detail: { type: "read", filePath: "/tmp/repo/src/main.ts" },
        },
      },
      paseo,
    );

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

    expect(respondCalls).toEqual([]);
    const snap = await orchestrator.buildSnapshot(paseo, "root");
    expect(snap.bubbledPermissions.map((item) => [item.childAgentId, item.summary])).toEqual([
      ["grandchild", "/tmp/repo/src/main.ts"],
      ["grandchild", "git push origin main"],
    ]);
    expect(events[events.length - 1]?.state.bubbledPermissions).toHaveLength(2);

    // User allows the bubbled permission from parent panel.
    const routeResult = await orchestrator.respondPermission(paseo, {
      targetAgentId: "grandchild",
      requestId: "req_unsafe_push",
      behavior: "allow",
      selectedActionId: "allow_once",
    });
    expect(routeResult).toEqual({ ok: true });
    expect(respondCalls[0]).toEqual({
      agentId: "grandchild",
      requestId: "req_unsafe_push",
      response: { behavior: "allow", selectedActionId: "allow_once" },
    });
    expect(
      (await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions.map((i) => i.requestId),
    ).toEqual(["req_read"]);

    unsub();
  });

  it("ignores auto-approve values saved by older versions", async () => {
    useTempHome();
    const { dataDir, stateFile } = resolveStatePaths();
    fs.mkdirSync(dataDir, { recursive: true });
    for (const legacy of [{ root: true }, "junk"]) {
      fs.writeFileSync(
        stateFile,
        JSON.stringify({ version: 1, questions: {}, autoApproveParents: legacy }),
      );
      expect(await loadPersistedState()).toEqual({ version: 1, questions: {} });
    }

    const settings = chatUxSettings.schema.parse({ defaultScopedAutoApprove: true });
    expect(settings).toEqual(DEFAULT_CHAT_UX_SETTINGS);

    fs.writeFileSync(
      stateFile,
      JSON.stringify({ version: 1, questions: {}, autoApproveParents: { root: true } }),
    );
    const { paseo, respondCalls } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();
    orchestrator.setSettings(settings);
    const root = makeHookAgent("root", null, "claude", "/tmp/repo");
    const child = makeHookAgent("child", "root", "codex", "/tmp/repo");
    await orchestrator.handleAgentCreateAfter({ agent: root }, paseo);
    await orchestrator.handleAgentCreateAfter({ agent: child }, paseo);
    await orchestrator.handlePermissionBefore(
      {
        agent: child,
        request: {
          id: "req_read",
          provider: "codex",
          name: "read",
          kind: "tool",
          detail: { type: "read", filePath: "/tmp/repo/a.ts" },
        },
      },
      paseo,
    );
    expect(respondCalls).toEqual([]);
    expect((await orchestrator.buildSnapshot(paseo, "root")).bubbledPermissions).toHaveLength(1);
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
