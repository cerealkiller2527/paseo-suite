import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SIDECHAT_BUS_SYMBOL,
  SIDECHAT_INTENT_TTL_MS,
  consumePendingSidechatIntent,
  createSidechatBus,
  emitSidechatIntent,
  getGlobalSidechatBus,
  subscribeSidechatIntent,
} from "../client/events";
import { INITIAL_STREAM_STATE, applyStreamEvent } from "../client/stream-state";
import {
  appendTurnRecord,
  createThreadRecord,
  ensureLoaded,
  flushSave,
  getAgentStateSnapshot,
  markThreadArchived,
  resetStoreForTests,
} from "../server/store";
import { stopSidechatThread, submitSidechatPrompt } from "../server/runner";

const tempDirs: string[] = [];
const prevPaseoHome = process.env.PASEO_HOME;

function useTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sidechat-store-test-"));
  tempDirs.push(dir);
  process.env.PASEO_HOME = dir;
  return dir;
}

afterEach(() => {
  resetStoreForTests();
  Reflect.deleteProperty(globalThis, SIDECHAT_BUS_SYMBOL);
  if (prevPaseoHome === undefined) {
    delete process.env.PASEO_HOME;
  } else {
    process.env.PASEO_HOME = prevPaseoHome;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("sidechat intent bus", () => {
  it("supports cross-listener dispatch and 5s mount buffer consumption", () => {
    let clock = 1000;
    const bus = createSidechatBus(() => clock);

    const receivedA: string[] = [];
    const receivedB: string[] = [];
    const unsubA = bus.subscribe((intent) => receivedA.push(intent.agentId));
    bus.subscribe((intent) => receivedB.push(intent.draftPrompt ?? ""));

    bus.emit({
      agentId: "agt_1",
      workspaceId: "wks_1",
      mode: "ask",
      draftPrompt: "first",
      focusInput: true,
    });
    expect(receivedA).toEqual(["agt_1"]);
    expect(receivedB).toEqual(["first"]);

    unsubA();
    bus.emit({
      agentId: "agt_1",
      mode: "task",
      draftPrompt: "latest",
      reference: { label: "Snippet", quote: "let a = 1;" },
    });
    expect(receivedA).toEqual(["agt_1"]);
    expect(receivedB).toEqual(["first", "latest"]);

    // Consuming returns the latest buffered intent once.
    const consumed = bus.consumePending("agt_1");
    expect(consumed?.draftPrompt).toBe("latest");
    expect(consumed?.reference?.label).toBe("Snippet");
    expect(bus.consumePending("agt_1")).toBeNull();

    // Pending intent expires after SIDECHAT_INTENT_TTL_MS (5 seconds).
    bus.emit({ agentId: "agt_2", mode: "ask", focusInput: true });
    clock += SIDECHAT_INTENT_TTL_MS;
    expect(bus.consumePending("agt_2")).toBeNull();
  });

  it("shares the global bus via Symbol.for across separate callers", () => {
    const seen: string[] = [];
    const unsub = subscribeSidechatIntent((intent) => {
      seen.push(`${intent.agentId}:${intent.workspaceId ?? ""}:${intent.reference?.label ?? ""}`);
    });

    const globalBus = Reflect.get(globalThis, SIDECHAT_BUS_SYMBOL) as ReturnType<
      typeof getGlobalSidechatBus
    >;
    expect(globalBus).toBe(getGlobalSidechatBus());

    globalBus.emit({
      agentId: "agt_9",
      workspaceId: "wks_9",
      reference: { label: "Diff hunk", quote: "+ added line" },
    });
    expect(seen).toEqual(["agt_9:wks_9:Diff hunk"]);

    const buffered = consumePendingSidechatIntent("agt_9");
    expect(buffered?.workspaceId).toBe("wks_9");
    unsub();

    emitSidechatIntent({ agentId: "agt_10", focusInput: true });
    expect(consumePendingSidechatIntent("agt_10")?.focusInput).toBe(true);
  });
});

describe("client stream state helpers", () => {
  it("applies snapshot, thread upserts, turn deltas, and removals", () => {
    const t1 = {
      id: "sc_1",
      mainAgentId: "agt_1",
      workspaceId: "wks_1",
      sideAgentId: null,
      title: "First",
      mode: "ask" as const,
      provider: "claude",
      model: "sonnet",
      createdAt: 100,
      updatedAt: 100,
      archived: false,
      turns: [],
    };
    let state = applyStreamEvent(INITIAL_STREAM_STATE, {
      type: "snapshot",
      threads: [t1],
      activeThreadId: "sc_1",
    });
    expect(state.threads).toHaveLength(1);

    state = applyStreamEvent(state, {
      type: "turn_upsert",
      turn: {
        id: "turn_1",
        threadId: "sc_1",
        mainAgentId: "agt_1",
        mode: "ask",
        prompt: "explain",
        reference: { label: "Line 4", quote: "return x;" },
        status: "running",
        answer: "",
        activeActivity: "Thinking...",
        error: null,
        provider: "claude",
        model: "sonnet",
        createdAt: 110,
        startedAt: 110,
        finishedAt: null,
      },
    });
    expect(state.threads[0]?.turns[0]?.reference?.label).toBe("Line 4");

    state = applyStreamEvent(state, {
      type: "turn_delta",
      threadId: "sc_1",
      turnId: "turn_1",
      answer: "Partial reply",
      activeActivity: null,
    });
    expect(state.threads[0]?.turns[0]?.answer).toBe("Partial reply");

    state = applyStreamEvent(state, {
      type: "thread_upsert",
      thread: { ...t1, id: "sc_2", title: "Second", updatedAt: 200 },
    });
    expect(state.threads.map((t) => t.id)).toEqual(["sc_2", "sc_1"]);

    state = applyStreamEvent(state, { type: "thread_removed", threadId: "sc_1" });
    expect(state.activeThreadId).toBe("sc_2");
  });
});

function createMockPaseo(
  sideId: string,
  onRun: (prompt: string) => Promise<{ status: "idle"; lastMessage: string }>,
) {
  const reloadSpy = vi.fn().mockResolvedValue(null);
  const sideHandle = {
    id: sideId,
    refresh: vi.fn().mockResolvedValue({ agent: { id: sideId, archivedAt: null } }),
    reload: reloadSpy,
    archive: vi.fn().mockResolvedValue({ archivedAt: new Date().toISOString() }),
    timeline: {
      subscribe: vi.fn().mockReturnValue({
        ready: Promise.resolve(),
        release: vi.fn().mockResolvedValue(undefined),
      }),
      refetch: vi.fn().mockResolvedValue({ entries: [] }),
    },
    run: vi.fn(onRun),
  };
  const mainHandle = {
    refresh: vi.fn().mockResolvedValue({
      agent: {
        id: "agt_main",
        workspaceId: "wks_1",
        cwd: "/tmp/repo",
        provider: "claude",
        model: "sonnet",
        currentModeId: "default",
      },
    }),
    timeline: { refetch: vi.fn().mockResolvedValue({ entries: [] }) },
  };
  const paseo = {
    providers: {
      listModels: vi.fn().mockResolvedValue({ models: [] }),
      listModes: vi.fn().mockResolvedValue({ modes: [] }),
      listAvailable: vi.fn().mockResolvedValue({ providers: [] }),
      snapshot: vi.fn().mockResolvedValue({ entries: [] }),
    },
    workspaces: { ref: () => ({ agents: { create: vi.fn().mockResolvedValue(sideHandle) } }) },
    agents: { ref: (id: string) => (id === "agt_main" ? mainHandle : sideHandle) },
  } as unknown as Parameters<typeof submitSidechatPrompt>[0];

  return { paseo, reloadSpy };
}

describe("server store and runner FIFO queue + stop", () => {
  it("persists turn references and archives cleanly", async () => {
    useTempHome();
    await ensureLoaded();

    const thread = createThreadRecord({
      mainAgentId: "agt_1",
      workspaceId: "wks_1",
      title: "Ref check",
      mode: "ask",
      provider: "claude",
      model: "sonnet",
    });
    appendTurnRecord(thread, {
      mode: "ask",
      prompt: "Check this",
      reference: { label: "Sel", quote: "const a = 1;", source: "a.ts" },
      provider: "claude",
      model: "sonnet",
    });
    await flushSave();

    resetStoreForTests();
    await ensureLoaded();
    const restored = getAgentStateSnapshot("agt_1");
    expect(restored.threads).toHaveLength(1);
    expect(restored.threads[0]?.turns[0]?.reference).toEqual({
      label: "Sel",
      quote: "const a = 1;",
      source: "a.ts",
    });

    const nextActive = markThreadArchived(restored.threads[0]!);
    expect(nextActive).toBeNull();
  });

  it("executes per-thread turns in strict FIFO order and aborts queued/running turns on stop", async () => {
    useTempHome();
    resetStoreForTests();

    const runCalls: string[] = [];
    const deferred: { release: (() => void) | null } = { release: null };
    const { paseo, reloadSpy } = createMockPaseo("side_1", (prompt) => {
      runCalls.push(prompt);
      return new Promise((resolve) => {
        deferred.release = () => resolve({ status: "idle", lastMessage: "ok" });
      });
    });

    const first = await submitSidechatPrompt(paseo, {
      agentId: "agt_main",
      prompt: "First turn",
      mode: "ask",
      reference: { label: "Sel", quote: "snippet" },
    });
    const second = await submitSidechatPrompt(paseo, {
      agentId: "agt_main",
      prompt: "Second queued turn",
      mode: "ask",
      threadId: first.threadId,
    });

    // Wait for first run to enter handle.run while second remains queued.
    await vi.waitFor(() => {
      expect(runCalls).toHaveLength(1);
    });
    const beforeStop = getAgentStateSnapshot("agt_main").threads[0]!;
    expect(beforeStop.turns.map((t) => t.status)).toEqual(["running", "queued"]);

    const stopped = await stopSidechatThread(paseo, "agt_main", first.threadId);
    expect(stopped).toBe(true);
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    const afterStop = getAgentStateSnapshot("agt_main").threads[0]!;
    expect(afterStop.turns.map((t) => [t.id, t.status])).toEqual([
      [first.turnId, "stopped"],
      [second.turnId, "stopped"],
    ]);
    expect(runCalls).toHaveLength(1);
    deferred.release?.();
  });

  it("drains queued follow-up turns in strict FIFO order on completion", async () => {
    useTempHome();
    resetStoreForTests();

    const runOrder: string[] = [];
    const resolvers: Array<() => void> = [];
    const { paseo } = createMockPaseo("side_fifo", (prompt) => {
      runOrder.push(prompt);
      return new Promise((resolve) => {
        resolvers.push(() => resolve({ status: "idle", lastMessage: `done:${runOrder.length}` }));
      });
    });

    const first = await submitSidechatPrompt(paseo, {
      agentId: "agt_main",
      prompt: "First",
      mode: "ask",
    });
    const second = await submitSidechatPrompt(paseo, {
      agentId: "agt_main",
      prompt: "Second",
      mode: "ask",
      threadId: first.threadId,
    });

    await vi.waitFor(() => {
      expect(runOrder).toHaveLength(1);
    });
    expect(resolvers).toHaveLength(1);

    resolvers[0]?.();
    await vi.waitFor(() => {
      expect(runOrder).toHaveLength(2);
    });
    expect(runOrder[1]).toBe("Second");

    resolvers[1]?.();
    await vi.waitFor(() => {
      const snap = getAgentStateSnapshot("agt_main").threads[0];
      expect(snap?.turns.every((t) => t.status === "done")).toBe(true);
    });
    const finalTurns = getAgentStateSnapshot("agt_main").threads[0]!.turns;
    expect(finalTurns.map((t) => [t.id, t.answer])).toEqual([
      [first.turnId, "done:1"],
      [second.turnId, "done:2"],
    ]);
  });
});
