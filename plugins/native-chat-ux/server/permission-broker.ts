import type { PluginHandlerContext, PluginHookPayload } from "@getpaseo/plugin/server";
import type { BubbledPermissionItem } from "../shared/contracts";
import { evaluateScopedAutoApprove } from "./auto-approve";
import type { LineageRegistry } from "./lineage";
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
  private readonly autoApproveParents = new Map<string, boolean>();

  constructor(private readonly now: () => number) {}

  loadAutoApprove(record: Record<string, boolean>): void {
    for (const [agentId, enabled] of Object.entries(record)) {
      this.autoApproveParents.set(agentId, enabled);
    }
  }

  toAutoApproveRecord(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const [agentId, enabled] of this.autoApproveParents.entries()) {
      out[agentId] = enabled;
    }
    return out;
  }

  isAutoApproveEnabled(rootAgentId: string, defaultValue: boolean): boolean {
    if (this.autoApproveParents.has(rootAgentId)) {
      return this.autoApproveParents.get(rootAgentId) === true;
    }
    return defaultValue;
  }

  setAutoApprove(agentId: string, enabled: boolean): void {
    this.autoApproveParents.set(agentId, enabled);
  }

  deleteAutoApprove(agentId: string): boolean {
    return this.autoApproveParents.delete(agentId);
  }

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

  async handleChildPermissionBefore(options: {
    paseo: PaseoApi;
    lineage: LineageRegistry;
    payload: PermissionBeforePayload;
    rootParentId: string;
    defaultAutoApprove: boolean;
    bubbleChildPermissions: boolean;
  }): Promise<boolean> {
    const { paseo, lineage, payload, rootParentId, defaultAutoApprove, bubbleChildPermissions } =
      options;
    const { agent, request } = payload;

    if (this.isAutoApproveEnabled(rootParentId, defaultAutoApprove)) {
      const allowedRoots = lineage.getAllowedRoots(agent.id, agent.cwd);
      const decision = evaluateScopedAutoApprove({ request, childCwd: agent.cwd, allowedRoots });
      if (decision.allow) {
        try {
          await paseo.agents.ref(agent.id).respondToPermission({
            requestId: request.id,
            response: { behavior: "allow" },
          });
          return false;
        } catch {
          // Fall back to bubbling when automatic approval fails on the daemon.
        }
      }
    }

    if (!bubbleChildPermissions) return false;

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
    return true;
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
