import type {
  PluginButtonContentProps,
  PluginButtonIconProps,
  PluginButtonRegistration,
  PluginClientContext,
  PluginSubscriptionHandle,
  PluginWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { type AgentOrchestrationState, chatUxAgentStream } from "../shared/contracts";
import { QuestionTray } from "./question-tray";
import { SubagentStrip } from "./subagent-strip";
import { useChatUxState } from "./use-chat-ux-state";

export function openOrchestrationPanel(
  workspaceLayout: PluginWorkspaceLayout,
  agentId: string,
): void {
  const opened = workspaceLayout.open(
    { panelId: "orchestration", params: { agentId } },
    { placement: { type: "explorer" } },
  );
  const state = workspaceLayout.get();
  if (state.focusedTabId !== opened.tabId && !state.explorer.visible) {
    workspaceLayout.explorer.show();
  }
}

function WarningBranchIcon({ theme, size }: PluginButtonIconProps) {
  return <Icon name="ShieldAlert" size={size} color={theme.colors.statusWarning} />;
}

function LiveQuestionIcon({ theme, size }: PluginButtonIconProps) {
  return <Icon name="HelpCircle" size={size} color={theme.colors.accent} />;
}

function DeferredQuestionIcon({ theme, size }: PluginButtonIconProps) {
  return <Icon name="HelpCircle" size={size} color={theme.colors.statusWarning} />;
}

function createPopoverFrame(client: PluginClientContext, mode: "subagents" | "questions") {
  return function ChatUxPopover(props: PluginButtonContentProps) {
    if (props.context !== "agent") return null;
    const { theme, layout, agentId, workspaceId, close } = props;
    const { colors } = theme;
    const session = useChatUxState(agentId);

    const openInExplorer = () => {
      close();
      try {
        openOrchestrationPanel(client.workspaceLayout(workspaceId), agentId);
      } catch {
        // Workspace layout may not be available on this client yet.
      }
    };

    return (
      <View
        style={[
          styles.popoverRoot,
          {
            padding: layout.compact ? 14 : 10,
            minWidth: layout.compact ? undefined : 320,
            maxWidth: layout.compact ? undefined : 420,
            backgroundColor: colors.surface1,
          },
        ]}
      >
        {!session.initialized && !session.streamError ? (
          <View style={styles.loadingBox}>
            <Loading />
          </View>
        ) : (
          <ScrollView style={{ maxHeight: layout.compact ? 420 : 360 }}>
            <View style={{ gap: 12 }}>
              {session.streamError ? (
                <Text style={{ fontSize: 12, color: colors.statusDanger }}>
                  {session.streamError}
                </Text>
              ) : null}

              {mode === "questions" ? (
                <QuestionTray
                  theme={theme}
                  compact={layout.compact}
                  questions={session.state.questions}
                  pendingKey={session.pendingQuestionKey}
                  errorByKey={session.questionErrorByKey}
                  onSaveDraft={session.saveQuestionDraft}
                  onSubmit={session.submitQuestion}
                  onDismiss={session.dismissQuestion}
                />
              ) : (
                <SubagentStrip
                  theme={theme}
                  compact={layout.compact}
                  subagents={session.state.subagents}
                  timelineSubagents={session.state.timelineSubagents}
                  bubbledPermissions={session.state.bubbledPermissions}
                  scopedAutoApprove={session.state.scopedAutoApprove}
                  pendingPermissionKey={session.pendingPermissionKey}
                  pendingStopAgentId={session.pendingStopAgentId}
                  pendingAutoApprove={session.pendingAutoApprove}
                  actionError={session.actionError}
                  onToggleAutoApprove={session.toggleAutoApprove}
                  onRespondPermission={session.respondPermission}
                  onStopAgent={session.stopAgent}
                />
              )}
            </View>
          </ScrollView>
        )}

        <View style={{ height: 1, backgroundColor: colors.border }} />

        <Pressable accessibilityRole="button" onPress={openInExplorer} style={styles.footerBtn}>
          <Icon name="GitBranch" size={12} color={colors.foregroundMuted} />
          <Text style={{ fontSize: 11.5, fontWeight: "500", color: colors.foreground }}>
            Open in Explorer
          </Text>
          <Icon name="ChevronRight" size={12} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    );
  };
}

interface PillEntry {
  workspaceId: string;
  subagentsPill: PluginButtonRegistration;
  questionsPill: PluginButtonRegistration;
  subscription: PluginSubscriptionHandle;
}

function formatSubagentsLabel(state: AgentOrchestrationState): string {
  const pendingCount = state.bubbledPermissions.length;
  if (pendingCount > 0) return `Subagents (${pendingCount} pending)`;
  if (state.subagents.length > 0) return `Subagents (${state.subagents.length})`;
  return "Subagents";
}

export function startComposerPills(client: PluginClientContext): () => void {
  const entries = new Map<string, PillEntry>();
  const SubagentsPopover = createPopoverFrame(client, "subagents");
  const QuestionsPopover = createPopoverFrame(client, "questions");
  let disposed = false;
  let releaseListSub: (() => Promise<void>) | null = null;

  const removeAgentPills = (agentId: string) => {
    const existing = entries.get(agentId);
    if (!existing) return;
    existing.subagentsPill.remove();
    existing.questionsPill.remove();
    void existing.subscription.release().catch(() => {});
    entries.delete(agentId);
  };

  const applyStateToPills = (entry: PillEntry, state: AgentOrchestrationState) => {
    const pendingCount = state.bubbledPermissions.length;
    entry.subagentsPill.update({
      label: formatSubagentsLabel(state),
      icon: pendingCount > 0 ? WarningBranchIcon : "GitBranch",
    });

    const questionCount = state.questions.length;
    const hasLive = state.questions.some((q) => q.status === "live");
    entry.questionsPill.update({
      visible: questionCount > 0,
      label: questionCount === 1 ? "Questions (1)" : `Questions (${questionCount})`,
      icon: hasLive ? LiveQuestionIcon : DeferredQuestionIcon,
    });
  };

  const upsertAgentPills = (agent: {
    id: string;
    workspaceId?: string | null;
    background?: boolean;
    archivedAt?: string | null;
  }) => {
    const existing = entries.get(agent.id);
    if (agent.background || agent.archivedAt || !agent.workspaceId) {
      removeAgentPills(agent.id);
      return;
    }
    if (existing && existing.workspaceId === agent.workspaceId) return;
    if (existing) removeAgentPills(agent.id);

    const workspaceId = agent.workspaceId;
    const agentId = agent.id;
    const subagentsPill = client.addComposerPill({
      id: `subagents:${agentId}`,
      workspaceId,
      agentId,
      button: {
        title: "Subagents & Permissions",
        icon: "GitBranch",
        label: "Subagents",
        behavior: { kind: "popover", Content: SubagentsPopover },
      },
    });
    const questionsPill = client.addComposerPill({
      id: `questions:${agentId}`,
      workspaceId,
      agentId,
      button: {
        title: "Persistent Question Tray",
        icon: "HelpCircle",
        label: "Questions",
        visible: false,
        behavior: { kind: "popover", Content: QuestionsPopover },
      },
    });

    const subscription = client.subscribe(chatUxAgentStream, { agentId }, (event) => {
      if (disposed || event.type !== "snapshot") return;
      const current = entries.get(agentId);
      if (current) applyStateToPills(current, event.state);
    });
    void subscription.ready.catch(() => {});

    entries.set(agentId, { workspaceId, subagentsPill, questionsPill, subscription });
  };

  void client.paseo.agents
    .list({ filter: { includeArchived: false }, subscribe: {} })
    .then((result) => {
      if (disposed) return result.subscription.release();
      releaseListSub = () => result.subscription.release();
      result.subscription.subscribe({
        snapshot({ entries: listEntries }) {
          if (disposed) return;
          const seen = new Set<string>();
          for (const item of listEntries) {
            seen.add(item.agent.id);
            upsertAgentPills(item.agent);
          }
          for (const id of Array.from(entries.keys())) {
            if (!seen.has(id)) removeAgentPills(id);
          }
        },
        update(message) {
          if (disposed || message.type !== "agent_update") return;
          const update = message.payload;
          if (update.kind === "upsert") {
            upsertAgentPills(update.agent);
          } else if (update.kind === "remove") {
            removeAgentPills(update.agentId);
          }
        },
      });
      return undefined;
    })
    .catch(() => {});

  return () => {
    disposed = true;
    for (const id of Array.from(entries.keys())) {
      removeAgentPills(id);
    }
    if (releaseListSub) {
      void releaseListSub().catch(() => {});
      releaseListSub = null;
    }
  };
}

const styles = StyleSheet.create({
  popoverRoot: { gap: 8 },
  loadingBox: { minHeight: 110, justifyContent: "center" },
  footerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    paddingVertical: 4,
  },
});
