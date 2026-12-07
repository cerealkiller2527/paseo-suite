import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { ProcessInfo } from "../shared/vitals";

const execFileAsync = promisify(execFile);
const PS_TIMEOUT_MS = 1500;
const TOP_LIMIT = 5;
const MAX_NAME_LEN = 32;

function stripControlChars(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += raw[i];
    }
  }
  return out;
}

/** Extracts a safe, compact basename from `ps comm` without path or control characters. */
export function sanitizeProcessName(rawCommand: string): string {
  const cleaned = stripControlChars(rawCommand).trim();
  if (!cleaned) return "unknown";
  const base = path.posix.basename(cleaned.replace(/\\/g, "/")) || cleaned;
  if (base.length <= MAX_NAME_LEN) return base;
  return `${base.slice(0, MAX_NAME_LEN - 1)}…`;
}

export function parsePsOutput(output: string): {
  topCpu: ProcessInfo[];
  topMemory: ProcessInfo[];
} {
  const rows: ProcessInfo[] = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const match = /^(\d+)\s+(\d+(?:\.\d+)?)\s+(\d+)\s+(.+)$/.exec(trimmed);
    if (!match) continue;
    const pid = Number(match[1]);
    const cpuPercent = Number(match[2]);
    const rssKb = Number(match[3]);
    if (
      !Number.isFinite(pid) ||
      pid <= 0 ||
      !Number.isFinite(cpuPercent) ||
      !Number.isFinite(rssKb)
    ) {
      continue;
    }
    rows.push({
      pid,
      name: sanitizeProcessName(match[4]!),
      cpuPercent: Math.max(cpuPercent, 0),
      rssBytes: Math.max(rssKb, 0) * 1024,
    });
  }

  const topCpu = [...rows]
    .sort((a, b) => b.cpuPercent - a.cpuPercent || b.rssBytes - a.rssBytes)
    .slice(0, TOP_LIMIT);
  const topMemory = [...rows]
    .sort((a, b) => b.rssBytes - a.rssBytes || b.cpuPercent - a.cpuPercent)
    .slice(0, TOP_LIMIT);

  return { topCpu, topMemory };
}

export async function readTopProcesses(): Promise<{
  topCpu: ProcessInfo[];
  topMemory: ProcessInfo[];
}> {
  if (process.platform !== "darwin" && process.platform !== "linux") {
    return { topCpu: [], topMemory: [] };
  }
  try {
    const { stdout } = await execFileAsync("ps", ["-axo", "pid=,pcpu=,rss=,comm="], {
      timeout: PS_TIMEOUT_MS,
      maxBuffer: 1024 * 1024,
    });
    return parsePsOutput(stdout);
  } catch {
    return { topCpu: [], topMemory: [] };
  }
}
