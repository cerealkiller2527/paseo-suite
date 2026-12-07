import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, StreamedText } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { SidechatTurn } from "../shared/contracts";
import { tabular } from "./theme";

export function TurnStatusChip({
  theme,
  turn,
  duration,
  canceling,
  onCancelQueued,
}: {
  theme: PluginTheme;
  turn: SidechatTurn;
  duration: string | null;
  canceling: boolean;
  onCancelQueued(threadId: string, turnId: string): void;
}) {
  const { colors } = theme;
  if (turn.status === "queued") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="Clock" size={11} color={colors.foregroundMuted} />
        <Text style={{ color: colors.foregroundMuted, fontSize: 11 }}>Queued</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Cancel queued message"
          disabled={canceling}
          hitSlop={6}
          onPress={() => onCancelQueued(turn.threadId, turn.id)}
          style={{ opacity: canceling ? 0.4 : 1 }}
        >
          <Icon name="X" size={12} color={colors.foregroundMuted} />
        </Pressable>
      </View>
    );
  }
  if (turn.status === "running") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
        <Icon name="Sparkles" size={11} color={colors.accent} />
        <Text style={{ color: colors.accent, fontSize: 11, flexShrink: 1 }} numberOfLines={1}>
          {turn.activeActivity || "Streaming..."}
        </Text>
      </View>
    );
  }
  if (turn.status === "stopped") {
    return <Text style={{ color: colors.statusWarning, fontSize: 11 }}>Stopped</Text>;
  }
  if (turn.status === "error") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon name="AlertCircle" size={11} color={colors.statusDanger} />
        <Text style={{ color: colors.statusDanger, fontSize: 11 }}>Failed</Text>
      </View>
    );
  }
  return duration ? (
    <Text style={[{ color: colors.foregroundMuted, fontSize: 11 }, tabular]}>{duration}</Text>
  ) : null;
}

export function TurnStreamBody({
  theme,
  turn,
  hasAnswer,
}: {
  theme: PluginTheme;
  turn: SidechatTurn;
  hasAnswer: boolean;
}) {
  const { colors } = theme;
  return (
    <>
      {hasAnswer ? (
        <StreamedText
          text={turn.answer}
          phase="streaming"
          selectable
          style={{ color: colors.foreground, fontSize: 13, lineHeight: 19 }}
        />
      ) : null}
      {!hasAnswer || turn.activeActivity ? (
        <Text
          style={{ color: colors.foregroundMuted, fontSize: 12, fontStyle: "italic" }}
          numberOfLines={1}
        >
          {turn.activeActivity || "Thinking..."}
        </Text>
      ) : null}
    </>
  );
}
