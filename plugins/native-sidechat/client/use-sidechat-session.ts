import type { PluginRpcContract } from "@getpaseo/plugin";
import type { ZodType, output as ZodOutput } from "zod";
import {
  useAgent,
  useComposers,
  useRpc,
  useSettings,
  useSubscription,
} from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type SidechatReference,
  type SidechatStreamEvent,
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
import {
  consumePendingSidechatIntent,
  subscribeSidechatIntent,
  type SidechatPanelIntent,
} from "./events";
import {
  INITIAL_STREAM_STATE,
  applyStreamEvent,
  didThreadConfigChange,
  formatComposerQuote,
  shortModelLabel,
  summarizeThreadQueue,
} from "./stream-state";

interface ModeOverride {
  threadId: string | null;
  mode: SidechatMode;
  fromPreInit?: boolean;
}

interface ProviderOverride {
  threadId: string | null;
  provider: string;
  model: string;
}

function useSidechatMutation<InputSchema extends ZodType, OutputSchema extends ZodType>(
  contract: PluginRpcContract<InputSchema, OutputSchema>,
  fallbackMessage: string,
) {
  const toast = useToast();
  const rpc = useRpc(contract);
  return useMutation<ZodOutput<OutputSchema>, Error, Parameters<typeof rpc>[0]>({
    mutationFn: rpc,
    onError: (e) => toast.error(e instanceof Error ? e.message : fallbackMessage),
  });
}

