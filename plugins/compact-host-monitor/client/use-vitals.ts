import {
  getPaseoClient,
  useHosts,
  useRpc,
  useSettings,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useSyncExternalStore } from "react";
import {
  DEFAULT_VITALS_SETTINGS,
  hostVitalsSettings,
  parseVitalsSettings,
  refreshVitalsRpc,
  vitalsSnapshotRpc,
  type HostSnapshot,
  type VitalsSettings,
} from "../shared/vitals";
import { federation } from "./federation";

export interface AgentCounts {
  activeAgents: number;
  totalAgents: number;
  attentionAgents: number;
}

export type TelemetryStatus = HostSnapshot["status"] | "install-needed";

export interface UnifiedHostEntry {
  id: string;
  label: string;
  hostname: string;
  telemetryStatus: TelemetryStatus;
  paseoStatus: PluginHostSummary["status"] | null;
  paseoServerId: string;
  activeAgents: number | null;
  totalAgents: number | null;
  attentionAgents: number;
  snapshot: HostSnapshot | null;
  error: string | null;
}

export interface HostSnapshotResult {
  snapshot: HostSnapshot | null;
  error: string | null;
}

const settingsListeners = new Set<(values: VitalsSettings) => void>();

export function subscribeVitalsSettings(listener: (values: VitalsSettings) => void): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export function notifyVitalsSettings(values: VitalsSettings): void {
  for (const listener of settingsListeners) {
    listener(values);
  }
}

export function useVitalsSettingsValues(): VitalsSettings {
  const settings = useSettings(hostVitalsSettings);
  return useMemo(() => {
    if (settings.status !== "ready") return DEFAULT_VITALS_SETTINGS;
    return parseVitalsSettings(settings.values);
  }, [settings]);
}

function collectUniqueHosts(
  paseoHosts: readonly PluginHostSummary[],
  currentHostId: string,
  currentHostLabel?: string,
  extraIds: readonly string[] = [],
): PluginHostSummary[] {
  const byId = new Map<string, PluginHostSummary>();
  for (const host of paseoHosts) {
    if (!byId.has(host.serverId)) byId.set(host.serverId, host);
  }
  if (!byId.has(currentHostId)) {
    byId.set(currentHostId, {
      serverId: currentHostId,
      label: currentHostLabel || currentHostId,
      status: "online",
    });
  }
  for (const serverId of extraIds) {
    if (!byId.has(serverId)) {
      byId.set(serverId, { serverId, label: serverId, status: "online" });
    }
  }
  const current = byId.get(currentHostId);
  const rest = [...byId.values()].filter((host) => host.serverId !== currentHostId);
  return current ? [current, ...rest] : rest;
}

export function buildFleetEntries(input: {
  paseoHosts: readonly PluginHostSummary[];
  currentHostId: string;
  currentHostLabel?: string;
  federatedIds: ReadonlySet<string>;
  snapshots: ReadonlyMap<string, HostSnapshotResult>;
  agentCounts: ReadonlyMap<string, AgentCounts>;
}): UnifiedHostEntry[] {
  const hosts = collectUniqueHosts(input.paseoHosts, input.currentHostId, input.currentHostLabel, [
    ...input.federatedIds,
  ]);

  return hosts.map((host) => {
    const result = input.snapshots.get(host.serverId);
    const snapshot = result?.snapshot ?? null;
    const error = result?.error ?? snapshot?.error ?? null;
    const agents = input.agentCounts.get(host.serverId) ?? null;

    let telemetryStatus: TelemetryStatus = "offline";
    if (snapshot) telemetryStatus = snapshot.status;
    else if (error || host.status !== "online") telemetryStatus = "offline";
    else if (!input.federatedIds.has(host.serverId) && host.serverId !== input.currentHostId) {
      telemetryStatus = "install-needed";
    } else telemetryStatus = "online";

    const label = host.label || snapshot?.label || host.serverId;
    return {
      id: host.serverId,
      label,
      hostname: snapshot?.hostname || label,
      telemetryStatus,
      paseoStatus: host.status,
      paseoServerId: host.serverId,
      activeAgents: agents?.activeAgents ?? null,
      totalAgents: agents?.totalAgents ?? null,
      attentionAgents: agents?.attentionAgents ?? 0,
      snapshot,
      error,
    };
  });
}

