import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDebouncedSave, unsavedDraft } from "../client/draft-sync";
import { createEmptyQuestionDraft } from "../shared/questions";

describe("question draft saving", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("flushes a pending save once when the card closes early", () => {
    const save = vi.fn();
    const saver = createDebouncedSave();
    saver.schedule(save, 300);
    vi.advanceTimersByTime(100);
    saver.flush();
    vi.advanceTimersByTime(300);
    saver.flush();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("only runs the latest scheduled save and drops it on cancel", () => {
    const first = vi.fn();
    const second = vi.fn();
    const saver = createDebouncedSave();
    saver.schedule(first, 300);
    saver.schedule(second, 300);
    vi.advanceTimersByTime(300);
    saver.schedule(first, 300);
    saver.cancel();
    saver.flush();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it("keeps local edits until the server draft matches them", () => {
    const local = { activeIndex: 0, selectedLabels: {}, customText: { Notes: "hello wor" } };
    const stale = { ...createEmptyQuestionDraft(), customText: { Notes: "hello" } };
    expect(unsavedDraft(local, stale)).toBe(local);

    const caughtUp = { customText: { Notes: "hello wor" }, selectedLabels: {}, activeIndex: 0 };
    expect(unsavedDraft(local, caughtUp)).toBeNull();
    expect(unsavedDraft(null, stale)).toBeNull();
  });
});
