import type { QuestionDraft } from "../shared/questions";

export function createDebouncedSave() {
  let pending: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function cancel(): void {
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  }

  function flush(): void {
    const save = pending;
    cancel();
    save?.();
  }

  function schedule(save: () => void, delayMs: number): void {
    cancel();
    pending = save;
    timer = setTimeout(flush, delayMs);
  }

  return { schedule, flush, cancel };
}

function sortedEntries(record: Record<string, unknown>) {
  return Object.keys(record)
    .toSorted()
    .map((key) => [key, record[key]]);
}

function fingerprint(draft: QuestionDraft): string {
  return JSON.stringify([
    draft.activeIndex,
    sortedEntries(draft.selectedLabels),
    sortedEntries(draft.customText),
  ]);
}

export interface DraftSync {
  draft: QuestionDraft;
  seen: string;
  sent: readonly string[];
  takeovers: number;
}

export function createDraftSync(server: QuestionDraft): DraftSync {
  return { draft: server, seen: fingerprint(server), sent: [], takeovers: 0 };
}

export function editDraft(sync: DraftSync, draft: QuestionDraft): DraftSync {
  return { ...sync, draft, sent: [...sync.sent, fingerprint(draft)] };
}

// Echoes of our own saves can lag behind typing. Anything else came from somewhere else and wins.
export function receiveDraft(sync: DraftSync, server: QuestionDraft): DraftSync {
  const seen = fingerprint(server);
  if (seen === sync.seen) return sync;
  const echo = sync.sent.indexOf(seen);
  if (echo >= 0) return { ...sync, seen, sent: sync.sent.slice(echo + 1) };
  return { draft: server, seen, sent: [], takeovers: sync.takeovers + 1 };
}
