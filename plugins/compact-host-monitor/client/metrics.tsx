import type { PluginTheme } from "@getpaseo/plugin";
import { View, type ViewStyle } from "react-native";
import { activeFillColor, percentSeverity, severityColor, type Severity } from "./format";

export type DotStatus = "online" | "degraded" | "offline" | "install-needed";

export interface SparkPoint {
  key: string | number;
  value: number;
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
  points,
  color,
  height,
  maxPoints = 30,
}: {
  points: readonly SparkPoint[];
  color: string;
  height: number;
  maxPoints?: number;
}) {
  const slice = points.length > maxPoints ? points.slice(-maxPoints) : points;
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", height, gap: 1 }}>
      {slice.map((point) => (
        <View
          key={point.key}
          style={{
            flex: 1,
            height: Math.max(1, (Math.min(Math.max(point.value, 0), 100) / 100) * height),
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
  status: DotStatus;
  size?: number;
}) {
  let color = theme.colors.foregroundMuted;
  if (status === "online") color = theme.colors.statusSuccess;
  else if (status === "degraded") color = theme.colors.statusWarning;
  else if (status === "offline") color = theme.colors.statusDanger;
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
