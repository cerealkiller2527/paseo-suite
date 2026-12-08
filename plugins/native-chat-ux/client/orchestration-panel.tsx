import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { Loading, ScrollView } from "@getpaseo/plugin/client/ui";
import { StyleSheet, Text, View } from "react-native";
import { QuestionTray } from "./question-tray";
import { SubagentStrip } from "./subagent-strip";
import { useChatUxState } from "./use-chat-ux-state";

export function OrchestrationPanel(props: PluginAgentPanelProps) {
  return <OrchestrationPanelBody key={props.params.agentId} {...props} />;
}

function OrchestrationPanelBody({ theme, layout, navigation, params }: PluginAgentPanelProps) {
  const { colors } = theme;
  const session = useChatUxState(params.agentId);

  if (!session.initialized && !session.streamError) {
    return (
      <View style={[styles.center, { backgroundColor: colors.surface0 }]}>
        <Loading />
      </View>
    );
  }

  const openAgent = navigation
    ? (targetId: string) => navigation.openAgent({ agentId: targetId })
    : undefined;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{
        padding: layout.compact ? 12 : 14,
        gap: 16,
      }}
    >
      {session.streamError ? (
        <Text style={{ fontSize: 12, color: colors.statusDanger }}>{session.streamError}</Text>
      ) : null}

      <QuestionTray
        theme={theme}
        compact={layout.compact}
        questions={session.state.questions}
        pendingKey={session.pendingQuestionKey}
        errorByKey={session.questionErrorByKey}
        onSaveDraft={session.saveQuestionDraft}
        onSubmit={session.submitQuestion}
        onDismiss={session.dismissQuestion}
        onOpenAgent={openAgent}
      />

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
        onOpenAgent={openAgent}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