function useHostAgentCounts(enabled: boolean): ReadonlyMap<string, AgentCounts> {
  const hosts = useHosts();
  const onlineIds = hosts
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .toSorted();

  const { data } = useQuery({
    queryKey: ["compact-host-agents", onlineIds.join(",")],
    enabled: enabled && onlineIds.length > 0,
    refetchInterval: 4000,
    queryFn: async () => {
      const entries = await Promise.all(
        onlineIds.map(async (serverId): Promise<[string, AgentCounts] | null> => {
          try {
            const result = await getPaseoClient(serverId).agents.list({
              filter: { includeArchived: false, includeBackground: false },
            });
            let activeAgents = 0;
            let attentionAgents = 0;
            for (const item of result.entries) {
              if (item.agent.status === "running" || item.agent.status === "initializing") {
                activeAgents += 1;
              }
              if (item.agent.requiresAttention) attentionAgents += 1;
            }
            return [
              serverId,
              { activeAgents, totalAgents: result.entries.length, attentionAgents },
            ];
          } catch {
            return null;
          }
        }),
      );
      return new Map(entries.filter((pair): pair is [string, AgentCounts] => pair !== null));
    },
  });

  return useMemo(() => data ?? new Map<string, AgentCounts>(), [data]);
}

export function useUnifiedFleet({
  currentHostId,
  currentHostLabel,
  pollMs,
  includeAgents,
}: {
  currentHostId: string;
  currentHostLabel?: string;
  pollMs: number;
  includeAgents: boolean;
}) {
  const paseoHosts = useHosts();
  useSyncExternalStore(federation.subscribe, federation.snapshot, federation.snapshot);
  const localSnapshotRpc = useRpc(vitalsSnapshotRpc);
  const agentCounts = useHostAgentCounts(includeAgents);

  const federatedKey = federation
    .list()
    .map((entry) => entry.serverId)
    .toSorted()
    .join(",");
  const federatedIds = useMemo(
    () => new Set(federatedKey.length > 0 ? federatedKey.split(",") : []),
    [federatedKey],
  );
  const uniqueHosts = collectUniqueHosts(paseoHosts, currentHostId, currentHostLabel, [
    ...federatedIds,
  ]);
  const queryTargets = uniqueHosts
    .filter(
      (host) =>
        (host.status === "online" && federatedIds.has(host.serverId)) ||
        host.serverId === currentHostId,
    )
    .map((host) => {
      const endpoint = federation.get(host.serverId);
      return { serverId: host.serverId, endpoint, generation: endpoint?.generation ?? 0 };
    })
    .toSorted((a, b) => a.serverId.localeCompare(b.serverId));

  const targetKey = queryTargets.map((t) => `${t.serverId}:${t.generation}`).join(",");

  const vitalsQuery = useQuery({
    queryKey: ["compact-host-vitals", currentHostId, targetKey],
    refetchInterval: pollMs,
    placeholderData: (previous) => previous,
    queryFn: async () => {
      const pairs = await Promise.all(
        queryTargets.map(async (target): Promise<[string, HostSnapshotResult]> => {
          try {
            const payload = target.endpoint
              ? await target.endpoint.rpc(vitalsSnapshotRpc, {})
              : await localSnapshotRpc({});
            return [target.serverId, { snapshot: payload.host, error: null }];
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            return [
              target.serverId,
              { snapshot: null, error: msg.split("\n", 1)[0]?.trim() || "Telemetry unavailable" },
            ];
          }
        }),
      );
      return new Map(pairs);
    },
  });

  const entries = useMemo(
    () =>
      buildFleetEntries({
        paseoHosts,
        currentHostId,
        currentHostLabel,
        federatedIds,
        snapshots: vitalsQuery.data ?? new Map<string, HostSnapshotResult>(),
        agentCounts,
      }),
    [vitalsQuery.data, paseoHosts, currentHostId, currentHostLabel, federatedIds, agentCounts],
  );

  return { entries, paseoHosts, vitalsQuery };
}

export function useRefreshVitals(currentHostId: string) {
  const queryClient = useQueryClient();
  const paseoHosts = useHosts();
  const localRefreshRpc = useRpc(refreshVitalsRpc);

  return useMutation({
    mutationFn: async () => {
      const onlineIds = new Set(
        paseoHosts.filter((host) => host.status === "online").map((host) => host.serverId),
      );
      onlineIds.add(currentHostId);

      const calls = [...onlineIds]
        .map((serverId) => {
          const endpoint = federation.get(serverId);
          if (endpoint) return endpoint.rpc(refreshVitalsRpc, {});
          if (serverId === currentHostId) return localRefreshRpc({});
          return null;
        })
        .filter((call): call is Promise<{ ok: boolean }> => call !== null);

      const results = await Promise.allSettled(calls);
      await queryClient.invalidateQueries({ queryKey: ["compact-host-vitals"] });
      await queryClient.invalidateQueries({ queryKey: ["compact-host-agents"] });
      const failed = results.find(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      );
      if (failed) {
        throw failed.reason instanceof Error
          ? failed.reason
          : new Error("Failed to refresh one or more hosts");
      }
    },
  });
}
