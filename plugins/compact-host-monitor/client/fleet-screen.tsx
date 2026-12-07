import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import type { HostSnapshot, ProcessInfo } from "../shared/vitals";
import { formatAgo, formatBytes, formatCompactBytes, formatPercent, formatUptime } from "./format";
import {
  Meter,
  Sparkline,
  StatusDot,
  activeFillColor,
  diskPercent,
  gpuMemorySummary,
  memoryPercent,
  memorySeverity,
  percentSeverity,
  severityColor,
  sumDisks,
} from "./metrics";
import {
  useRefreshVitals,
  useUnifiedFleet,
  useVitalsSettingsValues,
  type UnifiedHostEntry,
} from "./use-vitals";

type HoverState = PressableStateCallbackType & { hovered?: boolean };
type ProcessSort = "cpu" | "memory";

const MAX_CONTENT_WIDTH = 1040;

const SOURCE_LABELS: Record<UnifiedHostEntry["source"], string> = {
  local: "Local daemon",
  "paseo-ssh": "Paseo SSH",
  "peer-ssh": "SSH peer",
  "peer-http": "HTTP peer",
  "paseo-only": "Paseo host",
};

function MetricBlock({
  theme,
  icon,
  title,
  value,
  subtitle,
  color,
  values,
}: {
  theme: PluginTheme;
  icon: string;
  title: string;
  value: string;
  subtitle?: string | null;
  color: string;
  values: readonly number[];
}) {
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={icon} size={13} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, fontSize: 12, color: theme.colors.foregroundMuted }}
        >
          {title}
        </Text>
        <Text
          style={{
            fontSize: 12.5,
            fontWeight: "600",
            color: theme.colors.foreground,
            fontVariant: ["tabular-nums"],
          }}
        >
          {value}
        </Text>
      </View>
      {subtitle ? (
        <Text
          numberOfLines={1}
          style={{
            paddingLeft: 19,
            fontSize: 10.5,
            color: theme.colors.foregroundMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          {subtitle}
        </Text>
      ) : null}
      {values.length > 0 ? (
        <Sparkline values={values} color={color} height={22} maxPoints={90} />
      ) : null}
    </View>
  );
}

