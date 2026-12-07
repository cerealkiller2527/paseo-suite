import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const sidechatModeSchema = z.enum(["ask", "task"]);
export type SidechatMode = z.infer<typeof sidechatModeSchema>;

export const sidechatSettings = defineSettings({
  id: "sidechat-settings",
  scope: "host",
  version: 1,
  schema: z.object({
    contextTurns: z.number().int().min(0).max(40).default(8),
    attachToMain: z.boolean().default(true),
    defaultMode: sidechatModeSchema.default("ask"),
  }),
});

export type SidechatSettings = z.infer<typeof sidechatSettings.schema>;

export const DEFAULT_SIDECHAT_SETTINGS: SidechatSettings = {
  contextTurns: 8,
  attachToMain: true,
  defaultMode: "ask",
};
