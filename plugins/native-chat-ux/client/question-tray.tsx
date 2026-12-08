import type { PluginTheme } from "@getpaseo/plugin";
import { StyleSheet, Text, View } from "react-native";
import type { TrackedQuestionItem } from "../shared/contracts";
import type { QuestionDraft } from "../shared/questions";
import { QuestionCard } from "./question-card";
import { tabular } from "./theme";

export interface QuestionTrayProps {
  theme: PluginTheme;
  compact: boolean;
  questions: readonly TrackedQuestionItem[];
  pendingKey: string | null;
  errorByKey: Readonly<Record<string, string>>;
  onSaveDraft(key: string, draft: QuestionDraft): void;
  onSubmit(key: string, draft: QuestionDraft): void;
  onDismiss(key: string): void;
  onOpenAgent?(agentId: string): void;
}

export function QuestionTray({
  theme,
  compact,
  questions,
  pendingKey,
  errorByKey,
  onSaveDraft,
  onSubmit,
  onDismiss,
  onOpenAgent,
}: QuestionTrayProps) {
  if (questions.length === 0) {
    return null;
  }

  return (
    <View style={styles.section}>
      <View style={styles.headerRow}>
        <Text style={[styles.heading, { color: theme.colors.foreground }]}>Question Tray</Text>
        <Text style={[tabular, { fontSize: 11.5, color: theme.colors.foregroundMuted }]}>
          {questions.length}
        </Text>
      </View>

      {questions.map((item) => (
        <QuestionCard
          key={item.key}
          theme={theme}
          compact={compact}
          item={item}
          pending={pendingKey === item.key}
          errorMessage={errorByKey[item.key] ?? null}
          onSaveDraft={onSaveDraft}
          onSubmit={onSubmit}
          onDismiss={onDismiss}
          onOpenAgent={onOpenAgent}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heading: {
    fontSize: 13,
    fontWeight: "500",
  },
});
