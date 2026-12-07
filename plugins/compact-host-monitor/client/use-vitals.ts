import {
  getPaseoClient,
  useHosts,
  useRpc,
  useSettings,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import {
  DEFAULT_VITALS_SETTINGS,
  hostVitalsSettings,
  parseVitalsSettings,
  refreshVitalsRpc,
  vitalsSnapshotRpc,
  type HostSnapshot,
  type VitalsSettings,
} from "../shared/vitals";

export interface AgentCounts {
  activeAgents: number;
  totalAgents: number;
  attentionAgents: number;
}

export interface UnifiedHostEntry {
  id: string;
  label: string;
  hostname: string;
  source: HostSnapshot["source"] | "paseo-only";
  telemetryStatus: HostSnapshot["status"] | "unconfigured";
  paseoStatus: PluginHostSummary["status"] | null;
  paseoServerId: string | null;
  activeAgents: number | null;
  totalAgents: number | null;
  attentionAgents: number;
  snapshot: HostSnapshot | null;
  error: string | null;
}

export function useVitalsSettingsValues(): VitalsSettings {
  const settings = useSettings(hostVitalsSettings);
  return useMemo(() => {
    if (settings.status !== "ready") return DEFAULT_VITALS_SETTINGS;
    return parseVitalsSettings(settings.values);
  }, [settings]);
}

export function useVitalsSnapshot(pollMs = 2000) {
  const getSnapshot = useRpc(vitalsSnapshotRpc);
  return useQuery({
    queryKey: ["compact-host-vitals"],
    queryFn: () => getSnapshot({}),
    refetchInterval: pollMs,
  });
}

export function useRefreshVitals() {
  const queryClient = useQueryClient();
  const refresh = useRpc(refreshVitalsRpc);
  return useMutation({
    mutationFn: () => refresh({}),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["compact-host-vitals"] });
      void queryClient.invalidateQueries({ queryKey: ["compact-host-agents"] });
    },
  });
}

function normalizeName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\.local$/i, "");
}

function matchPaseoHost(
  snapshot: HostSnapshot,
  paseoHosts: readonly PluginHostSummary[],
  usedServerIds: Set<string>,
): PluginHostSummary | null {
  if (snapshot.paseoServerId) {
    const exact = paseoHosts.find(
      (h) => h.serverId === snapshot.paseoServerId && !usedServerIds.has(h.serverId),
    );
    if (exact) return exact;
  }

  const labelNorm = normalizeName(snapshot.label);
  const hostNorm = normalizeName(snapshot.hostname);
  for (const h of paseoHosts) {
    if (usedServerIds.has(h.serverId)) continue;
    const hNorm = normalizeName(h.label);
    if (
      hNorm === labelNorm ||
      hNorm === hostNorm ||
      (hostNorm.length > 2 && hNorm.includes(hostNorm)) ||
      (hNorm.length > 2 && hostNorm.includes(hNorm))
    ) {
      return h;
    }
  }
  return null;
}

export function useHostAgentCounts(enabled: boolean): ReadonlyMap<string, AgentCounts> {
  const hosts = useHosts();
  const onlineIds = hosts
    .filter((host) => host.status === "online")
    .map((host) => host.serverId)
    .sort();
  const onlineKey = onlineIds.join(",");

  const { data } = useQuery({
    queryKey: ["compact-host-agents", onlineKey],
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
              const status = item.agent.status;
              if (status === "running" || status === "initializing") {
                activeAgents += 1;
              }
              if (item.agent.requiresAttention) {
                attentionAgents += 1;
              }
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
      const map: Record<string, AgentCounts> = {};
      for (const pair of entries) {
        if (pair) map[pair[0]] = pair[1];
      }
      return map;
    },
  });

  return useMemo(() => {
    const map = new Map<string, AgentCounts>();
    if (data) {
      for (const [key, val] of Object.entries(data)) {
        map.set(key, val);
      }
    }
    return map;
  }, [data]);
}

export function useUnifiedFleet({
  currentHostId,
  pollMs,
  includeAgents,
}: {
  currentHostId: string;
  pollMs: number;
  includeAgents: boolean;
}) {
  const paseoHosts = useHosts();
  const vitalsQuery = useVitalsSnapshot(pollMs);
  const agentCounts = useHostAgentCounts(includeAgents);

  const entries = useMemo<UnifiedHostEntry[]>(() => {
    const data = vitalsQuery.data;
    if (!data) return [];

    const usedServerIds = new Set<string>();
    const list: UnifiedHostEntry[] = [];

    const localPaseo = paseoHosts.find((h) => h.serverId === currentHostId) ?? null;
    if (localPaseo) usedServerIds.add(localPaseo.serverId);
    const localAgents = agentCounts.get(currentHostId) ?? null;

    list.push({
      id: data.local.id,
      label: localPaseo?.label || data.local.label,
      hostname: data.local.hostname,
      source: "local",
      telemetryStatus: data.local.status,
      paseoStatus: localPaseo?.status ?? "online",
      paseoServerId: currentHostId,
      activeAgents: localAgents?.activeAgents ?? null,
      totalAgents: localAgents?.totalAgents ?? null,
      attentionAgents: localAgents?.attentionAgents ?? 0,
      snapshot: data.local,
      error: data.local.error,
    });

    for (const peer of data.peers) {
      const matched = matchPaseoHost(peer, paseoHosts, usedServerIds);
      if (matched) usedServerIds.add(matched.serverId);
      const agents = matched ? (agentCounts.get(matched.serverId) ?? null) : null;
      list.push({
        id: peer.id,
        label: peer.label || matched?.label || peer.hostname,
        hostname: peer.hostname,
        source: peer.source,
        telemetryStatus: peer.status,
        paseoStatus: matched?.status ?? null,
        paseoServerId: matched?.serverId ?? peer.paseoServerId,
        activeAgents: agents?.activeAgents ?? null,
        totalAgents: agents?.totalAgents ?? null,
        attentionAgents: agents?.attentionAgents ?? 0,
        snapshot: peer,
        error: peer.error,
      });
    }

    for (const host of paseoHosts) {
      if (usedServerIds.has(host.serverId)) continue;
      const agents = agentCounts.get(host.serverId) ?? null;
      list.push({
        id: `paseo-host:${host.serverId}`,
        label: host.label,
        hostname: host.label,
        source: "paseo-only",
        telemetryStatus: "unconfigured",
        paseoStatus: host.status,
        paseoServerId: host.serverId,
        activeAgents: agents?.activeAgents ?? null,
        totalAgents: agents?.totalAgents ?? null,
        attentionAgents: agents?.attentionAgents ?? 0,
        snapshot: null,
        error: null,
      });
    }

    return list;
  }, [vitalsQuery.data, paseoHosts, agentCounts, currentHostId]);

  return {
    entries,
    paseoHosts,
    vitalsQuery,
  };
}
