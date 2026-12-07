import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ProviderIcon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import type { SidechatThread } from "../shared/contracts";
import { tint } from "./theme";

interface ThreadBarProps {
  theme: PluginTheme;
  compact: boolean;
  threads: readonly SidechatThread[];
  activeThreadId: string | null;
  archiving: boolean;
  onSelectThread(threadId: string): void;
  onNewThread(): void;
  onArchiveThread(threadId: string): void;
}

export function ThreadBar({
  theme,
  compact,
  threads,
  activeThreadId,
  archiving,
  onSelectThread,
  onNewThread,
  onArchiveThread,
}: ThreadBarProps) {
  const pillPaddingV = compact ? 7 : 4;
  const isComposingNew = activeThreadId === null;

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingHorizontal: compact ? 10 : 12,
        paddingVertical: 7,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
        gap: 6,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flex: 1, minWidth: 0 }}
        contentContainerStyle={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
        }}
      >
        {threads.length === 0 ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 8,
              paddingVertical: pillPaddingV,
              borderRadius: 999,
              backgroundColor: theme.colors.surface1,
              borderWidth: 1,
              borderColor: theme.colors.border,
            }}
          >
            <Icon name="MessageSquareText" size={12} color={theme.colors.accent} />
            <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
              New Sidechat
            </Text>
          </View>
        ) : (
          threads.map((thread) => {
            const selected = thread.id === activeThreadId;
            const busy = thread.turns.some(
              (turn) => turn.status === "running" || turn.status === "queued",
            );

            return (
              <Pressable
                key={thread.id}
                accessibilityRole="button"
                accessibilityLabel={`Switch to thread ${thread.title}`}
                onPress={() => onSelectThread(thread.id)}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  maxWidth: compact ? 150 : 185,
                  paddingHorizontal: 8,
                  paddingVertical: pillPaddingV,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.accent : theme.colors.border,
                  backgroundColor: selected
                    ? tint(theme.colors.accent, theme.colors)
                    : theme.colors.surface1,
                }}
              >
                <ProviderIcon
                  provider={thread.provider}
                  size={12}
                  color={selected ? theme.colors.foreground : theme.colors.foregroundMuted}
                />
                <Text
                  numberOfLines={1}
                  style={{
                    flexShrink: 1,
                    color: selected ? theme.colors.foreground : theme.colors.foregroundMuted,
                    fontSize: 11.5,
                    fontWeight: selected ? "500" : "400",
                  }}
                >
                  {thread.title}
                </Text>
                {busy ? <Icon name="Sparkles" size={11} color={theme.colors.accent} /> : null}
              </Pressable>
            );
          })
        )}
      </ScrollView>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New sidechat thread"
          onPress={onNewThread}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingHorizontal: 8,
            paddingVertical: pillPaddingV,
            borderRadius: 8,
            backgroundColor:
              isComposingNew && threads.length > 0
                ? tint(theme.colors.accent, theme.colors)
                : theme.colors.surface1,
            borderWidth: 1,
            borderColor:
              isComposingNew && threads.length > 0 ? theme.colors.accent : theme.colors.border,
          }}
        >
          <Icon name="Plus" size={13} color={theme.colors.foreground} />
          <Text style={{ color: theme.colors.foreground, fontSize: 12, fontWeight: "500" }}>
            New
          </Text>
        </Pressable>

        {activeThreadId ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Archive current sidechat thread"
            disabled={archiving}
            onPress={() => onArchiveThread(activeThreadId)}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 8,
              paddingVertical: pillPaddingV,
              borderRadius: 8,
              backgroundColor: theme.colors.surface1,
              borderWidth: 1,
              borderColor: theme.colors.border,
              opacity: archiving ? 0.5 : 1,
            }}
          >
            <Icon name="Archive" size={13} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
