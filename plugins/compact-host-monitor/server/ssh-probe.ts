import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { DiskUsage, GpuUsage, MemoryUsage, ProcessInfo } from "../shared/vitals";
import { parseAppleSiliconGpu, parseNvidiaSmiGpu } from "./gpu";
import { parsePsOutput } from "./processes";
import {
  friendlyHostLabel,
  macMemoryFromVmStat,
  parseMacPressureLevel,
  parseProcCpuStat,
  parseProcMeminfo,
  type CpuTimes,
} from "./sampler";

const execFileAsync = promisify(execFile);
const SSH_EXEC_TIMEOUT_MS = 4500;
const SAFE_HOST_RE = /^[a-zA-Z0-9._:@[\]-]+$/;

export interface ParsedSshTarget {
  target: string;
  port?: number;
  normalizedKey: string;
}

/**
 * Parses `ssh://user@host:port`, `HostSummary.targetDescription` (`ssh://host (daemon port 6767)`),
 * or `[user@]host[:port]` safely without ever accepting SSH flags (`-o...`) or shell characters.
 */
export function parseSshTarget(rawInput: string): ParsedSshTarget | null {
  const cleaned = rawInput
    .trim()
    .replace(/\s+\(daemon port \d+\)\s*$/i, "")
    .trim();
  if (!cleaned || cleaned.startsWith("-") || /\s/.test(cleaned)) {
    return null;
  }

  if (cleaned.startsWith("ssh://")) {
    try {
      const url = new URL(cleaned);
      if (
        url.protocol !== "ssh:" ||
        url.password ||
        (url.pathname !== "" && url.pathname !== "/")
      ) {
        return null;
      }
      const hostname = url.hostname.replace(/^\[(.*)\]$/, "$1").trim();
      if (!hostname || hostname.startsWith("-") || !SAFE_HOST_RE.test(hostname)) return null;
      const username = decodeURIComponent(url.username).trim();
      if (username && (username.startsWith("-") || !SAFE_HOST_RE.test(username))) return null;
      const port = url.port ? Number(url.port) : undefined;
      if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) return null;
      const target = username ? `${username}@${hostname}` : hostname;
      return {
        target,
        ...(port !== undefined ? { port } : {}),
        normalizedKey: `ssh://${target.toLowerCase()}:${port ?? 22}`,
      };
    } catch {
      return null;
    }
  }

  const colonIdx = cleaned.lastIndexOf(":");
  let hostPart = cleaned;
  let port: number | undefined;
  if (colonIdx > 0 && !cleaned.endsWith("]")) {
    const maybePort = cleaned.slice(colonIdx + 1);
    if (/^\d+$/.test(maybePort)) {
      const parsedPort = Number(maybePort);
      if (parsedPort < 1 || parsedPort > 65535) return null;
      port = parsedPort;
      hostPart = cleaned.slice(0, colonIdx);
    }
  }

  if (!hostPart || hostPart.startsWith("-") || !SAFE_HOST_RE.test(hostPart)) {
    return null;
  }

  return {
    target: hostPart,
    ...(port !== undefined ? { port } : {}),
    normalizedKey: `ssh://${hostPart.toLowerCase()}:${port ?? 22}`,
  };
}

