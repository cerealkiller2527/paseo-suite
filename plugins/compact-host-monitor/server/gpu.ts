import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GpuUsage } from "../shared/vitals";

const execFileAsync = promisify(execFile);
const GPU_COMMAND_TIMEOUT_MS = 1500;

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 100);
}

function nonNegativeBytes(value: number | undefined): number | null {
  if (value === undefined || !Number.isFinite(value) || value < 0) return null;
  return value;
}

/**
 * Parses `/usr/sbin/ioreg -r -d 1 -w 0 -c IOAccelerator` output (or its grep-filtered lines)
 * into structured GPU telemetry without requiring root privileges.
 */
export function parseAppleSiliconGpu(ioregOutput: string): GpuUsage | null {
  if (!ioregOutput.trim()) return null;

  const blocks = /^\+-o\s/m.test(ioregOutput) ? ioregOutput.split(/(?=^\+-o\s)/m) : [ioregOutput];

  let best: GpuUsage | null = null;

  for (const block of blocks) {
    const perfMatch = /"PerformanceStatistics"\s*=\s*\{([^}]+)\}/.exec(block);
    if (!perfMatch) continue;

    const stats = new Map<string, number>();
    const entryRe = /"([^"]+)"\s*=\s*(-?\d+(?:\.\d+)?)/g;
    let entry: RegExpExecArray | null;
    while ((entry = entryRe.exec(perfMatch[1]!)) !== null) {
      const value = Number(entry[2]);
      if (Number.isFinite(value)) {
        stats.set(entry[1]!, value);
      }
    }

    if (stats.size === 0) continue;

    const modelMatch = /"model"\s*=\s*"([^"]+)"/.exec(block);
    const ioClassMatch = /"IOClass"\s*=\s*"([^"]+)"/.exec(block);
    const coresMatch = /"gpu-core-count"\s*=\s*(\d+)/.exec(block);

    const rawDevice =
      stats.get("Device Utilization %") ??
      stats.get("GPU Activity(%)") ??
      stats.get("Renderer Utilization %");
    if (rawDevice === undefined) continue;

    const rawRenderer = stats.get("Renderer Utilization %");
    const rawTiler = stats.get("Tiler Utilization %");
    const inUseBytes = nonNegativeBytes(stats.get("In use system memory"));
    const allocatedBytes = nonNegativeBytes(stats.get("Alloc system memory"));

    const candidate: GpuUsage = {
      model: modelMatch?.[1]?.trim() || ioClassMatch?.[1]?.trim() || "Apple Silicon GPU",
      cores: coresMatch ? Number(coresMatch[1]) : null,
      devicePercent: clampPercent(rawDevice),
      rendererPercent: rawRenderer !== undefined ? clampPercent(rawRenderer) : null,
      tilerPercent: rawTiler !== undefined ? clampPercent(rawTiler) : null,
      inUseBytes,
      allocatedBytes,
      memoryTotalBytes: null,
      source: "ioreg",
    };

    if (
      !best ||
      (candidate.cores ?? 0) > (best.cores ?? 0) ||
      candidate.devicePercent > best.devicePercent
    ) {
      best = candidate;
    }
  }

  return best;
}

/**
 * Parses `nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,name --format=csv,noheader,nounits`.
 */
export function parseNvidiaSmiGpu(csvOutput: string): GpuUsage | null {
  const lines = csvOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;

  const parsed: Array<{
    util: number;
    usedBytes: number | null;
    totalBytes: number | null;
    name: string;
  }> = [];

  for (const line of lines) {
    const parts = line.split(",").map((part) => part.trim());
    if (parts.length < 4) continue;
    const util = Number(parts[0]);
    if (!Number.isFinite(util)) continue;
    const usedMiB = Number(parts[1]);
    const totalMiB = Number(parts[2]);
    const name = parts.slice(3).join(", ").trim() || "NVIDIA GPU";
    parsed.push({
      util: clampPercent(util),
      usedBytes: Number.isFinite(usedMiB) && usedMiB >= 0 ? usedMiB * 1024 * 1024 : null,
      totalBytes: Number.isFinite(totalMiB) && totalMiB > 0 ? totalMiB * 1024 * 1024 : null,
      name,
    });
  }

  if (parsed.length === 0) return null;

  const avgUtil = parsed.reduce((sum, gpu) => sum + gpu.util, 0) / parsed.length;
  const hasUsed = parsed.every((gpu) => gpu.usedBytes !== null);
  const hasTotal = parsed.every((gpu) => gpu.totalBytes !== null);

  return {
    model: parsed.length > 1 ? `${parsed[0]!.name} (${parsed.length}x)` : parsed[0]!.name,
    cores: null,
    devicePercent: clampPercent(avgUtil),
    rendererPercent: null,
    tilerPercent: null,
    inUseBytes: hasUsed ? parsed.reduce((sum, gpu) => sum + (gpu.usedBytes ?? 0), 0) : null,
    allocatedBytes: null,
    memoryTotalBytes: hasTotal ? parsed.reduce((sum, gpu) => sum + (gpu.totalBytes ?? 0), 0) : null,
    source: "nvidia-smi",
  };
}

export async function readLocalGpu(): Promise<GpuUsage | null> {
  if (process.platform === "darwin") {
    try {
      const { stdout } = await execFileAsync(
        "/usr/sbin/ioreg",
        ["-r", "-d", "1", "-w", "0", "-c", "IOAccelerator"],
        { timeout: GPU_COMMAND_TIMEOUT_MS, maxBuffer: 1024 * 1024 },
      );
      return parseAppleSiliconGpu(stdout);
    } catch {
      return null;
    }
  }

  if (process.platform === "linux") {
    try {
      const { stdout } = await execFileAsync(
        "nvidia-smi",
        [
          "--query-gpu=utilization.gpu,memory.used,memory.total,name",
          "--format=csv,noheader,nounits",
        ],
        { timeout: GPU_COMMAND_TIMEOUT_MS },
      );
      return parseNvidiaSmiGpu(stdout);
    } catch {
      return null;
    }
  }

  return null;
}
