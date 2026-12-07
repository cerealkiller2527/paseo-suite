import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readHostIdentity } from "../server/identity";
import {
  friendlyHostLabel,
  macMemoryFromVmStat,
  parseMacNetstat,
  parseMacPressureLevel,
  parseProcCpuStat,
  parseProcMeminfo,
  parseProcNetDev,
} from "../server/probes";
import { startLocalSampler, type LocalSampler } from "../server/sampler";
import { HISTORY_LENGTH, hostSnapshotSchema, vitalsSnapshotRpc } from "../shared/vitals";

const tempDirs: string[] = [];
const samplers: LocalSampler[] = [];

function makeTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "host-monitor-sampler-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (samplers.length > 0) {
    samplers.pop()?.stop();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("readHostIdentity", () => {
  it("reads trimmed server-id from Paseo home and falls back to hostname", () => {
    const home = makeTempHome();
    expect(readHostIdentity(home)).toBe(os.hostname());

    fs.writeFileSync(path.join(home, "server-id"), "   \n", "utf8");
    expect(readHostIdentity(home)).toBe(os.hostname());

    fs.writeFileSync(path.join(home, "server-id"), "  srv-mac-mini  \n", "utf8");
    expect(readHostIdentity(home)).toBe("srv-mac-mini");
  });
});

describe("OS probe parsers", () => {
  it("parses Linux /proc/stat, /proc/meminfo, and /proc/net/dev", () => {
    expect(parseProcCpuStat("cpu  100 10 40 800 50 0 0 0\ncpu0 50 5 20 400 25 0 0 0")).toEqual({
      idle: 850,
      total: 1000,
    });
    expect(parseProcCpuStat("intr 1 2 3")).toBeNull();

    expect(parseProcMeminfo("MemTotal:       16384000 kB\nMemAvailable:    4096000 kB\n")).toEqual({
      totalBytes: 16384000 * 1024,
      usedBytes: 12288000 * 1024,
      cachedBytes: null,
      pressure: null,
    });
    expect(parseProcMeminfo("MemFree: 1024 kB")).toBeNull();

    const procNet = [
      "Inter-|   Receive                                                |  Transmit",
      " face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets",
      "    lo: 99999   100 0 0 0 0 0 0 99999   100 0 0 0 0 0 0",
      "  eth0: 1500    10  0 0 0 0 0 0 2500    20  0 0 0 0 0 0",
      "docker0: 500    1   0 0 0 0 0 0 500     1   0 0 0 0 0 0",
    ].join("\n");
    expect(parseProcNetDev(procNet)).toEqual({ rx: 1500, tx: 2500 });
  });

  it("parses macOS vm_stat, memory pressure, and netstat -ibn link rows", () => {
    const vmStat = [
      "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
      "Pages wired down:                       100.",
      "Pages purgeable:                         10.",
      '"Anonymous pages":                      110.',
      '"File-backed pages":                     50.',
      "Pages occupied by compressor:            40.",
    ].join("\n");
    expect(macMemoryFromVmStat(vmStat, 16 * 1024 * 1024 * 1024)).toEqual({
      totalBytes: 16 * 1024 * 1024 * 1024,
      usedBytes: (100 + 100 + 40) * 16384,
      cachedBytes: (50 + 10) * 16384,
    });

    expect(parseMacPressureLevel("1\n")).toBe("normal");
    expect(parseMacPressureLevel("2\n")).toBe("warning");
    expect(parseMacPressureLevel("4\n")).toBe("critical");
    expect(parseMacPressureLevel("0\n")).toBeNull();

    const netstat = [
      "Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll",
      "lo0        16384 <Link#1>                       1000     0      90000     1000     0      90000     0",
      "en0        1500  <Link#15>   52:4d:d4:20:a2:d2  200      0      40960     150      0      20480     0",
      "utun5      1280  <Link#23>                      50       0      12345     40       0       5432     0",
      "en0        1500  192.168.1   192.168.1.10       200      -      40960     150      -      20480     -",
    ].join("\n");
    expect(parseMacNetstat(netstat)).toEqual({ rx: 40960, tx: 20480 });
    expect(friendlyHostLabel("Mac-mini.local")).toBe("Mac-mini");
  });
});

