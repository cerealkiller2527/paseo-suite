import type {
  PluginButtonRegistration,
  PluginClientContext,
  PluginWorkspaceLayout,
} from "@getpaseo/plugin/client";
import {
  emitSidechatIntent,
  subscribeSidechatIntent,
  type SidechatPanelIntent,
} from "./client/events";
import { SidechatPanel } from "./client/panel";
import { SidechatSettingsScreen } from "./client/settings";
import { sidechatSendRpc } from "./shared/contracts";

function openSidechatPanel(workspaceLayout: PluginWorkspaceLayout, agentId: string): void {
  const opened = workspaceLayout.open(
    { panelId: "sidechat", params: { agentId } },
    { placement: { type: "explorer" } },
  );
  const state = workspaceLayout.get();
  if (state.focusedTabId !== opened.tabId && !state.explorer.visible) {
    workspaceLayout.explorer.show();
  }
}

function startComposerPills(
  client: PluginClientContext,
  onOpen: (workspaceLayout: PluginWorkspaceLayout, intent: SidechatPanelIntent) => void,
): () => void {
  const registrations = new Map<string, { workspaceId: string; pill: PluginButtonRegistration }>();
  let disposed = false;
  let releaseSubscription: (() => Promise<void>) | null = null;

  const upsertPill = (agent: {
    id: string;
    workspaceId?: string | null;
    background?: boolean;
    archivedAt?: string | null;
  }) => {
    const existing = registrations.get(agent.id);
    if (agent.background || agent.archivedAt || !agent.workspaceId) {
      if (existing) {
        existing.pill.remove();
        registrations.delete(agent.id);
      }
      return;
    }

    if (existing && existing.workspaceId === agent.workspaceId) {
      return;
    }
    if (existing) {
      existing.pill.remove();
      registrations.delete(agent.id);
    }

    const workspaceId = agent.workspaceId;
    const agentId = agent.id;
    const pill = client.addComposerPill({
      id: `sidechat:${agentId}`,
      workspaceId,
      agentId,
      button: {
        title: "Open Sidechat",
        icon: "MessageSquareText",
        label: "Sidechat",
        behavior: {
          kind: "action",
          onPress() {
            onOpen(client.workspaceLayout(workspaceId), { agentId, focusInput: true });
          },
        },
      },
    });
    registrations.set(agentId, { workspaceId, pill });
  };

  const removePill = (agentId: string) => {
    const existing = registrations.get(agentId);
    if (!existing) return;
    existing.pill.remove();
    registrations.delete(agentId);
  };

  void client.paseo.agents
    .list({ filter: { includeArchived: false }, subscribe: {} })
    .then((result) => {
      if (disposed) {
        return result.subscription.release();
      }
      releaseSubscription = () => result.subscription.release();
      result.subscription.subscribe({
        snapshot({ entries }) {
          if (disposed) return;
          const seen = new Set<string>();
          for (const entry of entries) {
            seen.add(entry.agent.id);
            upsertPill(entry.agent);
          }
          for (const id of registrations.keys()) {
            if (!seen.has(id)) removePill(id);
          }
        },
        update(message) {
          if (disposed || message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert") {
            upsertPill(update.agent);
          } else if (update.kind === "remove") {
            removePill(update.agentId);
          }
        },
      });
      return undefined;
    })
    .catch(() => {
      // Older hosts or transient disconnect; Command Center & slash commands remain active.
    });

  return () => {
    disposed = true;
    for (const entry of registrations.values()) {
      entry.pill.remove();
    }
    registrations.clear();
    if (releaseSubscription) {
      void releaseSubscription().catch(() => {});
      releaseSubscription = null;
    }
  };
}

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];
  let openingLocally = false;

  const openLocally = (workspaceLayout: PluginWorkspaceLayout, intent: SidechatPanelIntent) => {
    openingLocally = true;
    try {
      openSidechatPanel(workspaceLayout, intent.agentId);
      emitSidechatIntent(intent);
    } finally {
      openingLocally = false;
    }
  };

  cleanups.push(
    subscribeSidechatIntent((intent) => {
      if (openingLocally || !intent.workspaceId) return;
      try {
        openSidechatPanel(client.workspaceLayout(intent.workspaceId), intent.agentId);
      } catch {
        // Workspace layout may not be available on this client yet.
      }
    }),
  );

  cleanups.push(
    client.addAgentPanel({
      id: "sidechat",
      title: "Sidechat",
      icon: "MessageSquareText",
      locations: ["explorer", "workspace"],
      Component: SidechatPanel,
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "btw",
      description: "Ask a quick side question in Sidechat",
      argumentHint: "<question>",
      context: "agent",
      async onSubmit({ args, agent, rpc, workspaceLayout }) {
        const prompt = args.trim();
        if (!prompt) {
          openLocally(workspaceLayout, { agentId: agent.id, mode: "ask", focusInput: true });
          return;
        }
        openLocally(workspaceLayout, { agentId: agent.id, mode: "ask" });
        await rpc(sidechatSendRpc, {
          agentId: agent.id,
          prompt,
          mode: "ask",
        });
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "side",
      description: "Run a scoped side task in Sidechat",
      argumentHint: "<task>",
      context: "agent",
      async onSubmit({ args, agent, rpc, workspaceLayout }) {
        const prompt = args.trim();
        if (!prompt) {
          openLocally(workspaceLayout, { agentId: agent.id, mode: "task", focusInput: true });
          return;
        }
        openLocally(workspaceLayout, { agentId: agent.id, mode: "task" });
        await rpc(sidechatSendRpc, {
          agentId: agent.id,
          prompt,
          mode: "task",
        });
      },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-sidechat",
      title: "Open Sidechat",
      icon: "MessageSquareText",
      keywords: ["btw", "side", "sidechat", "ask", "question"],
      context: "agent",
      onSelect({ agent, workspaceLayout }) {
        openLocally(workspaceLayout, { agentId: agent.id, focusInput: true });
      },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-sidechat-settings",
      title: "Sidechat Settings",
      icon: "SlidersHorizontal",
      keywords: ["sidechat", "btw", "settings"],
      context: "global",
      onSelect({ openSettings }) {
        openSettings("settings");
      },
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "settings",
      title: "Sidechat",
      icon: "MessageSquareText",
      Component: SidechatSettingsScreen,
    }),
  );

  cleanups.push(startComposerPills(client, openLocally));

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
