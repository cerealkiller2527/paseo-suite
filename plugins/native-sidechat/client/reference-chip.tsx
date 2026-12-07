import type { PluginTheme } from "@getpaseo/plugin";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SidechatReference } from "../shared/contracts";
import { tint, withAlpha } from "./theme";

interface ReferenceChipProps {
  theme: PluginTheme;
  reference: SidechatReference;
  compact?: boolean;
  onRemove?: () => void;
}

export function ReferenceChip({ theme, reference, compact = false, onRemove }: ReferenceChipProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <View
      style={{
        borderRadius: 8,
        borderWidth: 1,
        borderColor: withAlpha(theme.colors.accent, 0.35),
        backgroundColor: tint(theme.colors.accent, theme.colors),
        paddingHorizontal: compact ? 8 : 9,
        paddingVertical: 6,
        gap: 4,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            expanded
              ? `Collapse reference ${reference.label}`
              : `Expand reference ${reference.label}`
          }
          onPress={() => setExpanded((prev) => !prev)}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
          }}
        >
          <Icon name="Quote" size={11} color={theme.colors.accent} />
          <Text
            numberOfLines={1}
            style={{
              flexShrink: 1,
              color: theme.colors.foreground,
              fontSize: 11,
              fontWeight: "500",
            }}
          >
            {reference.label}
          </Text>
          {reference.source ? (
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: theme.colors.foregroundMuted,
                fontSize: 10.5,
              }}
            >
              {reference.source}
            </Text>
          ) : null}
          <Icon
            name={expanded ? "ChevronUp" : "ChevronDown"}
            size={11}
            color={theme.colors.foregroundMuted}
          />
        </Pressable>

        {onRemove ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Remove attached reference"
            onPress={onRemove}
            hitSlop={6}
          >
            <Icon name="X" size={12} color={theme.colors.foregroundMuted} />
          </Pressable>
        ) : null}
      </View>

      <Text
        selectable={expanded}
        numberOfLines={expanded ? undefined : 2}
        style={{
          color: theme.colors.foregroundMuted,
          fontSize: 11,
          lineHeight: 15,
        }}
      >
        {reference.quote}
      </Text>
    </View>
  );
}
