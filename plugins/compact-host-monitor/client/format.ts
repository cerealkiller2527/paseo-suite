import type { PluginTheme } from "@getpaseo/plugin";
import type { DiskUsage, GpuUsage, MemoryPressure, MemoryUsage } from "../shared/vitals";

const UNITS = ["B", "KiB", "MiB", "GiB", "TiB"];

export type Severity = MemoryPressure;

export function formatBytes(bytes: number): string {
  let value = Math.max(bytes, 0);
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${UNITS[unit]}`;
}

export function formatCompactBytes(bytes: number): string {
  const safe = Math.max(bytes, 0);
  if (safe < 1024) return `${Math.round(safe)}B`;
  let value = safe / 1024;
  for (const unit of ["K", "M", "G", "T"]) {
    if (value < 9.95) return `${value.toFixed(1)}${unit}`;
    if (value < 999.5 || unit === "T") return `${Math.round(value)}${unit}`;
    value /= 1024;
  }
  return "";
}

export function formatRate(bytesPerSec: number): string {
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatPercent(percent: number): string {
  const value = Math.min(Math.max(percent, 0), 100);
  if (value < 0.05) return "0%";
  if (value < 9.95) return `${value.toFixed(1)}%`;
  return `${Math.round(value)}%`;
}

export function formatUptime(seconds: number): string {
  const total = Math.max(Math.floor(seconds), 0);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

export function formatAgo(timestampMs: number, now = Date.now()): string {
  if (timestampMs <= 0) return "never";
  const diffSec = Math.max(Math.floor((now - timestampMs) / 1000), 0);
  if (diffSec < 3) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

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
