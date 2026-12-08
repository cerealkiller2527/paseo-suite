import type { PluginHandlerContext, PluginHookPayload } from "@getpaseo/plugin/server";
import type { BubbledPermissionItem } from "../shared/contracts";
import { toErrorMessage } from "./question-store";

type PaseoApi = PluginHandlerContext["paseo"];
type PermissionBeforePayload = PluginHookPayload<"agent.permission.before">;
type PermissionAfterPayload = PluginHookPayload<"agent.permission.after">;
type PermissionRequest = PermissionBeforePayload["request"];
type PermissionResponse = PermissionAfterPayload["resolution"];

interface InternalBubbledPermission {
  rootParentId: string;
  item: BubbledPermissionItem;
}

function summarizeRequestDetail(request: PermissionRequest): string | null {
  const detail = request.detail;
  if (!detail) return null;
  switch (detail.type) {
    case "shell":
      return detail.command;
    case "read":
    case "edit":
    case "write":
      return detail.filePath;
    case "search":
      return detail.query;
    case "fetch":
      return detail.url;
    case "plan":
      return detail.text.slice(0, 240);
    default:
      return null;
  }
}

export class PermissionBroker {
  private readonly bubbled = new Map<string, InternalBubbledPermission>();

  constructor(private readonly now: () => number) {}

  hasPendingForAgent(agentId: string): boolean {
    for (const entry of this.bubbled.values()) {
      if (entry.item.childAgentId === agentId) return true;
    }
    return false;
  }

  clearForAgent(agentId: string): void {
    for (const [key, entry] of this.bubbled.entries()) {
      if (entry.item.childAgentId === agentId) {
        this.bubbled.delete(key);
      }
    }
  }

  deleteByKey(key: string): boolean {
    return this.bubbled.delete(key);
  }

  listForSubtree(
    targetAgentId: string,
    descendantIds: ReadonlySet<string>,
  ): BubbledPermissionItem[] {
    return Array.from(this.bubbled.values())
      .filter(
        (entry) =>
          entry.rootParentId === targetAgentId || descendantIds.has(entry.item.childAgentId),
      )
      .map((entry) => entry.item)
      .toSorted((a, b) => a.createdAt - b.createdAt);
  }

  bubbleChildPermission(payload: PermissionBeforePayload, rootParentId: string): void {
    const { agent, request } = payload;

    const key = `${agent.id}:${request.id}`;
    this.bubbled.set(key, {
      rootParentId,
      item: {
        key,
        requestId: request.id,
        childAgentId: agent.id,
        childTitle: agent.title,
        childProvider: agent.provider,
        kind: request.kind,
        name: request.name,
        title: request.title ?? null,
        description: request.description ?? null,
        summary: summarizeRequestDetail(request),
        actions: request.actions ? [...request.actions] : [],
        createdAt: this.now(),
      },
    });
  }

  async respondPermission(
    paseo: PaseoApi,
    input: {
      targetAgentId: string;
      requestId: string;
      behavior: "allow" | "deny";
      selectedActionId?: string;
      message?: string;
    },
  ): Promise<{ ok: boolean; error?: string }> {
    const response: PermissionResponse =
      input.behavior === "allow"
        ? {
            behavior: "allow",
            ...(input.selectedActionId ? { selectedActionId: input.selectedActionId } : {}),
          }
        : {
            behavior: "deny",
            ...(input.selectedActionId ? { selectedActionId: input.selectedActionId } : {}),
            ...(input.message ? { message: input.message } : {}),
          };

    try {
      await paseo.agents.ref(input.targetAgentId).respondToPermission({
        requestId: input.requestId,
        response,
      });
    } catch (error) {
      return { ok: false, error: toErrorMessage(error, "Failed to respond to permission.") };
    }

    this.bubbled.delete(`${input.targetAgentId}:${input.requestId}`);
    return { ok: true };
  }
}
