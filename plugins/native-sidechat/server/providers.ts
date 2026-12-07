import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { ProviderCatalogItem, ProviderModelItem } from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];

function formatProviderLabel(providerId: string): string {
  if (providerId === "claude") return "Claude";
  if (providerId === "codex") return "Codex";
  if (providerId === "copilot") return "Copilot";
  if (providerId === "opencode") return "OpenCode";
  if (providerId === "pi") return "Pi";
  if (providerId === "better-paseo-antigravity") return "Antigravity";
  return providerId
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function normalizeModels(
  rawModels:
    | ReadonlyArray<{
        id: string;
        label: string;
        description?: string;
        isDefault?: boolean;
        isSelectable?: boolean;
        legacy?: boolean;
      }>
    | undefined,
  shownModels?: readonly string[],
): ProviderModelItem[] {
  if (!rawModels || rawModels.length === 0) return [];
  const shownRank = new Map<string, number>();
  if (shownModels) {
    shownModels.forEach((id, index) => shownRank.set(id, index));
  }

  const selectable = rawModels.filter((model) => model.isSelectable !== false);
  const sorted = [...selectable].sort((a, b) => {
    const aLegacy = a.legacy === true ? 1 : 0;
    const bLegacy = b.legacy === true ? 1 : 0;
    if (aLegacy !== bLegacy) return aLegacy - bLegacy;

    const aRank = shownRank.get(a.id);
    const bRank = shownRank.get(b.id);
    if (aRank !== undefined && bRank !== undefined) return aRank - bRank;
    if (aRank !== undefined) return -1;
    if (bRank !== undefined) return 1;

    if (Boolean(a.isDefault) !== Boolean(b.isDefault)) {
      return a.isDefault ? -1 : 1;
    }
    return a.label.localeCompare(b.label);
  });

  return sorted.map((model) => ({
    id: model.id,
    label: model.label || model.id,
    description: model.description ?? null,
    isDefault: Boolean(model.isDefault),
  }));
}

/**
 * Discovers all available providers on the daemon and their selectable models.
 */
export async function listUniversalProviders(
  paseo: PaseoApi,
  cwd?: string,
): Promise<ProviderCatalogItem[]> {
  const [availableRes, snapshotRes] = await Promise.allSettled([
    paseo.providers.listAvailable(),
    paseo.providers.snapshot(cwd ? { cwd } : undefined),
  ]);

  const availableMap = new Map<string, boolean>();
  if (availableRes.status === "fulfilled") {
    for (const entry of availableRes.value.providers) {
      availableMap.set(entry.provider, entry.available);
    }
  }

  const snapshotEntries = snapshotRes.status === "fulfilled" ? snapshotRes.value.entries : [];
  const snapshotMap = new Map(snapshotEntries.map((entry) => [entry.provider, entry]));

  const providerIds = new Set<string>();
  for (const [id, available] of availableMap) {
    if (available) providerIds.add(id);
  }
  for (const entry of snapshotEntries) {
    if (entry.enabled !== false && entry.status === "ready") {
      providerIds.add(entry.provider);
    }
  }

  const orderedIds = [
    ...snapshotEntries.map((entry) => entry.provider).filter((id) => providerIds.has(id)),
    ...[...providerIds].filter((id) => !snapshotMap.has(id)),
  ];

  const items = await Promise.all(
    orderedIds.map(async (providerId): Promise<ProviderCatalogItem> => {
      const snap = snapshotMap.get(providerId);
      const isAvailable = availableMap.get(providerId) ?? snap?.status === "ready";
      let models = normalizeModels(snap?.models, snap?.shownModels);

      if (models.length === 0) {
        try {
          const listed = await paseo.providers.listModels(providerId, cwd ? { cwd } : undefined);
          models = normalizeModels(listed.models, snap?.shownModels);
        } catch {
          // Keep empty models array when a provider cannot list models right now.
        }
      }

      return {
        id: providerId,
        label: snap?.label || formatProviderLabel(providerId),
        available: Boolean(isAvailable),
        status: snap?.status ?? (isAvailable ? "ready" : "unavailable"),
        defaultModeId: snap?.defaultModeId ?? null,
        models,
      };
    }),
  );

  return items.filter((item) => item.available || item.models.length > 0);
}

export async function resolveTargetProviderAndModel(
  paseo: PaseoApi,
  cwd: string | undefined,
  requestedProvider: string | undefined,
  requestedModel: string | undefined,
  mainProvider: string,
  mainModel: string | null,
): Promise<{ provider: string; model: string }> {
  const provider = requestedProvider?.trim() || mainProvider;
  let model = requestedModel?.trim() || (provider === mainProvider ? mainModel?.trim() || "" : "");

  if (!model) {
    try {
      const listed = await paseo.providers.listModels(provider, cwd ? { cwd } : undefined);
      const normalized = normalizeModels(listed.models);
      model = normalized.find((item) => item.isDefault)?.id ?? normalized[0]?.id ?? "";
    } catch {
      model = "";
    }
  }

  if (!model) {
    const catalog = await listUniversalProviders(paseo, cwd);
    const match = catalog.find((item) => item.id === provider);
    model = match?.models.find((item) => item.isDefault)?.id ?? match?.models[0]?.id ?? "";
  }

  if (!model) {
    throw new Error(
      `No selectable models were reported for provider "${provider}". Pick another provider or model in Sidechat.`,
    );
  }

  return { provider, model };
}

export async function resolveSideModeId(
  paseo: PaseoApi,
  provider: string,
  cwd: string | undefined,
  sideMode: SidechatMode,
  mainProvider: string,
  mainModeId: string | null,
): Promise<string | undefined> {
  try {
    const { modes } = await paseo.providers.listModes(provider, cwd ? { cwd } : undefined);
    const list = modes ?? [];

    if (sideMode === "ask") {
      const readOnlyOrPlan = list.find(
        (mode) =>
          /\b(plan|read[-_\s]?only)\b|#plan|#read/i.test(mode.id) ||
          /\b(plan|read[-_\s]?only)\b/i.test(mode.label),
      );
      return readOnlyOrPlan?.id;
    }

    if (provider === mainProvider && mainModeId) {
      const stillValid = list.length === 0 || list.some((m) => m.id === mainModeId);
      if (stillValid) return mainModeId;
    }

    const workspaceMode = list.find(
      (mode) =>
        /\b(auto|auto-review|default|agent|accept[-_\s]?edits)\b|#agent/i.test(mode.id) ||
        /\b(auto|default|agent)\b/i.test(mode.label),
    );
    return workspaceMode?.id ?? list[0]?.id;
  } catch {
    if (sideMode === "task" && provider === mainProvider && mainModeId) {
      return mainModeId;
    }
    return undefined;
  }
}
