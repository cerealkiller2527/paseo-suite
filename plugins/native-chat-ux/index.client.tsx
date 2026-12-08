import type { PluginClientContext } from "@getpaseo/plugin/client";
import { openOrchestrationPanel, startComposerPills } from "./client/composer-pills";
import { OrchestrationPanel } from "./client/orchestration-panel";
import { ChatUxSettingsScreen } from "./client/settings-screen";

export default function contribute(client: PluginClientContext) {
  const cleanups: Array<() => void> = [];

  cleanups.push(
    client.addAgentPanel({
      id: "orchestration",
      title: "Subagents & Questions",
      icon: "GitBranch",
      locations: ["explorer", "workspace"],
      Component: OrchestrationPanel,
    }),
  );

  cleanups.push(
    client.addSettingsScreen({
      id: "settings",
      title: "Chat UX",
      icon: "Sparkles",
      Component: ChatUxSettingsScreen,
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-subagents-and-questions",
      title: "Open Subagents & Questions",
      icon: "GitBranch",
      keywords: ["subagents", "questions", "permissions", "auto-approve", "orchestration"],
      context: "agent",
      onSelect({ agent, workspaceLayout }) {
        openOrchestrationPanel(workspaceLayout, agent.id);
      },
    }),
  );

  cleanups.push(
    client.addCommandCenterItem({
      id: "open-chat-ux-settings",
      title: "Chat UX Settings",
      icon: "Sparkles",
      keywords: ["chat ux", "subagents", "questions", "permissions", "settings"],
      context: "global",
      onSelect({ openSettings }) {
        openSettings("settings");
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "subagents",
      description: "Open Subagents & Questions panel",
      argumentHint: "",
      context: "agent",
      onSubmit({ agent, workspaceLayout }) {
        openOrchestrationPanel(workspaceLayout, agent.id);
      },
    }),
  );

  cleanups.push(
    client.addSlashCommand({
      name: "questions",
      description: "Open Question Tray panel",
      argumentHint: "",
      context: "agent",
      onSubmit({ agent, workspaceLayout }) {
        openOrchestrationPanel(workspaceLayout, agent.id);
      },
    }),
  );

  cleanups.push(startComposerPills(client));

  return () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
  };
}