describe("startLocalSampler", () => {
  it("produces snapshots valid against hostSnapshotSchema with server identity", async () => {
    const home = makeTempHome();
    fs.writeFileSync(path.join(home, "server-id"), "srv-local-test\n", "utf8");

    const sampler = startLocalSampler(2000, { home });
    samplers.push(sampler);

    const snapshot = await sampler.read();
    expect(snapshot.id).toBe("srv-local-test");
    expect(snapshot.paseoServerId).toBe("srv-local-test");
    expect(hostSnapshotSchema.safeParse(snapshot).success).toBe(true);
    expect(vitalsSnapshotRpc.output.safeParse({ host: snapshot }).success).toBe(true);

    sampler.setIntervalMs(250);
    expect(sampler.readCurrentSync().sampleIntervalMs).toBe(1000);
    sampler.setIntervalMs(25_000);
    expect(sampler.readCurrentSync().sampleIntervalMs).toBe(10_000);
  });

  it("caps rolling history at HISTORY_LENGTH and computes CPU/network deltas", async () => {
    const home = makeTempHome();
    fs.writeFileSync(path.join(home, "server-id"), "srv-ring\n", "utf8");

    let cpuStep = 0;
    let netStep = 0;
    const sampler = startLocalSampler(2000, {
      home,
      probes: {
        readCpuTimes: () => {
          cpuStep += 1;
          return { idle: cpuStep * 75, total: cpuStep * 100 };
        },
        readMemory: () => ({
          totalBytes: 1000,
          usedBytes: 400,
          cachedBytes: 100,
          pressure: "normal",
        }),
        readMacMemory: async () => ({
          totalBytes: 1000,
          usedBytes: 400,
          cachedBytes: 100,
          pressure: "normal",
        }),
        readGpu: async () => ({
          model: "Apple Test GPU",
          cores: 10,
          devicePercent: 25,
          rendererPercent: 20,
          tilerPercent: 10,
          inUseBytes: 100,
          allocatedBytes: 200,
          memoryTotalBytes: null,
          source: "ioreg",
        }),
        readNetwork: async () => {
          netStep += 1;
          return { rx: netStep * 1000, tx: netStep * 500 };
        },
        readDisks: async () => [
          {
            mount: "/",
            device: "/dev/disk1",
            fsType: "apfs",
            totalBytes: 1000,
            usedBytes: 300,
            availableBytes: 700,
          },
        ],
      },
    });
    samplers.push(sampler);

    await sampler.read();
    for (let i = 0; i < 36; i += 1) {
      await sampler.refreshNow();
    }

    const snap = sampler.readCurrentSync();
    expect(HISTORY_LENGTH).toBe(30);
    expect(snap.history).toHaveLength(30);
    expect(snap.current).toEqual(snap.history[snap.history.length - 1]);
    expect(snap.current.cpuPercent).toBe(25);
    expect(snap.current.memoryPercent).toBe(40);
    expect(snap.current.gpuPercent).toBe(25);
    expect(snap.network).toEqual({ rxTotalBytes: netStep * 1000, txTotalBytes: netStep * 500 });

    for (let i = 1; i < snap.history.length; i += 1) {
      expect(snap.history[i]!.at).toBeGreaterThan(snap.history[i - 1]!.at);
    }

    const lastCount = snap.history.length;
    const lastAt = snap.lastUpdatedAt;
    sampler.stop();
    await sampler.refreshNow();
    expect(sampler.readCurrentSync().history).toHaveLength(lastCount);
    expect(sampler.readCurrentSync().lastUpdatedAt).toBe(lastAt);
  });
});
