import { describe, expect, it } from "vitest";
import {
  sidechatSendRpc,
  sidechatStreamEventSchema,
  sidechatThreadSchema,
} from "../shared/contracts";
import { DEFAULT_SIDECHAT_SETTINGS, sidechatSettings } from "../shared/settings";

describe("native-sidechat contracts (v1 baseline)", () => {
  it("validates default settings and bounds", () => {
    expect(sidechatSettings.schema.parse({})).toEqual(DEFAULT_SIDECHAT_SETTINGS);
    expect(() => sidechatSettings.schema.parse({ contextTurns: 999 })).toThrow();
    expect(() => sidechatSettings.schema.parse({ defaultMode: "invalid" })).toThrow();
  });

  it("validates send RPC input and trims prompt whitespace", () => {
    const parsed = sidechatSendRpc.input.parse({
      agentId: "agt_123",
      prompt: "  explain this diff  ",
      mode: "ask",
    });
    expect(parsed.prompt).toBe("explain this diff");
    expect(() =>
      sidechatSendRpc.input.parse({ agentId: "agt_123", prompt: "   ", mode: "ask" }),
    ).toThrow();
  });

  it("validates stream delta and thread snapshot payloads", () => {
    const thread = sidechatThreadSchema.parse({
      id: "thr_1",
      mainAgentId: "agt_1",
      workspaceId: "wks_1",
      sideAgentId: null,
      title: "Quick check",
      mode: "ask",
      provider: "claude",
      model: "claude-sonnet-5-5",
      createdAt: 1000,
      updatedAt: 1000,
      archived: false,
      turns: [],
    });
    const event = sidechatStreamEventSchema.parse({
      type: "snapshot",
      threads: [thread],
      activeThreadId: thread.id,
    });
    expect(event.type).toBe("snapshot");
  });
});
