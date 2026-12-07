import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import type { ComponentType } from "react";
import { parseVitalsSettings, vitalsSettingsRpc } from "../shared/vitals";
import { subscribeVitalsSettings } from "./use-vitals";

/** Own one sidebar registration; late reads cannot re-register after teardown. */
export function sidebarVisibility(register: () => (() => void) | void) {
  let disposed = false;
  let remove: (() => void) | undefined;
  return {
    set(visible: boolean) {
      if (disposed) return;
      if (visible && !remove) remove = register() ?? (() => {});
      if (!visible && remove) {
        remove();
        remove = undefined;
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      remove?.();
      remove = undefined;
    },
  };
}

export function contributeSidebar(
  client: PluginClientContext,
  Component: ComponentType<PluginSidebarItemProps>,
): () => void {
  const sidebar = sidebarVisibility(() =>
    client.addSidebarFooterItem({
      id: "host-vitals",
      title: "Host Vitals",
      Component,
    }),
  );

  // Register synchronously so Paseo's initial route resolution sees this sidebar item.
  sidebar.set(true);

  let disposed = false;
  let pending = false;
  let generation = 0;
  const unsubscribe = subscribeVitalsSettings((values) => {
    generation += 1;
    sidebar.set(values.showSidebar);
  });

  const refresh = async () => {
    if (disposed || pending) return;
    pending = true;
    const readGen = generation;
    try {
      const result = await client.rpc(vitalsSettingsRpc.read, {});
      if (!disposed && generation === readGen && result.status === "ready") {
        sidebar.set(parseVitalsSettings(result.values).showSidebar);
      }
    } catch {
      // Keep the current sidebar visibility across transient disconnects.
    } finally {
      pending = false;
    }
  };

  void refresh();
  const timer = setInterval(() => void refresh(), 5000);

  return () => {
    disposed = true;
    clearInterval(timer);
    unsubscribe();
    sidebar.dispose();
  };
}
