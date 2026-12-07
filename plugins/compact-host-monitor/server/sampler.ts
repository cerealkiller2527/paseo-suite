import os from "node:os";
import {
  HISTORY_LENGTH,
  type DiskUsage,
  type GpuUsage,
  type HostSample,
  type HostSnapshot,
  type MemoryUsage,
} from "../shared/vitals";
import { readLocalGpu } from "./gpu";
import { readHostIdentity } from "./identity";
import {
  friendlyHostLabel,
  readCpuTimes,
  readDisks,
  readMacMemory,
  readMacNetstat,
  readMemory,
  readProcNetDev,
  type CpuTimes,
  type NetworkTotals,
} from "./probes";

const DEFAULT_SAMPLE_INTERVAL_MS = 2000;
const DISK_INTERVAL_MS = 30_000;

function singleFlight(task: () => Promise<void>): () => Promise<void> {
  let active: Promise<void> | null = null;
  return async () => {
    if (active) return active;
    active = (async () => {
      try {
        await task();
      } catch {
        // Keep the last valid sample when a transient OS probe fails.
      } finally {
        active = null;
      }
    })();
    return active;
  };
}

export interface SamplerProbes {
  readCpuTimes?: () => CpuTimes;
  readMemory?: () => MemoryUsage;
  readMacMemory?: () => Promise<MemoryUsage | null>;
  readGpu?: () => Promise<GpuUsage | null>;
  readNetwork?: () => Promise<NetworkTotals | null>;
  readDisks?: () => Promise<DiskUsage[]>;
}

export interface SamplerOptions {
  home?: string;
  probes?: SamplerProbes;
}

export interface LocalSampler {
  read(): Promise<HostSnapshot>;
  readCurrentSync(): HostSnapshot;
  setIntervalMs(intervalMs: number): void;
  refreshNow(): Promise<void>;
  stop(): void;
}

export function startLocalSampler(
  initialIntervalMs = DEFAULT_SAMPLE_INTERVAL_MS,
  options?: SamplerOptions,
): LocalSampler {
  const isMac = process.platform === "darwin";
  const serverId = readHostIdentity(options?.home);
  const probes = options?.probes;
  const getCpu = probes?.readCpuTimes ?? readCpuTimes;
  const getBaseMemory = probes?.readMemory ?? readMemory;
  const getMacMemory = probes?.readMacMemory ?? (isMac ? readMacMemory : async () => null);
  const getGpu = probes?.readGpu ?? readLocalGpu;
  const getDisks = probes?.readDisks ?? readDisks;
  const getNetwork = probes?.readNetwork ?? (isMac ? readMacNetstat : async () => readProcNetDev());

  let sampleIntervalMs = Math.min(Math.max(initialIntervalMs, 1000), 10_000);
  const history: HostSample[] = [];
  let previousCpu = getCpu();
  let previousNet: NetworkTotals | null = isMac || probes?.readNetwork ? null : readProcNetDev();
  let previousAt = Date.now();
  let networkTotals = previousNet;
  let latestNetwork: NetworkTotals | null = previousNet;
  let disks: DiskUsage[] = [];
  let macMemory: MemoryUsage | null = null;
  let gpu: GpuUsage | null = null;
  let memory = getBaseMemory();
  let stopped = false;

  const refreshMacMemory = singleFlight(async () => {
    const next = await getMacMemory();
    if (next) macMemory = next;
  });
  const refreshNetwork = singleFlight(async () => {
    const next = await getNetwork();
    if (next) latestNetwork = next;
  });
  const refreshGpu = singleFlight(async () => {
    gpu = await getGpu();
  });
  const refreshDisks = singleFlight(async () => {
    disks = await getDisks();
  });

  const tick = (scheduleAsyncProbes = true) => {
    if (stopped) return;
    const rawNow = Date.now();
    const now = rawNow > previousAt ? rawNow : previousAt + 1;
    const cpu = getCpu();
    const net = isMac || probes?.readNetwork ? latestNetwork : readProcNetDev();
    const seconds = Math.max((now - previousAt) / 1000, 0.001);
    const totalDelta = cpu.total - previousCpu.total;
    const idleDelta = cpu.idle - previousCpu.idle;

    if (scheduleAsyncProbes) {
      if (isMac || probes?.readMacMemory) void refreshMacMemory();
      if (isMac || probes?.readNetwork) void refreshNetwork();
      void refreshGpu();
    }
    memory = macMemory ?? getBaseMemory();

    history.push({
      at: now,
      cpuPercent:
        totalDelta > 0 ? Math.min(Math.max((1 - idleDelta / totalDelta) * 100, 0), 100) : 0,
      memoryPercent: memory.totalBytes > 0 ? (memory.usedBytes / memory.totalBytes) * 100 : 0,
      gpuPercent: gpu ? gpu.devicePercent : null,
      rxBytesPerSec: net && previousNet ? Math.max(net.rx - previousNet.rx, 0) / seconds : 0,
      txBytesPerSec: net && previousNet ? Math.max(net.tx - previousNet.tx, 0) / seconds : 0,
    });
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
      id: serverId,
      label: friendlyHostLabel(hostname),
      paseoServerId: serverId,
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
      sampleIntervalMs,
      current,
      history: [...history],
      lastUpdatedAt: current.at,
    };
  };

  const probeOnce = () =>
    Promise.all([refreshMacMemory(), refreshNetwork(), refreshGpu(), refreshDisks()]);

  const firstSample = probeOnce().then(() => {
    tick(false);
    return undefined;
  });

  let sampleTimer = setInterval(() => tick(true), sampleIntervalMs);
  const diskTimer = setInterval(() => void refreshDisks(), DISK_INTERVAL_MS);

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
      sampleTimer = setInterval(() => tick(true), sampleIntervalMs);
    },
    async refreshNow() {
      if (stopped) return;
      await probeOnce();
      tick(false);
    },
    stop() {
      stopped = true;
      clearInterval(sampleTimer);
      clearInterval(diskTimer);
    },
  };
}
