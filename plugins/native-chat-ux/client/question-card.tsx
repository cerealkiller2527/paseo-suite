import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from "react-native";
import type { TrackedQuestionItem } from "../shared/contracts";
import {
  applyCustomTextToDraft,
  applyOptionToggleToDraft,
  areAllQuestionsAnswered,
  getDraftCustomText,
  getDraftSelectedLabels,
  shouldSubmitEmptyOnDismiss,
  type QuestionDraft,
  type QuestionItem,
} from "../shared/questions";
import { buildStepEntries, QuestionOptionsEditor, QuestionStepTabs } from "./question-options";
import { raised, tint } from "./theme";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface QuestionCardProps {
  theme: PluginTheme;
  compact: boolean;
  item: TrackedQuestionItem;
  pending: boolean;
  errorMessage: string | null;
  onSaveDraft(key: string, draft: QuestionDraft): void;
  onSubmit(key: string, draft: QuestionDraft): void;
  onDismiss(key: string): void;
  onOpenAgent?(agentId: string): void;
}

function resolveDismissText(item: TrackedQuestionItem, activeQuestion: QuestionItem): string {
  if (activeQuestion.dismissLabel) return activeQuestion.dismissLabel;
  if (shouldSubmitEmptyOnDismiss(item.questions)) return "Skip";
  return "Dismiss";
}

function submitButtonLabel(pending: boolean, isDeferred: boolean): string {
  if (pending) return "Submitting...";
  return isDeferred ? "Send to chat" : "Submit";
}

