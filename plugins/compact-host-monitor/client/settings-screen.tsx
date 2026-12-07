import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Icon,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
  type SettingsInputHandle,
} from "@getpaseo/plugin/client/ui";
import { useRef, useState } from "react";
import { Pressable, Text, View, type PressableStateCallbackType } from "react-native";
import {
  hostVitalsSettings,
  parseVitalsSettings,
  type PeerConfig,
  type VitalsSettings,
} from "../shared/vitals";
import { StatusDot } from "./metrics";
import { useVitalsSnapshot } from "./use-vitals";

type HoverState = PressableStateCallbackType & { hovered?: boolean };

const SAMPLE_INTERVAL_OPTIONS = [
  { label: "1 second", value: "1000" },
  { label: "2 seconds (default)", value: "2000" },
  { label: "3 seconds", value: "3000" },
  { label: "5 seconds", value: "5000" },
] as const;

const PEER_KIND_OPTIONS = [
  { label: "SSH (non-interactive BatchMode)", value: "ssh" },
  { label: "HTTP JSON endpoint", value: "http" },
] as const;

const BIND_HOST_OPTIONS = [
  { label: "127.0.0.1 (Loopback only)", value: "127.0.0.1" },
  { label: "0.0.0.0 (LAN / Tailscale)", value: "0.0.0.0" },
] as const;

function generateRandomToken(): string {
  const bytes = new Uint8Array(18);
  const cryptoApi = (
    globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }
  ).crypto;
  if (cryptoApi?.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
}

