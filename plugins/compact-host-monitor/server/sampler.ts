import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { statfs } from "node:fs/promises";
import os from "node:os";
import { promisify } from "node:util";
import type {
  DiskUsage,
  HostSample,
  HostSnapshot,
  MemoryPressure,
  MemoryUsage,
  ProcessInfo,
  GpuUsage,
} from "../shared/vitals";
import { readLocalGpu } from "./gpu";
import { readTopProcesses } from "./processes";

const execFileAsync = promisify(execFile);

const DEFAULT_SAMPLE_INTERVAL_MS = 2000;
const DISK_INTERVAL_MS = 30_000;
const PROCESS_INTERVAL_MS = 4_000;
export const HISTORY_LENGTH = 90;

const IGNORED_INTERFACE = /^(lo|veth|docker|br-|virbr)/;
const IGNORED_DISK_FS = new Set(["squashfs", "iso9660", "udf", "erofs"]);
const MAC_COMMAND_TIMEOUT_MS = 1500;
const MAC_PRESSURE_LEVELS: Record<string, MemoryPressure> = {
  "1": "normal",
  "2": "warning",
  "4": "critical",
};

export interface CpuTimes {
  idle: number;
  total: number;
}

interface NetworkTotals {
  rx: number;
  tx: number;
}

export function friendlyHostLabel(hostname: string): string {
  const trimmed = hostname.trim();
  if (!trimmed) return "Local Host";
  return trimmed.replace(/\.local$/i, "");
}

export function parseProcCpuStat(content: string): CpuTimes | null {
  const line = content.split("\n", 1)[0] ?? "";
  if (!line.startsWith("cpu ")) return null;
  const [user = 0, nice = 0, system = 0, idle = 0, iowait = 0, irq = 0, softirq = 0, steal = 0] =
    line.trim().split(/\s+/).slice(1).map(Number);
  const total = user + nice + system + idle + iowait + irq + softirq + steal;
  if (!Number.isFinite(total)) return null;
  return { idle: idle + iowait, total };
}

function readProcCpuTimes(): CpuTimes | null {
  try {
    return parseProcCpuStat(readFileSync("/proc/stat", "utf8"));
  } catch {
    return null;
  }
}

function readCpuTimes(): CpuTimes {
  const proc = readProcCpuTimes();
  if (proc) return proc;
  let idle = 0;
  let total = 0;
  for (const cpu of os.cpus()) {
    const { user, nice, sys, idle: cpuIdle, irq } = cpu.times;
    idle += cpuIdle;
    total += user + nice + sys + cpuIdle + irq;
  }
  return { idle, total };
}

export function parseProcMeminfo(content: string, fallbackTotalBytes?: number): MemoryUsage | null {
  const totalMatch = /^MemTotal:\s+(\d+) kB/m.exec(content);
  const availMatch = /^MemAvailable:\s+(\d+) kB/m.exec(content);
  if (!availMatch) return null;
  const totalBytes = totalMatch ? Number(totalMatch[1]) * 1024 : (fallbackTotalBytes ?? 0);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return null;
  const availBytes = Number(availMatch[1]) * 1024;
  return {
    totalBytes,
    usedBytes: Math.min(Math.max(totalBytes - availBytes, 0), totalBytes),
    cachedBytes: null,
    pressure: null,
  };
}

function readMemory(): MemoryUsage {
  const totalBytes = os.totalmem();
  try {
    const parsed = parseProcMeminfo(readFileSync("/proc/meminfo", "utf8"), totalBytes);
    if (parsed) return parsed;
  } catch {
    // Non-Linux fallback below.
  }
  return {
    totalBytes,
    usedBytes: Math.max(totalBytes - os.freemem(), 0),
    cachedBytes: null,
    pressure: null,
  };
}

export function parseVmStat(
  output: string,
): { pageSize: number; pages: Map<string, number> } | null {
  const pageSize = /page size of (\d+) bytes/.exec(output);
  if (!pageSize) return null;
  const pages = new Map<string, number>();
  for (const line of output.split("\n")) {
    const match = /^"?([^":]+)"?:\s+(\d+)\.?$/.exec(line.trim());
    if (match) pages.set(match[1]!, Number(match[2]));
  }
  return { pageSize: Number(pageSize[1]), pages };
}

export function macMemoryFromVmStat(
  output: string,
  totalBytes: number,
): Omit<MemoryUsage, "pressure"> | null {
  const parsed = parseVmStat(output);
  if (!parsed) return null;
  const { pageSize, pages } = parsed;
  const anonymous = pages.get("Anonymous pages");
  const fileBacked = pages.get("File-backed pages");
  const wired = pages.get("Pages wired down");
  const compressor = pages.get("Pages occupied by compressor");
  if (
    anonymous === undefined ||
    fileBacked === undefined ||
    wired === undefined ||
    compressor === undefined
  ) {
    return null;
  }
  const purgeable = pages.get("Pages purgeable") ?? 0;
  const clamp = (bytes: number) => Math.min(Math.max(bytes, 0), totalBytes);
  return {
    totalBytes,
    usedBytes: clamp((Math.max(anonymous - purgeable, 0) + wired + compressor) * pageSize),
    cachedBytes: clamp((fileBacked + purgeable) * pageSize),
  };
}

