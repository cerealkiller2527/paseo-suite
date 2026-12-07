import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import type { GpuUsage, HostSnapshot, MemoryUsage } from "../shared/vitals";
import {
  activeFillColor,
  diskPercent,
  formatBytes,
  formatPercent,
  formatRate,
  gpuMemorySummary,
  memoryPercent,
  memorySeverity,
  percentSeverity,
  severityColor,
  sumDisks,
} from "./format";
import { Meter, Sparkline, type SparkPoint } from "./metrics";
import { tabular } from "./theme";

function memorySubtitle(memory: MemoryUsage): string | null {
  const parts: string[] = [];
  if (memory.cachedBytes !== null) parts.push(`Cached ${formatBytes(memory.cachedBytes)}`);
  if (memory.pressure !== null) parts.push(`pressure ${memory.pressure}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function gpuSubtitle(gpu: GpuUsage, longLabels: boolean): string | null {
  const parts: string[] = [];
  if (gpu.rendererPercent !== null) {
    parts.push(`${longLabels ? "Renderer" : "Ren"} ${formatPercent(gpu.rendererPercent)}`);
  }
  if (gpu.tilerPercent !== null) {
    parts.push(`${longLabels ? "Tiler" : "Tile"} ${formatPercent(gpu.tilerPercent)}`);
  }
  const mem = gpuMemorySummary(gpu);
  if (mem) parts.push(mem);
  return parts.length > 0 ? parts.join(" · ") : null;
}

function MetricSparkRow({
  theme,
  icon,
  label,
  value,
  color,
  points,
  detail,
  compact,
}: {
  theme: PluginTheme;
  icon: string;
  label: string;
  value: string;
  color: string;
  points: readonly SparkPoint[];
  detail?: string | null;
  compact: boolean;
}) {
  const iconSize = compact ? 12 : 13;
  const gap = compact ? 5 : 6;
  return (
    <View style={{ gap: compact ? 3 : 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap }}>
        <Icon name={icon} size={iconSize} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: compact ? 11 : 12 }}
        >
          {label}
        </Text>
        <Text
          style={[
            tabular,
            { color: theme.colors.foreground, fontSize: compact ? 11 : 12.5, fontWeight: "600" },
          ]}
        >
          {value}
        </Text>
      </View>
      {detail ? (
        <Text
          numberOfLines={1}
          style={[
            tabular,
            {
              paddingLeft: iconSize + gap,
              color: theme.colors.foregroundMuted,
              fontSize: compact ? 10 : 10.5,
            },
          ]}
        >
          {detail}
        </Text>
      ) : null}
      {points.length > 0 ? (
        <Sparkline points={points} color={color} height={compact ? 14 : 20} />
      ) : null}
    </View>
  );
}

function DiskSummary({
  theme,
  snapshot,
  compact,
}: {
  theme: PluginTheme;
  snapshot: HostSnapshot;
  compact: boolean;
}) {
  if (snapshot.disks.length === 0) return null;
  const total = sumDisks(snapshot.disks);
  const isApfs = snapshot.disks.some((disk) => disk.fsType === "apfs");
  const iconSize = compact ? 12 : 13;
  const gap = compact ? 5 : 6;
  const mounts = compact ? snapshot.disks.slice(0, 3) : snapshot.disks;

  return (
    <View style={{ gap: compact ? 3 : 5 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap }}>
        <Icon name="HardDrive" size={iconSize} color={theme.colors.foregroundMuted} />
        <Text
          numberOfLines={1}
          style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: compact ? 11 : 12 }}
        >
          Disk · {formatBytes(total.usedBytes)} / {formatBytes(total.totalBytes)}
          {isApfs ? " · APFS" : ""}
        </Text>
        <Text
          style={[
            tabular,
            { color: theme.colors.foreground, fontSize: compact ? 11 : 12, fontWeight: "600" },
          ]}
        >
          {formatPercent(total.percent)}
        </Text>
      </View>
      {compact || snapshot.disks.length === 1 ? (
        <Meter theme={theme} percent={total.percent} height={compact ? 3 : 4} />
      ) : null}
      {snapshot.disks.length > 1 ? (
        <View style={{ gap: compact ? 2 : 4, paddingLeft: iconSize + gap }}>
          {mounts.map((disk) => {
            const pct = diskPercent(disk);
            return (
              <View key={disk.mount} style={{ gap: 2 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="middle"
                    style={{
                      flex: 1,
                      fontSize: compact ? 10 : 11,
                      color: compact ? theme.colors.foregroundMuted : theme.colors.foreground,
                    }}
                  >
                    {disk.mount}
                  </Text>
                  <Text
                    style={[
                      tabular,
                      { fontSize: compact ? 10 : 10.5, color: theme.colors.foregroundMuted },
                    ]}
                  >
                    {compact
                      ? formatPercent(pct)
                      : `${formatBytes(disk.usedBytes)} / ${formatBytes(disk.totalBytes)} · ${formatPercent(pct)}`}
                  </Text>
                </View>
                {!compact ? <Meter theme={theme} percent={pct} height={3} /> : null}
              </View>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

export function HostTelemetryBody({
  theme,
  snapshot,
  compact = false,
}: {
  theme: PluginTheme;
  snapshot: HostSnapshot;
  compact?: boolean;
}) {
  const ramPct = memoryPercent(snapshot.memory);
  const ramSev = memorySeverity(snapshot.memory);
  const gpu = snapshot.gpu;

  return (
    <View style={{ gap: compact ? 8 : 10 }}>
      <MetricSparkRow
        theme={theme}
        icon="Cpu"
        label={compact ? `CPU · ${snapshot.cpuCount}c` : `CPU · ${snapshot.cpuCount} cores`}
        value={formatPercent(snapshot.current.cpuPercent)}
        color={activeFillColor(theme, percentSeverity(snapshot.current.cpuPercent))}
        points={snapshot.history.map((s) => ({ key: s.at, value: s.cpuPercent }))}
        compact={compact}
      />

      <MetricSparkRow
        theme={theme}
        icon="MemoryStick"
        label={`RAM · ${formatBytes(snapshot.memory.usedBytes)} / ${formatBytes(snapshot.memory.totalBytes)}`}
        value={formatPercent(ramPct)}
        detail={memorySubtitle(snapshot.memory)}
        color={ramSev === "normal" ? theme.colors.accent : severityColor(theme, ramSev)}
        points={snapshot.history.map((s) => ({ key: s.at, value: s.memoryPercent }))}
        compact={compact}
      />

      {gpu ? (
        <MetricSparkRow
          theme={theme}
          icon="Zap"
          label={`GPU · ${gpu.model}${gpu.cores ? ` (${gpu.cores}c)` : ""}`}
          value={formatPercent(gpu.devicePercent)}
          detail={gpuSubtitle(gpu, !compact)}
          color={activeFillColor(theme, percentSeverity(gpu.devicePercent))}
          points={snapshot.history.map((s) => ({ key: s.at, value: s.gpuPercent ?? 0 }))}
          compact={compact}
        />
      ) : null}

      {snapshot.network ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: compact ? 5 : 6 }}>
          <Icon name="ArrowDownUp" size={compact ? 12 : 13} color={theme.colors.foregroundMuted} />
          <Text
            numberOfLines={1}
            style={{ flex: 1, color: theme.colors.foregroundMuted, fontSize: compact ? 11 : 12 }}
          >
            Network
          </Text>
          <Text
            style={[tabular, { color: theme.colors.foreground, fontSize: compact ? 10.5 : 11.5 }]}
          >
            ↓ {formatRate(snapshot.current.rxBytesPerSec)} · ↑{" "}
            {formatRate(snapshot.current.txBytesPerSec)}
          </Text>
        </View>
      ) : null}

      <DiskSummary theme={theme} snapshot={snapshot} compact={compact} />
    </View>
  );
}
