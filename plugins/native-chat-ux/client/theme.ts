// Synced from templates/paseo-kit/theme.ts via npm run sync:kit.

import type { PluginHostProps } from "@getpaseo/plugin/client";
import type { ViewStyle } from "react-native";

export type Theme = PluginHostProps["theme"];
export type Colors = Theme["colors"];

function parseChannels(color: string | undefined): [number, number, number] | null {
  if (typeof color !== "string") {
    return null;
  }
  const trimmed = color.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch && hexMatch[1]) {
    const raw = hexMatch[1];
    if (raw.length === 3) {
      const r = Number.parseInt(`${raw[0]}${raw[0]}`, 16);
      const g = Number.parseInt(`${raw[1]}${raw[1]}`, 16);
      const b = Number.parseInt(`${raw[2]}${raw[2]}`, 16);
      return [r, g, b];
    }
    return [
      Number.parseInt(raw.slice(0, 2), 16),
      Number.parseInt(raw.slice(2, 4), 16),
      Number.parseInt(raw.slice(4, 6), 16),
    ];
  }
  const rgbMatch = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(trimmed);
  if (!rgbMatch || !rgbMatch[1] || !rgbMatch[2] || !rgbMatch[3]) {
    return null;
  }
  return [Number(rgbMatch[1]), Number(rgbMatch[2]), Number(rgbMatch[3])];
}

function linearize(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function isLight(colors: Colors): boolean {
  const rgb = parseChannels(colors.surface0);
  if (!rgb) {
    return false;
  }
  const luminance =
    0.2126 * linearize(rgb[0]) + 0.7152 * linearize(rgb[1]) + 0.0722 * linearize(rgb[2]);
  return luminance > 0.4;
}

export function withAlpha(color: string, alpha: number): string {
  const rgb = parseChannels(color);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : color;
}

// 12% on light backgrounds and 16% on dark matches Paseo's status pill contrast.
export function tint(color: string, colors: Colors): string {
  return withAlpha(color, isLight(colors) ? 0.12 : 0.16);
}

export function raised(colors: Colors): ViewStyle {
  if (isLight(colors)) {
    return {
      boxShadow:
        "0px 0px 0px 1px rgba(0, 0, 0, 0.07), 0px 1px 2px -1px rgba(0, 0, 0, 0.06), 0px 2px 6px 0px rgba(0, 0, 0, 0.04)",
    } as ViewStyle;
  }
  return {
    boxShadow: "0px 0px 0px 1px rgba(255, 255, 255, 0.08)",
  } as ViewStyle;
}

export const tabular = { fontVariant: ["tabular-nums" as const] };

export const mono = {
  fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
};
