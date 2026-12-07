import type { PaseoApi } from "@getpaseo/client";
import {
  hostSnapshotSchema,
  type DiscoveredSshHost,
  type HostSample,
  type HostSnapshot,
  type VitalsSettings,
} from "../shared/vitals";
import { HISTORY_LENGTH, type CpuTimes } from "./sampler";
import { parseSshTarget, probeSshHost, type ParsedSshTarget } from "./ssh-probe";

const HOST_DISCOVERY_TTL_MS = 15_000;
const HTTP_POLL_TIMEOUT_MS = 2500;

interface ResolvedPeer {
  id: string;
  label: string;
  paseoServerId: string | null;
  source: "paseo-ssh" | "peer-ssh" | "peer-http";
  ssh?: ParsedSshTarget;
  httpUrl?: string;
  token?: string;
  configError?: string;
}

interface PeerRuntimeState {
  history: HostSample[];
  snapshot: HostSnapshot | null;
  previousCpu: CpuTimes | null;
  inFlight: Promise<void> | null;
  lastError: string | null;
  lastAttemptAt: number;
}

function normalizeHttpTelemetryUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    if (!url.pathname || url.pathname === "/") {
      url.pathname = "/vitals";
    }
    return url.toString();
  } catch {
    return null;
  }
}

function makeOfflineSnapshot(
  peer: ResolvedPeer,
  error: string,
  previous: HostSnapshot | null,
): HostSnapshot {
  const now = Date.now();
  if (previous) {
    return {
      ...previous,
      label: peer.label,
      paseoServerId: peer.paseoServerId,
      source: peer.source,
      status: "offline",
      error,
    };
  }
  return {
    id: peer.id,
    label: peer.label,
    paseoServerId: peer.paseoServerId,
    source: peer.source,
    status: "offline",
    error,
    hostname: peer.label,
    platform: "unknown",
    uptimeSeconds: 0,
    cpuCount: 0,
    cpuModel: "unknown",
    loadAverage: [0, 0, 0],
    memory: { totalBytes: 0, usedBytes: 0, cachedBytes: null, pressure: null },
    gpu: null,
    network: null,
    disks: [],
    topCpuProcesses: [],
    topMemoryProcesses: [],
    sampleIntervalMs: 4000,
    current: {
      at: now,
      cpuPercent: 0,
      memoryPercent: 0,
      gpuPercent: null,
      rxBytesPerSec: 0,
      txBytesPerSec: 0,
    },
    history: [],
    lastUpdatedAt: 0,
  };
}

export interface PeerManager {
  updateSettings(settings: VitalsSettings): void;
  syncPaseoHosts(paseo: PaseoApi, force?: boolean): Promise<void>;
  refreshAll(paseo?: PaseoApi): Promise<void>;
  readSnapshots(): HostSnapshot[];
  getDiscoveredSshHosts(): DiscoveredSshHost[];
  stop(): void;
}

