import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { questionDraftSchema, questionItemSchema } from "./questions";

export const agentStatusSchema = z.enum(["initializing", "idle", "running", "error", "closed"]);
export type AgentStatus = z.infer<typeof agentStatusSchema>;

export const attentionReasonSchema = z.enum(["finished", "error", "permission"]);
export type AttentionReason = z.infer<typeof attentionReasonSchema>;

export const subagentItemSchema = z.object({
  id: z.string(),
  parentAgentId: z.string().nullable(),
  provider: z.string(),
  title: z.string().nullable(),
  status: agentStatusSchema,
  workspaceId: z.string().nullable(),
  cwd: z.string(),
  requiresAttention: z.boolean(),
  attentionReason: attentionReasonSchema.nullable(),
  depth: z.number().int().min(1),
});

export type SubagentItem = z.infer<typeof subagentItemSchema>;

export const timelineSubagentSchema = z.object({
  callId: z.string(),
  subAgentType: z.string().nullable(),
  description: z.string().nullable(),
  status: z.enum(["running", "completed", "failed", "canceled"]),
});

export type TimelineSubagentItem = z.infer<typeof timelineSubagentSchema>;

export const permissionActionSchema = z.object({
  id: z.string(),
  label: z.string(),
  behavior: z.enum(["allow", "deny"]),
  variant: z.enum(["primary", "secondary", "danger"]).optional(),
  intent: z.enum(["implement", "implement_resume", "dismiss"]).optional(),
});

export type PermissionActionItem = z.infer<typeof permissionActionSchema>;

export const bubbledPermissionSchema = z.object({
  key: z.string(),
  requestId: z.string(),
  childAgentId: z.string(),
  childTitle: z.string().nullable(),
  childProvider: z.string(),
  kind: z.enum(["tool", "plan", "question", "mode", "other"]),
  name: z.string(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  summary: z.string().nullable(),
  actions: z.array(permissionActionSchema),
  createdAt: z.number(),
});

export type BubbledPermissionItem = z.infer<typeof bubbledPermissionSchema>;

export const trackedQuestionSchema = z.object({
  key: z.string(),
  requestId: z.string(),
  targetAgentId: z.string(),
  targetAgentTitle: z.string().nullable(),
  isChild: z.boolean(),
  title: z.string(),
  description: z.string().nullable(),
  questions: z.array(questionItemSchema),
  rawInput: z.record(z.string(), z.unknown()).nullable(),
  status: z.enum(["live", "deferred"]),
  draft: questionDraftSchema,
  updatedAt: z.number(),
});

export type TrackedQuestionItem = z.infer<typeof trackedQuestionSchema>;

export const agentOrchestrationStateSchema = z.object({
  subagents: z.array(subagentItemSchema),
  timelineSubagents: z.array(timelineSubagentSchema),
  bubbledPermissions: z.array(bubbledPermissionSchema),
  questions: z.array(trackedQuestionSchema),
  scopedAutoApprove: z.boolean(),
});

export type AgentOrchestrationState = z.infer<typeof agentOrchestrationStateSchema>;

export const chatUxStreamEventSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("snapshot"),
    state: agentOrchestrationStateSchema,
  }),
]);

export type ChatUxStreamEvent = z.infer<typeof chatUxStreamEventSchema>;

export const chatUxAgentStream = defineSubscription({
  name: "chatux.agent_stream",
  input: z.object({
    agentId: z.string().min(1),
  }),
  event: chatUxStreamEventSchema,
});

export const chatuxSetAutoApproveRpc = defineRpc({
  name: "chatux.set_auto_approve",
  input: z.object({
    agentId: z.string().min(1),
    enabled: z.boolean(),
  }),
  output: z.object({
    scopedAutoApprove: z.boolean(),
  }),
});

export const chatuxRespondPermissionRpc = defineRpc({
  name: "chatux.respond_permission",
  input: z.object({
    targetAgentId: z.string().min(1),
    requestId: z.string().min(1),
    behavior: z.enum(["allow", "deny"]),
    selectedActionId: z.string().optional(),
    message: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const chatuxSaveQuestionDraftRpc = defineRpc({
  name: "chatux.save_question_draft",
  input: z.object({
    key: z.string().min(1),
    draft: questionDraftSchema,
  }),
  output: z.object({
    ok: z.boolean(),
  }),
});

export const chatuxSubmitQuestionRpc = defineRpc({
  name: "chatux.submit_question",
  input: z.object({
    key: z.string().min(1),
    draft: questionDraftSchema,
  }),
  output: z.object({
    ok: z.boolean(),
    mode: z.enum(["permission", "deferred-message"]),
    error: z.string().optional(),
  }),
});

export const chatuxDismissQuestionRpc = defineRpc({
  name: "chatux.dismiss_question",
  input: z.object({
    key: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});

export const chatuxStopAgentRpc = defineRpc({
  name: "chatux.stop_agent",
  input: z.object({
    agentId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().optional(),
  }),
});
