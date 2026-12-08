import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const chatUxSettings = defineSettings({
  id: "chat-ux",
  scope: "host",
  version: 1,
  schema: z.object({
    bubbleChildPermissions: z.boolean().default(true).catch(true),
    persistQuestions: z.boolean().default(true).catch(true),
    defaultScopedAutoApprove: z.boolean().default(false).catch(false),
  }),
});

export type ChatUxSettings = z.infer<typeof chatUxSettings.schema>;

export const DEFAULT_CHAT_UX_SETTINGS: ChatUxSettings = {
  bubbleChildPermissions: true,
  persistQuestions: true,
  defaultScopedAutoApprove: false,
};
