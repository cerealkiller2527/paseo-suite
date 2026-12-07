import { execFileSync } from "node:child_process";
import os from "node:os";
import { describe, expect, it } from "vitest";
import { parseAppleSiliconGpu, parseNvidiaSmiGpu } from "../server/gpu";
import { parsePsOutput, sanitizeProcessName } from "../server/processes";

describe("gpu and process parsers (v1 baseline)", () => {
  it("parses Apple Silicon ioreg IOAccelerator lines and nvidia-smi CSV", () => {
    const sampleIoreg = [
      '"PerformanceStatistics" = {"In use system memory (driver)"=0,"Alloc system memory"=7963590656,"Tiler Utilization %"=34,"Renderer Utilization %"=45,"Device Utilization %"=45,"In use system memory"=1028161536}',
      '"model" = "Apple M5 Pro"',
      '"gpu-core-count" = 20',
    ].join("\n");

    expect(parseAppleSiliconGpu(sampleIoreg)).toEqual({
      model: "Apple M5 Pro",
      cores: 20,
      devicePercent: 45,
      rendererPercent: 45,
      tilerPercent: 34,
      inUseBytes: 1028161536,
      allocatedBytes: 7963590656,
      memoryTotalBytes: null,
      source: "ioreg",
    });

    expect(parseNvidiaSmiGpu("37, 2048, 24576, NVIDIA GeForce RTX 4090\n")).toEqual({
      model: "NVIDIA GeForce RTX 4090",
      cores: null,
      devicePercent: 37,
      rendererPercent: null,
      tilerPercent: null,
      inUseBytes: 2048 * 1024 * 1024,
      allocatedBytes: null,
      memoryTotalBytes: 24576 * 1024 * 1024,
      source: "nvidia-smi",
    });
  });

  it("parses live ioreg telemetry on macOS when present", () => {
    if (os.platform() !== "darwin") {
      return;
    }
    const raw = execFileSync(
      "/usr/sbin/ioreg",
      ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"],
      {
        encoding: "utf8",
        timeout: 1500,
        maxBuffer: 1024 * 1024,
      },
    );
    const gpu = parseAppleSiliconGpu(raw);
    if (!gpu) {
      return;
    }
    expect(gpu.source).toBe("ioreg");
    expect(gpu.model.length).toBeGreaterThan(0);
    expect(gpu.devicePercent).toBeGreaterThanOrEqual(0);
    expect(gpu.devicePercent).toBeLessThanOrEqual(100);
  });

  it("sanitizes ps output and extracts top processes", () => {
    const samplePs = [
      "  101  42.5 512000 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "  202   8.0 256000 /usr/bin/node",
    ].join("\n");
    const parsed = parsePsOutput(samplePs);
    expect(parsed.topCpu).toHaveLength(2);
    expect(parsed.topMemory).toHaveLength(2);
    expect(
      sanitizeProcessName("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
    ).toBe("Google Chrome");
  });
});
