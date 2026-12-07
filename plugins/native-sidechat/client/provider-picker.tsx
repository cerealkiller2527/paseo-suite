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
import { Pressable, Text, View } from "react-native";
import type { ProviderCatalogItem, ProviderModelItem } from "../shared/contracts";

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

export function ProviderPickerModal({
  open,
  onOpenChange,
  theme,
  compact,
  providers,
  loading,
  selectedProvider,
  selectedModel,
  mainProvider,
  mainModel,
  onSelect,
  onResetToMain,
}: ProviderPickerModalProps) {
  const [activeProvider, setActiveProvider] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setQuery("");
      setActiveProvider(null);
    }
    onOpenChange(next);
  };

  const resolvedProviderId = activeProvider ?? selectedProvider;
  const currentProvider = useMemo(
    () =>
      providers.find((p) => p.id === resolvedProviderId) ??
      providers.find((p) => p.id === selectedProvider) ??
      providers[0] ??
      null,
    [providers, resolvedProviderId, selectedProvider],
  );

  const filteredModels = useMemo<readonly ProviderModelItem[]>(() => {
    if (!currentProvider) return [];
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return currentProvider.models;
    return currentProvider.models.filter(
      (model) =>
        model.label.toLowerCase().includes(trimmed) ||
        model.id.toLowerCase().includes(trimmed) ||
        (model.description?.toLowerCase().includes(trimmed) ?? false),
    );
  }, [currentProvider, query]);

  const canResetToMain =
    Boolean(mainProvider && mainModel) &&
    (selectedProvider !== mainProvider || selectedModel !== mainModel);

  const styles = useMemo(
    () => ({
      body: {
        backgroundColor: theme.colors.surface0,
      },
      topBar: {
        paddingHorizontal: compact ? 12 : 16,
        paddingTop: 10,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        gap: 10,
      },
      providerScroll: {
        flexGrow: 0,
      },
      providerRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      providerChip: (active: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.surface2 : theme.colors.surface1,
      }),
      providerLabel: (active: boolean) => ({
        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
        fontSize: 12,
        fontWeight: active ? ("600" as const) : ("500" as const),
      }),
      searchRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
      },
      searchBox: {
        flex: 1,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: compact ? 7 : 6,
      },
      searchInput: {
        flex: 1,
        color: theme.colors.foreground,
        fontSize: 13,
        paddingVertical: 0,
      },
      resetBtn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 7,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      resetText: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      list: {
        flex: 1,
        minHeight: 0,
      },
      modelRow: (isSelected: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        paddingHorizontal: compact ? 14 : 18,
        paddingVertical: compact ? 11 : 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: isSelected ? theme.colors.surface1 : theme.colors.surface0,
        gap: 10,
      }),
      modelMeta: {
        flex: 1,
        gap: 2,
      },
      modelTitleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      modelLabel: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "500" as const,
      },
      defaultBadge: {
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      defaultBadgeText: {
        color: theme.colors.foregroundMuted,
        fontSize: 10,
        fontWeight: "600" as const,
      },
      modelSub: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
      },
      emptyWrap: {
        padding: 24,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 8,
      },
      emptyText: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
        textAlign: "center" as const,
      },
    }),
    [theme, compact],
  );

  return (
    <Modal
      title="Select Provider & Model"
      icon={<Icon name="Sparkles" size={16} color={theme.colors.accent} />}
      open={open}
      onOpenChange={handleOpenChange}
    >
      <Modal.Content
        scrollable={false}
        style={styles.body}
        contentContainerStyle={{ padding: 0, gap: 0 }}
      >
        <View style={styles.topBar}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.providerScroll}
            contentContainerStyle={styles.providerRow}
          >
            {providers.map((provider) => {
              const active = currentProvider?.id === provider.id;
              return (
                <Pressable
                  key={provider.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Select provider ${provider.label}`}
                  onPress={() => setActiveProvider(provider.id)}
                  style={styles.providerChip(active)}
                >
                  <ProviderIcon
                    provider={provider.id}
                    size={13}
                    color={active ? theme.colors.foreground : theme.colors.foregroundMuted}
                  />
                  <Text style={styles.providerLabel(active)}>{provider.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <View style={styles.searchRow}>
            <View style={styles.searchBox}>
              <Icon name="Search" size={14} color={theme.colors.foregroundMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Filter models..."
                placeholderTextColor={theme.colors.foregroundMuted}
                style={styles.searchInput}
                autoCapitalize="none"
                autoCorrect={false}
              />
              {query.length > 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear model filter"
                  onPress={() => setQuery("")}
                >
                  <Icon name="X" size={14} color={theme.colors.foregroundMuted} />
                </Pressable>
              ) : null}
            </View>

            {canResetToMain ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Match main agent model"
                onPress={() => {
                  onResetToMain();
                  onOpenChange(false);
                }}
                style={styles.resetBtn}
              >
                <Icon name="RotateCcw" size={12} color={theme.colors.foregroundMuted} />
                <Text style={styles.resetText}>Match main</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {renderModelList({
          loading,
          providers,
          currentProvider,
          filteredModels,
          selectedProvider,
          selectedModel,
          theme,
          styles,
          onSelect,
          onOpenChange: handleOpenChange,
        })}
      </Modal.Content>
    </Modal>
  );
}

function renderModelList(input: {
  loading: boolean;
  providers: readonly ProviderCatalogItem[];
  currentProvider: ProviderCatalogItem | null;
  filteredModels: readonly ProviderModelItem[];
  selectedProvider: string;
  selectedModel: string;
  theme: PluginTheme;
  styles: {
    emptyWrap: Record<string, unknown>;
    emptyText: Record<string, unknown>;
    list: Record<string, unknown>;
    modelRow: (selected: boolean) => Record<string, unknown>;
    modelMeta: Record<string, unknown>;
    modelTitleRow: Record<string, unknown>;
    modelLabel: Record<string, unknown>;
    defaultBadge: Record<string, unknown>;
    defaultBadgeText: Record<string, unknown>;
    modelSub: Record<string, unknown>;
  };
  onSelect(provider: string, model: string): void;
  onOpenChange(open: boolean): void;
}) {
  if (input.loading && input.providers.length === 0) {
    return (
      <View style={{ flex: 1, minHeight: 160 }}>
        <Loading />
      </View>
    );
  }
  if (!input.currentProvider || input.filteredModels.length === 0) {
    return (
      <View style={input.styles.emptyWrap as never}>
        <Text style={input.styles.emptyText as never}>
          {input.providers.length === 0
            ? "No available providers reported by the daemon."
            : "No matching models for this provider."}
        </Text>
      </View>
    );
  }
  const active = input.currentProvider;
  return (
    <FlatList
      style={input.styles.list as never}
      data={input.filteredModels}
      keyExtractor={(item) => `${active.id}:${item.id}`}
      renderItem={({ item }) => {
        const isSelected = input.selectedProvider === active.id && input.selectedModel === item.id;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Use ${item.label} on ${active.label}`}
            onPress={() => {
              input.onSelect(active.id, item.id);
              input.onOpenChange(false);
            }}
            style={input.styles.modelRow(isSelected) as never}
          >
            <View style={input.styles.modelMeta as never}>
              <View style={input.styles.modelTitleRow as never}>
                <Text style={input.styles.modelLabel as never} numberOfLines={1}>
                  {item.label}
                </Text>
                {item.isDefault ? (
                  <View style={input.styles.defaultBadge as never}>
                    <Text style={input.styles.defaultBadgeText as never}>Default</Text>
                  </View>
                ) : null}
              </View>
              {item.id !== item.label || item.description ? (
                <Text style={input.styles.modelSub as never} numberOfLines={1}>
                  {item.description || item.id}
                </Text>
              ) : null}
            </View>
            {isSelected ? <Icon name="Check" size={16} color={input.theme.colors.accent} /> : null}
          </Pressable>
        );
      }}
    />
  );
}
