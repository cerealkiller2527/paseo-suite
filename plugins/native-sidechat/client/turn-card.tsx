import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Markdown, ProviderIcon } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { SidechatTurn } from "../shared/contracts";
import { ReferenceChip } from "./reference-chip";
import { formatDuration } from "./stream-state";
import { tint, withAlpha } from "./theme";
import { TurnStatusChip, TurnStreamBody } from "./turn-status";

interface TurnCardProps {
  theme: PluginTheme;
  compact: boolean;
  turn: SidechatTurn;
  modelName: string;
  isCopied: boolean;
  canQuoteToMain: boolean;
  canceling: boolean;
  onCancelQueued(threadId: string, turnId: string): void;
  onQuoteToMain(turn: SidechatTurn): void;
  onCopyAnswer(turn: SidechatTurn): void;
  onRetry(turn: SidechatTurn): void;
}

export function TurnCard({
  theme,
  compact,
  turn,
  modelName,
  isCopied,
  canQuoteToMain,
  canceling,
  onCancelQueued,
  onQuoteToMain,
  onCopyAnswer,
  onRetry,
}: TurnCardProps) {
  const { colors } = theme;
  const duration = formatDuration(turn.startedAt, turn.finishedAt);
  const hasAnswer = turn.answer.trim().length > 0;
  const padV = compact ? 7 : 5;

  return (
    <View style={[styles.card, { borderBottomColor: colors.border }]}>
      <View
        style={[styles.bubble, { backgroundColor: colors.surface1, borderColor: colors.border }]}
      >
        {turn.reference ? (
          <ReferenceChip theme={theme} reference={turn.reference} compact={compact} />
        ) : null}

        <Text selectable style={[styles.prompt, { color: colors.foreground }]}>
          {turn.prompt}
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaLeft}>
            <View
              style={[
                styles.modeTag,
                {
                  backgroundColor: colors.surface2,
                  borderColor: turn.mode === "task" ? colors.accent : colors.border,
                },
              ]}
            >
              <Text style={{ color: colors.foregroundMuted, fontSize: 10, fontWeight: "500" }}>
                {turn.mode === "ask" ? "Ask" : "Task"}
              </Text>
            </View>
            <ProviderIcon provider={turn.provider} size={11} color={colors.foregroundMuted} />
            <Text style={[styles.metaText, { color: colors.foregroundMuted }]} numberOfLines={1}>
              {modelName}
            </Text>
          </View>
          <TurnStatusChip
            theme={theme}
            turn={turn}
            duration={duration}
            canceling={canceling}
            onCancelQueued={onCancelQueued}
          />
        </View>
      </View>

      <View style={styles.answerBox}>
        {turn.status === "queued" ? (
          <Text style={[styles.subtle, { color: colors.foregroundMuted }]}>
            Queued behind the active reply.
          </Text>
        ) : null}
        {turn.status === "running" ? (
          <TurnStreamBody theme={theme} turn={turn} hasAnswer={hasAnswer} />
        ) : null}
        {turn.status !== "queued" && turn.status !== "running" && hasAnswer ? (
          <Markdown>{turn.answer}</Markdown>
        ) : null}

        {turn.error ? (
          <View
            style={[
              styles.errorBox,
              {
                backgroundColor: tint(colors.statusDanger, colors),
                borderColor: withAlpha(colors.statusDanger, 0.45),
              },
            ]}
          >
            <Icon name="AlertCircle" size={13} color={colors.statusDanger} />
            <Text selectable style={[styles.errorText, { color: colors.statusDanger }]}>
              {turn.error}
            </Text>
          </View>
        ) : null}

        {hasAnswer || turn.status === "error" || turn.status === "stopped" ? (
          <View style={styles.actions}>
            {hasAnswer ? (
              <>
                <ActionChip
                  theme={theme}
                  icon="CornerDownLeft"
                  label="Quote to chat"
                  accessibilityLabel="Quote sidechat answer into main chat composer"
                  primary
                  disabled={!canQuoteToMain}
                  paddingVertical={padV}
                  onPress={() => onQuoteToMain(turn)}
                />
                <ActionChip
                  theme={theme}
                  icon={isCopied ? "Check" : "Copy"}
                  iconColor={isCopied ? colors.statusSuccess : undefined}
                  label={isCopied ? "Copied" : "Copy"}
                  accessibilityLabel="Copy sidechat answer"
                  paddingVertical={padV}
                  onPress={() => onCopyAnswer(turn)}
                />
              </>
            ) : null}
            {turn.status === "error" || turn.status === "stopped" ? (
              <ActionChip
                theme={theme}
                icon="RotateCcw"
                label="Retry"
                accessibilityLabel="Retry this sidechat prompt"
                paddingVertical={padV}
                onPress={() => onRetry(turn)}
              />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ActionChip({
  theme,
  icon,
  iconColor,
  label,
  accessibilityLabel,
  primary = false,
  disabled = false,
  paddingVertical,
  onPress,
}: {
  theme: PluginTheme;
  icon: string;
  iconColor?: string;
  label: string;
  accessibilityLabel: string;
  primary?: boolean;
  disabled?: boolean;
  paddingVertical: number;
  onPress(): void;
}) {
  const { colors } = theme;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.actionBtn,
        {
          paddingVertical,
          paddingHorizontal: primary ? 9 : 8,
          backgroundColor: primary ? tint(colors.accent, colors) : colors.surface1,
          borderColor: primary ? colors.accent : colors.border,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Icon
        name={icon}
        size={12}
        color={iconColor ?? (primary ? colors.accent : colors.foregroundMuted)}
      />
      <Text
        style={{
          fontSize: 11,
          fontWeight: "500",
          color: primary ? colors.foreground : colors.foregroundMuted,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, paddingBottom: 10, borderBottomWidth: 1 },
  bubble: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
  prompt: { fontSize: 13, lineHeight: 18 },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  metaLeft: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  modeTag: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 6, borderWidth: 1 },
  metaText: { fontSize: 11, flexShrink: 1 },
  answerBox: { paddingHorizontal: 2, gap: 6 },
  subtle: { fontSize: 12, fontStyle: "italic" },
  errorBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  errorText: { flex: 1, fontSize: 12, lineHeight: 16 },
  actions: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6, paddingTop: 2 },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 7,
    borderWidth: 1,
  },
});