function ProcessList({ theme, snapshot }: { theme: PluginTheme; snapshot: HostSnapshot }) {
  const [sortBy, setSortBy] = useState<ProcessSort>("cpu");
  const items: readonly ProcessInfo[] =
    sortBy === "cpu" ? snapshot.topCpuProcesses : snapshot.topMemoryProcesses;

  if (snapshot.topCpuProcesses.length === 0 && snapshot.topMemoryProcesses.length === 0) {
    return null;
  }

  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="Activity" size={13} color={theme.colors.foregroundMuted} />
        <Text style={{ flex: 1, fontSize: 12, color: theme.colors.foregroundMuted }}>
          Top consumers
        </Text>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {(["cpu", "memory"] as const).map((key) => {
            const active = sortBy === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`Sort processes by ${key}`}
                onPress={() => setSortBy(key)}
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 2,
                  borderRadius: 5,
                  borderWidth: 1,
                  borderColor: active ? theme.colors.border : "transparent",
                  backgroundColor: active ? theme.colors.surface2 : undefined,
                }}
              >
                <Text
                  style={{
                    fontSize: 10.5,
                    fontWeight: active ? "600" : "400",
                    color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
                  }}
                >
                  {key === "cpu" ? "CPU" : "RAM"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ gap: 3, paddingLeft: 19 }}>
        {items.map((proc) => (
          <View
            key={`${sortBy}-${proc.pid}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
          >
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontSize: 11.5, color: theme.colors.foreground }}
            >
              {proc.name}
            </Text>
            <Text
              style={{
                width: 44,
                textAlign: "right",
                fontSize: 10.5,
                color: theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              #{proc.pid}
            </Text>
            <Text
              style={{
                width: 46,
                textAlign: "right",
                fontSize: 11,
                color: sortBy === "cpu" ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {proc.cpuPercent.toFixed(1)}%
            </Text>
            <Text
              style={{
                width: 48,
                textAlign: "right",
                fontSize: 11,
                color: sortBy === "memory" ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {formatCompactBytes(proc.rssBytes)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function HostCard({
  theme,
  entry,
  compact,
  onOpenSettings,
}: {
  theme: PluginTheme;
  entry: UnifiedHostEntry;
  compact: boolean;
  onOpenSettings?: () => void;
}) {
  const snap = entry.snapshot;
  const statusDot =
    entry.telemetryStatus !== "unconfigured"
      ? entry.telemetryStatus
      : (entry.paseoStatus ?? "offline");

  const memDetails: string[] = [];
  if (snap?.memory.cachedBytes !== null && snap?.memory.cachedBytes !== undefined) {
    memDetails.push(`Cached ${formatBytes(snap.memory.cachedBytes)}`);
  }
  if (snap?.memory.pressure) {
    memDetails.push(`pressure ${snap.memory.pressure}`);
  }

  const gpu = snap?.gpu ?? null;
  const gpuDetails: string[] = [];
  if (gpu) {
    if (gpu.rendererPercent !== null)
      gpuDetails.push(`Renderer ${formatPercent(gpu.rendererPercent)}`);
    if (gpu.tilerPercent !== null) gpuDetails.push(`Tiler ${formatPercent(gpu.tilerPercent)}`);
    const memSummary = gpuMemorySummary(gpu);
    if (memSummary) gpuDetails.push(memSummary);
  }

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
          <StatusDot theme={theme} status={statusDot} size={7} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontSize: 14, fontWeight: "600", color: theme.colors.foreground }}
          >
            {entry.label}
          </Text>
          <View
            style={{
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 5,
              backgroundColor: theme.colors.surface2,
            }}
          >
            <Text style={{ fontSize: 10, color: theme.colors.foregroundMuted }}>
              {SOURCE_LABELS[entry.source]}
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
                style={{
                  fontSize: 10,
                  color:
                    entry.activeAgents > 0 ? theme.colors.accent : theme.colors.foregroundMuted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {entry.activeAgents} active · {entry.totalAgents} agents
              </Text>
            </View>
          ) : null}
        </View>

        <Text
          numberOfLines={1}
          style={{
            fontSize: 11,
            color: theme.colors.foregroundMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          {snap && snap.lastUpdatedAt > 0
            ? `${snap.hostname} · ${snap.cpuModel} · up ${formatUptime(snap.uptimeSeconds)} · load ${snap.loadAverage.map((n) => n.toFixed(2)).join(" ")} · ${formatAgo(snap.lastUpdatedAt)}`
            : `Paseo status: ${entry.paseoStatus ?? "unknown"}`}
        </Text>

        {entry.error ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginTop: 2 }}>
            <Icon name="TriangleAlert" size={12} color={theme.colors.statusWarning} />
            <Text
              numberOfLines={2}
              style={{ flex: 1, fontSize: 11, color: theme.colors.statusWarning }}
            >
              {entry.error}
            </Text>
          </View>
        ) : null}
      </View>

      {snap && snap.lastUpdatedAt > 0 ? (
        <View style={{ gap: 10 }}>
          <MetricBlock
            theme={theme}
            icon="Cpu"
            title={`CPU · ${snap.cpuCount} cores`}
            value={formatPercent(snap.current.cpuPercent)}
            color={activeFillColor(theme, percentSeverity(snap.current.cpuPercent))}
            values={snap.history.map((s) => s.cpuPercent)}
          />

          <MetricBlock
            theme={theme}
            icon="MemoryStick"
            title={`RAM · ${formatBytes(snap.memory.usedBytes)} / ${formatBytes(snap.memory.totalBytes)}`}
            value={formatPercent(memoryPercent(snap.memory))}
            subtitle={memDetails.length > 0 ? memDetails.join(" · ") : null}
            color={
              memorySeverity(snap.memory) === "normal"
                ? theme.colors.accent
                : severityColor(theme, memorySeverity(snap.memory))
            }
            values={snap.history.map((s) => s.memoryPercent)}
          />

          {gpu ? (
            <MetricBlock
              theme={theme}
              icon="Zap"
              title={`GPU · ${gpu.model}${gpu.cores ? ` (${gpu.cores}c)` : ""}`}
              value={formatPercent(gpu.devicePercent)}
              subtitle={gpuDetails.length > 0 ? gpuDetails.join(" · ") : null}
              color={activeFillColor(theme, percentSeverity(gpu.devicePercent))}
              values={snap.history.map((s) => s.gpuPercent ?? 0)}
            />
          ) : null}

          {snap.disks.length > 0 ? (
            <View style={{ gap: 5 }}>
              {(() => {
                const total = sumDisks(snap.disks);
                const isApfs = snap.disks.some((d) => d.fsType === "apfs");
                return (
                  <>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Icon name="HardDrive" size={13} color={theme.colors.foregroundMuted} />
                      <Text
                        numberOfLines={1}
                        style={{ flex: 1, fontSize: 12, color: theme.colors.foregroundMuted }}
                      >
                        Disk · {formatBytes(total.usedBytes)} / {formatBytes(total.totalBytes)}
                        {isApfs ? " (APFS container)" : ""}
                      </Text>
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "600",
                          color: theme.colors.foreground,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {formatPercent(total.percent)}
                      </Text>
                    </View>
                    {snap.disks.length === 1 ? (
                      <Meter theme={theme} percent={total.percent} height={4} />
                    ) : (
                      <View style={{ gap: 4, paddingLeft: 19 }}>
                        {snap.disks.map((disk) => {
                          const pct = diskPercent(disk);
                          return (
                            <View key={disk.mount} style={{ gap: 2 }}>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <Text
                                  numberOfLines={1}
                                  ellipsizeMode="middle"
                                  style={{ flex: 1, fontSize: 11, color: theme.colors.foreground }}
                                >
                                  {disk.mount}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 10.5,
                                    color: theme.colors.foregroundMuted,
                                    fontVariant: ["tabular-nums"],
                                  }}
                                >
                                  {formatBytes(disk.usedBytes)} / {formatBytes(disk.totalBytes)} ·{" "}
                                  {formatPercent(pct)}
                                </Text>
                              </View>
                              <Meter theme={theme} percent={pct} height={3} />
                            </View>
                          );
                        })}
                      </View>
                    )}
                  </>
                );
              })()}
            </View>
          ) : null}

          <View style={{ height: 1, backgroundColor: theme.colors.border }} />
          <ProcessList theme={theme} snapshot={snap} />
        </View>
      ) : (
        <View style={{ gap: 8, paddingVertical: 8 }}>
          <Text style={{ fontSize: 12, color: theme.colors.foregroundMuted }}>
            {entry.error
              ? "Telemetry probe failed. Verify SSH key auth or telemetry endpoint settings."
              : "This Paseo host does not have system/GPU telemetry configured yet."}
          </Text>
          {onOpenSettings ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Configure telemetry for ${entry.label}`}
              onPress={onOpenSettings}
              style={({ hovered }: HoverState) => ({
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface0,
              })}
            >
              <Icon name="Settings" size={12} color={theme.colors.foregroundMuted} />
              <Text style={{ fontSize: 11.5, color: theme.colors.foreground }}>
                Configure in Settings
              </Text>
            </Pressable>
          ) : null}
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
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    pollMs: settings.sampleIntervalMs,
    includeAgents: true,
  });
  const refreshMutation = useRefreshVitals();

  const onlineCount = entries.filter(
    (entry) => entry.telemetryStatus === "online" || entry.paseoStatus === "online",
  ).length;
  const knownAgents = entries.reduce((sum, entry) => sum + (entry.activeAgents ?? 0), 0);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 12 : 20, alignItems: "center" }}
    >
      <View style={{ width: "100%", maxWidth: MAX_CONTENT_WIDTH, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
            <Text style={{ fontSize: 18, fontWeight: "600", color: theme.colors.foreground }}>
              Host Fleet
            </Text>
            <Text
              style={{
                fontSize: 12,
                color: theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {entries.length} {entries.length === 1 ? "host" : "hosts"} · {onlineCount} online ·{" "}
              {knownAgents} active {knownAgents === 1 ? "agent" : "agents"}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh all hosts"
              disabled={refreshMutation.isPending}
              onPress={() => refreshMutation.mutate()}
              style={({ hovered }: HoverState) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingVertical: 6,
                paddingHorizontal: 10,
                borderRadius: 7,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface1,
              })}
            >
              <Icon name="RefreshCw" size={13} color={theme.colors.foregroundMuted} />
              <Text style={{ fontSize: 12, color: theme.colors.foreground }}>
                {refreshMutation.isPending ? "Refreshing…" : "Refresh"}
              </Text>
            </Pressable>

            {onOpenSettings ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Host Vitals settings"
                onPress={onOpenSettings}
                style={({ hovered }: HoverState) => ({
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 6,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                  borderRadius: 7,
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface1,
                })}
              >
                <Icon name="Settings" size={13} color={theme.colors.foregroundMuted} />
                <Text style={{ fontSize: 12, color: theme.colors.foreground }}>Settings</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {renderFleetBody({ vitalsQuery, entries, theme, compact: layout.compact, onOpenSettings })}
      </View>
    </ScrollView>
  );
}

function renderFleetBody(input: {
  vitalsQuery: ReturnType<typeof useUnifiedFleet>["vitalsQuery"];
  entries: UnifiedHostEntry[];
  theme: PluginTheme;
  compact: boolean;
  onOpenSettings?: () => void;
}) {
  if (input.vitalsQuery.isPending && input.entries.length === 0) {
    return (
      <View style={{ paddingVertical: 32, alignItems: "center" }}>
        <Text style={{ fontSize: 12.5, color: input.theme.colors.foregroundMuted }}>
          Loading host fleet…
        </Text>
      </View>
    );
  }
  if (input.vitalsQuery.error && input.entries.length === 0) {
    return (
      <View
        style={{
          padding: 14,
          borderRadius: 10,
          borderWidth: 1,
          borderColor: input.theme.colors.border,
          backgroundColor: input.theme.colors.surface1,
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "600", color: input.theme.colors.statusDanger }}>
          Could not read host vitals
        </Text>
        <Text style={{ fontSize: 12, color: input.theme.colors.foregroundMuted }}>
          {input.vitalsQuery.error.message}
        </Text>
      </View>
    );
  }
  return (
    <View
      style={{
        flexDirection: input.compact ? "column" : "row",
        flexWrap: "wrap",
        gap: 12,
      }}
    >
      {input.entries.map((entry) => (
        <HostCard
          key={entry.id}
          theme={input.theme}
          entry={entry}
          compact={input.compact}
          onOpenSettings={input.onOpenSettings}
        />
      ))}
    </View>
  );
}
