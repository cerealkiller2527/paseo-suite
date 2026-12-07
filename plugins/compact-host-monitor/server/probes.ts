import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { statfs } from "node:fs/promises";
import os from "node:os";
import { promisify } from "node:util";
import type { DiskUsage, MemoryPressure, MemoryUsage } from "../shared/vitals";

const execFileAsync = promisify(execFile);

const IGNORED_INTERFACE = /^(lo|veth|docker|br-|virbr|gif|stf|bridge|awdl|llw|utun)/;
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

export interface NetworkTotals {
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

export function readCpuTimes(): CpuTimes {
  try {
    const proc = parseProcCpuStat(readFileSync("/proc/stat", "utf8"));
    if (proc) return proc;
  } catch {
    // Non-Linux fallback below.
  }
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

export function readMemory(): MemoryUsage {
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

function parseVmStat(output: string): { pageSize: number; pages: Map<string, number> } | null {
  const pageSize = /page size of (\d+) bytes/.exec(output);
  if (!pageSize) return null;
  const pages = new Map<string, number>();
  for (const line of output.split("\n")) {
    const match = /^"?([^":]+)"?:\s+(\d+)\.?$/.exec(line.trim());
    if (match?.[1]) pages.set(match[1], Number(match[2]));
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

export async function readMacMemory(): Promise<MemoryUsage | null> {
  const totalBytes = os.totalmem();
  const [vmStat, pressure] = await Promise.all([
    execFileAsync("/usr/bin/vm_stat", [], { timeout: MAC_COMMAND_TIMEOUT_MS }).then(
      ({ stdout }) => stdout,
      () => null,
    ),
    execFileAsync("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], {
      timeout: MAC_COMMAND_TIMEOUT_MS,
    }).then(
      ({ stdout }) => parseMacPressureLevel(stdout),
      () => null,
    ),
  ]);
  const memory = vmStat === null ? null : macMemoryFromVmStat(vmStat, totalBytes);
  return memory ? { ...memory, pressure } : null;
}

export function parseProcNetDev(content: string): NetworkTotals | null {
  let rx = 0;
  let tx = 0;
  let matched = false;
  for (const line of content.split("\n").slice(2)) {
    const [name, counters] = line.split(":");
    if (!name || !counters) continue;
    if (IGNORED_INTERFACE.test(name.trim())) continue;
    const fields = counters.trim().split(/\s+/).map(Number);
    rx += fields[0] ?? 0;
    tx += fields[8] ?? 0;
    matched = true;
  }
  return matched ? { rx, tx } : null;
}

export function parseMacNetstat(output: string): NetworkTotals | null {
  let rx = 0;
  let tx = 0;
  let matched = false;
  for (const line of output.split("\n")) {
    const parts = line.trim().split(/\s+/);
    // Link rows always end with 7 numeric columns; Address is optional.
    if (parts.length < 10 || !parts[2]?.startsWith("<Link#")) continue;
    const iface = (parts[0] ?? "").replace(/\*$/, "");
    if (!iface || IGNORED_INTERFACE.test(iface)) continue;
    const ibytes = Number(parts[parts.length - 5]);
    const obytes = Number(parts[parts.length - 2]);
    if (!Number.isFinite(ibytes) || !Number.isFinite(obytes)) continue;
    rx += ibytes;
    tx += obytes;
    matched = true;
  }
  return matched ? { rx, tx } : null;
}

export function readProcNetDev(): NetworkTotals | null {
  try {
    return parseProcNetDev(readFileSync("/proc/net/dev", "utf8"));
  } catch {
    return null;
  }
}

export async function readMacNetstat(): Promise<NetworkTotals | null> {
  try {
    const { stdout } = await execFileAsync("/usr/sbin/netstat", ["-ibn"], {
      timeout: MAC_COMMAND_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    return parseMacNetstat(stdout);
  } catch {
    return null;
  }
}

function unescapeMountField(field: string): string {
  return field.replace(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(parseInt(octal, 8)),
  );
}

function readLocalMounts(): Array<{ device: string; mount: string; fsType: string }> {
  let raw = "";
  try {
    raw = readFileSync("/proc/mounts", "utf8");
  } catch {
    // Non-Linux fallback below.
  }
  const byDevice = new Map<string, { device: string; mount: string; fsType: string }>();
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
  return [...byDevice.values()].toSorted((a, b) => a.mount.localeCompare(b.mount));
}

export async function readDisks(): Promise<DiskUsage[]> {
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
