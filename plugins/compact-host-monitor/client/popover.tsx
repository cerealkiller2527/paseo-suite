import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPopoverProps } from "@getpaseo/plugin/client";
import { Icon, Loading, useToast } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from "react-native";
import { FLEET_SCREEN_ID } from "../shared/vitals";
import { formatAgo, formatUptime } from "./format";
import { HostTelemetryBody } from "./host-telemetry";
import { StatusDot } from "./metrics";
import { AllHostsOverview, hostStatusHint } from "./popover-overview";
import { tabular } from "./theme";
import {
  useRefreshVitals,
  useUnifiedFleet,
  useVitalsSettingsValues,
  type TelemetryStatus,
  type UnifiedHostEntry,
} from "./use-vitals";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

function PillButton({
  theme,
  active,
  label,
  statusDot,
  onPress,
}: {
  theme: PluginTheme;
  active: boolean;
  label: string;
  statusDot?: TelemetryStatus;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered }: HoverState) => [
        styles.pill,
        {
          borderColor: active ? theme.colors.accent : theme.colors.border,
          backgroundColor: active || hovered ? theme.colors.surface2 : theme.colors.surface0,
        },
      ]}
    >
      {statusDot ? <StatusDot theme={theme} status={statusDot} size={5} /> : null}
      <Text
        numberOfLines={1}
        style={[
          styles.pillText,
          {
            fontWeight: active ? "600" : "400",
            color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
          },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function HostDetailBody({ theme, entry }: { theme: PluginTheme; entry: UnifiedHostEntry }) {
  const snap = entry.snapshot;
  if (!snap || snap.lastUpdatedAt === 0) {
    return (
      <View style={{ gap: 4, paddingVertical: 6 }}>
        <Text style={[styles.hostTitle, { color: theme.colors.foreground }]}>{entry.label}</Text>
        <Text style={{ fontSize: 10.5, color: theme.colors.foregroundMuted }}>
          {hostStatusHint(entry)}
        </Text>
        {entry.activeAgents !== null ? (
          <Text style={[tabular, { fontSize: 10.5, color: theme.colors.foregroundMuted }]}>
            Agents: {entry.activeAgents} active / {entry.totalAgents} total
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 1 }}>
        <View style={styles.rowCenter6}>
          <StatusDot theme={theme} status={snap.status} size={6} />
          <Text numberOfLines={1} style={[styles.detailTitle, { color: theme.colors.foreground }]}>
            {entry.label}
          </Text>
          {entry.activeAgents !== null ? (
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
              {entry.activeAgents} active / {entry.totalAgents}
            </Text>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={[tabular, { fontSize: 10, color: theme.colors.foregroundMuted }]}
        >
          up {formatUptime(snap.uptimeSeconds)} · load{" "}
          {snap.loadAverage.map((n) => n.toFixed(2)).join(" ")} · {formatAgo(snap.lastUpdatedAt)}
        </Text>
      </View>
      <HostTelemetryBody theme={theme} snapshot={snap} compact />
    </View>
  );
}

export function VitalsPopover({ theme, host, layout, close, openScreen }: PluginPopoverProps) {
  const settings = useVitalsSettingsValues();
  const toast = useToast();
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    currentHostLabel: host.label,
    pollMs: settings.sampleIntervalMs,
    includeAgents: true,
  });
  const refreshMutation = useRefreshVitals(host.id);
  const [selectedTab, setSelectedTab] = useState<string>(host.id);

  const rootStyle = [
    styles.root,
    {
      padding: layout.compact ? 14 : 10,
      minWidth: layout.compact ? undefined : 296,
      maxWidth: layout.compact ? undefined : 352,
      backgroundColor: theme.colors.surface1,
    },
  ];

  if (vitalsQuery.isPending && entries.every((entry) => entry.snapshot === null)) {
    return (
      <View style={[...rootStyle, styles.loadingBox]}>
        <Loading />
      </View>
    );
  }

  const multiHost = entries.length > 1;
  const activeEntry = entries.find((e) => e.id === selectedTab) ?? entries[0];
  const isAllMode = multiHost && selectedTab === "all";

  if (!activeEntry) {
    return (
      <View style={rootStyle}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: 11 }}>
          Host telemetry unavailable.
        </Text>
      </View>
    );
  }

  return (
    <View style={rootStyle}>
      {multiHost ? (
        <View style={styles.pillWrap}>
          <PillButton
            theme={theme}
            active={isAllMode}
            label={`All (${entries.length})`}
            onPress={() => setSelectedTab("all")}
          />
          {entries.map((entry) => (
            <PillButton
              key={entry.id}
              theme={theme}
              active={!isAllMode && activeEntry.id === entry.id}
              label={entry.label}
              statusDot={entry.telemetryStatus}
              onPress={() => setSelectedTab(entry.id)}
            />
          ))}
        </View>
      ) : null}

      {isAllMode ? (
        <AllHostsOverview theme={theme} entries={entries} onSelectHost={setSelectedTab} />
      ) : (
        <HostDetailBody theme={theme} entry={activeEntry} />
      )}

      <View style={{ height: 1, backgroundColor: theme.colors.border }} />

      <View style={styles.rowCenter6}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh vitals"
          disabled={refreshMutation.isPending}
          onPress={() =>
            refreshMutation.mutate(undefined, {
              onError: (err) =>
                toast.error(err instanceof Error ? err.message : "Failed to refresh vitals"),
            })
          }
          style={({ hovered }: HoverState) => [
            styles.footerButton,
            {
              minHeight: layout.compact ? 36 : undefined,
              backgroundColor: hovered ? theme.colors.surface2 : undefined,
            },
          ]}
        >
          <Icon name="RefreshCw" size={11} color={theme.colors.foregroundMuted} />
          <Text style={{ fontSize: 10.5, color: theme.colors.foregroundMuted }}>
            {refreshMutation.isPending ? "Refreshing" : "Refresh"}
          </Text>
        </Pressable>

        <View style={{ flex: 1 }} />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Host Fleet screen"
          onPress={() => {
            close();
            openScreen({ screenId: FLEET_SCREEN_ID });
          }}
          style={({ hovered }: HoverState) => [
            styles.fleetButton,
            {
              minHeight: layout.compact ? 36 : undefined,
              backgroundColor: hovered ? theme.colors.surface2 : undefined,
            },
          ]}
        >
          <Icon name="Server" size={11} color={theme.colors.foregroundMuted} />
          <Text style={{ fontSize: 10.5, fontWeight: "500", color: theme.colors.foreground }}>
            Host Fleet
          </Text>
          <Icon name="ChevronRight" size={12} color={theme.colors.foregroundMuted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 8 },
  loadingBox: { minHeight: 140, justifyContent: "center" },
  pillWrap: { flexDirection: "row", flexWrap: "wrap", gap: 4 },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 3,
    paddingHorizontal: 7,
    borderRadius: 6,
    borderWidth: 1,
  },
  pillText: { fontSize: 10.5, maxWidth: 96 },
  rowCenter6: { flexDirection: "row", alignItems: "center", gap: 6 },
  hostTitle: { fontSize: 11.5, fontWeight: "600" },
  detailTitle: { flex: 1, fontSize: 12, fontWeight: "600" },
  footerButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  fleetButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingVertical: 3,
    paddingLeft: 7,
    paddingRight: 4,
    borderRadius: 6,
  },
});
