import type {
  SidechatReference,
  SidechatThread,
  SidechatThreadMeta,
  SidechatTurn,
} from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";
import { loadPersistedState, savePersistedState } from "./persist";
import { broadcastEvent, clearAllStreamTimers, clearPendingDelta } from "./stream";

const MAX_THREADS_PER_AGENT = 40;
const MAX_TURNS_PER_THREAD = 100;
const SAVE_DEBOUNCE_MS = 250;

const threadsById = new Map<string, SidechatThread>();
const activeThreadByAgent = new Map<string, string | null>();

let seq = 0;
let loadedPromise: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function cloneTurn(turn: SidechatTurn): SidechatTurn {
  return {
    ...turn,
    ...(turn.reference ? { reference: { ...turn.reference } } : {}),
  };
}

function cloneThread(thread: SidechatThread): SidechatThread {
  return {
    ...thread,
    turns: thread.turns.map(cloneTurn),
  };
}

export function toThreadMeta(thread: SidechatThread): SidechatThreadMeta {
  const { turns: _turns, ...meta } = thread;
  return { ...meta };
}

export function ensureLoaded(): Promise<void> {
  loadedPromise ??= (async () => {
    const persisted = await loadPersistedState();
    if (!persisted) return;

    const now = Date.now();
    for (const rawThread of persisted.threads) {
      if (!rawThread?.id || !rawThread?.mainAgentId || threadsById.has(rawThread.id)) {
        continue;
      }
      const turns: SidechatTurn[] = (rawThread.turns ?? []).map((turn) => {
        const interrupted = turn.status === "running" || turn.status === "queued";
        return {
          ...turn,
          status: interrupted ? "stopped" : turn.status,
          activeActivity: null,
          error: interrupted ? "Interrupted by plugin reload." : turn.error,
          finishedAt: interrupted ? (turn.finishedAt ?? now) : turn.finishedAt,
        };
      });
      threadsById.set(rawThread.id, {
        ...rawThread,
        turns,
      });
    }

    for (const [agentId, threadId] of Object.entries(persisted.activeThreadByAgent)) {
      if (threadId === null) {
        activeThreadByAgent.set(agentId, null);
      } else if (threadsById.has(threadId) && !threadsById.get(threadId)?.archived) {
        activeThreadByAgent.set(agentId, threadId);
      }
    }

    seq = threadsById.size + 1;
  })();
  return loadedPromise;
}

function buildPersistedSnapshot() {
  const activeObj: Record<string, string | null> = {};
  for (const [agentId, threadId] of activeThreadByAgent.entries()) {
    activeObj[agentId] = threadId;
  }
  return {
    version: 1 as const,
    threads: [...threadsById.values()].map(cloneThread),
    activeThreadByAgent: activeObj,
  };
}

export function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void savePersistedState(buildPersistedSnapshot());
  }, SAVE_DEBOUNCE_MS);
}

export function flushSave(): Promise<void> {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  return savePersistedState(buildPersistedSnapshot());
}

