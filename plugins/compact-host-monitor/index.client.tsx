import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { FleetScreen } from "./client/fleet-screen";
import { SettingsScreen } from "./client/settings-screen";
import { SidebarVitalsItem } from "./client/sidebar";
import { FLEET_SCREEN_ID, SETTINGS_SCREEN_ID } from "./shared/vitals";

export default function contribute(client: PluginClientContext) {
  const openSettings = () => {
    try {
      client.openSettings(SETTINGS_SCREEN_ID);
    } catch {
      // Ignore if host cannot open plugin settings screen directly.
    }
  };

  function FleetPage(props: PluginScreenProps) {
    return <FleetScreen {...props} onOpenSettings={openSettings} />;
  }

  const removeScreen = client.addScreen({
    id: FLEET_SCREEN_ID,
    title: "Host Fleet",
    Component: FleetPage,
  });

  const removeSidebar = client.addSidebarFooterItem({
    id: "host-vitals",
    title: "Host Vitals",
    Component: SidebarVitalsItem,
  });

  const removeSettings = client.addSettingsScreen({
    id: SETTINGS_SCREEN_ID,
    title: "Host Vitals",
    icon: "Activity",
    Component: SettingsScreen,
  });

  const removeCommand = client.addCommandCenterItem({
    id: "open-host-fleet",
    title: "Open Host Fleet",
    icon: "Server",
    keywords: ["host", "cpu", "ram", "gpu", "vitals", "monitor", "fleet"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: FLEET_SCREEN_ID });
    },
  });

  return () => {
    removeCommand();
    removeSettings();
    removeSidebar();
    removeScreen();
  };
}
