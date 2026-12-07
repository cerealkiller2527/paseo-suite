import type {
  SidechatStreamEvent,
  SidechatThread,
  SidechatThreadMeta,
  SidechatTurn,
} from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";
import { loadPersistedState, savePersistedState } from "./persist";

type StreamPush = (event: SidechatStreamEvent) => Promise<void>;

interface StreamSubscriber {
  id: number;
  push: StreamPush;
}

interface PendingDelta {
  agentId: string;
  threadId: string;
  turnId: string;
  answer: string;
  activeActivity: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  lastSentAt: number;
}

const MAX_THREADS_PER_AGENT = 40;
const MAX_TURNS_PER_THREAD = 100;
const SAVE_DEBOUNCE_MS = 250;
const DELTA_THROTTLE_MS = 45;

const threadsById = new Map<string, SidechatThread>();
const activeThreadByAgent = new Map<string, string | null>();
const subscribersByAgent = new Map<string, Map<number, StreamSubscriber>>();
const pendingDeltas = new Map<string, PendingDelta>();

let seq = 0;
let subscriberSeq = 0;
let loadedPromise: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function cloneTurn(turn: SidechatTurn): SidechatTurn {
  return { ...turn };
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

export function nextId(prefix: string): string {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}`;
}

export function addStreamSubscriber(agentId: string, push: StreamPush): () => void {
  subscriberSeq += 1;
  const id = subscriberSeq;
  let bucket = subscribersByAgent.get(agentId);
  if (!bucket) {
    bucket = new Map();
    subscribersByAgent.set(agentId, bucket);
  }
  bucket.set(id, { id, push });
  return () => {
    const current = subscribersByAgent.get(agentId);
    if (!current) return;
    current.delete(id);
    if (current.size === 0) {
      subscribersByAgent.delete(agentId);
    }
  };
}

export function broadcastEvent(agentId: string, event: SidechatStreamEvent): void {
  const bucket = subscribersByAgent.get(agentId);
  if (!bucket || bucket.size === 0) return;
  for (const sub of bucket.values()) {
    void sub.push(event).catch(() => {});
  }
}

export function getAgentStateSnapshot(agentId: string): {
  threads: SidechatThread[];
  activeThreadId: string | null;
} {
  const threads = [...threadsById.values()]
    .filter((thread) => thread.mainAgentId === agentId && !thread.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)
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
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];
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
    .sort((a, b) => b.updatedAt - a.updatedAt);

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

export function scheduleTurnDelta(thread: SidechatThread, turn: SidechatTurn): void {
  const existing = pendingDeltas.get(turn.id);
  const now = Date.now();

  if (!existing) {
    const delta: PendingDelta = {
      agentId: thread.mainAgentId,
      threadId: thread.id,
      turnId: turn.id,
      answer: turn.answer,
      activeActivity: turn.activeActivity,
      timer: null,
      lastSentAt: now,
    };
    pendingDeltas.set(turn.id, delta);
    broadcastEvent(thread.mainAgentId, {
      type: "turn_delta",
      threadId: thread.id,
      turnId: turn.id,
      answer: turn.answer,
      activeActivity: turn.activeActivity,
    });
    return;
  }

  existing.answer = turn.answer;
  existing.activeActivity = turn.activeActivity;

  const elapsed = now - existing.lastSentAt;
  if (elapsed >= DELTA_THROTTLE_MS) {
    if (existing.timer) {
      clearTimeout(existing.timer);
      existing.timer = null;
    }
    existing.lastSentAt = now;
    broadcastEvent(thread.mainAgentId, {
      type: "turn_delta",
      threadId: thread.id,
      turnId: turn.id,
      answer: existing.answer,
      activeActivity: existing.activeActivity,
    });
    return;
  }

  if (!existing.timer) {
    existing.timer = setTimeout(() => {
      existing.timer = null;
      existing.lastSentAt = Date.now();
      broadcastEvent(existing.agentId, {
        type: "turn_delta",
        threadId: existing.threadId,
        turnId: existing.turnId,
        answer: existing.answer,
        activeActivity: existing.activeActivity,
      });
    }, DELTA_THROTTLE_MS - elapsed);
  }
}

export function clearPendingDelta(turnId: string): void {
  const pending = pendingDeltas.get(turnId);
  if (!pending) return;
  if (pending.timer) {
    clearTimeout(pending.timer);
  }
  pendingDeltas.delete(turnId);
}

export function markThreadArchived(thread: SidechatThread): string | null {
  thread.archived = true;
  thread.updatedAt = Date.now();

  const remaining = [...threadsById.values()]
    .filter((item) => item.mainAgentId === thread.mainAgentId && !item.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  let nextActive = activeThreadByAgent.get(thread.mainAgentId) ?? null;
  if (nextActive === thread.id) {
    nextActive = remaining[0]?.id ?? null;
    activeThreadByAgent.set(thread.mainAgentId, nextActive);
  }

  scheduleSave();
  broadcastEvent(thread.mainAgentId, {
    type: "thread_removed",
    threadId: thread.id,
  });
  broadcastEvent(thread.mainAgentId, {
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
  for (const pending of pendingDeltas.values()) {
    if (pending.timer) clearTimeout(pending.timer);
  }
  pendingDeltas.clear();
}