function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`;
}

export function getAgentStateSnapshot(agentId: string): {
  threads: SidechatThread[];
  activeThreadId: string | null;
} {
  const threads = [...threadsById.values()]
    .filter((thread) => thread.mainAgentId === agentId && !thread.archived)
    .toSorted((a, b) => b.updatedAt - a.updatedAt)
    .map(cloneThread);

  let activeThreadId = activeThreadByAgent.get(agentId);
  if (activeThreadId === undefined) {
    activeThreadId = threads[0]?.id ?? null;
  } else if (activeThreadId !== null && !threads.some((thread) => thread.id === activeThreadId)) {
    activeThreadId = threads[0]?.id ?? null;
  }

  return { threads, activeThreadId };
}

export function getThread(threadId: string): SidechatThread | undefined {
  return threadsById.get(threadId);
}

export function getActiveThreadId(agentId: string): string | null {
  const val = activeThreadByAgent.get(agentId);
  if (val === undefined) {
    const latest = [...threadsById.values()]
      .filter((t) => t.mainAgentId === agentId && !t.archived)
      .toSorted((a, b) => b.updatedAt - a.updatedAt)[0];
    return latest?.id ?? null;
  }
  if (val === null) return null;
  const thread = threadsById.get(val);
  if (!thread || thread.archived) return null;
  return val;
}

export function setActiveThreadId(agentId: string, threadId: string | null): string | null {
  if (threadId !== null) {
    const target = threadsById.get(threadId);
    if (!target || target.mainAgentId !== agentId || target.archived) {
      throw new Error("Sidechat thread not found.");
    }
  }
  activeThreadByAgent.set(agentId, threadId);
  scheduleSave();
  broadcastEvent(agentId, { type: "active_thread", activeThreadId: threadId });
  return threadId;
}

export function createThreadRecord(input: {
  mainAgentId: string;
  workspaceId: string;
  title: string;
  mode: SidechatMode;
  provider: string;
  model: string;
}): SidechatThread {
  const now = Date.now();
  const thread: SidechatThread = {
    id: nextId("sc"),
    mainAgentId: input.mainAgentId,
    workspaceId: input.workspaceId,
    sideAgentId: null,
    title: input.title,
    mode: input.mode,
    provider: input.provider,
    model: input.model,
    createdAt: now,
    updatedAt: now,
    archived: false,
    turns: [],
  };
  threadsById.set(thread.id, thread);
  activeThreadByAgent.set(input.mainAgentId, thread.id);
  trimThreadsForAgent(input.mainAgentId);
  scheduleSave();
  broadcastEvent(input.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
  broadcastEvent(input.mainAgentId, {
    type: "active_thread",
    activeThreadId: thread.id,
  });
  return thread;
}

function trimThreadsForAgent(agentId: string): void {
  const owned = [...threadsById.values()]
    .filter((t) => t.mainAgentId === agentId)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);

  if (owned.length <= MAX_THREADS_PER_AGENT) return;

  for (let i = owned.length - 1; i >= MAX_THREADS_PER_AGENT; i -= 1) {
    const candidate = owned[i];
    if (!candidate) continue;
    const hasActive = candidate.turns.some(
      (turn) => turn.status === "running" || turn.status === "queued",
    );
    if (hasActive) continue;
    threadsById.delete(candidate.id);
    if (activeThreadByAgent.get(agentId) === candidate.id) {
      activeThreadByAgent.set(agentId, null);
    }
  }
}

export function appendTurnRecord(
  thread: SidechatThread,
  input: {
    mode: SidechatMode;
    prompt: string;
    reference?: SidechatReference;
    provider: string;
    model: string;
  },
): SidechatTurn {
  const turn: SidechatTurn = {
    id: nextId("turn"),
    threadId: thread.id,
    mainAgentId: thread.mainAgentId,
    mode: input.mode,
    prompt: input.prompt,
    ...(input.reference ? { reference: { ...input.reference } } : {}),
    status: "queued",
    answer: "",
    activeActivity: null,
    error: null,
    provider: input.provider,
    model: input.model,
    createdAt: Date.now(),
    startedAt: null,
    finishedAt: null,
  };
  thread.turns.push(turn);
  if (thread.turns.length > MAX_TURNS_PER_THREAD) {
    thread.turns.splice(0, thread.turns.length - MAX_TURNS_PER_THREAD);
  }
  thread.updatedAt = Date.now();
  scheduleSave();
  broadcastEvent(thread.mainAgentId, {
    type: "turn_upsert",
    turn: cloneTurn(turn),
  });
  broadcastEvent(thread.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
  return turn;
}

export function emitTurnUpsert(thread: SidechatThread, turn: SidechatTurn): void {
  clearPendingDelta(turn.id);
  thread.updatedAt = Date.now();
  scheduleSave();
  broadcastEvent(thread.mainAgentId, {
    type: "turn_upsert",
    turn: cloneTurn(turn),
  });
  broadcastEvent(thread.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
}

export function emitThreadUpsert(thread: SidechatThread): void {
  scheduleSave();
  broadcastEvent(thread.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
}

export function markThreadArchived(thread: SidechatThread): string | null {
  const live = threadsById.get(thread.id) ?? thread;
  live.archived = true;
  live.updatedAt = Date.now();
  thread.archived = true;
  thread.updatedAt = live.updatedAt;

  const remaining = [...threadsById.values()]
    .filter((item) => item.mainAgentId === live.mainAgentId && !item.archived)
    .toSorted((a, b) => b.updatedAt - a.updatedAt);

  let nextActive = activeThreadByAgent.get(live.mainAgentId) ?? null;
  if (nextActive === live.id) {
    nextActive = remaining[0]?.id ?? null;
    activeThreadByAgent.set(live.mainAgentId, nextActive);
  }

  scheduleSave();
  broadcastEvent(live.mainAgentId, {
    type: "thread_removed",
    threadId: live.id,
  });
  broadcastEvent(live.mainAgentId, {
    type: "active_thread",
    activeThreadId: nextActive,
  });
  return nextActive;
}

export function findThreadBySideAgentId(sideAgentId: string): SidechatThread | undefined {
  for (const thread of threadsById.values()) {
    if (thread.sideAgentId === sideAgentId) return thread;
  }
  return undefined;
}

export function findThreadsByMainAgentId(mainAgentId: string): SidechatThread[] {
  return [...threadsById.values()].filter((thread) => thread.mainAgentId === mainAgentId);
}

export function clearAllPendingTimers(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  clearAllStreamTimers();
}

export function resetStoreForTests(): void {
  clearAllPendingTimers();
  threadsById.clear();
  activeThreadByAgent.clear();
  loadedPromise = null;
  seq = 0;
}
