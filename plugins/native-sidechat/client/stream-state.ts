import type {
  ProviderCatalogItem,
  ProviderModelItem,
  SidechatStreamEvent,
  SidechatThread,
} from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";

export interface SidechatStreamState {
  threads: SidechatThread[];
  activeThreadId: string | null;
}

export const INITIAL_STREAM_STATE: SidechatStreamState = {
  threads: [],
  activeThreadId: null,
};

export function formatDuration(startedAt: number | null, finishedAt: number | null): string | null {
  if (!startedAt || !finishedAt || finishedAt < startedAt) return null;
  const seconds = (finishedAt - startedAt) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

export function shortModelLabel(
  modelId: string,
  providerId: string,
  providers: readonly ProviderCatalogItem[],
): string {
  const provider = providers.find((item) => item.id === providerId);
  const match = provider?.models.find((item) => item.id === modelId);
  return match?.label || modelId || provider?.label || providerId;
}

export function formatComposerQuote(
  question: string,
  answer: string,
  currentPrompt: string,
): string {
  const singleLineQ = question.replace(/\s+/g, " ").trim();
  const truncatedQ = singleLineQ.length > 120 ? `${singleLineQ.slice(0, 117)}...` : singleLineQ;
  const block = `> Sidechat (${truncatedQ}):\n\n${answer.trim()}\n\n`;
  if (currentPrompt.trim().length > 0 && !currentPrompt.endsWith("\n")) {
    return `\n\n${block}`;
  }
  return block;
}

export function didThreadConfigChange(
  thread: SidechatThread | null,
  mode: SidechatMode,
  provider: string,
  model: string,
): boolean {
  if (!thread || thread.turns.length === 0) return false;
  if (thread.mode !== mode) return true;
  if (provider && thread.provider !== provider) return true;
  if (model && thread.model !== model) return true;
  return false;
}

export function applyStreamEvent(
  prev: SidechatStreamState,
  event: SidechatStreamEvent,
): SidechatStreamState {
  if (event.type === "snapshot") {
    return {
      threads: event.threads,
      activeThreadId: event.activeThreadId,
    };
  }

  if (event.type === "active_thread") {
    return {
      ...prev,
      activeThreadId: event.activeThreadId,
    };
  }

  if (event.type === "thread_removed") {
    const remaining = prev.threads.filter((thread) => thread.id !== event.threadId);
    const nextActive =
      prev.activeThreadId === event.threadId ? (remaining[0]?.id ?? null) : prev.activeThreadId;
    return {
      threads: remaining,
      activeThreadId: nextActive,
    };
  }

  if (event.type === "thread_upsert") {
    const index = prev.threads.findIndex((thread) => thread.id === event.thread.id);
    const existingTurns = prev.threads[index]?.turns ?? [];
    const updated: SidechatThread = {
      ...event.thread,
      turns: existingTurns,
    };
    const unsorted =
      index >= 0
        ? prev.threads.map((item, idx) => (idx === index ? updated : item))
        : [updated, ...prev.threads];
    const nextThreads = unsorted.toSorted((a, b) => b.updatedAt - a.updatedAt);
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_upsert") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.turn.threadId) return thread;
      const existingIndex = thread.turns.findIndex((turn) => turn.id === event.turn.id);
      const nextTurns =
        existingIndex >= 0
          ? thread.turns.map((turn, idx) => (idx === existingIndex ? event.turn : turn))
          : [...thread.turns, event.turn];
      return {
        ...thread,
        turns: nextTurns,
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_removed") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.threadId) return thread;
      return {
        ...thread,
        turns: thread.turns.filter((turn) => turn.id !== event.turnId),
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_delta") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.threadId) return thread;
      return {
        ...thread,
        turns: thread.turns.map((turn) =>
          turn.id === event.turnId
            ? {
                ...turn,
                answer: event.answer,
                activeActivity: event.activeActivity,
              }
            : turn,
        ),
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  return prev;
}

export function summarizeThreadQueue(thread: SidechatThread | null): {
  isBusy: boolean;
  queuedCount: number;
} {
  if (!thread) return { isBusy: false, queuedCount: 0 };
  let isBusy = false;
  let queuedCount = 0;
  for (const turn of thread.turns) {
    if (turn.status === "running") isBusy = true;
    else if (turn.status === "queued") {
      isBusy = true;
      queuedCount += 1;
    }
  }
  return { isBusy, queuedCount };
}

export function filterProviderModels(
  provider: ProviderCatalogItem | null,
  query: string,
): readonly ProviderModelItem[] {
  if (!provider) return [];
  const q = query.trim().toLowerCase();
  if (!q) return provider.models;
  return provider.models.filter(
    (m) =>
      m.label.toLowerCase().includes(q) ||
      m.id.toLowerCase().includes(q) ||
      (m.description?.toLowerCase().includes(q) ?? false),
  );
}
