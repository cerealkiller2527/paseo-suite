import { describe, expect, it } from "vitest";
import {
  sidechatReferenceSchema,
  sidechatSendRpc,
  sidechatStreamEventSchema,
  sidechatThreadSchema,
  sidechatTurnSchema,
} from "../shared/contracts";
import { DEFAULT_SIDECHAT_SETTINGS, sidechatSettings } from "../shared/settings";

describe("native-sidechat contracts", () => {
  it("validates default settings and bounds", () => {
    expect(sidechatSettings.schema.parse({})).toEqual(DEFAULT_SIDECHAT_SETTINGS);
    expect(() => sidechatSettings.schema.parse({ contextTurns: 999 })).toThrow();
    expect(() => sidechatSettings.schema.parse({ defaultMode: "invalid" })).toThrow();
  });

  it("validates reference schema bounds and optional source", () => {
    const withSource = sidechatReferenceSchema.parse({
      label: "Selection",
      quote: "const x = 1;",
      source: "src/index.ts:10-12",
    });
    expect(withSource).toEqual({
      label: "Selection",
      quote: "const x = 1;",
      source: "src/index.ts:10-12",
    });

    const withoutSource = sidechatReferenceSchema.parse({
      label: "Excerpt",
      quote: "Look at this block",
    });
    expect(withoutSource.source).toBeUndefined();

    expect(() => sidechatReferenceSchema.parse({ label: "", quote: "ok" })).toThrow();
    expect(() => sidechatReferenceSchema.parse({ label: "ok", quote: "" })).toThrow();
    expect(() => sidechatReferenceSchema.parse({ label: "a".repeat(161), quote: "ok" })).toThrow();
    expect(() => sidechatReferenceSchema.parse({ label: "ok", quote: "a".repeat(8001) })).toThrow();
    expect(() =>
      sidechatReferenceSchema.parse({ label: "ok", quote: "ok", source: "a".repeat(301) }),
    ).toThrow();
  });

  it("validates send RPC input with and without reference and trims prompt", () => {
    const plain = sidechatSendRpc.input.parse({
      agentId: "agt_123",
      prompt: "  explain this diff  ",
      mode: "ask",
    });
    expect(plain.prompt).toBe("explain this diff");
    expect(plain.reference).toBeUndefined();

    const withRef = sidechatSendRpc.input.parse({
      agentId: "agt_123",
      prompt: "why does this throw?",
      mode: "task",
      reference: {
        label: "Error snippet",
        quote: "TypeError: undefined",
        source: "terminal",
      },
    });
    expect(withRef.reference?.label).toBe("Error snippet");

    expect(() =>
      sidechatSendRpc.input.parse({ agentId: "agt_123", prompt: "   ", mode: "ask" }),
    ).toThrow();
  });

  it("keeps backward compatibility with persisted turns lacking reference", () => {
    const legacyTurn = sidechatTurnSchema.parse({
      id: "turn_1",
      threadId: "thr_1",
      mainAgentId: "agt_1",
      mode: "ask",
      prompt: "what changed?",
      status: "done",
      answer: "Updated parser.",
      activeActivity: null,
      error: null,
      provider: "claude",
      model: "claude-sonnet-4-5",
      createdAt: 1000,
      startedAt: 1010,
      finishedAt: 1050,
    });
    expect(legacyTurn.reference).toBeUndefined();

    const thread = sidechatThreadSchema.parse({
      id: "thr_1",
      mainAgentId: "agt_1",
      workspaceId: "wks_1",
      sideAgentId: null,
      title: "Quick check",
      mode: "ask",
      provider: "claude",
      model: "claude-sonnet-4-5",
      createdAt: 1000,
      updatedAt: 1000,
      archived: false,
      turns: [legacyTurn],
    });

    const event = sidechatStreamEventSchema.parse({
      type: "snapshot",
      threads: [thread],
      activeThreadId: thread.id,
    });
    expect(event.type).toBe("snapshot");
  });
});