export function createPeerManager(initialSettings: VitalsSettings): PeerManager {
  let settings = initialSettings;
  let discoveredSshHosts: DiscoveredSshHost[] = [];
  let lastDiscoveryAt = 0;
  let discoveryInFlight: Promise<void> | null = null;
  const states = new Map<string, PeerRuntimeState>();
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const resolvePeers = (): ResolvedPeer[] => {
    const resolved: ResolvedPeer[] = [];
    const seenSshKeys = new Set<string>();

    for (const peer of settings.peers) {
      if (!peer.enabled) continue;
      if (peer.kind === "ssh") {
        const parsed = parseSshTarget(peer.target);
        if (!parsed) {
          resolved.push({
            id: `peer:${peer.id}`,
            label: peer.label,
            paseoServerId: null,
            source: "peer-ssh",
            configError: "Invalid SSH target",
          });
          continue;
        }
        seenSshKeys.add(parsed.normalizedKey);
        resolved.push({
          id: `peer:${peer.id}`,
          label: peer.label,
          paseoServerId: null,
          source: "peer-ssh",
          ssh: parsed,
        });
      } else {
        const httpUrl = normalizeHttpTelemetryUrl(peer.target);
        if (!httpUrl) {
          resolved.push({
            id: `peer:${peer.id}`,
            label: peer.label,
            paseoServerId: null,
            source: "peer-http",
            configError: "Invalid HTTP(S) URL",
          });
          continue;
        }
        resolved.push({
          id: `peer:${peer.id}`,
          label: peer.label,
          paseoServerId: null,
          source: "peer-http",
          httpUrl,
          token: peer.token,
        });
      }
    }

    if (settings.autoDiscoverSshHosts) {
      for (const host of discoveredSshHosts) {
        if (!host.polling) continue;
        const parsed = parseSshTarget(host.target);
        if (!parsed || seenSshKeys.has(parsed.normalizedKey)) continue;
        seenSshKeys.add(parsed.normalizedKey);
        resolved.push({
          id: `paseo:${host.serverId ?? host.registrationId}`,
          label: host.label,
          paseoServerId: host.serverId,
          source: "paseo-ssh",
          ssh: parsed,
        });
      }
    }

    return resolved;
  };

  const getOrCreateState = (id: string): PeerRuntimeState => {
    let state = states.get(id);
    if (!state) {
      state = {
        history: [],
        snapshot: null,
        previousCpu: null,
        inFlight: null,
        lastError: null,
        lastAttemptAt: 0,
      };
      states.set(id, state);
    }
    return state;
  };

  const pollOne = async (peer: ResolvedPeer): Promise<void> => {
    if (stopped) return;
    const state = getOrCreateState(peer.id);
    if (state.inFlight) return state.inFlight;

    if (peer.configError) {
      state.lastError = peer.configError;
      state.snapshot = makeOfflineSnapshot(peer, peer.configError, state.snapshot);
      return;
    }

    const run = (async () => {
      const now = Date.now();
      state.lastAttemptAt = now;
      try {
        if (peer.ssh) {
          const probed = await probeSshHost(peer.ssh);
          let cpuPercent = probed.cpuPercent ?? 0;
          if (probed.cpuPercent === null && probed.linuxCpuTimes) {
            if (state.previousCpu) {
              const totalDelta = probed.linuxCpuTimes.total - state.previousCpu.total;
              const idleDelta = probed.linuxCpuTimes.idle - state.previousCpu.idle;
              cpuPercent =
                totalDelta > 0 ? Math.min(Math.max((1 - idleDelta / totalDelta) * 100, 0), 100) : 0;
            } else {
              cpuPercent = Math.min(
                Math.max((probed.loadAverage[0] / Math.max(probed.cpuCount, 1)) * 100, 0),
                100,
              );
            }
            state.previousCpu = probed.linuxCpuTimes;
          }

          const memoryPercent =
            probed.memory.totalBytes > 0
              ? (probed.memory.usedBytes / probed.memory.totalBytes) * 100
              : 0;
          const sample: HostSample = {
            at: now,
            cpuPercent,
            memoryPercent,
            gpuPercent: probed.gpu ? probed.gpu.devicePercent : null,
            rxBytesPerSec: 0,
            txBytesPerSec: 0,
          };
          state.history.push(sample);
          if (state.history.length > HISTORY_LENGTH) state.history.shift();

          state.lastError = null;
          state.snapshot = {
            id: peer.id,
            label: peer.label || probed.label,
            paseoServerId: peer.paseoServerId,
            source: peer.source,
            status: "online",
            error: null,
            hostname: probed.hostname,
            platform: probed.platform,
            uptimeSeconds: probed.uptimeSeconds,
            cpuCount: probed.cpuCount,
            cpuModel: probed.cpuModel,
            loadAverage: probed.loadAverage,
            memory: probed.memory,
            gpu: probed.gpu,
            network: null,
            disks: probed.disks,
            topCpuProcesses: probed.topCpuProcesses,
            topMemoryProcesses: probed.topMemoryProcesses,
            sampleIntervalMs: Math.max(settings.sampleIntervalMs, 4000),
            current: sample,
            history: [...state.history],
            lastUpdatedAt: now,
          };
          return;
        }

        if (peer.httpUrl) {
          const headers: Record<string, string> = { Accept: "application/json" };
          if (peer.token?.trim()) {
            headers.Authorization = `Bearer ${peer.token.trim()}`;
          }
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), HTTP_POLL_TIMEOUT_MS);
          let response: Response;
          try {
            response = await fetch(peer.httpUrl, {
              method: "GET",
              headers,
              signal: controller.signal,
            });
          } finally {
            clearTimeout(timer);
          }
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`);
          }
          const rawJson: unknown = await response.json();
          const parsed = hostSnapshotSchema.safeParse(rawJson);
          if (!parsed.success) {
            throw new Error("Invalid telemetry payload");
          }
          const remote = parsed.data;
          if (remote.history.length > 0) {
            state.history = remote.history.slice(-HISTORY_LENGTH);
          } else {
            state.history.push(remote.current);
            if (state.history.length > HISTORY_LENGTH) state.history.shift();
          }
          state.lastError = null;
          state.snapshot = {
            ...remote,
            id: peer.id,
            label: peer.label || remote.label,
            paseoServerId: peer.paseoServerId,
            source: "peer-http",
            status: "online",
            error: null,
            history: [...state.history],
            lastUpdatedAt: now,
          };
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const shortError = message.split("\n", 1)[0]?.trim() || "Unreachable";
        state.lastError = shortError;
        state.snapshot = makeOfflineSnapshot(peer, shortError, state.snapshot);
      }
    })().finally(() => {
      state.inFlight = null;
    });

    state.inFlight = run;
    return run;
  };

  const pollAll = async (): Promise<void> => {
    const peers = resolvePeers();
    const activeIds = new Set(peers.map((p) => p.id));
    for (const id of states.keys()) {
      if (!activeIds.has(id)) states.delete(id);
    }
    if (peers.length === 0) return;
    await Promise.allSettled(peers.map((peer) => pollOne(peer)));
  };

  const reconcileTimer = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (stopped) return;
    const peers = resolvePeers();
    if (peers.length === 0) return;
    const intervalMs = Math.max(settings.sampleIntervalMs, 4000);
    pollTimer = setInterval(() => {
      void pollAll();
    }, intervalMs);
  };

  reconcileTimer();

  return {
    updateSettings(next) {
      settings = next;
      discoveredSshHosts = discoveredSshHosts.map((host) => ({
        ...host,
        polling: settings.autoDiscoverSshHosts && host.paseoStatus !== "disabled",
      }));
      reconcileTimer();
      void pollAll();
    },

    async syncPaseoHosts(paseo, force = false) {
      const now = Date.now();
      if (!force && now - lastDiscoveryAt < HOST_DISCOVERY_TTL_MS) return;
      if (discoveryInFlight) return discoveryInFlight;

      discoveryInFlight = (async () => {
        try {
          const directory = await paseo.hosts.list();
          lastDiscoveryAt = Date.now();
          const sshHosts: DiscoveredSshHost[] = [];
          for (const host of directory.hosts) {
            if (!host.targetDescription.startsWith("ssh://")) continue;
            const label =
              host.label?.trim() ||
              host.targetDescription.replace(/^ssh:\/\//, "").replace(/\s*\(daemon port.*$/i, "");
            sshHosts.push({
              registrationId: host.registrationId,
              serverId: host.serverId,
              label,
              target: host.targetDescription,
              paseoStatus: host.status,
              polling: settings.autoDiscoverSshHosts && host.enabled && host.status !== "disabled",
            });
          }
          discoveredSshHosts = sshHosts;
          reconcileTimer();
          if (settings.autoDiscoverSshHosts && sshHosts.some((h) => h.polling)) {
            void pollAll();
          }
        } catch {
          // Ignore host discovery failures when daemon hosts API is unavailable.
        }
      })().finally(() => {
        discoveryInFlight = null;
      });

      return discoveryInFlight;
    },

    async refreshAll(paseo) {
      if (paseo) {
        await this.syncPaseoHosts(paseo, true);
      }
      await pollAll();
    },

    readSnapshots() {
      const peers = resolvePeers();
      return peers.map((peer) => {
        const state = getOrCreateState(peer.id);
        return (
          state.snapshot ??
          makeOfflineSnapshot(
            peer,
            peer.configError ?? state.lastError ?? "Waiting for first sample…",
            null,
          )
        );
      });
    },

    getDiscoveredSshHosts() {
      return discoveredSshHosts;
    },

    stop() {
      stopped = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      states.clear();
    },
  };
}
