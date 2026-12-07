import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginPopoverProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import { FLEET_SCREEN_ID, type HostSnapshot, type ProcessInfo } from "../shared/vitals";
import { formatAgo, formatBytes, formatCompactBytes, formatPercent, formatUptime } from "./format";
import {
  Meter,
  MicroBar,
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

const SPARK_HEIGHT = 14;
const ROW_ICON_SIZE = 12;

function Divider({ theme }: { theme: PluginTheme }) {
  return <View style={{ height: 1, backgroundColor: theme.colors.border }} />;
}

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
  statusDot?: "online" | "degraded" | "offline" | "connecting" | "error" | "idle" | "unconfigured";
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ hovered }: HoverState) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingVertical: 3,
        paddingHorizontal: 7,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active || hovered ? theme.colors.surface2 : theme.colors.surface0,
      })}
    >
      {statusDot ? <StatusDot theme={theme} status={statusDot} size={5} /> : null}
      <Text
        numberOfLines={1}
        style={{
          fontSize: 10.5,
          fontWeight: active ? "600" : "400",
          color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
          maxWidth: 96,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function MetricSparkRow({
  theme,
  icon,
  label,
  value,
  color,
  values,
  detail,
}: {
  theme: PluginTheme;
  icon: string;
  label: string;
  value: string;
  color: string;
  values: readonly number[];
  detail?: string | null;
}) {
  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Icon name={icon} size={ROW_ICON_SIZE} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 11 }}
        >
          {label}
        </Text>
        <Text
          style={{
            color: theme.colors.foreground,
            fontSize: 11,
            fontWeight: "600",
            fontVariant: ["tabular-nums"],
          }}
        >
          {value}
        </Text>
      </View>
      {detail ? (
        <Text
          numberOfLines={1}
          style={{
            paddingLeft: ROW_ICON_SIZE + 5,
            color: theme.colors.foregroundMuted,
            fontSize: 10,
            fontVariant: ["tabular-nums"],
          }}
        >
          {detail}
        </Text>
      ) : null}
      {values.length > 0 ? <Sparkline values={values} color={color} height={SPARK_HEIGHT} /> : null}
    </View>
  );
}

