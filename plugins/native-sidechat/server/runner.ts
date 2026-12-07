import type { SidechatReference, SidechatThread } from "../shared/contracts";
import {
  DEFAULT_SIDECHAT_SETTINGS,
  type SidechatMode,
  type SidechatSettings,
} from "../shared/settings";
import { resolveTargetProviderAndModel } from "./providers";
import {
  appendTurnRecord,
  createThreadRecord,
  emitThreadUpsert,
  emitTurnUpsert,
  ensureLoaded,
  findThreadBySideAgentId,
  findThreadsByMainAgentId,
  getActiveThreadId,
  getThread,
  markThreadArchived,
  scheduleSave,
  setActiveThreadId,
  toThreadMeta,
} from "./store";
import { broadcastEvent, clearPendingDelta } from "./stream";
import { executeTurn, type PaseoApi, type ThreadRuntime } from "./turn-executor";

const RELOAD_TIMEOUT_MS = 8_000;
const TITLE_MAX_LEN = 54;

const runtimes = new Map<string, ThreadRuntime>();
let activeSettings: SidechatSettings = DEFAULT_SIDECHAT_SETTINGS;

export function applyRunnerSettings(next: SidechatSettings): void {
  activeSettings = next;
}

function getRuntime(threadId: string): ThreadRuntime {
  let rt = runtimes.get(threadId);
  if (!rt) {
    rt = {
      processing: false,
      stoppedTurnIds: new Set(),
      activeTurnId: null,
      abortActiveTurn: null,
    };
    runtimes.set(threadId, rt);
  }
  return rt;
}

function truncateTitle(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, " ").trim();
  if (singleLine.length <= TITLE_MAX_LEN) return singleLine;
  return `${singleLine.slice(0, TITLE_MAX_LEN - 3)}...`;
}

async function reloadSideAgent(paseo: PaseoApi, sideAgentId: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const outcome = await Promise.race([
      paseo.agents
        .ref(sideAgentId)
        .reload()
        .then(() => "reloaded" as const),
      new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), RELOAD_TIMEOUT_MS);
      }),
    ]);
    return outcome === "reloaded";
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function stopQueuedTurns(thread: SidechatThread, reason: string): boolean {
  let changed = false;
  const now = Date.now();
  for (const turn of thread.turns) {
    if (turn.status !== "queued") continue;
    turn.status = "stopped";
    turn.activeActivity = null;
    turn.error = reason;
    turn.finishedAt = now;
    emitTurnUpsert(thread, turn);
    changed = true;
  }
  return changed;
}

export async function submitSidechatPrompt(
  paseo: PaseoApi,
  input: {
    agentId: string;
    prompt: string;
    mode: SidechatMode;
    threadId?: string | null;
    provider?: string;
    model?: string;
    forceNewThread?: boolean;
    reference?: SidechatReference;
  },
): Promise<{ threadId: string; turnId: string }> {
  await ensureLoaded();

  const mainRef = await paseo.agents.ref(input.agentId).refresh();
  if (!mainRef) {
    throw new Error("Main agent could not be found.");
  }
  const main = mainRef.agent;
  if (!main.workspaceId) {
    throw new Error("Main agent is not attached to a workspace.");
  }

  const resolved = await resolveTargetProviderAndModel(
    paseo,
    main.cwd,
    input.provider,
    input.model,
    main.provider,
    main.model ?? null,
  );

  let thread: SidechatThread | undefined;
  if (!input.forceNewThread) {
    if (input.threadId) {
      const candidate = getThread(input.threadId);
      if (candidate && candidate.mainAgentId === input.agentId && !candidate.archived) {
        const matchesConfig =
          candidate.mode === input.mode &&
          candidate.provider === resolved.provider &&
          candidate.model === resolved.model;
        if (candidate.turns.length === 0 || matchesConfig) {
          thread = candidate;
        }
      }
    } else {
      const activeId = getActiveThreadId(input.agentId);
      if (activeId) {
        const candidate = getThread(activeId);
        if (
          candidate &&
          candidate.mainAgentId === input.agentId &&
          !candidate.archived &&
          candidate.mode === input.mode &&
          (!input.provider || candidate.provider === resolved.provider) &&
          (!input.model || candidate.model === resolved.model)
        ) {
          thread = candidate;
        }
      }
    }
  }

  if (!thread) {
    thread = createThreadRecord({
      mainAgentId: input.agentId,
      workspaceId: main.workspaceId,
      title: truncateTitle(input.prompt),
      mode: input.mode,
      provider: resolved.provider,
      model: resolved.model,
    });
  } else {
    setActiveThreadId(input.agentId, thread.id);
  }

  const turn = appendTurnRecord(thread, {
    mode: thread.mode,
    prompt: input.prompt,
    reference: input.reference,
    provider: thread.provider,
    model: thread.model,
  });

  void drainThreadQueue(paseo, thread.id);
  return { threadId: thread.id, turnId: turn.id };
}

