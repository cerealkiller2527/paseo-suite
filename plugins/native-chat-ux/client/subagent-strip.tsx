import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ProviderIcon, SettingsCard, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from "react-native";
import type {
  BubbledPermissionItem,
  SubagentItem,
  TimelineSubagentItem,
} from "../shared/contracts";
import { BubbledPermissionCard, type PermissionRespondPayload } from "./permission-card";
import { mono, tabular, tint } from "./theme";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export interface SubagentStripProps {
  theme: PluginTheme;
  compact: boolean;
  subagents: readonly SubagentItem[];
  timelineSubagents: readonly TimelineSubagentItem[];
  bubbledPermissions: readonly BubbledPermissionItem[];
  scopedAutoApprove: boolean;
  pendingPermissionKey: string | null;
  pendingStopAgentId: string | null;
  pendingAutoApprove: boolean;
  actionError: string | null;
  onToggleAutoApprove(enabled: boolean): void;
  onRespondPermission(input: PermissionRespondPayload): void;
  onStopAgent(agentId: string): void;
  onOpenAgent?(agentId: string): void;
}

function statusColor(
  status: string,
  requiresAttention: boolean,
  colors: PluginTheme["colors"],
): string {
  if (requiresAttention || status === "error") return colors.statusDanger;
  if (status === "running" || status === "initializing") return colors.accent;
  if (status === "idle" || status === "completed") return colors.statusSuccess;
  return colors.foregroundMuted;
}

function shortPathName(cwd: string): string {
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? cwd;
}

export function SubagentStrip(props: SubagentStripProps) {
  const {
    theme,
    compact,
    subagents,
    timelineSubagents,
    bubbledPermissions,
    scopedAutoApprove,
    pendingPermissionKey,
    pendingStopAgentId,
    pendingAutoApprove,
    actionError,
    onToggleAutoApprove,
    onRespondPermission,
    onStopAgent,
    onOpenAgent,
  } = props;
  const { colors } = theme;

  return (
    <View style={styles.container}>
      <View style={styles.rowBetween}>
        <View style={styles.rowCenter6}>
          <Icon name="GitBranch" size={14} color={colors.foregroundMuted} />
          <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Subagents</Text>
        </View>
        <Text style={[tabular, { fontSize: 11.5, color: colors.foregroundMuted }]}>
          {subagents.length}
        </Text>
      </View>

      <SettingsCard>
        <SettingsSwitch
          label="Scoped auto-approve (experimental)"
          hint="Auto-allow child file reads, filename searches, and git status or log inside this chat's workspace. Edits, content search, and commands always ask."
          value={scopedAutoApprove}
          disabled={pendingAutoApprove}
          onValueChange={onToggleAutoApprove}
        />
      </SettingsCard>

      {actionError ? (
        <View style={[styles.errorBanner, { backgroundColor: tint(colors.statusDanger, colors) }]}>
          <Icon name="AlertCircle" size={13} color={colors.statusDanger} />
          <Text style={{ flex: 1, fontSize: 11.5, color: colors.statusDanger }}>{actionError}</Text>
        </View>
      ) : null}

      {bubbledPermissions.map((perm) => (
        <BubbledPermissionCard
          key={perm.key}
          theme={theme}
          compact={compact}
          item={perm}
          pending={pendingPermissionKey === perm.key}
          onRespond={onRespondPermission}
          onOpenAgent={onOpenAgent}
        />
      ))}

      {subagents.length === 0 && timelineSubagents.length === 0 ? (
        <Text style={{ fontSize: 12, color: colors.foregroundMuted, paddingVertical: 4 }}>
          No active child agents for this chat.
        </Text>
      ) : null}

      {subagents.map((child) => {
        const dotColor = statusColor(child.status, child.requiresAttention, colors);
        const canStop = child.status === "running" || child.status === "initializing";
        const stopping = pendingStopAgentId === child.id;
        const indent = Math.min(Math.max(0, child.depth - 1), 3) * 12;

        return (
          <View
            key={child.id}
            style={[
              styles.agentRow,
              {
                marginLeft: indent,
                minHeight: compact ? 44 : 36,
                backgroundColor: colors.surface1,
                borderColor: child.requiresAttention ? colors.statusWarning : colors.border,
              },
            ]}
          >
            <View style={[styles.dot, { backgroundColor: dotColor }]} />
            <ProviderIcon provider={child.provider} size={13} color={colors.foregroundMuted} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 12.5, fontWeight: "500", color: colors.foreground }}
              >
                {child.title || child.id.slice(0, 12)}
              </Text>
              <Text
                numberOfLines={1}
                style={[mono, { fontSize: 10.5, color: colors.foregroundMuted }]}
              >
                {child.status} · {shortPathName(child.cwd)}
              </Text>
            </View>

            {onOpenAgent ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onOpenAgent(child.id)}
                style={({ hovered }: HoverState) => [
                  styles.smallBtn,
                  {
                    minHeight: compact ? 36 : 26,
                    borderColor: colors.border,
                    backgroundColor: hovered ? colors.surface2 : colors.surface0,
                  },
                ]}
              >
                <Text style={{ fontSize: 11, color: colors.foreground }}>Open</Text>
              </Pressable>
            ) : null}

            {canStop ? (
              <Pressable
                accessibilityRole="button"
                disabled={stopping}
                onPress={() => onStopAgent(child.id)}
                style={({ hovered }: HoverState) => [
                  styles.smallBtn,
                  {
                    minHeight: compact ? 36 : 26,
                    borderColor: colors.border,
                    backgroundColor: hovered ? tint(colors.statusDanger, colors) : colors.surface0,
                    opacity: stopping ? 0.5 : 1,
                  },
                ]}
              >
                <Text style={{ fontSize: 11, color: colors.statusDanger }}>
                  {stopping ? "Stopping..." : "Stop"}
                </Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}

      {timelineSubagents.length > 0 ? (
        <View style={styles.timelineGroup}>
          <Text style={{ fontSize: 11.5, fontWeight: "500", color: colors.foregroundMuted }}>
            In-session subagent calls
          </Text>
          {timelineSubagents.map((call) => (
            <View
              key={call.callId}
              style={[
                styles.timelineRow,
                { backgroundColor: colors.surface1, borderColor: colors.border },
              ]}
            >
              <View
                style={[styles.dot, { backgroundColor: statusColor(call.status, false, colors) }]}
              />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 12, fontWeight: "500", color: colors.foreground }}
                >
                  {call.subAgentType || "subagent"}
                </Text>
                {call.description ? (
                  <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted }}>
                    {call.description}
                  </Text>
                ) : null}
              </View>
              <Text style={{ fontSize: 10.5, color: colors.foregroundMuted }}>{call.status}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  rowCenter6: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
  sectionTitle: { fontSize: 13, fontWeight: "500" },
  errorBanner: { flexDirection: "row", alignItems: "center", gap: 6, padding: 8, borderRadius: 8 },
  agentRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  smallBtn: {
    paddingHorizontal: 9,
    borderRadius: 6,
    borderWidth: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  timelineGroup: { gap: 6, paddingTop: 2 },
  timelineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
  },
});
