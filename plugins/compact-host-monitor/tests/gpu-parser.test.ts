import { execFileSync } from "node:child_process";
import os from "node:os";
import { describe, expect, it } from "vitest";
import { parseAppleSiliconGpu, parseNvidiaSmiGpu } from "../server/gpu";

describe("gpu parsers", () => {
  it("parses Apple Silicon ioreg IOAccelerator lines", () => {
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
  });

  it("picks the higher-core accelerator block and clamps out-of-range metrics", () => {
    const multiBlock = [
      "+-o DisplayGPU  <class IOAccelerator>",
      '"IOClass" = "AGXAcceleratorG15G"',
      '"gpu-core-count" = 8',
      '"PerformanceStatistics" = {"Device Utilization %"=10}',
      "+-o MainGPU  <class IOAccelerator>",
      '"model" = "Apple M4 Max"',
      '"gpu-core-count" = 40',
      '"PerformanceStatistics" = {"Device Utilization %"=130,"Renderer Utilization %"=82,"Tiler Utilization %"=40}',
    ].join("\n");

    expect(parseAppleSiliconGpu(multiBlock)).toEqual({
      model: "Apple M4 Max",
      cores: 40,
      devicePercent: 100,
      rendererPercent: 82,
      tilerPercent: 40,
      inUseBytes: null,
      allocatedBytes: null,
      memoryTotalBytes: null,
      source: "ioreg",
    });
  });

  it("returns null for empty or incomplete ioreg output", () => {
    expect(parseAppleSiliconGpu("")).toBeNull();
    expect(parseAppleSiliconGpu('"PerformanceStatistics" = {"Other"=10}')).toBeNull();
  });

  it("parses single and multi-GPU nvidia-smi CSV output", () => {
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

    expect(
      parseNvidiaSmiGpu(
        ["20, 1024, 16384, NVIDIA RTX A4000", "60, 3072, 16384, NVIDIA RTX A4000"].join("\n"),
      ),
    ).toEqual({
      model: "NVIDIA RTX A4000 (2x)",
      cores: null,
      devicePercent: 40,
      rendererPercent: null,
      tilerPercent: null,
      inUseBytes: 4096 * 1024 * 1024,
      allocatedBytes: null,
      memoryTotalBytes: 32768 * 1024 * 1024,
      source: "nvidia-smi",
    });

    expect(parseNvidiaSmiGpu("not,enough\nNaN, 100, 200, GPU")).toBeNull();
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
});