export function parseMacPressureLevel(raw: string): MemoryPressure | null {
  return MAC_PRESSURE_LEVELS[raw.trim()] ?? null;
}

async function readMacPressure(): Promise<MemoryPressure | null> {
  try {
    const { stdout } = await execFileAsync(
      "/usr/sbin/sysctl",
      ["-n", "kern.memorystatus_vm_pressure_level"],
      { timeout: MAC_COMMAND_TIMEOUT_MS },
    );
    return parseMacPressureLevel(stdout);
  } catch {
    return null;
  }
}

async function readMacMemory(): Promise<MemoryUsage | null> {
  const totalBytes = os.totalmem();
  const [vmStat, pressure] = await Promise.all([
    execFileAsync("/usr/bin/vm_stat", [], { timeout: MAC_COMMAND_TIMEOUT_MS }).then(
      ({ stdout }) => stdout,
      () => null,
    ),
    readMacPressure(),
  ]);
  const memory = vmStat === null ? null : macMemoryFromVmStat(vmStat, totalBytes);
  return memory ? { ...memory, pressure } : null;
}

function readNetworkTotals(): NetworkTotals | null {
  let raw: string;
  try {
    raw = readFileSync("/proc/net/dev", "utf8");
  } catch {
    return null;
  }
  let rx = 0;
  let tx = 0;
  for (const line of raw.split("\n").slice(2)) {
    const [name, counters] = line.split(":");
    if (!name || !counters || IGNORED_INTERFACE.test(name.trim())) continue;
    const fields = counters.trim().split(/\s+/).map(Number);
    rx += fields[0] ?? 0;
    tx += fields[8] ?? 0;
  }
  return { rx, tx };
}

interface Mount {
  device: string;
  mount: string;
  fsType: string;
}

function unescapeMountField(field: string): string {
  return field.replace(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(parseInt(octal, 8)),
  );
}

function readLocalMounts(): Mount[] {
  let raw = "";
  try {
    raw = readFileSync("/proc/mounts", "utf8");
  } catch {
    // Non-Linux fallback below.
  }
  const byDevice = new Map<string, Mount>();
  for (const line of raw.split("\n")) {
    const [device, mount, fsType] = line.split(" ").map(unescapeMountField);
    if (!device || !mount || !fsType || IGNORED_DISK_FS.has(fsType)) continue;
    if (!device.startsWith("/dev/") && fsType !== "zfs") continue;
    const seen = byDevice.get(device);
    if (!seen || mount.length < seen.mount.length) {
      byDevice.set(device, { device, mount, fsType });
    }
  }
  if (byDevice.size === 0) {
    return [{ device: "", mount: "/", fsType: process.platform === "darwin" ? "apfs" : "" }];
  }
  return [...byDevice.values()].sort((a, b) => a.mount.localeCompare(b.mount));
}

async function readDisks(): Promise<DiskUsage[]> {
  const disks = await Promise.all(
    readLocalMounts().map(async ({ device, mount, fsType }): Promise<DiskUsage | null> => {
      try {
        const fs = await statfs(mount);
        if (fs.blocks === 0) return null;
        const totalBytes = fs.blocks * fs.bsize;
        return {
          mount,
          device,
          fsType,
          totalBytes,
          usedBytes: totalBytes - fs.bfree * fs.bsize,
          availableBytes: fs.bavail * fs.bsize,
        };
      } catch {
        return null;
      }
    }),
  );
  return disks.filter((disk): disk is DiskUsage => disk !== null);
}

export interface LocalSampler {
  read(): Promise<HostSnapshot>;
  readCurrentSync(): HostSnapshot;
  setIntervalMs(intervalMs: number): void;
  refreshNow(): Promise<void>;
  stop(): void;
}

