import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { FLEET_SCREEN_ID, type HostSnapshot, type VitalsSettings } from "../shared/vitals";
import {
  formatPercent,
  memoryPercent,
  memorySeverity,
  percentSeverity,
  severityColor,
  sumDisks,
  type Severity,
} from "./format";
import { MicroBar } from "./metrics";
import { VitalsPopover } from "./popover";
import { tabular } from "./theme";
import { useUnifiedFleet, useVitalsSettingsValues } from "./use-vitals";

const ICON_SIZE = 12;
const FONT_SIZE = 10.5;
const ICON_GAP = 3;
const METRIC_GAP = 6;
const ESTIMATED_SLOT_WIDTH = Math.ceil(FONT_SIZE * 2.55);
const HOST_BADGE_ESTIMATE_WIDTH = 24;

type MetricKey = "cpu" | "memory" | "gpu" | "disk";
const DROP_ORDER: readonly MetricKey[] = ["disk", "gpu"];

interface SidebarMetric {
  key: MetricKey;
  icon: string;
  text: string;
  percent: number;
  severity: Severity;
}

function buildMetrics(snapshot: HostSnapshot, settings: VitalsSettings): SidebarMetric[] {
  const ramPct = memoryPercent(snapshot.memory);
  const metrics: SidebarMetric[] = [
    {
      key: "cpu",
      icon: "Cpu",
      text: formatPercent(snapshot.current.cpuPercent),
      percent: snapshot.current.cpuPercent,
      severity: percentSeverity(snapshot.current.cpuPercent),
    },
    {
      key: "memory",
      icon: "MemoryStick",
      text: formatPercent(ramPct),
      percent: ramPct,
      severity: memorySeverity(snapshot.memory),
    },
  ];
  if (settings.showGpuInSidebar && snapshot.gpu !== null) {
    metrics.push({
      key: "gpu",
      icon: "Zap",
      text: formatPercent(snapshot.gpu.devicePercent),
      percent: snapshot.gpu.devicePercent,
      severity: percentSeverity(snapshot.gpu.devicePercent),
    });
  }
  if (settings.showDiskInSidebar && snapshot.disks.length > 0) {
    const disk = sumDisks(snapshot.disks);
    metrics.push({
      key: "disk",
      icon: "HardDrive",
      text: formatPercent(disk.percent),
      percent: disk.percent,
      severity: percentSeverity(disk.percent),
    });
  }
  return metrics;
}

function chooseVisibleMetrics(
  availableWidth: number | null,
  metrics: readonly SidebarMetric[],
  slotWidth: number,
  hostCount: number,
): readonly SidebarMetric[] {
  if (availableWidth === null) return metrics;
  const budget = Math.max(availableWidth - (hostCount > 1 ? HOST_BADGE_ESTIMATE_WIDTH : 0), 0);
  let shown = metrics;
  for (const drop of DROP_ORDER) {
    const itemWidth = ICON_SIZE + ICON_GAP + slotWidth;
    const width = shown.length * itemWidth + Math.max(shown.length - 1, 0) * METRIC_GAP;
    if (width <= budget) return shown;
    shown = shown.filter((m) => m.key !== drop);
  }
  return shown;
}

function describeStats(snapshot: HostSnapshot, hostCount: number): string {
  const parts = [
    `CPU ${formatPercent(snapshot.current.cpuPercent)}`,
    `RAM ${formatPercent(memoryPercent(snapshot.memory))}`,
  ];
  if (snapshot.gpu) parts.push(`GPU ${formatPercent(snapshot.gpu.devicePercent)}`);
  if (snapshot.disks.length > 0)
    parts.push(`Disk ${formatPercent(sumDisks(snapshot.disks).percent)}`);
  if (hostCount > 1) parts.push(`${hostCount} hosts`);
  return `Host vitals: ${parts.join(", ")}`;
}

