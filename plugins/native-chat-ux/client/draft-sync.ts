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

function sameEntries(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => JSON.stringify(a[key]) === JSON.stringify(b[key]))
  );
}

// Snapshots can lag behind typing, so local edits win until the server has them.
export function unsavedDraft(
  local: QuestionDraft | null,
  server: QuestionDraft,
): QuestionDraft | null {
  if (!local) return null;
  const saved =
    local.activeIndex === server.activeIndex &&
    sameEntries(local.selectedLabels, server.selectedLabels) &&
    sameEntries(local.customText, server.customText);
  return saved ? null : local;
}
