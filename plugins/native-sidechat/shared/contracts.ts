import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { sidechatModeSchema } from "./settings";

export const sidechatTurnStatusSchema = z.enum(["queued", "running", "done", "stopped", "error"]);
export type SidechatTurnStatus = z.infer<typeof sidechatTurnStatusSchema>;

export const sidechatReferenceSchema = z.object({
  label: z.string().min(1).max(160),
  quote: z.string().min(1).max(8000),
  source: z.string().max(300).optional(),
});
export type SidechatReference = z.infer<typeof sidechatReferenceSchema>;

export const sidechatTurnSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  mainAgentId: z.string(),
  mode: sidechatModeSchema,
  prompt: z.string(),
  reference: sidechatReferenceSchema.optional(),
  status: sidechatTurnStatusSchema,
  answer: z.string(),
  activeActivity: z.string().nullable(),
  error: z.string().nullable(),
  provider: z.string(),
  model: z.string(),
  createdAt: z.number(),
  startedAt: z.number().nullable(),
  finishedAt: z.number().nullable(),
});
export type SidechatTurn = z.infer<typeof sidechatTurnSchema>;

export const sidechatThreadSchema = z.object({
  id: z.string(),
  mainAgentId: z.string(),
  workspaceId: z.string(),
  sideAgentId: z.string().nullable(),
  title: z.string(),
  mode: sidechatModeSchema,
  provider: z.string(),
  model: z.string(),
  createdAt: z.number(),
  updatedAt: z.number(),
  archived: z.boolean(),
  turns: z.array(sidechatTurnSchema),
});
export type SidechatThread = z.infer<typeof sidechatThreadSchema>;

export const sidechatThreadMetaSchema = sidechatThreadSchema.omit({ turns: true });
export type SidechatThreadMeta = z.infer<typeof sidechatThreadMetaSchema>;

export const providerModelItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  description: z.string().nullable(),
  isDefault: z.boolean(),
});
export type ProviderModelItem = z.infer<typeof providerModelItemSchema>;

export const providerCatalogItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  available: z.boolean(),
  status: z.string(),
  defaultModeId: z.string().nullable(),
  models: z.array(providerModelItemSchema),
});
export type ProviderCatalogItem = z.infer<typeof providerCatalogItemSchema>;

export const sidechatStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    threads: z.array(sidechatThreadSchema),
    activeThreadId: z.string().nullable(),
  }),
  z.object({
    type: z.literal("thread_upsert"),
    thread: sidechatThreadMetaSchema,
  }),
  z.object({
    type: z.literal("thread_removed"),
    threadId: z.string(),
  }),
  z.object({
    type: z.literal("active_thread"),
    activeThreadId: z.string().nullable(),
  }),
  z.object({
    type: z.literal("turn_upsert"),
    turn: sidechatTurnSchema,
  }),
  z.object({
    type: z.literal("turn_removed"),
    threadId: z.string(),
    turnId: z.string(),
  }),
  z.object({
    type: z.literal("turn_delta"),
    threadId: z.string(),
    turnId: z.string(),
    answer: z.string(),
    activeActivity: z.string().nullable(),
  }),
]);
export type SidechatStreamEvent = z.infer<typeof sidechatStreamEventSchema>;

export const sidechatStream = defineSubscription({
  name: "sidechat.stream",
  input: z.object({
    agentId: z.string().min(1),
  }),
  event: sidechatStreamEventSchema,
});

export const sidechatProvidersRpc = defineRpc({
  name: "sidechat.providers",
  input: z.object({
    cwd: z.string().optional(),
  }),
  output: z.object({
    providers: z.array(providerCatalogItemSchema),
  }),
});

export const sidechatSendRpc = defineRpc({
  name: "sidechat.send",
  input: z.object({
    agentId: z.string().min(1),
    prompt: z.string().trim().min(1).max(16000),
    mode: sidechatModeSchema,
    threadId: z.string().min(1).nullable().optional(),
    provider: z.string().min(1).max(120).optional(),
    model: z.string().min(1).max(200).optional(),
    forceNewThread: z.boolean().optional(),
    reference: sidechatReferenceSchema.optional(),
  }),
  output: z.object({
    threadId: z.string(),
    turnId: z.string(),
  }),
});

export const sidechatStopRpc = defineRpc({
  name: "sidechat.stop",
  input: z.object({
    agentId: z.string().min(1),
    threadId: z.string().min(1),
  }),
  output: z.object({
    stopped: z.boolean(),
  }),
});

export const sidechatCancelQueuedRpc = defineRpc({
  name: "sidechat.cancel_queued",
  input: z.object({
    agentId: z.string().min(1),
    threadId: z.string().min(1),
    turnId: z.string().min(1),
  }),
  output: z.object({
    canceled: z.boolean(),
  }),
});

export const sidechatSelectThreadRpc = defineRpc({
  name: "sidechat.select_thread",
  input: z.object({
    agentId: z.string().min(1),
    threadId: z.string().min(1).nullable(),
  }),
  output: z.object({
    activeThreadId: z.string().nullable(),
  }),
});

export const sidechatArchiveThreadRpc = defineRpc({
  name: "sidechat.archive_thread",
  input: z.object({
    agentId: z.string().min(1),
    threadId: z.string().min(1),
  }),
  output: z.object({
    archived: z.boolean(),
    nextActiveThreadId: z.string().nullable(),
  }),
});