export function QuestionCard({
  theme,
  compact,
  item,
  pending,
  errorMessage,
  onSaveDraft,
  onSubmit,
  onDismiss,
  onOpenAgent,
}: QuestionCardProps) {
  const { colors } = theme;
  const [localDraft, setLocalDraft] = useState<{
    baseUpdatedAt: number;
    draft: QuestionDraft;
  } | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, []);

  const draft =
    localDraft && localDraft.baseUpdatedAt === item.updatedAt ? localDraft.draft : item.draft;
  const questionCount = item.questions.length;
  const safeIndex = Math.min(Math.max(0, draft.activeIndex), Math.max(0, questionCount - 1));
  const activeQuestion = item.questions[safeIndex];
  const steps = useMemo(() => buildStepEntries(item.questions), [item.questions]);

  if (!activeQuestion) return null;

  const selectedLabels = getDraftSelectedLabels(activeQuestion, safeIndex, draft);
  const customText = getDraftCustomText(activeQuestion, safeIndex, draft);
  const canSubmit = areAllQuestionsAnswered(item.questions, draft) && !pending;
  const isDeferred = item.status === "deferred";
  const dismissLabel = resolveDismissText(item, activeQuestion);

  const commitDraft = (nextDraft: QuestionDraft, debounceMs = 0) => {
    setLocalDraft({ baseUpdatedAt: item.updatedAt, draft: nextDraft });
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (debounceMs > 0) {
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        onSaveDraft(item.key, nextDraft);
      }, debounceMs);
      return;
    }
    onSaveDraft(item.key, nextDraft);
  };

  const toggleOption = (label: string) => {
    if (!pending) {
      commitDraft(applyOptionToggleToDraft(draft, activeQuestion, label));
    }
  };

  const handleCustomTextChange = (text: string) => {
    commitDraft(applyCustomTextToDraft(draft, activeQuestion, text), 300);
  };

  const handleSubmit = () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    onSubmit(item.key, draft);
  };

  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: colors.surface1,
          borderColor: isDeferred ? colors.statusWarning : colors.border,
        },
        raised(colors),
      ]}
    >
      <View style={styles.headerRow}>
        <Text numberOfLines={2} style={[styles.title, { color: colors.foreground }]}>
          {item.title}
        </Text>
        <View
          style={[
            styles.badge,
            { backgroundColor: tint(isDeferred ? colors.statusWarning : colors.accent, colors) },
          ]}
        >
          <Text
            style={{
              fontSize: 10.5,
              fontWeight: "500",
              color: isDeferred ? colors.statusWarning : colors.accent,
            }}
          >
            {isDeferred ? "Deferred" : "Live"}
          </Text>
        </View>
      </View>

      {item.isChild ? (
        <View style={styles.childRow}>
          <Text style={{ fontSize: 11.5, color: colors.foregroundMuted }}>
            From {item.targetAgentTitle || item.targetAgentId.slice(0, 8)}
          </Text>
          {onOpenAgent ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open child agent"
              onPress={() => onOpenAgent(item.targetAgentId)}
              style={styles.inlineLink}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: colors.accent }}>Open</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {isDeferred ? (
        <View
          style={[
            styles.deferredBanner,
            { backgroundColor: tint(colors.statusWarning, colors), borderColor: colors.border },
          ]}
        >
          <Icon name="Clock" size={12} color={colors.statusWarning} />
          <Text style={{ flex: 1, fontSize: 11.5, color: colors.foregroundMuted }}>
            Chat continued before this question finished. Submitting sends your answers as a chat
            message.
          </Text>
        </View>
      ) : null}

      {item.description ? (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{item.description}</Text>
      ) : null}

      {questionCount > 1 ? (
        <QuestionStepTabs
          theme={theme}
          compact={compact}
          steps={steps}
          activeIndex={safeIndex}
          draft={draft}
          onSelectStep={(nextIndex) => commitDraft({ ...draft, activeIndex: nextIndex })}
        />
      ) : null}

      <Text style={{ fontSize: 13, fontWeight: "500", color: colors.foreground }}>
        {activeQuestion.question}
      </Text>

      <QuestionOptionsEditor
        theme={theme}
        compact={compact}
        question={activeQuestion}
        selectedLabels={selectedLabels}
        customText={customText}
        pending={pending}
        onToggleOption={toggleOption}
        onChangeCustomText={handleCustomTextChange}
      />

      {errorMessage ? (
        <Text style={{ fontSize: 11.5, color: colors.statusDanger }}>{errorMessage}</Text>
      ) : null}

      <View style={styles.footerRow}>
        <Pressable
          accessibilityRole="button"
          disabled={pending}
          onPress={() => onDismiss(item.key)}
          style={({ hovered }: HoverState) => [
            styles.secondaryBtn,
            {
              minHeight: compact ? 44 : 30,
              borderColor: colors.border,
              backgroundColor: hovered ? colors.surface2 : colors.surface0,
              opacity: pending ? 0.5 : 1,
            },
          ]}
        >
          <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>{dismissLabel}</Text>
        </Pressable>

        <View style={{ flex: 1 }} />

        {questionCount > 1 && safeIndex < questionCount - 1 ? (
          <Pressable
            accessibilityRole="button"
            disabled={pending}
            onPress={() => commitDraft({ ...draft, activeIndex: safeIndex + 1 })}
            style={({ hovered }: HoverState) => [
              styles.secondaryBtn,
              {
                minHeight: compact ? 44 : 30,
                borderColor: colors.border,
                backgroundColor: hovered ? colors.surface2 : colors.surface0,
              },
            ]}
          >
            <Text style={{ fontSize: 12, color: colors.foreground }}>Next</Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={handleSubmit}
          style={[
            styles.primaryBtn,
            {
              minHeight: compact ? 44 : 30,
              backgroundColor: colors.accent,
              opacity: canSubmit ? 1 : 0.45,
            },
          ]}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: colors.accentForeground }}>
            {submitButtonLabel(pending, isDeferred)}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 10, padding: 12, gap: 10 },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  title: { flex: 1, fontSize: 13.5, fontWeight: "500" },
  badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  childRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  inlineLink: { paddingHorizontal: 4, paddingVertical: 1 },
  deferredBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  footerRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 2 },
  secondaryBtn: {
    paddingHorizontal: 12,
    borderRadius: 7,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtn: {
    paddingHorizontal: 14,
    borderRadius: 7,
    justifyContent: "center",
    alignItems: "center",
  },
});
