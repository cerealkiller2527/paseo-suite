import {
  type PluginAgentPanelProps,
  useAgent,
  useComposers,
  useRpc,
  useSettings,
  useSubscription,
} from "@getpaseo/plugin/client";
import {
  Icon,
  Loading,
  Markdown,
  ProviderIcon,
  ScrollView,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Pressable,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import {
  type ProviderCatalogItem,
  type SidechatStreamEvent,
  type SidechatThread,
  type SidechatTurn,
  sidechatArchiveThreadRpc,
  sidechatCancelQueuedRpc,
  sidechatProvidersRpc,
  sidechatSelectThreadRpc,
  sidechatSendRpc,
  sidechatStopRpc,
  sidechatStream,
} from "../shared/contracts";
import { DEFAULT_SIDECHAT_SETTINGS, sidechatSettings, type SidechatMode } from "../shared/settings";
import { subscribeSidechatIntent } from "./events";
import { ProviderPickerModal } from "./provider-picker";

function formatDuration(startedAt: number | null, finishedAt: number | null): string | null {
  if (!startedAt || !finishedAt || finishedAt < startedAt) return null;
  const seconds = (finishedAt - startedAt) / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const rem = Math.round(seconds % 60);
  return `${mins}m ${rem}s`;
}

function shortModelLabel(
  modelId: string,
  providerId: string,
  providers: readonly ProviderCatalogItem[],
): string {
  const provider = providers.find((item) => item.id === providerId);
  const match = provider?.models.find((item) => item.id === modelId);
  return match?.label || modelId || provider?.label || providerId;
}

function formatComposerQuote(question: string, answer: string, currentPrompt: string): string {
  const singleLineQ = question.replace(/\s+/g, " ").trim();
  const truncatedQ = singleLineQ.length > 120 ? `${singleLineQ.slice(0, 117)}...` : singleLineQ;
  const block = `> Sidechat (${truncatedQ}):\n\n${answer.trim()}\n\n`;
  if (currentPrompt.trim().length > 0 && !currentPrompt.endsWith("\n")) {
    return `\n\n${block}`;
  }
  return block;
}

function applyStreamEvent(
  prev: { threads: SidechatThread[]; activeThreadId: string | null },
  event: SidechatStreamEvent,
): { threads: SidechatThread[]; activeThreadId: string | null } {
  if (event.type === "snapshot") {
    return {
      threads: event.threads,
      activeThreadId: event.activeThreadId,
    };
  }

  if (event.type === "active_thread") {
    return {
      ...prev,
      activeThreadId: event.activeThreadId,
    };
  }

  if (event.type === "thread_removed") {
    const remaining = prev.threads.filter((thread) => thread.id !== event.threadId);
    const nextActive =
      prev.activeThreadId === event.threadId ? (remaining[0]?.id ?? null) : prev.activeThreadId;
    return {
      threads: remaining,
      activeThreadId: nextActive,
    };
  }

  if (event.type === "thread_upsert") {
    const index = prev.threads.findIndex((thread) => thread.id === event.thread.id);
    const existingTurns = prev.threads[index]?.turns ?? [];
    const updated: SidechatThread = {
      ...event.thread,
      turns: existingTurns,
    };
    const nextThreads =
      index >= 0
        ? prev.threads.map((item, idx) => (idx === index ? updated : item))
        : [updated, ...prev.threads];
    nextThreads.sort((a, b) => b.updatedAt - a.updatedAt);
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_upsert") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.turn.threadId) return thread;
      const existingIndex = thread.turns.findIndex((turn) => turn.id === event.turn.id);
      const nextTurns =
        existingIndex >= 0
          ? thread.turns.map((turn, idx) => (idx === existingIndex ? event.turn : turn))
          : [...thread.turns, event.turn];
      return {
        ...thread,
        turns: nextTurns,
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_removed") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.threadId) return thread;
      return {
        ...thread,
        turns: thread.turns.filter((turn) => turn.id !== event.turnId),
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  if (event.type === "turn_delta") {
    const nextThreads = prev.threads.map((thread) => {
      if (thread.id !== event.threadId) return thread;
      return {
        ...thread,
        turns: thread.turns.map((turn) =>
          turn.id === event.turnId
            ? {
                ...turn,
                answer: event.answer,
                activeActivity: event.activeActivity,
              }
            : turn,
        ),
      };
    });
    return {
      ...prev,
      threads: nextThreads,
    };
  }

  return prev;
}

export function SidechatPanel(props: PluginAgentPanelProps) {
  return <SidechatPanelBody key={props.params.agentId} {...props} />;
}

function SidechatPanelBody({ theme, layout, params }: PluginAgentPanelProps) {
  const agentId = params.agentId;
  const compact = layout.compact;
  const toast = useToast();

  const agent = useAgent(agentId, (snapshot) => ({
    id: snapshot.id,
    provider: snapshot.provider,
    model: snapshot.model,
    cwd: snapshot.cwd,
  }));

  const settingsState = useSettings(sidechatSettings);
  const defaultMode =
    settingsState.status === "ready"
      ? settingsState.values.defaultMode
      : DEFAULT_SIDECHAT_SETTINGS.defaultMode;

  const [mainComposer] = useComposers({ agentId });

  const [store, setStore] = useState<{
    threads: SidechatThread[];
    activeThreadId: string | null;
  }>({ threads: [], activeThreadId: null });
  const [initialized, setInitialized] = useState(false);

  const [modeOverride, setModeOverride] = useState<{
    threadId: string | null;
    mode: SidechatMode;
  } | null>(null);
  const [providerOverride, setProviderOverride] = useState<{
    threadId: string | null;
    provider: string;
    model: string;
  } | null>(null);

  const [draft, setDraft] = useState("");
  const [threadsOpen, setThreadsOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);

  const inputRef = useRef<{ focus?: () => void } | null>(null);
  const scrollRef = useRef<{ scrollToEnd?: (opts?: { animated?: boolean }) => void } | null>(null);
  const stickToBottomRef = useRef(true);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const subscriptionInput = useMemo(() => ({ agentId }), [agentId]);
  const handleStreamEvent = useCallback((event: SidechatStreamEvent) => {
    setStore((prev) => applyStreamEvent(prev, event));
    if (event.type === "snapshot") {
      setInitialized(true);
    }
  }, []);

  const streamState = useSubscription(sidechatStream, subscriptionInput, handleStreamEvent);

  const fetchProviders = useRpc(sidechatProvidersRpc);
  const providersQuery = useQuery({
    queryKey: ["native-sidechat", "providers", agent?.cwd ?? ""],
    queryFn: () => fetchProviders({ cwd: agent?.cwd }),
    staleTime: 60_000,
  });
  const providers = providersQuery.data?.providers ?? [];

  const sendRpc = useRpc(sidechatSendRpc);
  const stopRpc = useRpc(sidechatStopRpc);
  const cancelQueuedRpc = useRpc(sidechatCancelQueuedRpc);
  const selectThreadRpc = useRpc(sidechatSelectThreadRpc);
  const archiveThreadRpc = useRpc(sidechatArchiveThreadRpc);

  const activeThread = useMemo(
    () => store.threads.find((thread) => thread.id === store.activeThreadId) ?? null,
    [store.threads, store.activeThreadId],
  );

  const activeKey = activeThread?.id ?? null;
  const mode =
    modeOverride && modeOverride.threadId === activeKey
      ? modeOverride.mode
      : (activeThread?.mode ?? defaultMode);

  // Handle /btw, /side, and Command Center intents for this agent.
  useEffect(() => {
    return subscribeSidechatIntent((intent) => {
      if (intent.agentId !== agentId) return;
      if (intent.mode) {
        setModeOverride({ threadId: activeKey, mode: intent.mode });
      }
      if (intent.focusInput) {
        setTimeout(() => {
          inputRef.current?.focus?.();
        }, 60);
      }
    });
  }, [agentId, activeKey]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const activeIsBusy = useMemo(
    () =>
      Boolean(
        activeThread?.turns.some((turn) => turn.status === "running" || turn.status === "queued"),
      ),
    [activeThread],
  );

  const queuedCount = useMemo(
    () => activeThread?.turns.filter((turn) => turn.status === "queued").length ?? 0,
    [activeThread],
  );

  // Auto-scroll smoothly while streaming when pinned to bottom.
  const latestTurn = activeThread?.turns[activeThread.turns.length - 1];
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    scrollRef.current?.scrollToEnd?.({ animated: false });
  }, [activeThread?.id, activeThread?.turns.length, latestTurn?.answer, latestTurn?.status]);

  const sendMutation = useMutation({
    mutationFn: sendRpc,
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Failed to send sidechat prompt.");
    },
  });

  const stopMutation = useMutation({
    mutationFn: stopRpc,
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Failed to stop generation.");
    },
  });

  const selectThreadMutation = useMutation({
    mutationFn: selectThreadRpc,
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Failed to switch thread.");
    },
  });

  const archiveThreadMutation = useMutation({
    mutationFn: archiveThreadRpc,
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Failed to archive thread.");
    },
  });

  const cancelQueuedMutation = useMutation({
    mutationFn: cancelQueuedRpc,
    onError: (error) => {
      toast.error(error instanceof Error ? error.message : "Failed to cancel queued item.");
    },
  });

  const effectiveProvider =
    providerOverride && providerOverride.threadId === activeKey
      ? providerOverride.provider
      : (activeThread?.provider ?? agent?.provider ?? "");
  const effectiveModel =
    providerOverride && providerOverride.threadId === activeKey
      ? providerOverride.model
      : (activeThread?.model ?? agent?.model ?? "");
  const modelDisplay = effectiveProvider
    ? shortModelLabel(effectiveModel, effectiveProvider, providers)
    : "Select model";

  const handleSubmit = useCallback(
    (overridePrompt?: string) => {
      const prompt = (overridePrompt ?? draft).trim();
      if (!prompt) return;

      if (!overridePrompt) {
        setDraft("");
      }
      stickToBottomRef.current = true;

      const configChangedFromActive =
        Boolean(activeThread && activeThread.turns.length > 0) &&
        (activeThread!.mode !== mode ||
          (effectiveProvider && activeThread!.provider !== effectiveProvider) ||
          (effectiveModel && activeThread!.model !== effectiveModel));

      sendMutation.mutate({
        agentId,
        prompt,
        mode,
        threadId: configChangedFromActive ? null : store.activeThreadId,
        provider: effectiveProvider || undefined,
        model: effectiveModel || undefined,
        forceNewThread: configChangedFromActive || store.activeThreadId === null,
      });
    },
    [
      draft,
      activeThread,
      mode,
      effectiveProvider,
      effectiveModel,
      sendMutation,
      agentId,
      store.activeThreadId,
    ],
  );

  const handleNewThread = useCallback(() => {
    setThreadsOpen(false);
    setProviderOverride(null);
    setModeOverride(null);
    setStore((prev) => ({ ...prev, activeThreadId: null }));
    selectThreadMutation.mutate({ agentId, threadId: null });
    setTimeout(() => {
      inputRef.current?.focus?.();
    }, 50);
  }, [selectThreadMutation, agentId]);

  const handleCopyAnswer = useCallback(
    async (turn: SidechatTurn) => {
      if (!turn.answer.trim()) return;
      try {
        await copyText(turn.answer);
        setCopiedTurnId(turn.id);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedTurnId(null), 1500);
        toast.show("Copied answer", { variant: "success" });
      } catch {
        toast.error("Could not copy. Select text and copy manually.");
      }
    },
    [toast],
  );

  const handleInsertToChat = useCallback(
    async (turn: SidechatTurn) => {
      if (!turn.answer.trim()) return;
      if (!mainComposer) {
        toast.error("Main agent composer is unavailable.");
        return;
      }
      const formatted = formatComposerQuote(turn.prompt, turn.answer, mainComposer.prompt);
      mainComposer.insertText(formatted);
      try {
        await mainComposer.focus();
      } catch {
        // Text is already inserted even if focus could not move.
      }
      toast.show("Inserted into main chat composer", { variant: "success" });
    },
    [mainComposer, toast],
  );

  const handleKeyPress = useCallback(
    (event: { nativeEvent: { key: string }; preventDefault?: () => void }) => {
      if (layout.platform !== "web") return;
      const native = event.nativeEvent as { key: string; shiftKey?: boolean };
      if (native.key === "Enter" && !native.shiftKey) {
        event.preventDefault?.();
        handleSubmit();
      }
    },
    [layout.platform, handleSubmit],
  );

  const handleScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    const distanceFromBottom = contentSize.height - (contentOffset.y + layoutMeasurement.height);
    stickToBottomRef.current = distanceFromBottom < 48;
  }, []);

  const styles = useMemo(
    () => ({
      root: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        paddingHorizontal: compact ? 10 : 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
        gap: 8,
      },
      threadTrigger: {
        flex: 1,
        minWidth: 0,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      threadTriggerText: {
        flex: 1,
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      threadCountPill: {
        paddingHorizontal: 5,
        paddingVertical: 1,
        borderRadius: 999,
        backgroundColor: theme.colors.surface2,
      },
      threadCountText: {
        color: theme.colors.foregroundMuted,
        fontSize: 10,
        fontWeight: "600" as const,
      },
      headerActions: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      iconBtn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      iconBtnText: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      drawer: {
        maxHeight: 220,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
      },
      drawerRow: (selected: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        paddingHorizontal: compact ? 10 : 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
        gap: 8,
      }),
      drawerRowLeft: {
        flex: 1,
        minWidth: 0,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 7,
      },
      drawerTitle: {
        flex: 1,
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      drawerEmpty: {
        padding: 14,
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        textAlign: "center" as const,
      },
      scroll: {
        flex: 1,
      },
      scrollContent: {
        padding: compact ? 10 : 12,
        gap: 12,
        flexGrow: 1,
      },
      emptyContainer: {
        flex: 1,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        paddingHorizontal: 16,
        paddingVertical: 28,
        gap: 10,
      },
      emptyIconWrap: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      emptyTitle: {
        color: theme.colors.foreground,
        fontSize: 14,
        fontWeight: "600" as const,
        textAlign: "center" as const,
      },
      emptySubtitle: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        lineHeight: 17,
        textAlign: "center" as const,
        maxWidth: 280,
      },
      starterRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        marginTop: 4,
      },
      starterPill: (active: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.surface2 : theme.colors.surface1,
      }),
      starterText: (active: boolean) => ({
        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "600" as const,
      }),
      turnCard: {
        gap: 8,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
      },
      questionBubble: {
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 6,
      },
      questionText: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 18,
      },
      metaRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      metaLeft: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flexShrink: 1,
      },
      modeTag: (turnMode: SidechatMode) => ({
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 6,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: turnMode === "task" ? theme.colors.accent : theme.colors.border,
      }),
      modeTagText: {
        color: theme.colors.foregroundMuted,
        fontSize: 10,
        fontWeight: "600" as const,
      },
      metaText: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
      },
      statusChip: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
      },
      answerBox: {
        paddingHorizontal: 2,
        gap: 6,
      },
      pendingText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        fontStyle: "italic" as const,
      },
      errorBox: {
        flexDirection: "row" as const,
        alignItems: "flex-start" as const,
        gap: 6,
        padding: 8,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
      },
      errorText: {
        flex: 1,
        color: theme.colors.statusDanger,
        fontSize: 12,
        lineHeight: 16,
      },
      actionRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
        paddingTop: 2,
      },
      actionBtnPrimary: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 5,
        borderRadius: 7,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.accent,
      },
      actionBtnPrimaryText: {
        color: theme.colors.foreground,
        fontSize: 11,
        fontWeight: "600" as const,
      },
      actionBtn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 7,
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      actionBtnText: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "500" as const,
      },
      composerWrap: {
        padding: compact ? 8 : 10,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
      },
      composerBox: {
        backgroundColor: theme.colors.surface1,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 12,
        paddingHorizontal: 10,
        paddingTop: 8,
        paddingBottom: 8,
        gap: 8,
      },
      composerTopRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 6,
      },
      modeSegment: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        backgroundColor: theme.colors.surface0,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        padding: 2,
        gap: 2,
      },
      modeOption: (active: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 6,
        backgroundColor: active ? theme.colors.surface2 : "transparent",
      }),
      modeOptionText: (active: boolean) => ({
        color: active ? theme.colors.foreground : theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: active ? ("600" as const) : ("500" as const),
      }),
      modelPill: {
        flexShrink: 1,
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
        backgroundColor: theme.colors.surface0,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      modelPillText: {
        flexShrink: 1,
        color: theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "500" as const,
      },
      textInput: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 18,
        minHeight: compact ? 38 : 44,
        maxHeight: 132,
        textAlignVertical: "top" as const,
        paddingVertical: 2,
      },
      composerBottomRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      composerHint: {
        flex: 1,
        color: theme.colors.foregroundMuted,
        fontSize: 11,
      },
      composerButtons: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
      },
      stopBtn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
      },
      stopBtnText: {
        color: theme.colors.statusDanger,
        fontSize: 11,
        fontWeight: "600" as const,
      },
      sendBtn: (enabled: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 4,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        backgroundColor: enabled ? theme.colors.accent : theme.colors.surface2,
      }),
      sendBtnText: (enabled: boolean) => ({
        color: enabled ? theme.colors.accentForeground : theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "600" as const,
      }),
    }),
    [theme, compact],
  );

  const canSend = draft.trim().length > 0 && !sendMutation.isPending;

  return (
    <View style={styles.root}>
      {/* Compact Header */}
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Toggle sidechat threads list"
          onPress={() => setThreadsOpen((open) => !open)}
          style={styles.threadTrigger}
        >
          <Icon name="MessageSquareText" size={13} color={theme.colors.accent} />
          <Text style={styles.threadTriggerText} numberOfLines={1}>
            {activeThread ? activeThread.title : "New Sidechat"}
          </Text>
          {store.threads.length > 0 ? (
            <View style={styles.threadCountPill}>
              <Text style={styles.threadCountText}>{store.threads.length}</Text>
            </View>
          ) : null}
          <Icon
            name={threadsOpen ? "ChevronUp" : "ChevronDown"}
            size={13}
            color={theme.colors.foregroundMuted}
          />
        </Pressable>

        <View style={styles.headerActions}>
          {activeThread ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Archive current sidechat thread"
              onPress={() => archiveThreadMutation.mutate({ agentId, threadId: activeThread.id })}
              style={styles.iconBtn}
            >
              <Icon name="Archive" size={13} color={theme.colors.foregroundMuted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="New sidechat thread"
            onPress={handleNewThread}
            style={styles.iconBtn}
          >
            <Icon name="Plus" size={13} color={theme.colors.foreground} />
            <Text style={styles.iconBtnText}>New</Text>
          </Pressable>
        </View>
      </View>

      {/* Collapsible Thread Switcher */}
      {threadsOpen ? (
        <ScrollView style={styles.drawer}>
          {store.threads.length === 0 ? (
            <Text style={styles.drawerEmpty}>No sidechat threads for this agent yet.</Text>
          ) : (
            store.threads.map((thread) => {
              const selected = thread.id === store.activeThreadId;
              const running = thread.turns.some(
                (t) => t.status === "running" || t.status === "queued",
              );
              return (
                <View key={thread.id} style={styles.drawerRow(selected)}>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Switch to thread ${thread.title}`}
                    onPress={() => {
                      setProviderOverride(null);
                      setModeOverride(null);
                      setThreadsOpen(false);
                      setStore((prev) => ({ ...prev, activeThreadId: thread.id }));
                      selectThreadMutation.mutate({ agentId, threadId: thread.id });
                    }}
                    style={styles.drawerRowLeft}
                  >
                    <ProviderIcon
                      provider={thread.provider}
                      size={13}
                      color={theme.colors.foregroundMuted}
                    />
                    <View style={styles.modeTag(thread.mode)}>
                      <Text style={styles.modeTagText}>
                        {thread.mode === "ask" ? "Ask" : "Task"}
                      </Text>
                    </View>
                    <Text style={styles.drawerTitle} numberOfLines={1}>
                      {thread.title}
                    </Text>
                    {running ? (
                      <Icon name="Sparkles" size={11} color={theme.colors.accent} />
                    ) : null}
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Archive thread ${thread.title}`}
                    onPress={() => archiveThreadMutation.mutate({ agentId, threadId: thread.id })}
                    hitSlop={6}
                  >
                    <Icon name="Archive" size={13} color={theme.colors.foregroundMuted} />
                  </Pressable>
                </View>
              );
            })
          )}
        </ScrollView>
      ) : null}

      {/* Conversation Transcript */}
      {renderTranscriptBody()}

      {/* Bottom Composer */}
      <View style={styles.composerWrap}>
        <View style={styles.composerBox}>
          <View style={styles.composerTopRow}>
            <View style={styles.modeSegment}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to Ask mode"
                onPress={() => setModeOverride({ threadId: activeKey, mode: "ask" })}
                style={styles.modeOption(mode === "ask")}
              >
                <Icon
                  name="MessageSquare"
                  size={11}
                  color={mode === "ask" ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text style={styles.modeOptionText(mode === "ask")}>Ask</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to Task mode"
                onPress={() => setModeOverride({ threadId: activeKey, mode: "task" })}
                style={styles.modeOption(mode === "task")}
              >
                <Icon
                  name="Wrench"
                  size={11}
                  color={mode === "task" ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text style={styles.modeOptionText(mode === "task")}>Task</Text>
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Select provider and model"
              onPress={() => setPickerOpen(true)}
              style={styles.modelPill}
            >
              {effectiveProvider ? (
                <ProviderIcon
                  provider={effectiveProvider}
                  size={12}
                  color={theme.colors.foregroundMuted}
                />
              ) : null}
              <Text style={styles.modelPillText} numberOfLines={1}>
                {modelDisplay}
              </Text>
              <Icon name="ChevronDown" size={12} color={theme.colors.foregroundMuted} />
            </Pressable>
          </View>

          <TextInput
            ref={inputRef as never}
            value={draft}
            onChangeText={setDraft}
            onKeyPress={handleKeyPress as never}
            multiline
            placeholder={
              mode === "ask" ? "Ask a quick question (/btw)..." : "Describe a side task (/side)..."
            }
            placeholderTextColor={theme.colors.foregroundMuted}
            style={styles.textInput}
          />

          <View style={styles.composerBottomRow}>
            <Text style={styles.composerHint} numberOfLines={1}>
              {formatComposerHint(activeIsBusy, queuedCount, mode)}
            </Text>

            <View style={styles.composerButtons}>
              {activeIsBusy && activeThread ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Stop active sidechat turn"
                  disabled={stopMutation.isPending}
                  onPress={() => stopMutation.mutate({ agentId, threadId: activeThread.id })}
                  style={styles.stopBtn}
                >
                  <Icon name="Square" size={10} color={theme.colors.statusDanger} />
                  <Text style={styles.stopBtnText}>Stop</Text>
                </Pressable>
              ) : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={activeIsBusy ? "Queue follow-up" : "Send prompt"}
                disabled={!canSend}
                onPress={() => handleSubmit()}
                style={styles.sendBtn(canSend)}
              >
                <Icon
                  name="ArrowUp"
                  size={13}
                  color={canSend ? theme.colors.accentForeground : theme.colors.foregroundMuted}
                />
                {activeIsBusy ? <Text style={styles.sendBtnText(canSend)}>Queue</Text> : null}
              </Pressable>
            </View>
          </View>
        </View>
      </View>

      <ProviderPickerModal
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        theme={theme}
        compact={compact}
        providers={providers}
        loading={providersQuery.isLoading}
        selectedProvider={effectiveProvider}
        selectedModel={effectiveModel}
        mainProvider={agent?.provider ?? null}
        mainModel={agent?.model ?? null}
        onSelect={(provider, model) => {
          const nextKey =
            activeThread &&
            activeThread.turns.length > 0 &&
            (activeThread.provider !== provider || activeThread.model !== model)
              ? null
              : activeKey;
          setProviderOverride({ threadId: nextKey, provider, model });
          if (nextKey === null && activeThread) {
            setStore((prev) => ({ ...prev, activeThreadId: null }));
            selectThreadMutation.mutate({ agentId, threadId: null });
          }
        }}
        onResetToMain={() => {
          if (!agent?.provider) return;
          const mainModel = agent.model ?? "";
          setProviderOverride(null);
          if (
            activeThread &&
            activeThread.turns.length > 0 &&
            (activeThread.provider !== agent.provider || activeThread.model !== mainModel)
          ) {
            setStore((prev) => ({ ...prev, activeThreadId: null }));
            selectThreadMutation.mutate({ agentId, threadId: null });
          }
        }}
      />
    </View>
  );

  function renderTurnStatusChip(turn: SidechatTurn, duration: string | null) {
    if (turn.status === "queued") {
      return (
        <>
          <Icon name="Clock" size={11} color={theme.colors.foregroundMuted} />
          <Text style={styles.metaText}>Queued</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel queued message"
            hitSlop={6}
            onPress={() =>
              cancelQueuedMutation.mutate({
                agentId,
                threadId: turn.threadId,
                turnId: turn.id,
              })
            }
          >
            <Icon name="X" size={12} color={theme.colors.foregroundMuted} />
          </Pressable>
        </>
      );
    }
    if (turn.status === "running") {
      return (
        <>
          <Icon name="Sparkles" size={11} color={theme.colors.accent} />
          <Text style={[styles.metaText, { color: theme.colors.accent }]}>
            {turn.activeActivity || "Streaming..."}
          </Text>
        </>
      );
    }
    if (turn.status === "stopped") {
      return <Text style={[styles.metaText, { color: theme.colors.statusWarning }]}>Stopped</Text>;
    }
    if (turn.status === "error") {
      return (
        <>
          <Icon name="AlertCircle" size={11} color={theme.colors.statusDanger} />
          <Text style={[styles.metaText, { color: theme.colors.statusDanger }]}>Failed</Text>
        </>
      );
    }
    return duration ? <Text style={styles.metaText}>{duration}</Text> : null;
  }

  function renderTurnAnswerBody(turn: SidechatTurn, hasAnswer: boolean) {
    if (turn.status === "queued") {
      return <Text style={styles.pendingText}>Queued behind the active reply.</Text>;
    }
    if (hasAnswer) {
      return <Markdown>{turn.answer}</Markdown>;
    }
    if (turn.status === "running") {
      return <Text style={styles.pendingText}>{turn.activeActivity || "Thinking..."}</Text>;
    }
    return null;
  }

  function renderTranscriptBody() {
    if (streamState.status === "error" && !initialized) {
      return (
        <View style={styles.emptyContainer}>
          <Icon name="AlertCircle" size={22} color={theme.colors.statusDanger} />
          <Text style={styles.emptyTitle}>Connection issue</Text>
          <Text style={styles.emptySubtitle}>{streamState.error.message}</Text>
        </View>
      );
    }
    if (!initialized) {
      return <Loading />;
    }
    return (
      <ScrollView
        ref={scrollRef as never}
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        onScroll={handleScroll}
        scrollEventThrottle={100}
      >
        {!activeThread || activeThread.turns.length === 0 ? (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconWrap}>
              <Icon name="MessageSquareText" size={20} color={theme.colors.accent} />
            </View>
            <Text style={styles.emptyTitle}>Ask alongside your main agent</Text>
            <Text style={styles.emptySubtitle}>
              New threads digest recent main-chat context automatically and keep all replies out of
              your main timeline.
            </Text>
            <View style={styles.starterRow}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setModeOverride({ threadId: activeKey, mode: "ask" });
                  inputRef.current?.focus?.();
                }}
                style={styles.starterPill(mode === "ask")}
              >
                <Icon
                  name="MessageSquare"
                  size={12}
                  color={mode === "ask" ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text style={styles.starterText(mode === "ask")}>/btw · Ask</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setModeOverride({ threadId: activeKey, mode: "task" });
                  inputRef.current?.focus?.();
                }}
                style={styles.starterPill(mode === "task")}
              >
                <Icon
                  name="Wrench"
                  size={12}
                  color={mode === "task" ? theme.colors.accent : theme.colors.foregroundMuted}
                />
                <Text style={styles.starterText(mode === "task")}>/side · Task</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          activeThread.turns.map((turn) => {
            const duration = formatDuration(turn.startedAt, turn.finishedAt);
            const modelName = shortModelLabel(turn.model, turn.provider, providers);
            const isCopied = copiedTurnId === turn.id;
            const hasAnswer = turn.answer.trim().length > 0;

            return (
              <View key={turn.id} style={styles.turnCard}>
                <View style={styles.questionBubble}>
                  <Text selectable style={styles.questionText}>
                    {turn.prompt}
                  </Text>
                  <View style={styles.metaRow}>
                    <View style={styles.metaLeft}>
                      <View style={styles.modeTag(turn.mode)}>
                        <Text style={styles.modeTagText}>
                          {turn.mode === "ask" ? "Ask" : "Task"}
                        </Text>
                      </View>
                      <ProviderIcon
                        provider={turn.provider}
                        size={11}
                        color={theme.colors.foregroundMuted}
                      />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {modelName}
                      </Text>
                    </View>
                    <View style={styles.statusChip}>{renderTurnStatusChip(turn, duration)}</View>
                  </View>
                </View>

                <View style={styles.answerBox}>
                  {renderTurnAnswerBody(turn, hasAnswer)}

                  {turn.error ? (
                    <View style={styles.errorBox}>
                      <Icon name="AlertCircle" size={13} color={theme.colors.statusDanger} />
                      <Text selectable style={styles.errorText}>
                        {turn.error}
                      </Text>
                    </View>
                  ) : null}

                  {hasAnswer || turn.status === "error" || turn.status === "stopped" ? (
                    <View style={styles.actionRow}>
                      {hasAnswer ? (
                        <>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Insert sidechat answer into main chat composer"
                            disabled={!mainComposer}
                            onPress={() => void handleInsertToChat(turn)}
                            style={styles.actionBtnPrimary}
                          >
                            <Icon name="CornerDownLeft" size={12} color={theme.colors.accent} />
                            <Text style={styles.actionBtnPrimaryText}>Insert to chat</Text>
                          </Pressable>
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Copy sidechat answer"
                            onPress={() => void handleCopyAnswer(turn)}
                            style={styles.actionBtn}
                          >
                            <Icon
                              name={isCopied ? "Check" : "Copy"}
                              size={12}
                              color={
                                isCopied ? theme.colors.statusSuccess : theme.colors.foregroundMuted
                              }
                            />
                            <Text style={styles.actionBtnText}>{isCopied ? "Copied" : "Copy"}</Text>
                          </Pressable>
                        </>
                      ) : null}

                      {turn.status === "error" || turn.status === "stopped" ? (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Retry this sidechat prompt"
                          onPress={() => handleSubmit(turn.prompt)}
                          style={styles.actionBtn}
                        >
                          <Icon name="RotateCcw" size={12} color={theme.colors.foregroundMuted} />
                          <Text style={styles.actionBtnText}>Retry</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>
    );
  }
}

function formatComposerHint(
  activeIsBusy: boolean,
  queuedCount: number,
  mode: SidechatMode,
): string {
  if (activeIsBusy) {
    return queuedCount > 0
      ? `${queuedCount} queued · follow-ups wait in order`
      : "Reply active · follow-ups queue safely";
  }
  return mode === "ask"
    ? "Read-only · main chat untouched"
    : "Workspace task · main chat untouched";
}
