import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Loading, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import { formatAgo, formatUptime } from "./format";
import { HostTelemetryBody } from "./host-telemetry";
import { StatusDot } from "./metrics";
import { hostStatusHint } from "./popover-overview";
import { tabular, tint } from "./theme";
import {
  useRefreshVitals,
  useUnifiedFleet,
  useVitalsSettingsValues,
  type TelemetryStatus,
  type UnifiedHostEntry,
} from "./use-vitals";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

const MAX_CONTENT_WIDTH = 1040;

const STATUS_LABELS: Record<TelemetryStatus, string> = {
  online: "Online",
  degraded: "Degraded",
  "install-needed": "Install needed",
  offline: "Offline",
};

function badgeColors(theme: PluginTheme, status: TelemetryStatus) {
  if (status === "degraded") {
    return { bg: tint(theme.colors.statusWarning, theme.colors), fg: theme.colors.statusWarning };
  }
  if (status === "offline") {
    return { bg: tint(theme.colors.statusDanger, theme.colors), fg: theme.colors.statusDanger };
  }
  return { bg: theme.colors.surface2, fg: theme.colors.foregroundMuted };
}

function HeaderButton({
  theme,
  icon,
  label,
  accessibilityLabel,
  disabled,
  compact,
  onPress,
}: {
  theme: PluginTheme;
  icon: string;
  label: string;
  accessibilityLabel: string;
  disabled?: boolean;
  compact: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      style={({ hovered }: HoverState) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        minHeight: compact ? 44 : 32,
        paddingVertical: 6,
        paddingHorizontal: 10,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface1,
        opacity: disabled ? 0.6 : 1,
      })}
    >
      <Icon name={icon} size={13} color={theme.colors.foregroundMuted} />
      <Text style={{ fontSize: 12, fontWeight: "500", color: theme.colors.foreground }}>
        {label}
      </Text>
    </Pressable>
  );
}

function HostCard({
  theme,
  entry,
  compact,
}: {
  theme: PluginTheme;
  entry: UnifiedHostEntry;
  compact: boolean;
}) {
  const snap = entry.snapshot;
  const badge = badgeColors(theme, entry.telemetryStatus);

  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: compact ? undefined : 420,
        minWidth: compact ? undefined : 340,
        gap: 10,
        padding: 14,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      }}
    >
      <View style={{ gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <StatusDot theme={theme} status={entry.telemetryStatus} size={7} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontSize: 14, fontWeight: "500", color: theme.colors.foreground }}
          >
            {entry.label}
          </Text>
          <View
            style={{
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 5,
              backgroundColor: badge.bg,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: "500", color: badge.fg }}>
              {STATUS_LABELS[entry.telemetryStatus]}
            </Text>
          </View>
          {entry.activeAgents !== null ? (
            <View
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 5,
                backgroundColor: theme.colors.surface2,
              }}
            >
              <Text
                style={[
                  tabular,
                  {
                    fontSize: 10,
                    color:
                      entry.activeAgents > 0 ? theme.colors.accent : theme.colors.foregroundMuted,
                  },
                ]}
              >
                {entry.activeAgents} active · {entry.totalAgents} agents
              </Text>
            </View>
          ) : null}
        </View>

        <Text
          numberOfLines={1}
          style={[tabular, { fontSize: 11, color: theme.colors.foregroundMuted }]}
        >
          {snap && snap.lastUpdatedAt > 0
            ? `${snap.hostname} · ${snap.cpuModel} · up ${formatUptime(snap.uptimeSeconds)} · load ${snap.loadAverage.map((n) => n.toFixed(2)).join(" ")} · ${formatAgo(snap.lastUpdatedAt)}`
            : `Paseo status: ${entry.paseoStatus ?? "unknown"}`}
        </Text>
      </View>

      {snap && snap.lastUpdatedAt > 0 ? (
        <HostTelemetryBody theme={theme} snapshot={snap} />
      ) : (
        <View style={{ paddingVertical: 6 }}>
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {hostStatusHint(entry, true)}
          </Text>
        </View>
      )}
    </View>
  );
}

export function FleetScreen({
  theme,
  host,
  layout,
  onOpenSettings,
}: PluginScreenProps & { onOpenSettings?: () => void }) {
  const settings = useVitalsSettingsValues();
  const toast = useToast();
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    currentHostLabel: host.label,
    pollMs: settings.sampleIntervalMs,
    includeAgents: true,
  });
  const refreshMutation = useRefreshVitals(host.id);

  const onlineCount = entries.filter((entry) => entry.telemetryStatus === "online").length;
  const knownAgents = entries.reduce((sum, entry) => sum + (entry.activeAgents ?? 0), 0);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 12 : 20, alignItems: "center" }}
    >
      <View style={{ width: "100%", maxWidth: MAX_CONTENT_WIDTH, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
            <Text style={{ fontSize: 16, fontWeight: "500", color: theme.colors.foreground }}>
              Host Fleet
            </Text>
            <Text style={[tabular, { fontSize: 12, color: theme.colors.foregroundMuted }]}>
              {entries.length} {entries.length === 1 ? "host" : "hosts"} · {onlineCount} online ·{" "}
              {knownAgents} active {knownAgents === 1 ? "agent" : "agents"}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <HeaderButton
              theme={theme}
              icon="RefreshCw"
              label={refreshMutation.isPending ? "Refreshing" : "Refresh"}
              accessibilityLabel="Refresh all hosts"
              disabled={refreshMutation.isPending}
              compact={layout.compact}
              onPress={() =>
                refreshMutation.mutate(undefined, {
                  onError: (err) =>
                    toast.error(
                      err instanceof Error ? err.message : "Failed to refresh host vitals",
                    ),
                })
              }
            />
            {onOpenSettings ? (
              <HeaderButton
                theme={theme}
                icon="Settings"
                label="Settings"
                accessibilityLabel="Open Host Vitals settings"
                compact={layout.compact}
                onPress={onOpenSettings}
              />
            ) : null}
          </View>
        </View>

        {vitalsQuery.isPending && entries.every((entry) => entry.snapshot === null) ? (
          <View style={{ minHeight: 160, justifyContent: "center" }}>
            <Loading />
          </View>
        ) : (
          <View
            style={{
              flexDirection: layout.compact ? "column" : "row",
              flexWrap: "wrap",
              gap: 12,
            }}
          >
            {entries.map((entry) => (
              <HostCard key={entry.id} theme={theme} entry={entry} compact={layout.compact} />
            ))}
          </View>
        )}
      </View>
    </ScrollView>
  );
}
