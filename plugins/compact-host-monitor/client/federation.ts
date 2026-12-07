import type { PluginClientContext } from "@getpaseo/plugin/client";
import { hostIdentityRpc } from "../shared/vitals";

export type HostRpc = PluginClientContext["rpc"];

export interface FederatedEndpoint {
  rpc: HostRpc;
  generation: number;
}

export interface FederatedHostEntry extends FederatedEndpoint {
  serverId: string;
}

export interface HostFederation {
  subscribe(listener: () => void): () => void;
  snapshot(): number;
  get(id: string): FederatedEndpoint | undefined;
  list(): FederatedHostEntry[];
  register(id: string, rpc: HostRpc): () => void;
}

/** Shared client-realm registry mapping each Paseo server ID to its live RPC bridge. */
export function createFederation(): HostFederation {
  const endpoints = new Map<string, FederatedEndpoint>();
  const listeners = new Set<() => void>();
  let revision = 0;

  const notify = () => {
    revision += 1;
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => revision,
    get: (id: string) => endpoints.get(id),
    list: () =>
      [...endpoints.entries()].map(([serverId, endpoint]) => ({
        serverId,
        ...endpoint,
      })),
    register(id: string, rpc: HostRpc) {
      const endpoint: FederatedEndpoint = { rpc, generation: revision + 1 };
      endpoints.set(id, endpoint);
      notify();
      return () => {
        // Reloads can mount the replacement before the previous instance tears down.
        if (endpoints.get(id) === endpoint) {
          endpoints.delete(id);
          notify();
        }
      };
    },
  };
}

const registryKey = Symbol.for("paseo-suite.host-monitor.federation.v1");
const realm = globalThis as typeof globalThis & {
  [registryKey]?: HostFederation;
};

export const federation: HostFederation = (realm[registryKey] ??= createFederation());

export function registerHost(
  client: Pick<PluginClientContext, "rpc">,
  target: HostFederation = federation,
): () => void {
  let disposed = false;
  let pending = false;
  let unregister: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined;

  const identify = async () => {
    if (disposed || pending || unregister) return;
    pending = true;
    try {
      const identity = await client.rpc(hostIdentityRpc, {});
      if (!disposed) {
        if (timer !== undefined) {
          clearInterval(timer);
          timer = undefined;
        }
        unregister = target.register(identity.serverId, (contract, input) =>
          client.rpc(contract, input),
        );
      }
    } catch {
      // Daemon catalog loading can precede plugin RPC readiness; keep retrying every 5s.
    } finally {
      pending = false;
    }
  };

  void identify();
  timer = setInterval(() => {
    void identify();
  }, 5000);

  return () => {
    disposed = true;
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
    unregister?.();
    unregister = undefined;
  };
}
