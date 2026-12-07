import { afterEach, describe, expect, it, vi } from "vitest";
import { createFederation, registerHost, type HostRpc } from "../client/federation";
import { buildFleetEntries } from "../client/use-vitals";
import {
  DEFAULT_VITALS_SETTINGS,
  hostIdentityRpc,
  parseVitalsSettings,
  refreshVitalsRpc,
  vitalsSettingsSchema,
  vitalsSnapshotRpc,
  type HostSnapshot,
} from "../shared/vitals";

function makeRpc(tag: string): HostRpc {
  return (async () => ({ tag })) as unknown as HostRpc;
}

function makeSnapshot(serverId: string, label: string): HostSnapshot {
  return {
    id: serverId,
    label,
    paseoServerId: serverId,
    status: "online",
    error: null,
    hostname: `${label}.local`,
    platform: "Darwin 24.0.0",
    uptimeSeconds: 3600,
    cpuCount: 10,
    cpuModel: "Apple M4",
    loadAverage: [1.1, 1.0, 0.9],
    memory: { totalBytes: 16_000, usedBytes: 8_000, cachedBytes: 2_000, pressure: "normal" },
    gpu: null,
    network: { rxTotalBytes: 100, txTotalBytes: 50 },
    disks: [],
    sampleIntervalMs: 2000,
    current: {
      at: 1000,
      cpuPercent: 12,
      memoryPercent: 50,
      gpuPercent: null,
      rxBytesPerSec: 10,
      txBytesPerSec: 5,
    },
    history: [],
    lastUpdatedAt: 1000,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("createFederation", () => {
  it("tracks revisions, listeners, and reload generation replacement safely", () => {
    const fed = createFederation();
    const notifications: number[] = [];
    const unsubscribe = fed.subscribe(() => notifications.push(fed.snapshot()));

    expect(fed.snapshot()).toBe(0);
    expect(fed.list()).toEqual([]);
    expect(fed.get("srv-mac")).toBeUndefined();

    const rpcV1 = makeRpc("v1");
    const unregisterV1 = fed.register("srv-mac", rpcV1);
    expect(fed.snapshot()).toBe(1);
    expect(fed.get("srv-mac")).toEqual({ rpc: rpcV1, generation: 1 });
    expect(fed.list()).toEqual([{ serverId: "srv-mac", rpc: rpcV1, generation: 1 }]);

    // Simulate reload where the new installation mounts before the old one disposes.
    const rpcV2 = makeRpc("v2");
    const unregisterV2 = fed.register("srv-mac", rpcV2);
    expect(fed.snapshot()).toBe(2);
    expect(fed.get("srv-mac")).toEqual({ rpc: rpcV2, generation: 2 });

    unregisterV1();
    expect(fed.get("srv-mac")?.rpc).toBe(rpcV2);
    expect(fed.snapshot()).toBe(2);

    unregisterV2();
    expect(fed.get("srv-mac")).toBeUndefined();
    expect(fed.snapshot()).toBe(3);

    // Double dispose is idempotent and does not notify again.
    unregisterV2();
    expect(notifications).toEqual([1, 2, 3]);
    unsubscribe();
  });
});

describe("registerHost", () => {
  it("retries identity RPC every 5s until registered, then stops retrying", async () => {
    vi.useFakeTimers();
    const fed = createFederation();
    let attempts = 0;

    const client = {
      async rpc() {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("daemon starting");
        }
        return { serverId: "srv-mini", protocol: 1 as const };
      },
    };

    const cleanup = registerHost(client as unknown as { rpc: HostRpc }, fed);
    await vi.advanceTimersByTimeAsync(0);
    expect(attempts).toBe(1);
    expect(fed.get("srv-mini")).toBeUndefined();

    await vi.advanceTimersByTimeAsync(5000);
    expect(attempts).toBe(2);
    expect(fed.get("srv-mini")).toBeUndefined();

    await vi.advanceTimersByTimeAsync(5000);
    expect(attempts).toBe(3);
    expect(fed.get("srv-mini")?.generation).toBe(1);

    await vi.advanceTimersByTimeAsync(15_000);
    expect(attempts).toBe(3);

    cleanup();
    expect(fed.get("srv-mini")).toBeUndefined();
  });

  it("does not register if disposed while identity RPC is in flight", async () => {
    const fed = createFederation();
    let resolveIdentity!: (value: { serverId: string; protocol: 1 }) => void;

    const client = {
      rpc: () =>
        new Promise<{ serverId: string; protocol: 1 }>((resolve) => {
          resolveIdentity = resolve;
        }),
    };

    const cleanup = registerHost(client as unknown as { rpc: HostRpc }, fed);
    cleanup();
    resolveIdentity({ serverId: "srv-late", protocol: 1 });
    await Promise.resolve();
    await Promise.resolve();

    expect(fed.get("srv-late")).toBeUndefined();
  });
});

describe("vitalsSettingsSchema v1 compatibility and RPC contracts", () => {
  it("upgrades legacy v1 settings JSON and recovers invalid values via .catch()", () => {
    expect(vitalsSettingsSchema.parse({})).toEqual({
      showSidebar: true,
      showGpuInSidebar: true,
      showDiskInSidebar: true,
      sampleIntervalMs: 2000,
    });

    const legacyV1 = {
      showGpuInSidebar: false,
      showDiskInSidebar: true,
      showTopProcesses: true,
      sampleIntervalMs: 5000,
      autoDiscoverSshHosts: true,
      peers: [{ id: "1", label: "Mini", kind: "ssh", target: "ssh://mini", enabled: true }],
      telemetryServerEnabled: true,
      telemetryServerHost: "0.0.0.0",
      telemetryServerPort: 7474,
      telemetryServerToken: "secret-token",
    };

    expect(vitalsSettingsSchema.parse(legacyV1)).toEqual({
      showSidebar: true,
      showGpuInSidebar: false,
      showDiskInSidebar: true,
      sampleIntervalMs: 5000,
    });

    const corruptV1 = {
      showSidebar: "yes",
      showGpuInSidebar: 1,
      showDiskInSidebar: null,
      sampleIntervalMs: 500,
    };
    expect(vitalsSettingsSchema.parse(corruptV1)).toEqual(DEFAULT_VITALS_SETTINGS);
    expect(parseVitalsSettings(null)).toEqual(DEFAULT_VITALS_SETTINGS);
    expect(parseVitalsSettings("not-an-object")).toEqual(DEFAULT_VITALS_SETTINGS);
  });

  it("rejects malformed RPC contracts", () => {
    expect(hostIdentityRpc.output.safeParse({ serverId: "srv-1", protocol: 2 }).success).toBe(
      false,
    );
    expect(vitalsSnapshotRpc.output.safeParse({ host: { id: "bad" } }).success).toBe(false);
    expect(refreshVitalsRpc.output.safeParse({ ok: "yes" }).success).toBe(false);
  });
});

describe("buildFleetEntries", () => {
  it("merges federated and unconfigured hosts without duplicating currentHostId", () => {
    const macSnap = makeSnapshot("srv-mac", "Mac.lan");
    const miniSnap = makeSnapshot("srv-mini", "Mac-mini.lan");

    const entries = buildFleetEntries({
      paseoHosts: [
        { serverId: "srv-mini", label: "Mac-mini.lan", status: "online" },
        { serverId: "srv-mac", label: "Mac.lan", status: "online" },
        { serverId: "srv-linux", label: "Linux.lan", status: "online" },
        { serverId: "srv-down", label: "Old-box", status: "offline" },
      ],
      currentHostId: "srv-mac",
      currentHostLabel: "Mac.lan",
      federatedIds: new Set(["srv-mac", "srv-mini"]),
      snapshots: new Map([
        ["srv-mac", { snapshot: macSnap, error: null }],
        ["srv-mini", { snapshot: miniSnap, error: null }],
      ]),
      agentCounts: new Map([["srv-mac", { activeAgents: 2, totalAgents: 5, attentionAgents: 1 }]]),
    });

    expect(entries.map((e) => [e.id, e.telemetryStatus])).toEqual([
      ["srv-mac", "online"],
      ["srv-mini", "online"],
      ["srv-linux", "install-needed"],
      ["srv-down", "offline"],
    ]);
    expect(entries[0]?.activeAgents).toBe(2);
    expect(entries[0]?.attentionAgents).toBe(1);
  });
});