export function useSidechatSession(agentId: string) {
  const toast = useToast();
  const agent = useAgent(agentId, (s) => ({
    id: s.id,
    provider: s.provider,
    model: s.model,
    cwd: s.cwd,
  }));
  const settingsState = useSettings(sidechatSettings);
  const defaultMode =
    settingsState.status === "ready"
      ? settingsState.values.defaultMode
      : DEFAULT_SIDECHAT_SETTINGS.defaultMode;
  const [mainComposer] = useComposers({ agentId });

  const [store, setStore] = useState(INITIAL_STREAM_STATE);
  const [initialized, setInitialized] = useState(false);
  const [modeOverride, setModeOverride] = useState<ModeOverride | null>(null);
  const [providerOverride, setProviderOverride] = useState<ProviderOverride | null>(null);
  const [draft, setDraft] = useState("");
  const [reference, setReference] = useState<SidechatReference | null>(null);
  const [scrollSignal, setScrollSignal] = useState(0);

  const inputRef = useRef<{ focus?: () => void } | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const initializedRef = useRef(false);

  const subscriptionInput = useMemo(() => ({ agentId }), [agentId]);
  const handleStreamEvent = useCallback((event: SidechatStreamEvent) => {
    setStore((prev) => applyStreamEvent(prev, event));
    if (event.type === "snapshot") {
      initializedRef.current = true;
      setInitialized(true);
      setModeOverride((prev) =>
        prev?.fromPreInit ? { threadId: event.activeThreadId, mode: prev.mode } : prev,
      );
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

  const sendMut = useSidechatMutation(sidechatSendRpc, "Failed to send sidechat prompt.");
  const stopMut = useSidechatMutation(sidechatStopRpc, "Failed to stop generation.");
  const selectMut = useSidechatMutation(sidechatSelectThreadRpc, "Failed to switch thread.");
  const archiveMut = useSidechatMutation(sidechatArchiveThreadRpc, "Failed to archive thread.");
  const cancelMut = useSidechatMutation(sidechatCancelQueuedRpc, "Failed to cancel queued item.");

  const activeThread = useMemo(
    () => store.threads.find((t) => t.id === store.activeThreadId) ?? null,
    [store.threads, store.activeThreadId],
  );
  const activeKey = activeThread?.id ?? null;

  useEffect(() => {
    activeKeyRef.current = activeKey;
  }, [activeKey]);

  const mode =
    modeOverride?.threadId === activeKey ? modeOverride.mode : (activeThread?.mode ?? defaultMode);

  const scheduleFocus = useCallback((delayMs = 60) => {
    if (focusTimerRef.current) clearTimeout(focusTimerRef.current);
    focusTimerRef.current = setTimeout(() => {
      focusTimerRef.current = null;
      inputRef.current?.focus?.();
    }, delayMs);
  }, []);

  useEffect(() => {
    const applyIntent = (intent: SidechatPanelIntent) => {
      if (intent.agentId !== agentId) return;
      if (intent.mode) {
        setModeOverride({
          threadId: activeKeyRef.current,
          mode: intent.mode,
          fromPreInit: !initializedRef.current,
        });
      }
      if (intent.draftPrompt !== undefined) setDraft(intent.draftPrompt);
      if (intent.reference !== undefined) setReference(intent.reference);
      if (intent.focusInput) scheduleFocus(60);
    };

    const unsub = subscribeSidechatIntent((intent) => {
      if (intent.agentId !== agentId) return;
      consumePendingSidechatIntent(agentId);
      applyIntent(intent);
    });
    const pending = consumePendingSidechatIntent(agentId);
    if (pending) applyIntent(pending);

    return () => {
      unsub();
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
    };
  }, [agentId, scheduleFocus]);

  const effectiveProvider =
    providerOverride?.threadId === activeKey
      ? providerOverride.provider
      : (activeThread?.provider ?? agent?.provider ?? "");
  const effectiveModel =
    providerOverride?.threadId === activeKey
      ? providerOverride.model
      : (activeThread?.model ?? agent?.model ?? "");

  const submitPrompt = useCallback(
    (override?: { prompt: string; reference?: SidechatReference }) => {
      const prompt = (override?.prompt ?? draft).trim();
      if (!prompt) return;
      const attachedRef = override ? override.reference : (reference ?? undefined);
      if (!override) {
        setDraft("");
        setReference(null);
      }
      setScrollSignal((prev) => prev + 1);

      const changed = didThreadConfigChange(activeThread, mode, effectiveProvider, effectiveModel);
      sendMut.mutate(
        {
          agentId,
          prompt,
          mode,
          threadId: changed ? null : store.activeThreadId,
          provider: effectiveProvider || undefined,
          model: effectiveModel || undefined,
          forceNewThread: changed || store.activeThreadId === null,
          ...(attachedRef ? { reference: attachedRef } : {}),
        },
        {
          onError: () => {
            if (!override) {
              setDraft((cur) => cur || prompt);
              if (attachedRef) setReference((cur) => cur ?? attachedRef);
            }
          },
        },
      );
    },
    [
      draft,
      reference,
      activeThread,
      mode,
      effectiveProvider,
      effectiveModel,
      sendMut,
      agentId,
      store.activeThreadId,
    ],
  );

  const selectThread = (threadId: string | null) => {
    setProviderOverride(null);
    setModeOverride(null);
    setStore((prev) => ({ ...prev, activeThreadId: threadId }));
    selectMut.mutate({ agentId, threadId });
    if (threadId === null) scheduleFocus(50);
  };

  const quoteToMain = async (turn: SidechatTurn) => {
    if (!turn.answer.trim()) return;
    if (!mainComposer) {
      toast.error("Main agent composer is unavailable.");
      return;
    }
    mainComposer.insertText(formatComposerQuote(turn.prompt, turn.answer, mainComposer.prompt));
    await mainComposer.focus().catch(() => {});
    toast.show("Quoted into main chat composer", { variant: "success" });
  };

  const queueStats = summarizeThreadQueue(activeThread);

  return {
    agent,
    providers,
    providersLoading: providersQuery.isLoading,
    store,
    initialized,
    streamError: streamState.status === "error" ? streamState.error.message : null,
    activeThread,
    mode,
    effectiveProvider,
    effectiveModel,
    modelDisplay: effectiveProvider
      ? shortModelLabel(effectiveModel, effectiveProvider, providers)
      : "Select model",
    draft,
    setDraft,
    reference,
    setReference,
    activeIsBusy: queueStats.isBusy,
    queuedCount: queueStats.queuedCount,
    sending: sendMut.isPending,
    stopping: stopMut.isPending,
    archiving: archiveMut.isPending,
    cancelingTurnId: cancelMut.isPending ? (cancelMut.variables?.turnId ?? null) : null,
    canQuoteToMain: Boolean(mainComposer),
    scrollSignal,
    inputRef,
    scheduleFocus,
    setMode: (nextMode: SidechatMode) => setModeOverride({ threadId: activeKey, mode: nextMode }),
    selectProviderModel: (provider: string, model: string) => {
      const changed = didThreadConfigChange(activeThread, mode, provider, model);
      setProviderOverride({ threadId: changed ? null : activeKey, provider, model });
      if (changed) selectThread(null);
    },
    resetToMainModel: () => {
      if (!agent?.provider) return;
      setProviderOverride(null);
      if (didThreadConfigChange(activeThread, mode, agent.provider, agent.model ?? "")) {
        selectThread(null);
      }
    },
    submitPrompt,
    stopThread: () => {
      if (activeThread) stopMut.mutate({ agentId, threadId: activeThread.id });
    },
    cancelQueued: (threadId: string, turnId: string) =>
      cancelMut.mutate({ agentId, threadId, turnId }),
    selectThread,
    archiveThread: (threadId: string) => archiveMut.mutate({ agentId, threadId }),
    quoteToMain,
  };
}