async function drainThreadQueue(paseo: PaseoApi, threadId: string): Promise<void> {
  const rt = getRuntime(threadId);
  if (rt.processing) return;
  rt.processing = true;

  try {
    while (true) {
      const thread = getThread(threadId);
      if (!thread || thread.archived) break;

      const nextTurn = thread.turns.find((item) => item.status === "queued");
      if (!nextTurn) break;

      rt.activeTurnId = nextTurn.id;
      nextTurn.status = "running";
      nextTurn.startedAt = Date.now();
      nextTurn.activeActivity = "Preparing...";
      emitTurnUpsert(thread, nextTurn);

      await executeTurn(paseo, thread, nextTurn, rt, activeSettings);
      rt.activeTurnId = null;
    }
  } finally {
    rt.processing = false;
    rt.activeTurnId = null;
    runtimes.delete(threadId);
  }
}

export async function stopSidechatThread(
  paseo: PaseoApi,
  agentId: string,
  threadId: string,
): Promise<boolean> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return false;
  }

  const rt = runtimes.get(threadId);
  let changed = stopQueuedTurns(thread, "Canceled before running.");

  const runningTurn = thread.turns.find((item) => item.status === "running");
  if (runningTurn) {
    if (rt) rt.stoppedTurnIds.add(runningTurn.id);
    changed = true;
  }

  if (thread.sideAgentId) {
    const reloaded = await reloadSideAgent(paseo, thread.sideAgentId);
    if (!reloaded) {
      // Session did not recover cleanly; drop handle so the next turn starts fresh.
      thread.sideAgentId = null;
      emitThreadUpsert(thread);
    }
  }

  if (runningTurn) {
    rt?.abortActiveTurn?.(runningTurn.id);
    if (runningTurn.status === "running") {
      runningTurn.status = "stopped";
      runningTurn.activeActivity = null;
      runningTurn.finishedAt = Date.now();
      emitTurnUpsert(thread, runningTurn);
    }
  }

  return changed;
}

export async function cancelQueuedSidechatTurn(
  agentId: string,
  threadId: string,
  turnId: string,
): Promise<boolean> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return false;
  }
  const idx = thread.turns.findIndex((item) => item.id === turnId && item.status === "queued");
  if (idx < 0) return false;

  const [removed] = thread.turns.splice(idx, 1);
  if (!removed) return false;
  clearPendingDelta(removed.id);
  thread.updatedAt = Date.now();
  scheduleSave();

  broadcastEvent(thread.mainAgentId, {
    type: "turn_removed",
    threadId: thread.id,
    turnId: removed.id,
  });
  broadcastEvent(thread.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
  return true;
}

function archiveOwnedThread(paseo: PaseoApi, thread: SidechatThread): string | null {
  stopQueuedTurns(thread, "Thread archived.");
  const rt = runtimes.get(thread.id);
  if (rt?.activeTurnId) {
    rt.stoppedTurnIds.add(rt.activeTurnId);
    rt.abortActiveTurn?.(rt.activeTurnId);
  }
  const sideAgentId = thread.sideAgentId;
  const nextActiveThreadId = markThreadArchived(thread);

  if (sideAgentId) {
    void paseo.agents
      .ref(sideAgentId)
      .archive()
      .catch(() => {});
  }
  return nextActiveThreadId;
}

export async function archiveSidechatThread(
  paseo: PaseoApi,
  agentId: string,
  threadId: string,
): Promise<{ archived: boolean; nextActiveThreadId: string | null }> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return { archived: false, nextActiveThreadId: getActiveThreadId(agentId) };
  }
  return { archived: true, nextActiveThreadId: archiveOwnedThread(paseo, thread) };
}

export async function handleAgentArchivedCleanup(
  paseo: PaseoApi,
  archivedAgentId: string,
): Promise<void> {
  await ensureLoaded();

  const sideThread = findThreadBySideAgentId(archivedAgentId);
  if (sideThread && !sideThread.archived) {
    sideThread.sideAgentId = null;
    emitThreadUpsert(sideThread);
  }

  for (const thread of findThreadsByMainAgentId(archivedAgentId)) {
    if (!thread.archived) {
      archiveOwnedThread(paseo, thread);
    }
  }
}
