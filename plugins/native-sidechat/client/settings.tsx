import { type PluginSurfaceProps, useSettings } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  DEFAULT_SIDECHAT_SETTINGS,
  sidechatSettings,
  type SidechatMode,
  type SidechatSettings,
} from "../shared/settings";

const MODE_OPTIONS: readonly { label: string; value: SidechatMode }[] = [
  { label: "Ask (read-only / plan)", value: "ask" },
  { label: "Task (workspace actions)", value: "task" },
];

export function SidechatSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(sidechatSettings);
  const [turnsDraft, setTurnsDraft] = useState<string | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ready = settings.status === "ready";
  const values = ready ? settings.values : DEFAULT_SIDECHAT_SETTINGS;

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const styles = useMemo(
    () => ({
      container: {
        gap: layout.compact ? 14 : 18,
      },
      errorText: {
        color: theme.colors.statusDanger,
        fontSize: 12,
        paddingHorizontal: 4,
      },
    }),
    [theme, layout.compact],
  );

  const persistPatch = (patch: Partial<SidechatSettings>) => {
    if (settings.status !== "ready") return;
    void settings.save({ ...settings.values, ...patch }, settings.revision);
  };

  const handleTurnsChange = (text: string) => {
    setTurnsDraft(text);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    const parsed = Number.parseInt(text.trim(), 10);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(40, Math.max(0, parsed));
    saveTimerRef.current = setTimeout(() => {
      persistPatch({ contextTurns: clamped });
    }, 500);
  };

  return (
    <View style={styles.container}>
      <SettingsSection title="Main Session Context">
        <SettingsCard>
          <SettingsInput
            label="Context turns"
            hint="Number of recent turns (0 to 40) read from the main agent when starting a new side thread."
            initialValue={turnsDraft ?? String(values.contextTurns)}
            onChangeText={handleTurnsChange}
            placeholder="8"
            disabled={!ready}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Side Thread Behavior">
        <SettingsCard>
          <SettingsSelect
            label="Default mode"
            hint="Ask mode favors read-only or plan mode; Task mode runs focused edits or checks in the workspace."
            value={values.defaultMode}
            options={MODE_OPTIONS}
            onValueChange={(defaultMode) => persistPatch({ defaultMode })}
            disabled={!ready}
          />
          <SettingsSwitch
            label="Attach side threads as child agents"
            hint="Links background side threads to the main agent so archiving the main agent cleans them up automatically."
            value={values.attachToMain}
            onValueChange={(attachToMain) => persistPatch({ attachToMain })}
            disabled={!ready}
          />
        </SettingsCard>
      </SettingsSection>

      {settings.status === "error" ? <Text style={styles.errorText}>{settings.error}</Text> : null}
      {settings.saveError ? <Text style={styles.errorText}>{settings.saveError}</Text> : null}
    </View>
  );
}
