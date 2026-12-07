import v8 from "node:v8";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { readHostIdentity } from "./server/identity";
import { startLocalSampler } from "./server/sampler";
import {
  DEFAULT_VITALS_SETTINGS,
  hostIdentityRpc,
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

  const applySettings = (next: VitalsSettings) => {
    activeSettings = next;
    sampler.setIntervalMs(next.sampleIntervalMs);
  };

  void (async () => {
    try {
      const state = await settingsStore.read();
      if (state.status === "ready") {
        applySettings(parseVitalsSettings(state.values));
      }
    } catch {
      // Initial settings read falls back to defaults until a valid document is saved.
    }
  })();

  const unsubscribeSettings = settingsStore.subscribe((state) => {
    if (state.status === "ready") {
      applySettings(parseVitalsSettings(state.values));
    }
  });

  server.handle(hostIdentityRpc, () => ({
    serverId: readHostIdentity(),
    protocol: 1 as const,
  }));

  server.handle(vitalsSnapshotRpc, async () => ({
    host: await sampler.read(),
  }));

  server.handle(refreshVitalsRpc, async () => {
    await sampler.refreshNow();
    return { ok: true };
  });

  return () => {
    unsubscribeSettings();
    sampler.stop();
  };
}
