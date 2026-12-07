import type { SidechatStreamEvent, SidechatThread, SidechatTurn } from "../shared/contracts";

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

const DELTA_THROTTLE_MS = 45;

const subscribersByAgent = new Map<string, Map<number, StreamSubscriber>>();
const pendingDeltas = new Map<string, PendingDelta>();

let subscriberSeq = 0;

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

export function clearAllStreamTimers(): void {
  for (const pending of pendingDeltas.values()) {
    if (pending.timer) clearTimeout(pending.timer);
  }
  pendingDeltas.clear();
  subscribersByAgent.clear();
}