function makePeerId(): string {
  return `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(hostVitalsSettings);
  const toast = useToast();
  const snapshotQuery = useVitalsSnapshot(4000);

  const [peerLabel, setPeerLabel] = useState("");
  const [peerKind, setPeerKind] = useState<"ssh" | "http">("ssh");
  const [peerTarget, setPeerTarget] = useState("");
  const [peerToken, setPeerToken] = useState("");

  const labelRef = useRef<SettingsInputHandle>(null);
  const targetRef = useRef<SettingsInputHandle>(null);
  const tokenRef = useRef<SettingsInputHandle>(null);
  const serverTokenRef = useRef<SettingsInputHandle>(null);

  const muted = { color: theme.colors.foregroundMuted, fontSize: 12 };

  if (settings.status === "loading") {
    return <Text style={muted}>Loading settings…</Text>;
  }

  if (settings.status !== "ready") {
    return (
      <SettingsSection title="Host Vitals">
        <SettingsCard>
          <SettingsRow label="Settings unavailable" hint={settings.error} />
          <SettingsAction label="Try again" actionLabel="Reload" onPress={settings.reload} />
          {settings.status === "invalid" ? (
            <SettingsAction
              label="Restore default settings"
              actionLabel="Reset"
              onPress={settings.reset}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>
    );
  }

  const values = parseVitalsSettings(settings.values);
  const patchSettings = async (patch: Partial<VitalsSettings>) => {
    const ok = await settings.save({ ...values, ...patch }, settings.revision);
    if (!ok && settings.saveError) {
      toast.error(settings.saveError);
    }
  };

  const handleAddPeer = async () => {
    const label = peerLabel.trim();
    const target = peerTarget.trim();
    if (!label || !target) {
      toast.error("Provide both a label and a target for the peer host.");
      return;
    }
    const nextPeer: PeerConfig = {
      id: makePeerId(),
      label,
      kind: peerKind,
      target,
      ...(peerKind === "http" && peerToken.trim() ? { token: peerToken.trim() } : {}),
      enabled: true,
    };
    const ok = await settings.save(
      { ...values, peers: [...values.peers, nextPeer] },
      settings.revision,
    );
    if (ok) {
      setPeerLabel("");
      setPeerTarget("");
      setPeerToken("");
      labelRef.current?.replaceText("");
      targetRef.current?.replaceText("");
      tokenRef.current?.replaceText("");
      toast.show(`Added peer "${label}"`, { variant: "success" });
    }
  };

  const togglePeer = (id: string, enabled: boolean) => {
    const nextPeers = values.peers.map((peer) => (peer.id === id ? { ...peer, enabled } : peer));
    void patchSettings({ peers: nextPeers });
  };

  const removePeer = (id: string) => {
    const nextPeers = values.peers.filter((peer) => peer.id !== id);
    void patchSettings({ peers: nextPeers });
  };

  const discovered = snapshotQuery.data?.discoveredSshHosts ?? [];
  const serverStatus = snapshotQuery.data?.telemetryServer;

  return (
    <View style={{ gap: 20 }}>
      <SettingsSection title="Sidebar & Popover">
        <SettingsCard>
          <SettingsSwitch
            label="Show GPU in sidebar"
            hint="Displays rootless Apple Silicon or NVIDIA GPU utilization in the sidebar footer when available."
            value={values.showGpuInSidebar}
            disabled={settings.saving}
            onValueChange={(showGpuInSidebar) => void patchSettings({ showGpuInSidebar })}
          />
          <SettingsSwitch
            label="Show disk in sidebar"
            hint="Displays root APFS container or local disk usage in the sidebar footer (drops automatically on narrow widths)."
            value={values.showDiskInSidebar}
            disabled={settings.saving}
            onValueChange={(showDiskInSidebar) => void patchSettings({ showDiskInSidebar })}
          />
          <SettingsSwitch
            label="Show top consumers in popover"
            hint="Lists the top 5 CPU and RAM processes in the Host Vitals popover."
            value={values.showTopProcesses}
            disabled={settings.saving}
            onValueChange={(showTopProcesses) => void patchSettings({ showTopProcesses })}
          />
          <SettingsSelect
            label="Sampling interval"
            hint="How often local CPU, RAM, and GPU counters are sampled."
            value={String(values.sampleIntervalMs)}
            options={SAMPLE_INTERVAL_OPTIONS}
            disabled={settings.saving}
            onValueChange={(val) => {
              const parsed = Number.parseInt(val, 10);
              if (Number.isFinite(parsed)) void patchSettings({ sampleIntervalMs: parsed });
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Multi-Host Peer Polling">
        <SettingsCard>
          <SettingsSwitch
            label="Auto-discover Paseo SSH hosts"
            hint="Polls ssh:// hosts registered in Paseo using non-interactive SSH (BatchMode=yes, ConnectTimeout=2). Never prompts for passwords."
            value={values.autoDiscoverSshHosts}
            disabled={settings.saving}
            onValueChange={(autoDiscoverSshHosts) => void patchSettings({ autoDiscoverSshHosts })}
          />
          {discovered.length > 0 ? (
            <SettingsRow
              label={`Discovered Paseo SSH hosts (${discovered.length})`}
              hint="Hosts discovered from this daemon's Paseo host directory."
            >
              <View style={{ gap: 4, alignItems: "flex-end" }}>
                {discovered.map((host) => (
                  <View
                    key={host.registrationId}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                  >
                    <StatusDot theme={theme} status={host.polling ? "online" : "idle"} size={6} />
                    <Text style={{ fontSize: 11.5, color: theme.colors.foreground }}>
                      {host.label}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: theme.colors.foregroundMuted }}>
                      ({host.polling ? "polling" : host.paseoStatus})
                    </Text>
                  </View>
                ))}
              </View>
            </SettingsRow>
          ) : null}
        </SettingsCard>

        {values.peers.length > 0 ? (
          <SettingsCard>
            {values.peers.map((peer) => (
              <View
                key={peer.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                  paddingVertical: 6,
                  paddingHorizontal: 10,
                }}
              >
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 13, fontWeight: "500", color: theme.colors.foreground }}
                  >
                    {peer.label}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={{ fontSize: 11, color: theme.colors.foregroundMuted }}
                  >
                    {peer.kind.toUpperCase()} · {peer.target}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${peer.enabled ? "Disable" : "Enable"} ${peer.label}`}
                  onPress={() => togglePeer(peer.id, !peer.enabled)}
                  style={({ hovered }: HoverState) => ({
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: hovered ? theme.colors.surface2 : theme.colors.surface0,
                  })}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      color: peer.enabled
                        ? theme.colors.statusSuccess
                        : theme.colors.foregroundMuted,
                    }}
                  >
                    {peer.enabled ? "Enabled" : "Paused"}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${peer.label}`}
                  onPress={() => removePeer(peer.id)}
                  style={({ hovered }: HoverState) => ({
                    padding: 6,
                    borderRadius: 6,
                    backgroundColor: hovered ? theme.colors.surface2 : undefined,
                  })}
                >
                  <Icon name="Trash2" size={14} color={theme.colors.statusDanger} />
                </Pressable>
              </View>
            ))}
          </SettingsCard>
        ) : null}

        <SettingsCard>
          <SettingsSelect
            label="Add peer connection type"
            value={peerKind}
            options={PEER_KIND_OPTIONS}
            onValueChange={(value) => setPeerKind(value === "http" ? "http" : "ssh")}
          />
          <SettingsInput
            ref={labelRef}
            label="Peer label"
            placeholder="Mac Mini"
            initialValue={peerLabel}
            onChangeText={setPeerLabel}
          />
          <SettingsInput
            ref={targetRef}
            label={peerKind === "ssh" ? "SSH target" : "Telemetry URL"}
            hint={
              peerKind === "ssh"
                ? "e.g. ssh://user@macmini.local or macmini"
                : "e.g. http://100.x.y.z:7474/vitals"
            }
            placeholder={
              peerKind === "ssh" ? "ssh://user@macmini.local" : "http://macmini.local:7474/vitals"
            }
            initialValue={peerTarget}
            onChangeText={setPeerTarget}
          />
          {peerKind === "http" ? (
            <SettingsInput
              ref={tokenRef}
              label="Bearer token"
              hint="Must match the peer daemon's telemetry HTTP server token."
              placeholder="Optional bearer token"
              initialValue={peerToken}
              secureTextEntry
              onChangeText={setPeerToken}
            />
          ) : null}
          <SettingsAction
            label="Add remote peer"
            actionLabel="Add peer"
            disabled={settings.saving}
            onPress={() => void handleAddPeer()}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="LAN / Tailscale Telemetry Server (Optional)">
        <SettingsCard>
          <SettingsSwitch
            label="Enable JSON telemetry HTTP server"
            hint="Strictly off by default. When enabled with a bearer token, exposes read-only /vitals JSON for peer Paseo instances."
            value={values.telemetryServerEnabled}
            disabled={settings.saving}
            onValueChange={(telemetryServerEnabled) => {
              if (telemetryServerEnabled && !values.telemetryServerToken.trim()) {
                const token = generateRandomToken();
                serverTokenRef.current?.replaceText(token);
                void patchSettings({ telemetryServerEnabled: true, telemetryServerToken: token });
              } else {
                void patchSettings({ telemetryServerEnabled });
              }
            }}
          />
          <SettingsSelect
            label="Listen address"
            hint="Use 0.0.0.0 only when protected by a strong bearer token on a trusted LAN or Tailscale."
            value={values.telemetryServerHost === "0.0.0.0" ? "0.0.0.0" : "127.0.0.1"}
            options={BIND_HOST_OPTIONS}
            disabled={settings.saving}
            onValueChange={(telemetryServerHost) => void patchSettings({ telemetryServerHost })}
          />
          <SettingsInput
            label="Port"
            hint="TCP port between 1024 and 65535 (default 7474)."
            initialValue={String(values.telemetryServerPort)}
            disabled={settings.saving}
            onChangeText={(text) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isInteger(parsed) && parsed >= 1024 && parsed <= 65535) {
                void patchSettings({ telemetryServerPort: parsed });
              }
            }}
          />
          <SettingsInput
            ref={serverTokenRef}
            label="Bearer token"
            hint="Required when the telemetry server is enabled."
            initialValue={values.telemetryServerToken}
            secureTextEntry
            disabled={settings.saving}
            onChangeText={(telemetryServerToken) => void patchSettings({ telemetryServerToken })}
          />
          <SettingsAction
            label="Rotate bearer token"
            actionLabel="Generate token"
            disabled={settings.saving}
            onPress={() => {
              const token = generateRandomToken();
              serverTokenRef.current?.replaceText(token);
              void patchSettings({ telemetryServerToken: token });
              toast.show("Generated new telemetry bearer token", { variant: "info" });
            }}
          />
          {serverStatus ? (
            <SettingsRow
              label="Server status"
              hint={formatServerStatusHint(serverStatus)}
              error={serverStatus.error}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>

      {settings.saveError ? (
        <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{settings.saveError}</Text>
      ) : null}
    </View>
  );
}

function formatServerStatusHint(status: {
  running: boolean;
  url: string | null;
  error: string | null;
}): string {
  if (status.error) return status.error;
  if (status.running) return `Listening at ${status.url}`;
  return "Stopped";
}
