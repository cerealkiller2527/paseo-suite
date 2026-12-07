import type { PluginTheme } from "@getpaseo/plugin";
import { View, type ViewStyle } from "react-native";
import type { DiskUsage, GpuUsage, MemoryPressure, MemoryUsage } from "../shared/vitals";
import { formatCompactBytes } from "./format";

export type Severity = MemoryPressure;

export function percentSeverity(percent: number): Severity {
  if (percent >= 90) return "critical";
  if (percent >= 70) return "warning";
  return "normal";
}

export function severityColor(theme: PluginTheme, severity: Severity): string {
  if (severity === "critical") return theme.colors.statusDanger;
  if (severity === "warning") return theme.colors.statusWarning;
  return theme.colors.foregroundMuted;
}

export function activeFillColor(theme: PluginTheme, severity: Severity): string {
  if (severity === "critical") return theme.colors.statusDanger;
  if (severity === "warning") return theme.colors.statusWarning;
  return theme.colors.accent;
}

export function loadColor(theme: PluginTheme, percent: number): string {
  return severityColor(theme, percentSeverity(percent));
}

export function memoryPercent(memory: Pick<MemoryUsage, "usedBytes" | "totalBytes">): number {
  return memory.totalBytes > 0 ? (memory.usedBytes / memory.totalBytes) * 100 : 0;
}

export function memorySeverity(memory: MemoryUsage): Severity {
  return memory.pressure ?? percentSeverity(memoryPercent(memory));
}

export function diskPercent(disk: Pick<DiskUsage, "usedBytes" | "availableBytes">): number {
  const usable = disk.usedBytes + disk.availableBytes;
  return usable > 0 ? (disk.usedBytes / usable) * 100 : 0;
}

export function sumDisks(disks: readonly DiskUsage[]) {
  const sum = { totalBytes: 0, usedBytes: 0, availableBytes: 0 };
  for (const disk of disks) {
    sum.totalBytes += disk.totalBytes;
    sum.usedBytes += disk.usedBytes;
    sum.availableBytes += disk.availableBytes;
  }
  return { ...sum, percent: diskPercent(sum) };
}

export function gpuMemorySummary(gpu: GpuUsage): string | null {
  if (gpu.inUseBytes !== null && gpu.allocatedBytes !== null) {
    return `${formatCompactBytes(gpu.inUseBytes)} / ${formatCompactBytes(gpu.allocatedBytes)}`;
  }
  if (gpu.inUseBytes !== null && gpu.memoryTotalBytes !== null) {
    return `${formatCompactBytes(gpu.inUseBytes)} / ${formatCompactBytes(gpu.memoryTotalBytes)} VRAM`;
  }
  if (gpu.inUseBytes !== null) {
    return `${formatCompactBytes(gpu.inUseBytes)} active`;
  }
  return null;
}

const MIN_FILL_WIDTH = 2;

export function MicroBar({
  theme,
  percent,
  severity,
  height = 2,
  calm = false,
  style,
}: {
  theme: PluginTheme;
  percent: number;
  severity?: Severity;
  height?: number;
  calm?: boolean;
  style?: ViewStyle;
}) {
  const resolvedSeverity = severity ?? percentSeverity(percent);
  const clamped = Math.min(Math.max(percent, 0), 100);
  const barColor = calm
    ? severityColor(theme, resolvedSeverity)
    : activeFillColor(theme, resolvedSeverity);
  return (
    <View
      style={[
        {
          height,
          borderRadius: height / 2,
          overflow: "hidden",
          backgroundColor: theme.colors.surface2,
        },
        style,
      ]}
    >
      <View
        style={{
          height: "100%",
          width: `${clamped}%`,
          minWidth: clamped > 0 ? MIN_FILL_WIDTH : 0,
          backgroundColor: barColor,
          opacity: calm && resolvedSeverity === "normal" ? 0.65 : 1,
        }}
      />
    </View>
  );
}

export function Meter({
  theme,
  percent,
  severity,
  height = 4,
  style,
}: {
  theme: PluginTheme;
  percent: number;
  severity?: Severity;
  height?: number;
  style?: ViewStyle;
}) {
  const clamped = Math.min(Math.max(percent, 0), 100);
  return (
    <View
      style={[
        {
          height,
          borderRadius: height / 2,
          borderWidth: 1,
          borderColor: theme.colors.border,
          overflow: "hidden",
          backgroundColor: theme.colors.surface2,
        },
        style,
      ]}
    >
      <View
        style={{
          height: "100%",
          width: `${clamped}%`,
          minWidth: clamped > 0 ? MIN_FILL_WIDTH : 0,
          backgroundColor: activeFillColor(theme, severity ?? percentSeverity(percent)),
        }}
      />
    </View>
  );
}

export function Sparkline({
  values,
  color,
  height,
  maxPoints = 45,
}: {
  values: readonly number[];
  color: string;
  height: number;
  maxPoints?: number;
}) {
  const slice = values.length > maxPoints ? values.slice(-maxPoints) : values;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", height, gap: 1 }}>
      {slice.map((value, index) => (
        <View
          key={index}
          style={{
            flex: 1,
            height: Math.max(1, (Math.min(Math.max(value, 0), 100) / 100) * height),
            backgroundColor: color,
            opacity: 0.72,
            borderRadius: 0.5,
          }}
        />
      ))}
    </View>
  );
}

export function StatusDot({
  theme,
  status,
  size = 6,
}: {
  theme: PluginTheme;
  status: "online" | "degraded" | "offline" | "connecting" | "error" | "idle" | "unconfigured";
  size?: number;
}) {
  let color = theme.colors.foregroundMuted;
  if (status === "online") color = theme.colors.statusSuccess;
  else if (status === "degraded" || status === "connecting") color = theme.colors.statusWarning;
  else if (status === "offline" || status === "error") color = theme.colors.statusDanger;
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
      }}
    />
  );
}
