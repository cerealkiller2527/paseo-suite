import type { PluginTheme } from "@getpaseo/plugin";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activeFillColor,
  diskPercent,
  formatAgo,
  formatBytes,
  formatCompactBytes,
  formatPercent,
  formatRate,
  formatUptime,
  gpuMemorySummary,
  memoryPercent,
  memorySeverity,
  percentSeverity,
  severityColor,
  sumDisks,
} from "../client/format";
import { sidebarVisibility } from "../client/sidebar-visibility";

const mockTheme: PluginTheme = {
  colors: {
    surface0: "#111111",
    surface1: "#181818",
    surface2: "#222222",
    border: "#333333",
    foreground: "#eeeeee",
    foregroundMuted: "#888888",
    accent: "#3b82f6",
    accentForeground: "#ffffff",
    statusSuccess: "#22c55e",
    statusWarning: "#eab308",
    statusDanger: "#ef4444",
  },
};

afterEach(() => {
  vi.useRealTimers();
});

describe("format helpers", () => {
  it("formats byte sizes, compact sizes, rates, percentages, and uptime", () => {
    expect(formatBytes(-5)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MiB");

    expect(formatCompactBytes(400)).toBe("400B");
    expect(formatCompactBytes(2048)).toBe("2.0K");
    expect(formatCompactBytes(25 * 1024 * 1024)).toBe("25M");

    expect(formatRate(0)).toBe("0 B/s");
    expect(formatRate(2048)).toBe("2.0 KiB/s");

    expect(formatPercent(-3)).toBe("0%");
    expect(formatPercent(0.02)).toBe("0%");
    expect(formatPercent(4.26)).toBe("4.3%");
    expect(formatPercent(42.6)).toBe("43%");
    expect(formatPercent(140)).toBe("100%");

    expect(formatUptime(45)).toBe("0m");
    expect(formatUptime(3700)).toBe("1h 1m");
    expect(formatUptime(90000)).toBe("1d 1h");
  });

  it("formats relative timestamps deterministically", () => {
    vi.useFakeTimers();
    const now = 10_000_000;
    vi.setSystemTime(now);

    expect(formatAgo(0)).toBe("never");
    expect(formatAgo(now - 1500)).toBe("just now");
    expect(formatAgo(now - 25_000)).toBe("25s ago");
    expect(formatAgo(now - 5 * 60 * 1000)).toBe("5m ago");
    expect(formatAgo(now - 2 * 3600 * 1000)).toBe("2h ago");
  });
});

describe("metrics severity and summary helpers", () => {
  it("computes severity thresholds and theme colors", () => {
    expect(percentSeverity(20)).toBe("normal");
    expect(percentSeverity(70)).toBe("warning");
    expect(percentSeverity(90)).toBe("critical");

    expect(severityColor(mockTheme, "normal")).toBe(mockTheme.colors.foregroundMuted);
    expect(severityColor(mockTheme, "warning")).toBe(mockTheme.colors.statusWarning);
    expect(severityColor(mockTheme, "critical")).toBe(mockTheme.colors.statusDanger);

    expect(activeFillColor(mockTheme, "normal")).toBe(mockTheme.colors.accent);
    expect(activeFillColor(mockTheme, "warning")).toBe(mockTheme.colors.statusWarning);
    expect(activeFillColor(mockTheme, "critical")).toBe(mockTheme.colors.statusDanger);
  });

  it("computes memory, disk, and GPU memory summaries", () => {
    expect(memoryPercent({ usedBytes: 0, totalBytes: 0 })).toBe(0);
    expect(memoryPercent({ usedBytes: 8, totalBytes: 16 })).toBe(50);

    expect(
      memorySeverity({ totalBytes: 100, usedBytes: 20, cachedBytes: null, pressure: "critical" }),
    ).toBe("critical");
    expect(
      memorySeverity({ totalBytes: 100, usedBytes: 75, cachedBytes: null, pressure: null }),
    ).toBe("warning");

    expect(diskPercent({ usedBytes: 0, availableBytes: 0 })).toBe(0);
    expect(
      sumDisks([
        {
          mount: "/",
          device: "/dev/a",
          fsType: "apfs",
          totalBytes: 100,
          usedBytes: 30,
          availableBytes: 70,
        },
        {
          mount: "/data",
          device: "/dev/b",
          fsType: "apfs",
          totalBytes: 100,
          usedBytes: 50,
          availableBytes: 50,
        },
      ]),
    ).toEqual({ totalBytes: 200, usedBytes: 80, availableBytes: 120, percent: 40 });

    expect(
      gpuMemorySummary({
        model: "M4",
        cores: 10,
        devicePercent: 10,
        rendererPercent: null,
        tilerPercent: null,
        inUseBytes: 1024 * 1024 * 1024,
        allocatedBytes: 4 * 1024 * 1024 * 1024,
        memoryTotalBytes: null,
        source: "ioreg",
      }),
    ).toBe("1.0G / 4.0G");

    expect(
      gpuMemorySummary({
        model: "RTX 4090",
        cores: null,
        devicePercent: 10,
        rendererPercent: null,
        tilerPercent: null,
        inUseBytes: 2 * 1024 * 1024 * 1024,
        allocatedBytes: null,
        memoryTotalBytes: 24 * 1024 * 1024 * 1024,
        source: "nvidia-smi",
      }),
    ).toBe("2.0G / 24G VRAM");
  });
});

describe("sidebarVisibility", () => {
  it("registers once, removes when hidden, and blocks late registrations after dispose", () => {
    let mounted = 0;
    let unmounted = 0;
    const ctrl = sidebarVisibility(() => {
      mounted += 1;
      return () => {
        unmounted += 1;
      };
    });

    ctrl.set(true);
    ctrl.set(true);
    expect(mounted).toBe(1);
    expect(unmounted).toBe(0);

    ctrl.set(false);
    expect(unmounted).toBe(1);

    ctrl.set(true);
    expect(mounted).toBe(2);

    ctrl.dispose();
    expect(unmounted).toBe(2);

    ctrl.set(true);
    ctrl.dispose();
    expect(mounted).toBe(2);
    expect(unmounted).toBe(2);
  });
});
