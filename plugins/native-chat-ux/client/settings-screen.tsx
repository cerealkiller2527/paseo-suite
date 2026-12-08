import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { StyleSheet, Text, View } from "react-native";
import { DEFAULT_CHAT_UX_SETTINGS, chatUxSettings, type ChatUxSettings } from "../shared/settings";

export function ChatUxSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(chatUxSettings);
  const ready = settings.status === "ready";
  const values = ready ? settings.values : DEFAULT_CHAT_UX_SETTINGS;

  const updatePatch = (patch: Partial<ChatUxSettings>) => {
    if (settings.status !== "ready") return;
    void settings.save({ ...settings.values, ...patch }, settings.revision);
  };

  return (
    <View style={[styles.container, { gap: layout.compact ? 14 : 18 }]}>
      <SettingsSection title="Subagents & Approvals">
        <SettingsCard>
          <SettingsSwitch
            label="Bubble child permissions"
            hint="Show pending tool and plan approvals from child or grandchild agents inside the parent chat."
            value={values.bubbleChildPermissions}
            onValueChange={(bubbleChildPermissions) => updatePatch({ bubbleChildPermissions })}
            disabled={!ready}
          />
          <SettingsSwitch
            label="Default scoped auto-approve (experimental)"
            hint="Experimental. Auto-allow child file reads, filename searches, and git status or log inside the parent's workspace on new parent chats. Edits, content search, and commands always ask."
            value={values.defaultScopedAutoApprove}
            onValueChange={(defaultScopedAutoApprove) => updatePatch({ defaultScopedAutoApprove })}
            disabled={!ready}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Question Tray">
        <SettingsCard>
          <SettingsSwitch
            label="Persist unanswered questions"
            hint="Keep live question prompts and partial answers in the Question Tray when chat continues or reloads."
            value={values.persistQuestions}
            onValueChange={(persistQuestions) => updatePatch({ persistQuestions })}
            disabled={!ready}
          />
        </SettingsCard>
      </SettingsSection>

      {settings.status === "error" || settings.status === "invalid" ? (
        <Text style={[styles.errorText, { color: theme.colors.statusDanger }]}>
          {settings.error}
        </Text>
      ) : null}
      {settings.saveError ? (
        <Text style={[styles.errorText, { color: theme.colors.statusDanger }]}>
          {settings.saveError}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 16,
  },
  errorText: {
    fontSize: 12,
    paddingHorizontal: 4,
  },
});
