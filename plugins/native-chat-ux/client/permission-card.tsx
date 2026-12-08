import type { PluginTheme } from "@getpaseo/plugin";
import { ProviderIcon } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { BubbledPermissionItem, PermissionActionItem } from "../shared/contracts";
import { mono, raised, tint } from "./theme";

export interface PermissionRespondPayload {
  key: string;
  targetAgentId: string;
  requestId: string;
  behavior: "allow" | "deny";
  selectedActionId?: string;
}

function actionButtonStyle(
  action: PermissionActionItem,
  index: number,
  colors: PluginTheme["colors"],
): { bg: string; fg: string; border: string } {
  if (action.variant === "danger" || action.behavior === "deny") {
    return {
      bg: tint(colors.statusDanger, colors),
      fg: colors.statusDanger,
      border: colors.border,
    };
  }
  if (action.variant === "primary" || index === 0) {
    return {
      bg: colors.accent,
      fg: colors.accentForeground,
      border: colors.accent,
    };
  }
  return {
    bg: colors.surface0,
    fg: colors.foreground,
    border: colors.border,
  };
}

export function BubbledPermissionCard({
  theme,
  compact,
  item,
  pending,
  onRespond,
  onOpenAgent,
}: {
  theme: PluginTheme;
  compact: boolean;
  item: BubbledPermissionItem;
  pending: boolean;
  onRespond(input: PermissionRespondPayload): void;
  onOpenAgent?(agentId: string): void;
}) {
  const { colors } = theme;
  const fallbackActions: readonly PermissionActionItem[] = [
    { id: "deny", label: "Deny", behavior: "deny", variant: "secondary" },
    { id: "allow", label: "Allow", behavior: "allow", variant: "primary" },
  ];
  const actions = item.actions.length > 0 ? item.actions : fallbackActions;
  const usingFallback = item.actions.length === 0;

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surface1, borderColor: colors.statusWarning },
        raised(colors),
      ]}
    >
      <View style={styles.rowBetween}>
        <View style={styles.rowCenter6}>
          <ProviderIcon provider={item.childProvider} size={13} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={[styles.cardTitle, { color: colors.foreground }]}>
            {item.childTitle || item.childAgentId.slice(0, 10)}
          </Text>
        </View>
        <View style={[styles.pill, { backgroundColor: tint(colors.statusWarning, colors) }]}>
          <Text style={{ fontSize: 10.5, fontWeight: "500", color: colors.statusWarning }}>
            {item.kind}
          </Text>
        </View>
      </View>

      <Text style={{ fontSize: 12.5, fontWeight: "500", color: colors.foreground }}>
        {item.title || item.name}
      </Text>

      {item.summary ? (
        <Text
          numberOfLines={3}
          style={[
            mono,
            styles.summaryBox,
            {
              color: colors.foreground,
              backgroundColor: colors.surface0,
              borderColor: colors.border,
            },
          ]}
        >
          {item.summary}
        </Text>
      ) : null}

      {item.description ? (
        <Text style={{ fontSize: 11.5, color: colors.foregroundMuted }}>{item.description}</Text>
      ) : null}

      <View style={styles.actionRow}>
        {onOpenAgent ? (
          <Pressable
            accessibilityRole="button"
            disabled={pending}
            onPress={() => onOpenAgent(item.childAgentId)}
            style={styles.linkButton}
          >
            <Text style={{ fontSize: 11.5, color: colors.foregroundMuted }}>Open agent</Text>
          </Pressable>
        ) : null}

        <View style={{ flex: 1 }} />

        {actions.map((action, index) => {
          const palette = actionButtonStyle(action, index, colors);
          return (
            <Pressable
              key={action.id}
              accessibilityRole="button"
              disabled={pending}
              onPress={() =>
                onRespond({
                  key: item.key,
                  targetAgentId: item.childAgentId,
                  requestId: item.requestId,
                  behavior: action.behavior,
                  selectedActionId: usingFallback ? undefined : action.id,
                })
              }
              style={[
                styles.actionBtn,
                {
                  minHeight: compact ? 44 : 28,
                  backgroundColor: palette.bg,
                  borderColor: palette.border,
                  opacity: pending ? 0.5 : 1,
                },
              ]}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: palette.fg }}>
                {pending ? "Working..." : action.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 10, padding: 10, gap: 8 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  rowCenter6: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  cardTitle: { fontSize: 12.5, fontWeight: "500", flexShrink: 1 },
  pill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999 },
  summaryBox: { fontSize: 11, padding: 7, borderRadius: 6, borderWidth: 1 },
  actionRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  linkButton: { paddingHorizontal: 4, paddingVertical: 4 },
  actionBtn: {
    paddingHorizontal: 11,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});
