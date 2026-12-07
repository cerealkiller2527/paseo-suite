import type { PluginAgentPanelProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { View } from "react-native";
import { ComposerBox } from "./composer-box";
import { ProviderPickerModal } from "./provider-picker";
import { ThreadBar } from "./thread-bar";
import { TurnList } from "./turn-list";
import { useSidechatSession } from "./use-sidechat-session";

export function SidechatPanel(props: PluginAgentPanelProps) {
  return <SidechatPanelBody key={props.params.agentId} {...props} />;
}

function SidechatPanelBody({ theme, layout, params }: PluginAgentPanelProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const session = useSidechatSession(params.agentId);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.surface0 }}>
      <ThreadBar
        theme={theme}
        compact={layout.compact}
        threads={session.store.threads}
        activeThreadId={session.store.activeThreadId}
        archiving={session.archiving}
        onSelectThread={(threadId) => session.selectThread(threadId)}
        onNewThread={() => session.selectThread(null)}
        onArchiveThread={session.archiveThread}
      />

      <TurnList
        theme={theme}
        compact={layout.compact}
        initialized={session.initialized}
        streamError={session.streamError}
        activeThread={session.activeThread}
        mode={session.mode}
        providers={session.providers}
        canQuoteToMain={session.canQuoteToMain}
        cancelingTurnId={session.cancelingTurnId}
        scrollSignal={session.scrollSignal}
        onSelectStarterMode={(starterMode) => {
          session.setMode(starterMode);
          session.scheduleFocus(20);
        }}
        onCancelQueued={session.cancelQueued}
        onQuoteToMain={(turn) => void session.quoteToMain(turn)}
        onRetry={(turn) => session.submitPrompt({ prompt: turn.prompt, reference: turn.reference })}
      />

      <ComposerBox
        theme={theme}
        compact={layout.compact}
        isWeb={layout.platform === "web"}
        mode={session.mode}
        draft={session.draft}
        reference={session.reference}
        effectiveProvider={session.effectiveProvider}
        modelDisplay={session.modelDisplay}
        activeIsBusy={session.activeIsBusy}
        queuedCount={session.queuedCount}
        sending={session.sending}
        stopping={session.stopping}
        canStop={Boolean(session.activeThread)}
        inputRef={session.inputRef}
        onModeChange={session.setMode}
        onOpenPicker={() => setPickerOpen(true)}
        onChangeDraft={session.setDraft}
        onClearReference={() => session.setReference(null)}
        onClearAll={() => {
          session.setDraft("");
          session.setReference(null);
        }}
        onSubmit={() => session.submitPrompt()}
        onStop={session.stopThread}
      />

      <ProviderPickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        theme={theme}
        compact={layout.compact}
        providers={session.providers}
        loading={session.providersLoading}
        selectedProvider={session.effectiveProvider}
        selectedModel={session.effectiveModel}
        mainProvider={session.agent?.provider ?? null}
        mainModel={session.agent?.model ?? null}
        onSelect={session.selectProviderModel}
        onResetToMain={session.resetToMainModel}
      />
    </View>
  );
}