// Single fast read-only shell command avoiding single quotes inside the outer sh -c string.
const REMOTE_PROBE_SCRIPT = [
  "OS=$(uname -s);",
  "REL=$(uname -r);",
  "HN=$(hostname);",
  "echo '===META===';",
  'printf \'%s\\n%s\\n%s\\n\' "$OS" "$REL" "$HN";',
  'if [ "$OS" = Darwin ]; then',
  "  echo '===DARWIN===';",
  "  /usr/sbin/sysctl -n hw.ncpu hw.memsize vm.loadavg kern.boottime kern.memorystatus_vm_pressure_level;",
  "  /usr/sbin/sysctl -n machdep.cpu.brand_string 2>/dev/null || echo 'Apple Silicon';",
  "  date +%s;",
  "  top -l 1 -n 0 | grep 'CPU usage' || true;",
  "  echo '===VMSTAT===';",
  "  /usr/bin/vm_stat;",
  "  echo '===GPU===';",
  "  /usr/sbin/ioreg -r -d 1 -w 0 -c IOAccelerator | grep -E '\"(PerformanceStatistics|model|gpu-core-count)\"' || true;",
  "  echo '===DISK===';",
  "  df -kP /System/Volumes/Data 2>/dev/null || df -kP /;",
  "else",
  "  echo '===LINUX===';",
  "  nproc 2>/dev/null || grep -c '^processor' /proc/cpuinfo 2>/dev/null || echo 1;",
  "  cat /proc/loadavg;",
  "  cat /proc/uptime;",
  "  head -n 1 /proc/stat;",
  "  grep -m1 'model name' /proc/cpuinfo 2>/dev/null | cut -d: -f2- || echo 'Linux CPU';",
  "  echo '===MEMINFO===';",
  "  grep -E '^(MemTotal|MemAvailable):' /proc/meminfo;",
  "  echo '===GPU===';",
  "  (command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi --query-gpu=utilization.gpu,memory.used,memory.total,name --format=csv,noheader,nounits) || true;",
  "  echo '===DISK===';",
  "  df -kP /;",
  "fi;",
  "echo '===PROC===';",
  "ps -axo pid=,pcpu=,rss=,comm=",
].join(" ");

export interface SshProbeResult {
  hostname: string;
  label: string;
  platform: string;
  uptimeSeconds: number;
  cpuCount: number;
  cpuModel: string;
  loadAverage: [number, number, number];
  cpuPercent: number | null;
  linuxCpuTimes: CpuTimes | null;
  memory: MemoryUsage;
  gpu: GpuUsage | null;
  disks: DiskUsage[];
  topCpuProcesses: ProcessInfo[];
  topMemoryProcesses: ProcessInfo[];
}

