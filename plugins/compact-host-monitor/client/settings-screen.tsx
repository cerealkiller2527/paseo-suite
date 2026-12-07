import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Loading,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { Text, View } from "react-native";
import { hostVitalsSettings, parseVitalsSettings, type VitalsSettings } from "../shared/vitals";
import { notifyVitalsSettings } from "./use-vitals";

const SAMPLE_INTERVAL_OPTIONS = [
  { label: "1 second", value: "1000" },
  { label: "2 seconds (default)", value: "2000" },
  { label: "3 seconds", value: "3000" },
  { label: "5 seconds", value: "5000" },
  { label: "10 seconds", value: "10000" },
] as const;

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(hostVitalsSettings);
  const toast = useToast();
  const readyValues = settings.status === "ready" ? parseVitalsSettings(settings.values) : null;

  useEffect(() => {
    if (readyValues) {
      notifyVitalsSettings(readyValues);
    }
  }, [readyValues]);

  if (settings.status === "loading") {
    return (
      <View style={{ minHeight: 140, justifyContent: "center" }}>
        <Loading />
      </View>
    );
  }

  if (settings.status !== "ready") {
    return (
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 16, gap: 16 }}>
        <SettingsSection title="Host Vitals">
          <SettingsCard>
            <SettingsRow label="Settings unavailable" hint={settings.error} />
            <SettingsAction
              label="Try loading saved settings again"
              actionLabel="Reload"
              onPress={() => void settings.reload()}
            />
            {settings.status === "invalid" ? (
              <SettingsAction
                label="Restore default settings"
                actionLabel="Reset"
                disabled={settings.saving}
                onPress={() => void settings.reset()}
              />
            ) : null}
          </SettingsCard>
          {settings.saveError ? (
            <Text
              accessibilityRole="alert"
              style={{ color: theme.colors.statusDanger, fontSize: 12 }}
            >
              {settings.saveError}
            </Text>
          ) : null}
        </SettingsSection>
      </ScrollView>
    );
  }

  const values = readyValues!;
  const patchSettings = async (patch: Partial<VitalsSettings>) => {
    const next = { ...values, ...patch };
    const ok = await settings.save(next, settings.revision);
    if (ok) {
      notifyVitalsSettings(next);
      return;
    }
    toast.error(settings.saveError ?? "Failed to save Host Vitals settings.");
  };

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingVertical: 16, gap: 24 }}>
      <SettingsSection
        title="Sidebar & Sampling"
        info="Connected Paseo hosts with Host Vitals installed appear automatically over Paseo's native transport."
      >
        <SettingsCard>
          <SettingsSwitch
            label="Show in sidebar"
            hint="Displays the compact telemetry strip in the sidebar footer."
            value={values.showSidebar}
            disabled={settings.saving}
            onValueChange={(showSidebar) => void patchSettings({ showSidebar })}
          />
          <SettingsSwitch
            label="Show GPU in sidebar"
            hint="Displays rootless Apple Silicon or NVIDIA GPU utilization when available."
            value={values.showGpuInSidebar}
            disabled={settings.saving}
            onValueChange={(showGpuInSidebar) => void patchSettings({ showGpuInSidebar })}
          />
          <SettingsSwitch
            label="Show disk in sidebar"
            hint="Displays local disk usage in the sidebar footer (hidden on narrow sidebars)."
            value={values.showDiskInSidebar}
            disabled={settings.saving}
            onValueChange={(showDiskInSidebar) => void patchSettings({ showDiskInSidebar })}
          />
          <SettingsSelect
            label="Sampling interval"
            hint="How often local CPU, memory, network, and GPU counters are sampled."
            value={String(values.sampleIntervalMs)}
            options={SAMPLE_INTERVAL_OPTIONS}
            disabled={settings.saving}
            onValueChange={(val) => {
              const parsed = Number.parseInt(val, 10);
              if (Number.isFinite(parsed)) void patchSettings({ sampleIntervalMs: parsed });
            }}
          />
        </SettingsCard>
        {settings.saveError ? (
          <Text
            accessibilityRole="alert"
            style={{ color: theme.colors.statusDanger, fontSize: 12 }}
          >
            {settings.saveError}
          </Text>
        ) : null}
      </SettingsSection>
    </ScrollView>
  );
}