export function startLocalSampler(initialIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS): LocalSampler {
  const isMac = process.platform === "darwin";
  let sampleIntervalMs = Math.min(Math.max(initialIntervalMs, 1000), 10_000);
  const history: HostSample[] = [];
  let previousCpu = readCpuTimes();
  let previousNet = readNetworkTotals();
  let previousAt = Date.now();
  let networkTotals = previousNet;
  let disks: DiskUsage[] = [];
  let diskRead: Promise<void> | null = null;
  let macMemory: MemoryUsage | null = null;
  let macMemoryRead: Promise<void> | null = null;
  let gpu: GpuUsage | null = null;
  let gpuRead: Promise<void> | null = null;
  let topCpuProcesses: ProcessInfo[] = [];
  let topMemoryProcesses: ProcessInfo[] = [];
  let processRead: Promise<void> | null = null;
  let memory = readMemory();
  let stopped = false;

  const refreshMacMemory = () => {
    macMemoryRead ??= readMacMemory()
      .then((next) => {
        if (next) macMemory = next;
      })
      .catch(() => {})
      .finally(() => {
        macMemoryRead = null;
      });
    return macMemoryRead;
  };

  const refreshGpu = () => {
    gpuRead ??= readLocalGpu()
      .then((next) => {
        gpu = next;
      })
      .catch(() => {})
      .finally(() => {
        gpuRead = null;
      });
    return gpuRead;
  };

  const refreshProcesses = () => {
    if (processRead) return processRead;
    processRead = readTopProcesses()
      .then((next) => {
        topCpuProcesses = next.topCpu;
        topMemoryProcesses = next.topMemory;
      })
      .catch(() => {})
      .finally(() => {
        processRead = null;
      });
    return processRead;
  };

  const refreshDisks = () => {
    if (diskRead) return diskRead;
    diskRead = readDisks()
      .then((next) => {
        disks = next;
      })
      .catch(() => {})
      .finally(() => {
        diskRead = null;
      });
    return diskRead;
  };

  const tick = () => {
    if (stopped) return;
    const now = Date.now();
    const cpu = readCpuTimes();
    const net = readNetworkTotals();
    const seconds = Math.max((now - previousAt) / 1000, 0.001);
    const totalDelta = cpu.total - previousCpu.total;
    const idleDelta = cpu.idle - previousCpu.idle;

    if (isMac) void refreshMacMemory();
    void refreshGpu();
    memory = macMemory ?? readMemory();

    const sample: HostSample = {
      at: now,
      cpuPercent:
        totalDelta > 0 ? Math.min(Math.max((1 - idleDelta / totalDelta) * 100, 0), 100) : 0,
      memoryPercent: memory.totalBytes > 0 ? (memory.usedBytes / memory.totalBytes) * 100 : 0,
      gpuPercent: gpu ? gpu.devicePercent : null,
      rxBytesPerSec: net && previousNet ? Math.max(net.rx - previousNet.rx, 0) / seconds : 0,
      txBytesPerSec: net && previousNet ? Math.max(net.tx - previousNet.tx, 0) / seconds : 0,
    };

    history.push(sample);
    if (history.length > HISTORY_LENGTH) history.shift();

    previousCpu = cpu;
    previousNet = net;
    previousAt = now;
    networkTotals = net;
  };

  const buildSnapshot = (): HostSnapshot => {
    const cpus = os.cpus();
    const [one = 0, five = 0, fifteen = 0] = os.loadavg();
    const hostname = os.hostname();
    const current = history[history.length - 1] ?? {
      at: Date.now(),
      cpuPercent: 0,
      memoryPercent: memory.totalBytes > 0 ? (memory.usedBytes / memory.totalBytes) * 100 : 0,
      gpuPercent: gpu ? gpu.devicePercent : null,
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
    };

    return {
      id: "local",
      label: friendlyHostLabel(hostname),
      paseoServerId: null,
      source: "local",
      status: "online",
      error: null,
      hostname,
      platform: `${os.type()} ${os.release()}`,
      uptimeSeconds: os.uptime(),
      cpuCount: cpus.length,
      cpuModel: cpus[0]?.model ?? "unknown",
      loadAverage: [one, five, fifteen],
      memory,
      gpu,
      network: networkTotals
        ? { rxTotalBytes: networkTotals.rx, txTotalBytes: networkTotals.tx }
        : null,
      disks,
      topCpuProcesses,
      topMemoryProcesses,
      sampleIntervalMs,
      current,
      history: [...history],
      lastUpdatedAt: current.at,
    };
  };

  const firstSample = Promise.all([
    isMac ? refreshMacMemory() : Promise.resolve(),
    refreshGpu(),
    refreshDisks(),
    refreshProcesses(),
  ]).then(tick);

  let sampleTimer = setInterval(tick, sampleIntervalMs);
  const diskTimer = setInterval(refreshDisks, DISK_INTERVAL_MS);
  const processTimer = setInterval(refreshProcesses, PROCESS_INTERVAL_MS);

  return {
    async read() {
      await firstSample;
      return buildSnapshot();
    },
    readCurrentSync() {
      return buildSnapshot();
    },
    setIntervalMs(nextMs: number) {
      const clamped = Math.min(Math.max(Math.round(nextMs), 1000), 10_000);
      if (clamped === sampleIntervalMs || stopped) return;
      sampleIntervalMs = clamped;
      clearInterval(sampleTimer);
      sampleTimer = setInterval(tick, sampleIntervalMs);
    },
    async refreshNow() {
      await Promise.all([
        isMac ? refreshMacMemory() : Promise.resolve(),
        refreshGpu(),
        refreshDisks(),
        refreshProcesses(),
      ]);
      tick();
    },
    stop() {
      stopped = true;
      clearInterval(sampleTimer);
      clearInterval(diskTimer);
      clearInterval(processTimer);
    },
  };
}
