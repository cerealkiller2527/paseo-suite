import v8 from "node:v8";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createTelemetryHttpServer } from "./server/http-server";
import { createPeerManager } from "./server/peers";
import { startLocalSampler } from "./server/sampler";
import {
  DEFAULT_VITALS_SETTINGS,
  hostVitalsSettings,
  parseVitalsSettings,
  refreshVitalsRpc,
  vitalsSnapshotRpc,
  type VitalsSettings,
} from "./shared/vitals";

// Keep V8 from spawning a Maglev worker compile over @getpaseo/protocol's generated validator.
v8.setFlagsFromString("--no-maglev");

export default function contribute(server: PluginServerContext) {
  let activeSettings: VitalsSettings = DEFAULT_VITALS_SETTINGS;
  const settingsStore = server.registerSettings(hostVitalsSettings);
  const sampler = startLocalSampler(activeSettings.sampleIntervalMs);
  const peerManager = createPeerManager(activeSettings);
  const httpServer = createTelemetryHttpServer(() => sampler.readCurrentSync());

  const applySettings = (next: VitalsSettings) => {
    activeSettings = next;
    sampler.setIntervalMs(next.sampleIntervalMs);
    peerManager.updateSettings(next);
    void httpServer.reconcile(next);
  };

  void settingsStore
    .read()
    .then((state) => {
      if (state.status === "ready") {
        applySettings(parseVitalsSettings(state.values));
      }
    })
    .catch(() => {});

  const unsubscribeSettings = settingsStore.subscribe((state) => {
    if (state.status === "ready") {
      applySettings(parseVitalsSettings(state.values));
    }
  });

  server.handle(vitalsSnapshotRpc, async (_input, context) => {
    await peerManager.syncPaseoHosts(context.paseo);
    const local = await sampler.read();
    return {
      local,
      peers: peerManager.readSnapshots(),
      discoveredSshHosts: peerManager.getDiscoveredSshHosts(),
      telemetryServer: httpServer.status(),
    };
  });

  server.handle(refreshVitalsRpc, async (_input, context) => {
    await Promise.all([sampler.refreshNow(), peerManager.refreshAll(context.paseo)]);
    return { ok: true };
  });

  return async () => {
    unsubscribeSettings();
    sampler.stop();
    peerManager.stop();
    await httpServer.stop();
  };
}
