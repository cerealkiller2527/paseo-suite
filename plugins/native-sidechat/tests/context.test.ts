import { describe, expect, it } from "vitest";
import type { SidechatTurn } from "../shared/contracts";
import {
  MAX_CHARS_PER_MESSAGE,
  MAX_TOTAL_CHARS,
  buildInitialSidePrompt,
  buildMainContextDigest,
  buildRecoveryPrompt,
  formatFollowupPrompt,
  formatReferenceBlock,
} from "../server/context";

function makeFakePaseo(entries: Array<{ item: Record<string, unknown> }>) {
  return {
    agents: {
      ref() {
        return {
          timeline: {
            async refetch() {
              return { entries };
            },
          },
        };
      },
    },
  } as unknown as Parameters<typeof buildMainContextDigest>[0];
}

function makeTurn(index: number, prompt: string, answer: string): SidechatTurn {
  return {
    id: `turn_${index}`,
    threadId: "thr_1",
    mainAgentId: "agt_1",
    mode: "ask",
    prompt,
    status: "done",
    answer,
    activeActivity: null,
    error: null,
    provider: "claude",
    model: "claude-sonnet-4-5",
    createdAt: index * 1000,
    startedAt: index * 1000,
    finishedAt: index * 1000 + 500,
  };
}

describe("context digest and reference formatting", () => {
  it("truncates individual messages and caps total digest at MAX_TOTAL_CHARS", async () => {
    const entries: Array<{ item: Record<string, unknown> }> = [];
    for (let i = 0; i < 20; i += 1) {
      entries.push({
        item: { type: "user_message", text: `U${i}:${"x".repeat(3000)}` },
      });
      entries.push({
        item: { type: "assistant_message", text: `A${i}:${"y".repeat(3000)}` },
      });
    }

    const digest = await buildMainContextDigest(makeFakePaseo(entries), "agt_1", 20);
    expect(digest.length).toBeLessThanOrEqual(MAX_TOTAL_CHARS);
    expect(digest).toContain("U19:");
    expect(digest).toContain("A19:");
    expect(digest).not.toContain("U0:");

    const firstAssistantLine = digest.split("\n").find((line) => line.startsWith("Assistant: A"));
    expect(firstAssistantLine).toBeDefined();
    expect(firstAssistantLine!.length).toBeLessThanOrEqual(
      "Assistant: ".length + MAX_CHARS_PER_MESSAGE,
    );
  });

  it("formats optional reference with escaped attributes and omits source when absent", () => {
    const withSource = formatReferenceBlock({
      label: 'Quote "main"',
      quote: "const answer = 42;",
      source: "src/a<b&c>.ts:10",
    });
    expect(withSource).toBe(
      '<reference label="Quote &quot;main&quot;" source="src/a&lt;b&amp;c&gt;.ts:10">\nconst answer = 42;\n</reference>',
    );

    const withoutSource = formatReferenceBlock({
      label: "Selection",
      quote: "plain snippet",
    });
    expect(withoutSource).toBe('<reference label="Selection">\nplain snippet\n</reference>');
    expect(withoutSource).not.toContain("source=");
  });

  it("places <reference> cleanly above <question> and <task>", () => {
    const askPrompt = buildInitialSidePrompt("User: hi", "Explain this", "ask", {
      label: "Snippet",
      quote: "fn broken() {}",
      source: "lib.rs:5",
    });
    expect(askPrompt.indexOf('<reference label="Snippet" source="lib.rs:5">')).toBeGreaterThan(-1);
    expect(askPrompt.indexOf('<reference label="Snippet"')).toBeLessThan(
      askPrompt.indexOf("<question>"),
    );

    const taskPrompt = buildInitialSidePrompt("", "Fix bug", "task", {
      label: "Snippet",
      quote: "fn broken() {}",
    });
    expect(taskPrompt.indexOf('<reference label="Snippet">')).toBeLessThan(
      taskPrompt.indexOf("<task>"),
    );
    expect(taskPrompt).not.toContain('source="');

    const followupPlain = formatFollowupPrompt("next?", "ask");
    expect(followupPlain).toBe("next?");

    const followupRef = formatFollowupPrompt("next?", "ask", {
      label: "Sel",
      quote: "abc",
    });
    expect(followupRef).toContain('<reference label="Sel">\nabc\n</reference>\n\n<question>');
  });

  it("keeps combined main_context and sidechat_history strictly within MAX_TOTAL_CHARS", () => {
    const hugeBlocks: string[] = [];
    for (let i = 0; i < 12; i += 1) {
      hugeBlocks.push(`User: Turn ${i} ${"m".repeat(1200)}`);
    }
    const oversizedDigest = hugeBlocks.join("\n\n");
    const priorTurns = Array.from({ length: 6 }, (_, i) =>
      makeTurn(i + 1, `Question ${i} ${"p".repeat(800)}`, `Answer ${i} ${"a".repeat(1000)}`),
    );

    const recovery = buildRecoveryPrompt(oversizedDigest, priorTurns, "Current ask", "ask", {
      label: "Current Ref",
      quote: "selected quote",
      source: "notes.md",
    });

    const mainMatch = /<main_context>\n([\s\S]*?)\n<\/main_context>/.exec(recovery);
    const historyMatch = /<sidechat_history>\n([\s\S]*?)\n<\/sidechat_history>/.exec(recovery);

    expect(historyMatch).not.toBeNull();
    const mainLen = mainMatch?.[1]?.length ?? 0;
    const historyLen = historyMatch?.[1]?.length ?? 0;

    expect(mainLen + historyLen).toBeLessThanOrEqual(MAX_TOTAL_CHARS);
    expect(historyMatch?.[1]).toContain("Question 5");
    expect(recovery.indexOf('<reference label="Current Ref" source="notes.md">')).toBeLessThan(
      recovery.indexOf("<question>"),
    );
  });
});
