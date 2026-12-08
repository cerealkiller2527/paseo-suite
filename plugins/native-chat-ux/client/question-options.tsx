import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from "react-native";
import {
  getDraftCustomText,
  getDraftSelectedLabels,
  isQuestionItemAnswered,
  type QuestionDraft,
  type QuestionItem,
} from "../shared/questions";
import { mono, tabular, tint } from "./theme";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

function optionIconName(multiSelect: boolean, selected: boolean): string {
  if (multiSelect) {
    return selected ? "CheckSquare" : "Square";
  }
  return selected ? "CheckCircle2" : "Circle";
}

function optionBgColor(
  selected: boolean,
  hovered: boolean | undefined,
  colors: PluginTheme["colors"],
): string {
  if (selected) return tint(colors.accent, colors);
  return hovered ? colors.surface2 : colors.surface0;
}

export interface StepTabEntry {
  stepKey: string;
  stepIndex: number;
  question: QuestionItem;
}

export function buildStepEntries(questions: readonly QuestionItem[]): StepTabEntry[] {
  const counts = new Map<string, number>();
  return questions.map((question, stepIndex) => {
    const base = question.id ?? question.header;
    const seen = (counts.get(base) ?? 0) + 1;
    counts.set(base, seen);
    return {
      stepKey: seen === 1 ? base : `${base}#${seen}`,
      stepIndex,
      question,
    };
  });
}

export function QuestionStepTabs({
  theme,
  compact,
  steps,
  activeIndex,
  draft,
  onSelectStep,
}: {
  theme: PluginTheme;
  compact: boolean;
  steps: readonly StepTabEntry[];
  activeIndex: number;
  draft: QuestionDraft;
  onSelectStep(index: number): void;
}) {
  const { colors } = theme;
  return (
    <View style={styles.tabRow}>
      {steps.map((step) => {
        const active = step.stepIndex === activeIndex;
        const answered = isQuestionItemAnswered(
          step.question,
          getDraftSelectedLabels(step.question, step.stepIndex, draft),
          getDraftCustomText(step.question, step.stepIndex, draft),
        );
        return (
          <Pressable
            key={step.stepKey}
            accessibilityRole="button"
            onPress={() => onSelectStep(step.stepIndex)}
            style={({ hovered }: HoverState) => [
              styles.stepTab,
              {
                minHeight: compact ? 34 : 26,
                borderColor: active ? colors.accent : colors.border,
                backgroundColor: active || hovered ? colors.surface2 : colors.surface0,
              },
            ]}
          >
            {answered ? (
              <Icon name="Check" size={11} color={colors.statusSuccess} />
            ) : (
              <Text style={[tabular, { fontSize: 10.5, color: colors.foregroundMuted }]}>
                {step.stepIndex + 1}
              </Text>
            )}
            <Text
              numberOfLines={1}
              style={{
                fontSize: 11,
                fontWeight: active ? "600" : "400",
                color: active ? colors.foreground : colors.foregroundMuted,
                maxWidth: 140,
              }}
            >
              {step.question.header}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function QuestionOptionsEditor({
  theme,
  compact,
  question,
  selectedLabels,
  customText,
  pending,
  onToggleOption,
  onChangeCustomText,
}: {
  theme: PluginTheme;
  compact: boolean;
  question: QuestionItem;
  selectedLabels: readonly string[];
  customText: string;
  pending: boolean;
  onToggleOption(label: string): void;
  onChangeCustomText(text: string): void;
}) {
  const { colors } = theme;
  const showCustomInput = question.allowOther || question.options.length === 0;

  return (
    <>
      {question.options.length > 0 ? (
        <View style={styles.optionList}>
          {question.options.map((opt) => {
            const selected = selectedLabels.includes(opt.label);
            return (
              <Pressable
                key={opt.label}
                accessibilityRole="button"
                disabled={pending}
                onPress={() => onToggleOption(opt.label)}
                style={({ hovered }: HoverState) => [
                  styles.optionRow,
                  {
                    minHeight: compact ? 44 : 34,
                    borderColor: selected ? colors.accent : colors.border,
                    backgroundColor: optionBgColor(selected, hovered, colors),
                  },
                ]}
              >
                <Icon
                  name={optionIconName(question.multiSelect, selected)}
                  size={15}
                  color={selected ? colors.accent : colors.foregroundMuted}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "500", color: colors.foreground }}>
                    {opt.label}
                  </Text>
                  {opt.description ? (
                    <Text style={{ fontSize: 11.5, color: colors.foregroundMuted }}>
                      {opt.description}
                    </Text>
                  ) : null}
                  {opt.preview ? (
                    <Text
                      style={[
                        mono,
                        styles.previewBox,
                        { color: colors.foregroundMuted, backgroundColor: colors.surface1 },
                      ]}
                    >
                      {opt.preview}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {showCustomInput ? (
        <TextInput
          value={customText}
          onChangeText={onChangeCustomText}
          editable={!pending}
          placeholder={
            question.placeholder ??
            (question.options.length === 0 ? "Type your answer..." : "Other (custom answer)...")
          }
          placeholderTextColor={colors.foregroundMuted}
          style={[
            styles.input,
            {
              minHeight: compact ? 44 : 36,
              color: colors.foreground,
              backgroundColor: colors.surface0,
              borderColor: colors.border,
            },
          ]}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  tabRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  stepTab: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  optionList: { gap: 6 },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  previewBox: { fontSize: 11, padding: 6, borderRadius: 4, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
  },
});