function splitSections(raw: string): Map<string, string> {
  const sections = new Map<string, string>();
  const markerRe = /^===([A-Z]+)===$/gm;
  const markers: Array<{ name: string; start: number; contentStart: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = markerRe.exec(raw)) !== null) {
    markers.push({
      name: match[1]!,
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }
  for (let i = 0; i < markers.length; i += 1) {
    const current = markers[i]!;
    const end = i + 1 < markers.length ? markers[i + 1]!.start : raw.length;
    sections.set(current.name, raw.slice(current.contentStart, end).trim());
  }
  return sections;
}

function parseDfLine(dfOutput: string, fsType: string): DiskUsage[] {
  const lines = dfOutput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const dataLine = lines[lines.length - 1];
  if (!dataLine || dataLine.startsWith("Filesystem")) return [];
  const parts = dataLine.split(/\s+/);
  if (parts.length < 6) return [];
  const device = parts[0]!;
  const totalKb = Number(parts[1]);
  const usedKb = Number(parts[2]);
  const availKb = Number(parts[3]);
  const mount = parts.slice(5).join(" ");
  if (!Number.isFinite(totalKb) || totalKb <= 0 || !Number.isFinite(availKb)) return [];
  const totalBytes = totalKb * 1024;
  const availableBytes = Math.max(availKb, 0) * 1024;
  // On APFS containers, df on /System/Volumes/Data leaves other container volumes out of Used;
  // total - available aligns with statfs("/") container accounting.
  const usedBytes =
    fsType === "apfs"
      ? Math.max(totalBytes - availableBytes, 0)
      : Math.max((Number.isFinite(usedKb) ? usedKb : 0) * 1024, 0);
  return [
    {
      mount: fsType === "apfs" ? "/" : mount,
      device,
      fsType,
      totalBytes,
      usedBytes,
      availableBytes,
    },
  ];
}

function parseLoadTuple(raw: string): [number, number, number] {
  const nums = raw.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

export function parseSshProbeOutput(raw: string): SshProbeResult {
  const sections = splitSections(raw);
  const metaLines = (sections.get("META") ?? "").split(/\r?\n/).map((l) => l.trim());
  const osName = metaLines[0] || "Unknown";
  const osRelease = metaLines[1] || "";
  const hostname = metaLines[2] || "remote-host";
  const label = friendlyHostLabel(hostname);
  const platform = `${osName}${osRelease ? ` ${osRelease}` : ""}`;

  const procSection = sections.get("PROC") ?? "";
  const { topCpu, topMemory } = parsePsOutput(procSection);
  const gpuSection = sections.get("GPU") ?? "";
  const diskSection = sections.get("DISK") ?? "";

  if (sections.has("DARWIN")) {
    const lines = (sections.get("DARWIN") ?? "").split(/\r?\n/).map((l) => l.trim());
    const cpuCount = Math.max(Number(lines[0]) || 1, 1);
    const totalMemBytes = Math.max(Number(lines[1]) || 0, 1);
    const loadAverage = parseLoadTuple(lines[2] ?? "");
    const bootSecMatch = /sec\s*=\s*(\d+)/.exec(lines[3] ?? "");
    const pressure = parseMacPressureLevel(lines[4] ?? "");
    const cpuModel = lines[5] || "Apple Silicon";
    const nowSec = Number(lines[6]) || Math.floor(Date.now() / 1000);
    const uptimeSeconds = bootSecMatch ? Math.max(nowSec - Number(bootSecMatch[1]), 0) : 0;

    let cpuPercent: number | null = null;
    for (const line of lines.slice(7)) {
      const idleMatch = /([0-9.]+)%\s*idle/i.exec(line);
      if (idleMatch) {
        cpuPercent = Math.min(Math.max(100 - Number(idleMatch[1]), 0), 100);
      }
    }

    const vmStat = sections.get("VMSTAT") ?? "";
    const macMem = vmStat ? macMemoryFromVmStat(vmStat, totalMemBytes) : null;
    const memory: MemoryUsage = macMem
      ? { ...macMem, pressure }
      : { totalBytes: totalMemBytes, usedBytes: 0, cachedBytes: null, pressure };

    return {
      hostname,
      label,
      platform,
      uptimeSeconds,
      cpuCount,
      cpuModel,
      loadAverage,
      cpuPercent,
      linuxCpuTimes: null,
      memory,
      gpu: parseAppleSiliconGpu(gpuSection),
      disks: parseDfLine(diskSection, "apfs"),
      topCpuProcesses: topCpu,
      topMemoryProcesses: topMemory,
    };
  }

  const linuxLines = (sections.get("LINUX") ?? "").split(/\r?\n/).map((l) => l.trim());
  const cpuCount = Math.max(Number(linuxLines[0]) || 1, 1);
  const loadAverage = parseLoadTuple(linuxLines[1] ?? "");
  const uptimeSeconds = Math.max(Number((linuxLines[2] ?? "").split(/\s+/)[0]) || 0, 0);
  const linuxCpuTimes = parseProcCpuStat(linuxLines[3] ?? "");
  const cpuModel = (linuxLines[4] ?? "Linux CPU").trim() || "Linux CPU";
  const memory = parseProcMeminfo(sections.get("MEMINFO") ?? "") ?? {
    totalBytes: 0,
    usedBytes: 0,
    cachedBytes: null,
    pressure: null,
  };

  return {
    hostname,
    label,
    platform,
    uptimeSeconds,
    cpuCount,
    cpuModel,
    loadAverage,
    cpuPercent: null,
    linuxCpuTimes,
    memory,
    gpu: parseNvidiaSmiGpu(gpuSection),
    disks: parseDfLine(diskSection, ""),
    topCpuProcesses: topCpu,
    topMemoryProcesses: topMemory,
  };
}

function quotePosixShell(script: string): string {
  return `'${script.replace(/'/g, "'\\''")}'`;
}

export async function probeSshHost(parsed: ParsedSshTarget): Promise<SshProbeResult> {
  const args = [
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=2",
    "-o",
    "ClearAllForwardings=yes",
  ];
  if (parsed.port !== undefined) {
    args.push("-p", String(parsed.port));
  }
  args.push(parsed.target, `sh -c ${quotePosixShell(REMOTE_PROBE_SCRIPT)}`);

  const { stdout } = await execFileAsync("ssh", args, {
    timeout: SSH_EXEC_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  });
  return parseSshProbeOutput(stdout);
}