export function SidebarVitalsItem({
  theme,
  host,
  layout,
  currentScreen,
  openPopover,
}: PluginSidebarItemProps) {
  const settings = useVitalsSettingsValues();
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    currentHostLabel: host.label,
    pollMs: settings.sampleIntervalMs,
    includeAgents: false,
  });

  const [available, setAvailable] = useState<number | null>(null);
  const [measuredSlot, setMeasuredSlot] = useState<number | null>(null);
  const onAvailable = useCallback(
    (e: LayoutChangeEvent) => setAvailable(e.nativeEvent.layout.width),
    [],
  );
  const onTemplate = useCallback((e: LayoutChangeEvent) => {
    setMeasuredSlot((current) => Math.max(current ?? 0, Math.ceil(e.nativeEvent.layout.width)));
  }, []);

  const currentEntry = entries.find((entry) => entry.id === host.id) ?? entries[0];
  const local = currentEntry?.snapshot ?? null;
  const hostCount = entries.length;
  const isFleetActive = currentScreen?.screenId === FLEET_SCREEN_ID;

  if (!local || layout.compact) {
    let trailingText = "...";
    let trailingColor = theme.colors.foregroundMuted;
    if (local) {
      const base = `${formatPercent(local.current.cpuPercent)} · ${formatPercent(memoryPercent(local.memory))}`;
      trailingText = hostCount > 1 ? `${base} · ${hostCount}` : base;
    } else if (!vitalsQuery.isPending) {
      trailingText = currentEntry?.telemetryStatus === "install-needed" ? "install" : "offline";
      trailingColor = theme.colors.statusWarning;
    }
    return (
      <SidebarRow
        icon="Activity"
        label={currentEntry?.label ?? host.label}
        active={isFleetActive}
        onPress={() => openPopover(VitalsPopover)}
        trailing={
          <Text numberOfLines={1} style={[tabular, { fontSize: 11, color: trailingColor }]}>
            {trailingText}
          </Text>
        }
      />
    );
  }

  const hasHostIssue = entries.some(
    (entry) =>
      entry.telemetryStatus === "offline" ||
      entry.paseoStatus === "error" ||
      entry.paseoStatus === "offline",
  );
  const slotWidth = measuredSlot ?? ESTIMATED_SLOT_WIDTH;
  const visible = chooseVisibleMetrics(
    available,
    buildMetrics(local, settings),
    slotWidth,
    hostCount,
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={describeStats(local, hostCount)}
      onPress={() => openPopover(VitalsPopover)}
      style={(state) => [
        styles.trigger,
        (state as { hovered?: boolean }).hovered
          ? { backgroundColor: theme.colors.surface2 }
          : null,
      ]}
    >
      <View onLayout={onAvailable} style={styles.stripRow}>
        <View style={styles.metricsRow}>
          {visible.map((metric) => {
            const toneColor =
              metric.severity !== "normal"
                ? severityColor(theme, metric.severity)
                : theme.colors.foreground;
            return (
              <View key={metric.key} style={styles.metricCol}>
                <View style={styles.metricLine}>
                  <Icon
                    name={metric.icon}
                    size={ICON_SIZE}
                    color={
                      metric.severity !== "normal"
                        ? severityColor(theme, metric.severity)
                        : theme.colors.foregroundMuted
                    }
                  />
                  <Text
                    numberOfLines={1}
                    style={[tabular, styles.metricValue, { width: slotWidth, color: toneColor }]}
                  >
                    {metric.text}
                  </Text>
                </View>
                <MicroBar theme={theme} percent={metric.percent} severity={metric.severity} calm />
              </View>
            );
          })}
        </View>

        {hostCount > 1 ? (
          <View style={[styles.hostBadge, { backgroundColor: theme.colors.surface2 }]}>
            <Text
              numberOfLines={1}
              style={[
                tabular,
                styles.hostBadgeText,
                { color: hasHostIssue ? theme.colors.statusWarning : theme.colors.foregroundMuted },
              ]}
            >
              ·{hostCount}
            </Text>
          </View>
        ) : null}
      </View>

      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.measureBox}
      >
        <Text onLayout={onTemplate} style={[tabular, styles.measureText]}>
          100%
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  trigger: {
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
    minHeight: 24,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  stripRow: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    overflow: "hidden",
  },
  metricsRow: { flexDirection: "row", alignItems: "center", gap: METRIC_GAP },
  metricCol: { gap: 1 },
  metricLine: { flexDirection: "row", alignItems: "center" },
  metricValue: { marginLeft: ICON_GAP, textAlign: "right", fontSize: FONT_SIZE, lineHeight: 13 },
  hostBadge: { marginLeft: "auto", paddingHorizontal: 4, paddingVertical: 1, borderRadius: 4 },
  hostBadgeText: { fontSize: 9.5, lineHeight: 12 },
  measureBox: { position: "absolute", top: 0, left: 0, width: 1000, opacity: 0 },
  measureText: { alignSelf: "flex-start", fontSize: FONT_SIZE, lineHeight: 13 },
});
