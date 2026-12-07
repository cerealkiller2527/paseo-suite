import type { PluginTheme } from "@getpaseo/plugin";
import { Pressable, StyleSheet, Text, View, type PressableStateCallbackType } from "react-native";
import { formatPercent, formatUptime, memoryPercent, memorySeverity, sumDisks } from "./format";
import { MicroBar, StatusDot } from "./metrics";
import { tabular } from "./theme";
import type { UnifiedHostEntry } from "./use-vitals";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

export function hostStatusHint(entry: UnifiedHostEntry, long = false): string {
  if (entry.error) return long ? `Telemetry unavailable: ${entry.error}` : entry.error;
  if (entry.telemetryStatus === "install-needed") {
    return long
      ? `Install Host Vitals on ${entry.label} to view live CPU, RAM, GPU, and disk telemetry.`
      : "Install Host Vitals on this host for telemetry";
  }
  return long ? "This Paseo host is offline." : "Host is offline";
}

function MiniHostBar({
  theme,
  label,
  percent,
  severity,
  disabled,
}: {
  theme: PluginTheme;
  label: string;
  percent: number;
  severity?: "normal" | "warning" | "critical";
  disabled?: boolean;
}) {
  return (
    <View style={styles.miniCol}>
      <View style={styles.miniHeader}>
        <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>{label}</Text>
        <Text
          style={[
            tabular,
            {
              fontSize: 9.5,
              color: disabled ? theme.colors.foregroundMuted : theme.colors.foreground,
            },
          ]}
        >
          {disabled ? "-" : formatPercent(percent)}
        </Text>
      </View>
      <MicroBar theme={theme} percent={disabled ? 0 : percent} severity={severity} calm />
    </View>
  );
}

export function AllHostsOverview({
  theme,
  entries,
  onSelectHost,
}: {
  theme: PluginTheme;
  entries: readonly UnifiedHostEntry[];
  onSelectHost: (id: string) => void;
}) {
  return (
    <View style={{ gap: 6 }}>
      {entries.map((entry) => {
        const snap = entry.snapshot;
        const ram = snap ? memoryPercent(snap.memory) : 0;
        const ramSeverity = snap ? memorySeverity(snap.memory) : "normal";
        const gpu = snap?.gpu?.devicePercent ?? null;
        const disk = snap && snap.disks.length > 0 ? sumDisks(snap.disks).percent : null;
        return (
          <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityLabel={`Inspect ${entry.label}`}
            onPress={() => onSelectHost(entry.id)}
            style={({ hovered }: HoverState) => [
              styles.overviewRow,
              {
                borderColor: theme.colors.border,
                backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface0,
              },
            ]}
          >
            <View style={styles.rowHeader}>
              <StatusDot theme={theme} status={entry.telemetryStatus} size={6} />
              <Text
                numberOfLines={1}
                style={[styles.hostTitle, { color: theme.colors.foreground }]}
              >
                {entry.label}
              </Text>
              {entry.activeAgents !== null ? (
                <Text
                  style={[
                    tabular,
                    styles.metaSmall,
                    {
                      color:
                        entry.activeAgents > 0 ? theme.colors.accent : theme.colors.foregroundMuted,
                    },
                  ]}
                >
                  {entry.activeAgents} active
                </Text>
              ) : null}
              {snap ? (
                <Text style={[tabular, styles.metaSmall, { color: theme.colors.foregroundMuted }]}>
                  up {formatUptime(snap.uptimeSeconds)}
                </Text>
              ) : null}
            </View>
            {snap && snap.lastUpdatedAt > 0 ? (
              <View style={{ flexDirection: "row", gap: 6 }}>
                <MiniHostBar theme={theme} label="CPU" percent={snap.current.cpuPercent} />
                <MiniHostBar theme={theme} label="RAM" percent={ram} severity={ramSeverity} />
                <MiniHostBar theme={theme} label="GPU" percent={gpu ?? 0} disabled={gpu === null} />
                <MiniHostBar
                  theme={theme}
                  label="DSK"
                  percent={disk ?? 0}
                  disabled={disk === null}
                />
              </View>
            ) : (
              <Text numberOfLines={1} style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>
                {hostStatusHint(entry)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  miniCol: { flex: 1, gap: 2 },
  miniHeader: { flexDirection: "row", justifyContent: "space-between" },
  overviewRow: { gap: 5, padding: 7, borderRadius: 7, borderWidth: 1 },
  rowHeader: { flexDirection: "row", alignItems: "center", gap: 5 },
  hostTitle: { flex: 1, fontSize: 11.5, fontWeight: "600" },
  metaSmall: { fontSize: 9.5 },
});
