import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, Loading, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import type { ProviderCatalogItem, SidechatThread, SidechatTurn } from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";
import { shortModelLabel } from "./stream-state";
import { tint } from "./theme";
import { TurnCard } from "./turn-card";

interface TurnListProps {
  theme: PluginTheme;
  compact: boolean;
  initialized: boolean;
  streamError: string | null;
  activeThread: SidechatThread | null;
  mode: SidechatMode;
  providers: readonly ProviderCatalogItem[];
  canQuoteToMain: boolean;
  cancelingTurnId: string | null;
  scrollSignal: number;
  onSelectStarterMode(mode: SidechatMode): void;
  onCancelQueued(threadId: string, turnId: string): void;
  onQuoteToMain(turn: SidechatTurn): void;
  onRetry(turn: SidechatTurn): void;
}

export function TurnList({
  theme,
  compact,
  initialized,
  streamError,
  activeThread,
  mode,
  providers,
  canQuoteToMain,
  cancelingTurnId,
  scrollSignal,
  onSelectStarterMode,
  onCancelQueued,
  onQuoteToMain,
  onRetry,
}: TurnListProps) {
  const toast = useToast();
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<{ scrollToEnd?: (opts?: { animated?: boolean }) => void } | null>(null);
  const stickToBottomRef = useRef(true);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (scrollSignal > 0) stickToBottomRef.current = true;
  }, [scrollSignal]);

  const latestTurn = activeThread?.turns[activeThread.turns.length - 1];
  const scrollFingerprint = `${activeThread?.id ?? ""}:${activeThread?.turns.length ?? 0}:${latestTurn?.answer.length ?? 0}:${latestTurn?.status ?? ""}:${scrollSignal}`;

  useEffect(() => {
    if (!scrollFingerprint || !stickToBottomRef.current) return;
    scrollRef.current?.scrollToEnd?.({ animated: false });
  }, [scrollFingerprint]);

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    stickToBottomRef.current =
      contentSize.height - (contentOffset.y + layoutMeasurement.height) < 48;
  }, []);

  const handleCopyAnswer = useCallback(
    async (turn: SidechatTurn) => {
      if (!turn.answer.trim()) return;
      try {
        await copyText(turn.answer);
        setCopiedTurnId(turn.id);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedTurnId(null), 1500);
        toast.show("Copied answer", { variant: "success" });
      } catch {
        toast.error("Could not copy. Select text and copy manually.");
      }
    },
    [toast],
  );

  if (streamError && !initialized) {
    return (
      <View style={styles.centered}>
        <Icon name="AlertCircle" size={22} color={theme.colors.statusDanger} />
        <Text style={[styles.title, { color: theme.colors.foreground }]}>Connection issue</Text>
        <Text style={[styles.subtitle, { color: theme.colors.foregroundMuted }]}>
          {streamError}
        </Text>
      </View>
    );
  }

  if (!initialized) return <Loading />;

  if (!activeThread || activeThread.turns.length === 0) {
    return (
      <ScrollView
        ref={scrollRef as never}
        style={styles.flex}
        contentContainerStyle={[styles.centered, { padding: compact ? 10 : 12, flexGrow: 1 }]}
      >
        <View
          style={[
            styles.emptyIcon,
            { backgroundColor: theme.colors.surface1, borderColor: theme.colors.border },
          ]}
        >
          <Icon name="MessageSquareText" size={20} color={theme.colors.accent} />
        </View>
        <Text style={[styles.title, { color: theme.colors.foreground }]}>
          Ask alongside your main agent
        </Text>
        <Text style={[styles.subtitle, { color: theme.colors.foregroundMuted }]}>
          New threads digest recent main-chat context automatically and keep all replies out of your
          main timeline.
        </Text>
        <View style={styles.starterRow}>
          {(["ask", "task"] as const).map((starterMode) => {
            const active = mode === starterMode;
            return (
              <Pressable
                key={starterMode}
                accessibilityRole="button"
                onPress={() => onSelectStarterMode(starterMode)}
                style={[
                  styles.starterPill,
                  {
                    paddingVertical: compact ? 8 : 6,
                    borderColor: active ? theme.colors.accent : theme.colors.border,
                    backgroundColor: active
                      ? tint(theme.colors.accent, theme.colors)
                      : theme.colors.surface1,
                  },
                ]}
              >
                <Icon
                  name={starterMode === "ask" ? "MessageSquare" : "Wrench"}
                  size={12}
                  color={active ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text
                  style={[
                    styles.starterText,
                    { color: active ? theme.colors.foreground : theme.colors.foregroundMuted },
                  ]}
                >
                  {starterMode === "ask" ? "/btw Ask" : "/side Task"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </ScrollView>
    );
  }

  return (
    <ScrollView
      ref={scrollRef as never}
      style={styles.flex}
      contentContainerStyle={{ padding: compact ? 10 : 12, gap: 12, flexGrow: 1 }}
      onScroll={handleScroll}
      scrollEventThrottle={100}
    >
      {activeThread.turns.map((turn) => (
        <TurnCard
          key={turn.id}
          theme={theme}
          compact={compact}
          turn={turn}
          modelName={shortModelLabel(turn.model, turn.provider, providers)}
          isCopied={copiedTurnId === turn.id}
          canQuoteToMain={canQuoteToMain}
          canceling={cancelingTurnId === turn.id}
          onCancelQueued={onCancelQueued}
          onQuoteToMain={onQuoteToMain}
          onCopyAnswer={(t) => void handleCopyAnswer(t)}
          onRetry={onRetry}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 28,
    gap: 10,
  },
  emptyIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  title: { fontSize: 14, fontWeight: "500", textAlign: "center" },
  subtitle: { fontSize: 12, lineHeight: 17, textAlign: "center", maxWidth: 280 },
  starterRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 4 },
  starterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 999,
    borderWidth: 1,
  },
  starterText: { fontSize: 11, fontWeight: "500" },
});
