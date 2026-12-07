import type { PluginTheme } from "@getpaseo/plugin";
import {
  FlatList,
  Icon,
  Loading,
  Modal,
  ProviderIcon,
  ScrollView,
  TextInput,
} from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import type { ProviderCatalogItem, ProviderModelItem } from "../shared/contracts";
import { filterProviderModels } from "./stream-state";
import { tint } from "./theme";

interface ProviderPickerModalProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  theme: PluginTheme;
  compact: boolean;
  providers: readonly ProviderCatalogItem[];
  loading: boolean;
  selectedProvider: string;
  selectedModel: string;
  mainProvider: string | null;
  mainModel: string | null;
  onSelect(provider: string, model: string): void;
  onResetToMain(): void;
}

export function ProviderPickerModal(props: ProviderPickerModalProps) {
  const { open, onOpenChange, theme, compact, providers, selectedProvider, selectedModel } = props;
  const { colors } = theme;
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const closeWithReset = (next: boolean) => {
    if (!next) {
      setQuery("");
      setActiveProvider(null);
    }
    onOpenChange(next);
  };

  const resolvedId = activeProvider ?? selectedProvider;
  const currentProvider = useMemo(
    () =>
      providers.find((p) => p.id === resolvedId) ??
      providers.find((p) => p.id === selectedProvider) ??
      providers[0] ??
      null,
    [providers, resolvedId, selectedProvider],
  );
  const filteredModels = useMemo(
    () => filterProviderModels(currentProvider, query),
    [currentProvider, query],
  );
  const canReset =
    Boolean(props.mainProvider && props.mainModel) &&
    (selectedProvider !== props.mainProvider || selectedModel !== props.mainModel);

  return (
    <Modal
      title="Select Provider & Model"
      icon={<Icon name="Sparkles" size={16} color={colors.accent} />}
      open={open}
      onOpenChange={closeWithReset}
    >
      <Modal.Content
        scrollable={false}
        style={{ backgroundColor: colors.surface0 }}
        contentContainerStyle={{ padding: 0, gap: 0 }}
      >
        <View
          style={[
            styles.topBar,
            { paddingHorizontal: compact ? 12 : 16, borderBottomColor: colors.border },
          ]}
        >
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={{ flexGrow: 0 }}
            contentContainerStyle={styles.row}
          >
            {providers.map((provider) => {
              const active = currentProvider?.id === provider.id;
              return (
                <Pressable
                  key={provider.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select provider ${provider.label}`}
                  onPress={() => setActiveProvider(provider.id)}
                  style={[
                    styles.row,
                    styles.chip,
                    {
                      borderColor: active ? colors.accent : colors.border,
                      backgroundColor: active ? tint(colors.accent, colors) : colors.surface1,
                    },
                  ]}
                >
                  <ProviderIcon
                    provider={provider.id}
                    size={13}
                    color={active ? colors.foreground : colors.foregroundMuted}
                  />
                  <Text
                    style={{
                      color: active ? colors.foreground : colors.foregroundMuted,
                      fontSize: 12,
                      fontWeight: "500",
                    }}
                  >
                    {provider.label}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.row}>
            <View
              style={[
                styles.row,
                styles.searchBox,
                {
                  backgroundColor: colors.surface1,
                  borderColor: colors.border,
                  paddingVertical: compact ? 7 : 6,
                },
              ]}
            >
              <Icon name="Search" size={14} color={colors.foregroundMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Filter models..."
                placeholderTextColor={colors.foregroundMuted}
                style={{ flex: 1, fontSize: 13, paddingVertical: 0, color: colors.foreground }}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear model filter"
                  onPress={() => setQuery("")}
                >
                  <Icon name="X" size={14} color={colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>

            {canReset ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Match main agent model"
                onPress={() => {
                  props.onResetToMain();
                  closeWithReset(false);
                }}
                style={[
                  styles.row,
                  styles.resetBtn,
                  { borderColor: colors.border, backgroundColor: colors.surface1 },
                ]}
              >
                <Icon name="RotateCcw" size={12} color={colors.foregroundMuted} />
                <Text style={{ color: colors.foreground, fontSize: 12, fontWeight: "500" }}>
                  Match main
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <ModelListBody
          loading={props.loading}
          providersCount={providers.length}
          currentProvider={currentProvider}
          filteredModels={filteredModels}
          selectedProvider={selectedProvider}
          selectedModel={selectedModel}
          theme={theme}
          compact={compact}
          onSelect={(providerId, modelId) => {
            props.onSelect(providerId, modelId);
            closeWithReset(false);
          }}
        />
      </Modal.Content>
    </Modal>
  );
}

interface ModelListBodyProps {
  loading: boolean;
  providersCount: number;
  currentProvider: ProviderCatalogItem | null;
  filteredModels: readonly ProviderModelItem[];
  selectedProvider: string;
  selectedModel: string;
  theme: PluginTheme;
  compact: boolean;
  onSelect(provider: string, model: string): void;
}

function ModelListBody(p: ModelListBodyProps) {
  const { colors } = p.theme;
  if (p.loading && p.providersCount === 0) {
    return (
      <View style={{ flex: 1, minHeight: 160 }}>
        <Loading />
      </View>
    );
  }
  if (!p.currentProvider || p.filteredModels.length === 0) {
    return (
      <View style={{ padding: 24, alignItems: "center", justifyContent: "center" }}>
        <Text style={{ color: colors.foregroundMuted, fontSize: 13, textAlign: "center" }}>
          {p.providersCount === 0
            ? "No available providers reported by the daemon."
            : "No matching models for this provider."}
        </Text>
      </View>
    );
  }
  const provider = p.currentProvider;
  return (
    <FlatList
      style={{ flex: 1, minHeight: 0 }}
      data={p.filteredModels}
      keyExtractor={(item) => `${provider.id}:${item.id}`}
      renderItem={({ item }) => {
        const selected = p.selectedProvider === provider.id && p.selectedModel === item.id;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Use ${item.label} on ${provider.label}`}
            onPress={() => p.onSelect(provider.id, item.id)}
            style={[
              styles.row,
              styles.modelRow,
              {
                paddingHorizontal: p.compact ? 14 : 18,
                paddingVertical: p.compact ? 11 : 10,
                borderBottomColor: colors.border,
                backgroundColor: selected ? tint(colors.accent, colors) : colors.surface0,
              },
            ]}
          >
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.row}>
                <Text
                  style={{ color: colors.foreground, fontSize: 13, fontWeight: "500" }}
                  numberOfLines={1}
                >
                  {item.label}
                </Text>
                {item.isDefault ? (
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: colors.surface2, borderColor: colors.border },
                    ]}
                  >
                    <Text
                      style={{ color: colors.foregroundMuted, fontSize: 10, fontWeight: "500" }}
                    >
                      Default
                    </Text>
                  </View>
                ) : null}
              </View>
              {item.id !== item.label || item.description ? (
                <Text style={{ color: colors.foregroundMuted, fontSize: 11 }} numberOfLines={1}>
                  {item.description || item.id}
                </Text>
              ) : null}
            </View>
            {selected ? <Icon name="Check" size={16} color={colors.accent} /> : null}
          </Pressable>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  topBar: { paddingVertical: 10, borderBottomWidth: 1, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  searchBox: { flex: 1, gap: 8, borderWidth: 1, borderRadius: 8, paddingHorizontal: 10 },
  resetBtn: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 8, borderWidth: 1 },
  modelRow: { justifyContent: "space-between", borderBottomWidth: 1, gap: 10 },
  badge: { paddingHorizontal: 6, paddingVertical: 1, borderRadius: 999, borderWidth: 1 },
});
