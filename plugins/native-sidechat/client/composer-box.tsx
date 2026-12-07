import type { PluginTheme } from "@getpaseo/plugin";
import { Icon, ProviderIcon, TextInput } from "@getpaseo/plugin/client/ui";
import type { RefObject } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { SidechatReference } from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";
import { ReferenceChip } from "./reference-chip";
import { raised, tint, withAlpha } from "./theme";
import { createComposerKeyHandler } from "./web-keys";

interface ComposerBoxProps {
  theme: PluginTheme;
  compact: boolean;
  isWeb: boolean;
  mode: SidechatMode;
  draft: string;
  reference: SidechatReference | null;
  effectiveProvider: string;
  modelDisplay: string;
  activeIsBusy: boolean;
  queuedCount: number;
  sending: boolean;
  stopping: boolean;
  canStop: boolean;
  inputRef: RefObject<{ focus?: () => void } | null>;
  onModeChange(mode: SidechatMode): void;
  onOpenPicker(): void;
  onChangeDraft(text: string): void;
  onClearReference(): void;
  onClearAll(): void;
  onSubmit(): void;
  onStop(): void;
}

function formatHint(activeIsBusy: boolean, queuedCount: number, mode: SidechatMode): string {
  if (activeIsBusy) {
    return queuedCount > 0
      ? `${queuedCount} queued; follow-ups wait in order`
      : "Reply active; follow-ups queue in order";
  }
  return mode === "ask" ? "Read-only; main chat untouched" : "Workspace task; main chat untouched";
}

export function ComposerBox(props: ComposerBoxProps) {
  const { theme, compact, mode, draft, reference, activeIsBusy, sending, stopping, canStop } =
    props;
  const { colors } = theme;
  const canSend = draft.trim().length > 0 && !sending;
  const handleKeyPress = createComposerKeyHandler({
    isWeb: props.isWeb,
    draftText: draft,
    hasReference: reference !== null,
    isRunning: activeIsBusy && canStop,
    onSubmit: props.onSubmit,
    onStop: props.onStop,
    onClear: props.onClearAll,
  });

  return (
    <View
      style={[
        styles.wrap,
        {
          padding: compact ? 8 : 10,
          borderTopColor: colors.border,
          backgroundColor: colors.surface0,
        },
      ]}
    >
      <View
        style={[
          styles.box,
          { backgroundColor: colors.surface1, borderColor: colors.border },
          raised(colors),
        ]}
      >
        <View style={styles.rowBetween}>
          <View
            style={[
              styles.segment,
              { backgroundColor: colors.surface0, borderColor: colors.border },
            ]}
          >
            {(["ask", "task"] as const).map((option) => {
              const active = mode === option;
              return (
                <Pressable
                  key={option}
                  accessibilityRole="button"
                  accessibilityLabel={
                    option === "ask" ? "Switch to Ask mode" : "Switch to Task mode"
                  }
                  onPress={() => props.onModeChange(option)}
                  style={[
                    styles.modeBtn,
                    {
                      paddingVertical: compact ? 5 : 3,
                      backgroundColor: active ? tint(colors.accent, colors) : "transparent",
                    },
                  ]}
                >
                  <Icon
                    name={option === "ask" ? "MessageSquare" : "Wrench"}
                    size={11}
                    color={active ? colors.accent : colors.foregroundMuted}
                  />
                  <Text
                    style={{
                      fontSize: 11,
                      color: active ? colors.foreground : colors.foregroundMuted,
                      fontWeight: active ? "500" : "400",
                    }}
                  >
                    {option === "ask" ? "Ask" : "Task"}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Select provider and model"
            onPress={props.onOpenPicker}
            style={[
              styles.modelPill,
              {
                paddingVertical: compact ? 6 : 4,
                backgroundColor: colors.surface0,
                borderColor: colors.border,
              },
            ]}
          >
            {props.effectiveProvider ? (
              <ProviderIcon
                provider={props.effectiveProvider}
                size={12}
                color={colors.foregroundMuted}
              />
            ) : null}
            <Text
              style={{
                flexShrink: 1,
                fontSize: 11,
                fontWeight: "500",
                color: colors.foregroundMuted,
              }}
              numberOfLines={1}
            >
              {props.modelDisplay}
            </Text>
            <Icon name="ChevronDown" size={12} color={colors.foregroundMuted} />
          </Pressable>
        </View>

        {reference ? (
          <ReferenceChip
            theme={theme}
            reference={reference}
            compact={compact}
            onRemove={props.onClearReference}
          />
        ) : null}

        <TextInput
          ref={props.inputRef as never}
          value={draft}
          onChangeText={props.onChangeDraft}
          onKeyPress={handleKeyPress}
          multiline
          placeholder={
            mode === "ask" ? "Ask a quick question (/btw)..." : "Describe a side task (/side)..."
          }
          placeholderTextColor={colors.foregroundMuted}
          style={[styles.input, { color: colors.foreground, minHeight: compact ? 38 : 44 }]}
        />

        <View style={styles.rowBetween}>
          <Text style={{ flex: 1, fontSize: 11, color: colors.foregroundMuted }} numberOfLines={1}>
            {formatHint(activeIsBusy, props.queuedCount, mode)}
          </Text>
          <View style={styles.buttons}>
            {activeIsBusy && canStop ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Stop active sidechat turn"
                disabled={stopping}
                onPress={props.onStop}
                style={[
                  styles.stopBtn,
                  {
                    paddingVertical: compact ? 8 : 6,
                    backgroundColor: tint(colors.statusDanger, colors),
                    borderColor: withAlpha(colors.statusDanger, 0.5),
                    opacity: stopping ? 0.5 : 1,
                  },
                ]}
              >
                <Icon name="Square" size={10} color={colors.statusDanger} />
                <Text style={{ fontSize: 11, fontWeight: "500", color: colors.statusDanger }}>
                  Stop
                </Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={activeIsBusy ? "Queue follow-up" : "Send prompt"}
              disabled={!canSend}
              onPress={props.onSubmit}
              style={[
                styles.sendBtn,
                {
                  paddingVertical: compact ? 8 : 6,
                  backgroundColor: canSend ? colors.accent : colors.surface2,
                },
              ]}
            >
              <Icon
                name="ArrowUp"
                size={13}
                color={canSend ? colors.accentForeground : colors.foregroundMuted}
              />
              {activeIsBusy ? (
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "500",
                    color: canSend ? colors.accentForeground : colors.foregroundMuted,
                  }}
                >
                  Queue
                </Text>
              ) : null}
            </Pressable>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderTopWidth: 1 },
  box: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, gap: 8 },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  segment: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderRadius: 8,
    padding: 2,
    gap: 2,
  },
  modeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    borderRadius: 6,
  },
  modelPill: {
    flexShrink: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  input: {
    fontSize: 13,
    lineHeight: 18,
    maxHeight: 132,
    textAlignVertical: "top",
    paddingVertical: 2,
  },
  buttons: { flexDirection: "row", alignItems: "center", gap: 6 },
  stopBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  sendBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
});
