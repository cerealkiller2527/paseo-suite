import type { PluginHandlerContext, PluginHookAgent } from "@getpaseo/plugin/server";
import type {
  AgentStatus,
  AttentionReason,
  SubagentItem,
  TimelineSubagentItem,
} from "../shared/contracts";

type PaseoApi = PluginHandlerContext["paseo"];

const MAX_DEPTH = 16;
const PARENT_AGENT_LABEL = "paseo.parent-agent-id";

export interface AgentNode {
  id: string;
  parentAgentId: string | null;
  workspaceId: string | null;
  provider: string;
  title: string | null;
  status: AgentStatus;
  cwd: string;
  requiresAttention: boolean;
  attentionReason: AttentionReason | null;
  background: boolean;
}

function readStringOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readAgentParentId(agent: {
  parentAgentId?: unknown;
  labels?: Record<string, string>;
}): string | null {
  const direct = readStringOrNull(agent.parentAgentId);
  if (direct) return direct;
  return readStringOrNull(agent.labels?.[PARENT_AGENT_LABEL]);
}

export class LineageRegistry {
  private readonly nodes = new Map<string, AgentNode>();

  seedFromEntries(
    entries: ReadonlyArray<{
      agent: {
        id: string;
        workspaceId?: string | null;
        parentAgentId?: string | null;
        provider: string;
        title: string | null;
        status: AgentStatus;
        cwd: string;
        requiresAttention?: boolean;
        attentionReason?: AttentionReason | null;
        background?: boolean;
        labels?: Record<string, string>;
      };
    }>,
  ): void {
    for (const entry of entries) {
      const a = entry.agent;
      const existing = this.nodes.get(a.id);
      const parentAgentId = readAgentParentId(a) ?? existing?.parentAgentId ?? null;
      this.nodes.set(a.id, {
        id: a.id,
        parentAgentId,
        workspaceId: a.workspaceId ?? existing?.workspaceId ?? null,
        provider: a.provider,
        title: a.title,
        status: a.status,
        cwd: a.cwd,
        requiresAttention: a.requiresAttention ?? false,
        attentionReason: a.attentionReason ?? null,
        background: a.background ?? false,
      });
    }
  }

  async seed(paseo: PaseoApi): Promise<void> {
    try {
      const list = await paseo.agents.list({ filter: { includeArchived: false } });
      if (Array.isArray(list.entries)) {
        this.seedFromEntries(list.entries);
      }
    } catch {
      // Hosts or mocks without agents.list still populate lineage via lifecycle hooks.
    }
  }

  upsertFromHookAgent(agent: PluginHookAgent, statusOverride?: AgentStatus): AgentNode {
    const existing = this.nodes.get(agent.id);
    const status = statusOverride ?? existing?.status ?? "idle";
    const clearsAttention = statusOverride === "running";
    const node: AgentNode = {
      id: agent.id,
      parentAgentId: readStringOrNull(agent.parentAgentId) ?? existing?.parentAgentId ?? null,
      workspaceId: agent.workspaceId ?? existing?.workspaceId ?? null,
      provider: agent.provider,
      title: agent.title,
      status,
      cwd: agent.cwd,
      requiresAttention: clearsAttention ? false : (existing?.requiresAttention ?? false),
      attentionReason: clearsAttention ? null : (existing?.attentionReason ?? null),
      background: agent.background,
    };
    this.nodes.set(agent.id, node);
    return node;
  }

  setAttention(
    agentId: string,
    requiresAttention: boolean,
    attentionReason: AttentionReason | null,
  ): void {
    const node = this.nodes.get(agentId);
    if (!node) return;
    node.requiresAttention = requiresAttention;
    node.attentionReason = attentionReason;
  }

  setStatus(agentId: string, status: AgentStatus): void {
    const node = this.nodes.get(agentId);
    if (!node) return;
    node.status = status;
  }

  removeAgent(agentId: string): void {
    this.nodes.delete(agentId);
  }

  getNode(agentId: string): AgentNode | undefined {
    return this.nodes.get(agentId);
  }

  getAncestorIds(agentId: string): string[] {
    const chain: string[] = [];
    const visited = new Set<string>();
    let current: string | null = agentId;

    while (current && chain.length <= MAX_DEPTH) {
      if (visited.has(current)) break;
      visited.add(current);
      chain.push(current);
      const node = this.nodes.get(current);
      const parentId = node?.parentAgentId ?? null;
      if (!parentId || visited.has(parentId)) break;
      current = parentId;
    }

    return chain;
  }

  getRootParentId(agentId: string): string {
    const chain = this.getAncestorIds(agentId);
    return chain[chain.length - 1] ?? agentId;
  }

  getAllowedRoots(agentId: string, extraCwd?: string): string[] {
    const roots: string[] = [];
    const seen = new Set<string>();

    const addCwd = (cwd: string | undefined) => {
      if (!cwd) return;
      const trimmed = cwd.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      roots.push(trimmed);
    };

    addCwd(extraCwd);
    for (const id of this.getAncestorIds(agentId)) {
      addCwd(this.nodes.get(id)?.cwd);
    }
    return roots;
  }

  listDescendants(rootAgentId: string): SubagentItem[] {
    const results: SubagentItem[] = [];
    const visited = new Set<string>([rootAgentId]);
    const queue: Array<{ id: string; depth: number }> = [{ id: rootAgentId, depth: 0 }];

    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || current.depth >= MAX_DEPTH) continue;

      const nextDepth = current.depth + 1;
      for (const node of this.nodes.values()) {
        if (node.parentAgentId !== current.id || visited.has(node.id)) {
          continue;
        }
        visited.add(node.id);
        results.push({
          id: node.id,
          parentAgentId: node.parentAgentId,
          provider: node.provider,
          title: node.title,
          status: node.status,
          workspaceId: node.workspaceId,
          cwd: node.cwd,
          requiresAttention: node.requiresAttention,
          attentionReason: node.attentionReason,
          depth: nextDepth,
        });
        queue.push({ id: node.id, depth: nextDepth });
      }
    }

    results.sort((a, b) => {
      if (a.depth !== b.depth) return a.depth - b.depth;
      return (a.title ?? a.id).localeCompare(b.title ?? b.id);
    });
    return results;
  }

  async fetchTimelineSubagents(paseo: PaseoApi, agentId: string): Promise<TimelineSubagentItem[]> {
    try {
      const ref = paseo.agents.ref(agentId);
      if (!ref?.timeline?.refetch) {
        return [];
      }
      const page = await ref.timeline.refetch({ direction: "tail", limit: 30 });
      const byCallId = new Map<string, TimelineSubagentItem>();

      for (const entry of page.entries) {
        const item = entry.item;
        if (item.type !== "tool_call" || item.detail.type !== "sub_agent") {
          continue;
        }
        byCallId.set(item.callId, {
          callId: item.callId,
          subAgentType: item.detail.subAgentType ?? null,
          description: item.detail.description ?? null,
          status: item.status,
        });
      }

      return Array.from(byCallId.values()).slice(-20);
    } catch {
      return [];
    }
  }
}