function DiskCompactRow({ theme, snapshot }: { theme: PluginTheme; snapshot: HostSnapshot }) {
  if (snapshot.disks.length === 0) return null;
  const total = sumDisks(snapshot.disks);
  const isApfs = snapshot.disks.some((disk) => disk.fsType === "apfs");
  return (
    <View style={{ gap: 3 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
        <Icon name="HardDrive" size={ROW_ICON_SIZE} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: 11 }}
        >
          Disk · {formatBytes(total.usedBytes)} / {formatBytes(total.totalBytes)}
          {isApfs ? " · APFS" : ""}
        </Text>
        <Text
          style={{
            color: theme.colors.foreground,
            fontSize: 11,
            fontWeight: "600",
            fontVariant: ["tabular-nums"],
          }}
        >
          {formatPercent(total.percent)}
        </Text>
      </View>
      <Meter theme={theme} percent={total.percent} height={3} />
      {snapshot.disks.length > 1 ? (
        <View style={{ gap: 2, paddingLeft: ROW_ICON_SIZE + 5 }}>
          {snapshot.disks.slice(0, 3).map((disk) => (
            <View key={disk.mount} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text
                numberOfLines={1}
                ellipsizeMode="middle"
                style={{ flex: 1, fontSize: 10, color: theme.colors.foregroundMuted }}
              >
                {disk.mount}
              </Text>
              <Text
                style={{
                  fontSize: 10,
                  color: theme.colors.foregroundMuted,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {formatPercent(diskPercent(disk))}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function TopProcessesBlock({ theme, snapshot }: { theme: PluginTheme; snapshot: HostSnapshot }) {
  const [sortBy, setSortBy] = useState<ProcessSort>("cpu");
  const list: readonly ProcessInfo[] =
    sortBy === "cpu" ? snapshot.topCpuProcesses : snapshot.topMemoryProcesses;
  if (snapshot.topCpuProcesses.length === 0 && snapshot.topMemoryProcesses.length === 0) {
    return null;
  }

  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="Activity" size={ROW_ICON_SIZE} color={theme.colors.foregroundMuted} />
        <Text style={{ flex: 1, fontSize: 11, color: theme.colors.foregroundMuted }}>
          Top consumers
        </Text>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {(["cpu", "memory"] as const).map((key) => {
            const selected = sortBy === key;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={`Sort consumers by ${key}`}
                onPress={() => setSortBy(key)}
                style={{
                  paddingHorizontal: 5,
                  paddingVertical: 1,
                  borderRadius: 4,
                  backgroundColor: selected ? theme.colors.surface2 : undefined,
                  borderWidth: 1,
                  borderColor: selected ? theme.colors.border : "transparent",
                }}
              >
                <Text
                  style={{
                    fontSize: 9.5,
                    fontWeight: selected ? "600" : "400",
                    color: selected ? theme.colors.foreground : theme.colors.foregroundMuted,
                  }}
                >
                  {key === "cpu" ? "CPU" : "RAM"}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      <View style={{ gap: 2, paddingLeft: ROW_ICON_SIZE + 5 }}>
        {list.map((proc) => (
          <View
            key={`${sortBy}-${proc.pid}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
          >
            <Text
              numberOfLines={1}
              style={{ flex: 1, fontSize: 10.5, color: theme.colors.foreground }}
            >
              {proc.name}
            </Text>
            <Text
              style={{
                width: 40,
                textAlign: "right",
                fontSize: 10,
                color: sortBy === "cpu" ? theme.colors.foreground : theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {proc.cpuPercent.toFixed(1)}%
            </Text>
            <Text
              style={{
                width: 44,
                textAlign: "right",
                fontSize: 10,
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

function AllHostsOverview({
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
        const cpu = snap?.current.cpuPercent ?? 0;
        const ram = snap ? memoryPercent(snap.memory) : 0;
        const ramSeverity = snap ? memorySeverity(snap.memory) : "normal";
        const gpu = snap?.gpu?.devicePercent ?? null;
        const disk = snap && snap.disks.length > 0 ? sumDisks(snap.disks).percent : null;
        const statusDot =
          entry.telemetryStatus !== "unconfigured"
            ? entry.telemetryStatus
            : (entry.paseoStatus ?? "offline");

        return (
          <Pressable
            key={entry.id}
            accessibilityRole="button"
            accessibilityLabel={`Inspect ${entry.label}`}
            onPress={() => onSelectHost(entry.id)}
            style={({ hovered }: HoverState) => ({
              gap: 5,
              padding: 7,
              borderRadius: 7,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface0,
            })}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <StatusDot theme={theme} status={statusDot} size={6} />
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  fontSize: 11.5,
                  fontWeight: "600",
                  color: theme.colors.foreground,
                }}
              >
                {entry.label}
              </Text>
              {entry.activeAgents !== null ? (
                <Text
                  style={{
                    fontSize: 9.5,
                    color:
                      entry.activeAgents > 0 ? theme.colors.accent : theme.colors.foregroundMuted,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {entry.activeAgents} active
                </Text>
              ) : null}
              {snap ? (
                <Text
                  style={{
                    fontSize: 9.5,
                    color: theme.colors.foregroundMuted,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {snap.status === "offline" ? "offline" : `up ${formatUptime(snap.uptimeSeconds)}`}
                </Text>
              ) : null}
            </View>

            {snap && snap.lastUpdatedAt > 0 ? (
              <View style={{ flexDirection: "row", gap: 6 }}>
                <MiniHostBar theme={theme} label="CPU" percent={cpu} />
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
                {peerFallbackHint(entry)}
              </Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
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
    <View style={{ flex: 1, gap: 2 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ fontSize: 9, color: theme.colors.foregroundMuted }}>{label}</Text>
        <Text
          style={{
            fontSize: 9.5,
            color: disabled ? theme.colors.foregroundMuted : theme.colors.foreground,
            fontVariant: ["tabular-nums"],
          }}
        >
          {disabled ? "—" : formatPercent(percent)}
        </Text>
      </View>
      <MicroBar
        theme={theme}
        percent={disabled ? 0 : percent}
        severity={severity}
        height={2}
        calm
      />
    </View>
  );
}

function HostDetailBody({
  theme,
  entry,
  showTopProcesses,
}: {
  theme: PluginTheme;
  entry: UnifiedHostEntry;
  showTopProcesses: boolean;
}) {
  const snap = entry.snapshot;
  if (!snap || snap.lastUpdatedAt === 0) {
    return (
      <View style={{ gap: 4, paddingVertical: 6 }}>
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: theme.colors.foreground }}>
          {entry.label}
        </Text>
        <Text style={{ fontSize: 10.5, color: theme.colors.foregroundMuted }}>
          {entry.error
            ? `Telemetry error: ${entry.error}`
            : `Paseo ${entry.paseoStatus ?? "connected"} · configure SSH or HTTP telemetry in Settings to view CPU/RAM/GPU.`}
        </Text>
        {entry.activeAgents !== null ? (
          <Text style={{ fontSize: 10.5, color: theme.colors.foregroundMuted }}>
            Agents: {entry.activeAgents} active / {entry.totalAgents} total
          </Text>
        ) : null}
      </View>
    );
  }

  const ramPct = memoryPercent(snap.memory);
  const ramSev = memorySeverity(snap.memory);
  const memDetails: string[] = [];
  if (snap.memory.cachedBytes !== null) {
    memDetails.push(`Cached ${formatBytes(snap.memory.cachedBytes)}`);
  }
  if (snap.memory.pressure !== null) {
    memDetails.push(`pressure ${snap.memory.pressure}`);
  }

  const gpu = snap.gpu;
  const gpuDetails: string[] = [];
  if (gpu) {
    if (gpu.rendererPercent !== null) gpuDetails.push(`Ren ${formatPercent(gpu.rendererPercent)}`);
    if (gpu.tilerPercent !== null) gpuDetails.push(`Tile ${formatPercent(gpu.tilerPercent)}`);
    const memSummary = gpuMemorySummary(gpu);
    if (memSummary) gpuDetails.push(memSummary);
  }

  return (
    <View style={{ gap: 8 }}>
      <View style={{ gap: 1 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <StatusDot theme={theme} status={snap.status} size={6} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, fontSize: 12, fontWeight: "600", color: theme.colors.foreground }}
          >
            {entry.label}
          </Text>
          {entry.activeAgents !== null ? (
            <Text
              style={{
                fontSize: 10,
                color: entry.activeAgents > 0 ? theme.colors.accent : theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {entry.activeAgents} active / {entry.totalAgents}
            </Text>
          ) : null}
        </View>
        <Text
          numberOfLines={1}
          style={{
            fontSize: 10,
            color: theme.colors.foregroundMuted,
            fontVariant: ["tabular-nums"],
          }}
        >
          up {formatUptime(snap.uptimeSeconds)} · load{" "}
          {snap.loadAverage.map((n) => n.toFixed(2)).join(" ")} · {formatAgo(snap.lastUpdatedAt)}
        </Text>
        {snap.error ? (
          <Text numberOfLines={1} style={{ fontSize: 10, color: theme.colors.statusWarning }}>
            {snap.error}
          </Text>
        ) : null}
      </View>

      <MetricSparkRow
        theme={theme}
        icon="Cpu"
        label={`CPU · ${snap.cpuCount}c`}
        value={formatPercent(snap.current.cpuPercent)}
        color={activeFillColor(theme, percentSeverity(snap.current.cpuPercent))}
        values={snap.history.map((s) => s.cpuPercent)}
      />

      <MetricSparkRow
        theme={theme}
        icon="MemoryStick"
        label={`RAM · ${formatBytes(snap.memory.usedBytes)} / ${formatBytes(snap.memory.totalBytes)}`}
        value={formatPercent(ramPct)}
        color={ramSev === "normal" ? theme.colors.accent : severityColor(theme, ramSev)}
        values={snap.history.map((s) => s.memoryPercent)}
        detail={memDetails.length > 0 ? memDetails.join(" · ") : null}
      />

      {gpu ? (
        <MetricSparkRow
          theme={theme}
          icon="Zap"
          label={`GPU · ${gpu.model}${gpu.cores ? ` (${gpu.cores}c)` : ""}`}
          value={formatPercent(gpu.devicePercent)}
          color={activeFillColor(theme, percentSeverity(gpu.devicePercent))}
          values={snap.history.map((s) => s.gpuPercent ?? 0)}
          detail={gpuDetails.length > 0 ? gpuDetails.join(" · ") : null}
        />
      ) : null}

      <DiskCompactRow theme={theme} snapshot={snap} />

      {showTopProcesses ? (
        <>
          <Divider theme={theme} />
          <TopProcessesBlock theme={theme} snapshot={snap} />
        </>
      ) : null}
    </View>
  );
}

export function VitalsPopover({ theme, host, layout, close, openScreen }: PluginPopoverProps) {
  const settings = useVitalsSettingsValues();
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    pollMs: settings.sampleIntervalMs,
    includeAgents: true,
  });
  const refreshMutation = useRefreshVitals();
  const [selectedTab, setSelectedTab] = useState<string>("local");

  const rootStyle = {
    gap: 8,
    padding: layout.compact ? 14 : 10,
    minWidth: layout.compact ? undefined : 296,
    maxWidth: layout.compact ? undefined : 352,
    backgroundColor: theme.colors.surface1,
  };

  if (vitalsQuery.isPending && entries.length === 0) {
    return (
      <View style={rootStyle}>
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: 11 }}>
          Sampling host vitals…
        </Text>
      </View>
    );
  }

  if (entries.length === 0) {
    return (
      <View style={rootStyle}>
        <Text style={{ color: theme.colors.statusDanger, fontSize: 11 }}>
          {vitalsQuery.error?.message ?? "Host telemetry unavailable."}
        </Text>
      </View>
    );
  }

  const multiHost = entries.length > 1;
  const activeEntry = entries.find((e) => e.id === selectedTab) ?? entries[0]!;
  const isAllMode = multiHost && selectedTab === "all";

  return (
    <View style={rootStyle}>
      {multiHost ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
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
              statusDot={
                entry.telemetryStatus !== "unconfigured"
                  ? entry.telemetryStatus
                  : (entry.paseoStatus ?? "offline")
              }
              onPress={() => setSelectedTab(entry.id)}
            />
          ))}
        </View>
      ) : null}

      {isAllMode ? (
        <AllHostsOverview
          theme={theme}
          entries={entries}
          onSelectHost={(id) => setSelectedTab(id)}
        />
      ) : (
        <HostDetailBody
          theme={theme}
          entry={activeEntry}
          showTopProcesses={settings.showTopProcesses}
        />
      )}

      <Divider theme={theme} />

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Refresh vitals"
          disabled={refreshMutation.isPending}
          onPress={() => refreshMutation.mutate()}
          style={({ hovered }: HoverState) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            paddingVertical: 3,
            paddingHorizontal: 6,
            borderRadius: 6,
            backgroundColor: hovered ? theme.colors.surface2 : undefined,
          })}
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
          style={({ hovered }: HoverState) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: 3,
            paddingVertical: 3,
            paddingLeft: 7,
            paddingRight: 4,
            borderRadius: 6,
            backgroundColor: hovered ? theme.colors.surface2 : undefined,
          })}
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

function peerFallbackHint(entry: UnifiedHostEntry): string {
  if (entry.error) return entry.error;
  if (entry.paseoStatus) return `Paseo ${entry.paseoStatus} · add SSH or HTTP peer in Settings`;
  return "Waiting for telemetry…";
}
