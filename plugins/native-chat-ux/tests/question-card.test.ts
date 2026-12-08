import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuestionCard } from "../client/question-card";
import type { TrackedQuestionItem } from "../shared/contracts";
import { createEmptyQuestionDraft, parseQuestionItems } from "../shared/questions";

// No React renderer is installed, so these few hooks run the card as a plain function.
const hooks = vi.hoisted(() => ({
  slots: [] as unknown[],
  cursor: 0,
  dirty: false,
  effects: [] as Array<() => void>,
  cleanups: new Map<number, () => void>(),
}));

vi.mock("react", () => ({
  useState(initial: unknown) {
    const slot = hooks.cursor++;
    if (!(slot in hooks.slots)) {
      hooks.slots[slot] = typeof initial === "function" ? initial() : initial;
    }
    const set = (next: unknown) => {
      const value = typeof next === "function" ? next(hooks.slots[slot]) : next;
      if (value === hooks.slots[slot]) return;
      hooks.slots[slot] = value;
      hooks.dirty = true;
    };
    return [hooks.slots[slot], set];
  },
  useEffect(effect: () => (() => void) | void, deps: unknown[]) {
    const slot = hooks.cursor++;
    const previous = hooks.slots[slot] as unknown[] | undefined;
    if (previous && deps.every((dep, i) => dep === previous[i])) return;
    hooks.slots[slot] = deps;
    hooks.effects.push(() => {
      hooks.cleanups.get(slot)?.();
      const cleanup = effect();
      if (cleanup) hooks.cleanups.set(slot, cleanup);
    });
  },
  useMemo: (build: () => unknown) => build(),
}));
vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  Pressable: "Pressable",
  StyleSheet: { create: (styles: unknown) => styles },
  Text: "Text",
  View: "View",
}));
vi.mock("@getpaseo/plugin/client/ui", () => ({ Icon: "Icon", TextInput: "TextInput" }));

interface Element {
  props: {
    children?: ReactNode;
    customText?: string;
    onChangeCustomText?(text: string): void;
    onPress?(): void;
  };
}

function findElement(node: ReactNode, match: (el: Element) => boolean): Element | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match);
      if (found) return found;
    }
    return null;
  }
  if (!node || typeof node !== "object") return null;
  const element = node as unknown as Element;
  return match(element) ? element : findElement(element.props.children, match);
}

const item: TrackedQuestionItem = {
  key: "agt:req",
  requestId: "req",
  targetAgentId: "agt",
  targetAgentTitle: "Agent",
  isChild: false,
  title: "Notes",
  description: null,
  questions: parseQuestionItems({ questions: [{ header: "H", question: "Q?", options: [] }] }),
  rawInput: null,
  status: "live",
  draft: createEmptyQuestionDraft(),
  updatedAt: 1,
};

function typed(text: string) {
  return { activeIndex: 0, selectedLabels: { H: [] }, customText: { H: text } };
}

function labelOf(el: Element) {
  return (el.props.children as Element | undefined)?.props?.children;
}

function mountCard() {
  const onSaveDraft = vi.fn();
  const onDismiss = vi.fn();
  let current = item;
  let tree: ReactNode = null;

  function render() {
    do {
      hooks.cursor = 0;
      hooks.dirty = false;
      tree = QuestionCard({
        theme: { colors: {} } as never,
        compact: false,
        item: current,
        pending: false,
        errorMessage: null,
        onSaveDraft,
        onSubmit: vi.fn(),
        onDismiss,
      });
    } while (hooks.dirty);
    for (const effect of hooks.effects.splice(0)) effect();
  }

  const editor = () => findElement(tree, (el) => Boolean(el.props.onChangeCustomText))!;
  render();

  return {
    onSaveDraft,
    onDismiss,
    text: () => editor().props.customText,
    type(text: string) {
      editor().props.onChangeCustomText?.(text);
      render();
    },
    snapshot(draft: TrackedQuestionItem["draft"]) {
      current = { ...current, draft, updatedAt: current.updatedAt + 1 };
      render();
    },
    dismiss() {
      findElement(tree, (el) => labelOf(el) === "Dismiss")!.props.onPress?.();
    },
    unmount() {
      for (const cleanup of hooks.cleanups.values()) cleanup();
    },
  };
}

describe("question card drafts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hooks.slots.length = 0;
    hooks.effects.length = 0;
    hooks.cleanups.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("saves pending text when closed early", () => {
    const card = mountCard();
    card.type("hello");
    card.unmount();
    expect(card.onSaveDraft).toHaveBeenCalledWith("agt:req", typed("hello"));
  });

  it("ignores snapshots that are stale or echo its own earlier saves", () => {
    const card = mountCard();
    card.type("a");
    vi.advanceTimersByTime(300);
    card.type("ab");
    card.snapshot(createEmptyQuestionDraft());
    card.snapshot(typed("a"));
    expect(card.text()).toBe("ab");
    vi.advanceTimersByTime(300);
    card.snapshot(typed("ab"));
    expect(card.text()).toBe("ab");
  });

  it("takes a draft it did not send and drops its own pending save", () => {
    const card = mountCard();
    card.type("mine");
    card.snapshot(typed("from phone"));
    expect(card.text()).toBe("from phone");
    vi.advanceTimersByTime(300);
    card.unmount();
    expect(card.onSaveDraft).not.toHaveBeenCalled();
  });

  it("does not save pending text after dismiss", () => {
    const card = mountCard();
    card.type("never mind");
    card.dismiss();
    card.unmount();
    vi.advanceTimersByTime(300);
    expect(card.onDismiss).toHaveBeenCalledWith("agt:req");
    expect(card.onSaveDraft).not.toHaveBeenCalled();
  });
});
