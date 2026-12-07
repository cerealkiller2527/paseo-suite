import type { PluginTheme } from "@getpaseo/plugin";
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useCallback, useState } from "react";
import {
  Pressable,
  Text,
  View,
  type LayoutChangeEvent,
  type PressableStateCallbackType,
} from "react-native";
import type { HostSnapshot, VitalsSettings } from "../shared/vitals";
import { formatPercent } from "./format";
import {
  MicroBar,
  memoryPercent,
  memorySeverity,
  percentSeverity,
  severityColor,
  sumDisks,
  type Severity,
} from "./metrics";
import { VitalsPopover } from "./popover";
import { useUnifiedFleet, useVitalsSettingsValues } from "./use-vitals";

const ICON_SIZE = 12;
const FONT_SIZE = 10.5;
const ICON_GAP = 3;
const METRIC_GAP = 6;
const ESTIMATED_SLOT_WIDTH = Math.ceil(FONT_SIZE * 2.55);
const SLOT_TEMPLATES = ["100%"];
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

function estimateLineWidth(count: number, slotWidth: number): number {
  if (count <= 0) return 0;
  const itemWidth = ICON_SIZE + ICON_GAP + slotWidth;
  return count * itemWidth + Math.max(count - 1, 0) * METRIC_GAP;
}

function chooseVisibleMetrics(
  availableWidth: number | null,
  metrics: readonly SidebarMetric[],
  slotWidth: number,
  hostCount: number,
): readonly SidebarMetric[] {
  if (availableWidth === null) return metrics;
  const reserveBadge = hostCount > 1 ? HOST_BADGE_ESTIMATE_WIDTH : 0;
  const budget = Math.max(availableWidth - reserveBadge, 0);

  let shown = metrics;
  for (const drop of DROP_ORDER) {
    if (estimateLineWidth(shown.length, slotWidth) <= budget) {
      return shown;
    }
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

function triggerStyle(theme: PluginTheme) {
  return ({ hovered }: PressableStateCallbackType & { hovered?: boolean }) => ({
    width: "100%" as const,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    overflow: "hidden" as const,
    minHeight: 22,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: hovered ? theme.colors.surface2 : undefined,
  });
}

function layoutWidth(event: LayoutChangeEvent): number {
  return event.nativeEvent.layout.width;
}

export function SidebarVitalsItem({ theme, host, openPopover }: PluginSidebarItemProps) {
  const settings = useVitalsSettingsValues();
  const { entries, vitalsQuery } = useUnifiedFleet({
    currentHostId: host.id,
    pollMs: settings.sampleIntervalMs,
    includeAgents: false,
  });

  const [available, setAvailable] = useState<number | null>(null);
  const [measuredSlot, setMeasuredSlot] = useState<number | null>(null);
  const onAvailable = useCallback((e: LayoutChangeEvent) => setAvailable(layoutWidth(e)), []);
  const onTemplate = useCallback((e: LayoutChangeEvent) => {
    const width = Math.ceil(layoutWidth(e));
    setMeasuredSlot((current) => Math.max(current ?? 0, width));
  }, []);

  const local = vitalsQuery.data?.local;
  if (!local) return null;

  const hostCount = entries.length;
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
      style={triggerStyle(theme)}
    >
      <View
        onLayout={onAvailable}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: METRIC_GAP }}>
          {visible.map((metric) => {
            const textColor =
              metric.severity !== "normal"
                ? severityColor(theme, metric.severity)
                : theme.colors.foreground;
            return (
              <View key={metric.key} style={{ gap: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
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
                    style={{
                      width: slotWidth,
                      marginLeft: ICON_GAP,
                      textAlign: "right",
                      fontSize: FONT_SIZE,
                      lineHeight: 13,
                      color: textColor,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {metric.text}
                  </Text>
                </View>
                <MicroBar
                  theme={theme}
                  percent={metric.percent}
                  severity={metric.severity}
                  height={2}
                  calm
                />
              </View>
            );
          })}
        </View>

        {hostCount > 1 ? (
          <View
            style={{
              marginLeft: "auto",
              paddingHorizontal: 4,
              paddingVertical: 1,
              borderRadius: 4,
              backgroundColor: theme.colors.surface2,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: 9.5,
                lineHeight: 12,
                color: hasHostIssue ? theme.colors.statusWarning : theme.colors.foregroundMuted,
                fontVariant: ["tabular-nums"],
              }}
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
        style={{ position: "absolute", top: 0, left: 0, width: 1000, opacity: 0 }}
      >
        {SLOT_TEMPLATES.map((template) => (
          <Text
            key={template}
            onLayout={onTemplate}
            style={{
              alignSelf: "flex-start",
              fontSize: FONT_SIZE,
              lineHeight: 13,
              fontVariant: ["tabular-nums"],
            }}
          >
            {template}
          </Text>
        ))}
      </View>
    </Pressable>
  );
}
