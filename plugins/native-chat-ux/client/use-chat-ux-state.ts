import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useCallback, useMemo, useState } from "react";
import {
  type AgentOrchestrationState,
  type ChatUxStreamEvent,
  chatUxAgentStream,
  chatuxDismissQuestionRpc,
  chatuxRespondPermissionRpc,
  chatuxSaveQuestionDraftRpc,
  chatuxSetAutoApproveRpc,
  chatuxStopAgentRpc,
  chatuxSubmitQuestionRpc,
} from "../shared/contracts";
import type { QuestionDraft } from "../shared/questions";

const EMPTY_STATE: AgentOrchestrationState = {
  subagents: [],
  timelineSubagents: [],
  bubbledPermissions: [],
  questions: [],
  scopedAutoApprove: false,
};

function readErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;
}

export function useChatUxState(agentId: string) {
  const toast = useToast();
  const [state, setState] = useState<AgentOrchestrationState>(EMPTY_STATE);
  const [initialized, setInitialized] = useState(false);
  const [pendingPermissionKey, setPendingPermissionKey] = useState<string | null>(null);
  const [pendingQuestionKey, setPendingQuestionKey] = useState<string | null>(null);
  const [pendingStopAgentId, setPendingStopAgentId] = useState<string | null>(null);
  const [pendingAutoApprove, setPendingAutoApprove] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [questionErrorByKey, setQuestionErrorByKey] = useState<Record<string, string>>({});

  const subInput = useMemo(() => ({ agentId }), [agentId]);
  const handleEvent = useCallback((event: ChatUxStreamEvent) => {
    if (event.type === "snapshot") {
      setState(event.state);
      setInitialized(true);
    }
  }, []);
  const streamState = useSubscription(chatUxAgentStream, subInput, handleEvent);

  const setAutoApproveRpc = useRpc(chatuxSetAutoApproveRpc);
  const respondPermissionRpc = useRpc(chatuxRespondPermissionRpc);
  const saveDraftRpc = useRpc(chatuxSaveQuestionDraftRpc);
  const submitQuestionRpc = useRpc(chatuxSubmitQuestionRpc);
  const dismissQuestionRpc = useRpc(chatuxDismissQuestionRpc);
  const stopAgentRpc = useRpc(chatuxStopAgentRpc);

  const setQuestionError = useCallback((key: string, message: string | null) => {
    setQuestionErrorByKey((prev) => {
      if (!message) {
        if (!Object.hasOwn(prev, key)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: message };
    });
  }, []);

  const toggleAutoApprove = useCallback(
    async (enabled: boolean) => {
      setPendingAutoApprove(true);
      setActionError(null);
      try {
        const res = await setAutoApproveRpc({ agentId, enabled });
        setState((prev) => ({ ...prev, scopedAutoApprove: res.scopedAutoApprove }));
        toast.show(
          res.scopedAutoApprove ? "Scoped auto-approve enabled" : "Scoped auto-approve disabled",
          { variant: "success" },
        );
      } catch (error) {
        const msg = readErrorMessage(error, "Failed to update scoped auto-approve.");
        setActionError(msg);
        toast.error(msg);
      } finally {
        setPendingAutoApprove(false);
      }
    },
    [agentId, setAutoApproveRpc, toast],
  );

  const respondPermission = useCallback(
    async (input: {
      key: string;
      targetAgentId: string;
      requestId: string;
      behavior: "allow" | "deny";
      selectedActionId?: string;
    }) => {
      setPendingPermissionKey(input.key);
      setActionError(null);
      try {
        const res = await respondPermissionRpc({
          targetAgentId: input.targetAgentId,
          requestId: input.requestId,
          behavior: input.behavior,
          selectedActionId: input.selectedActionId,
        });
        if (!res.ok) {
          const msg = res.error ?? "Failed to respond to permission.";
          setActionError(msg);
          toast.error(msg);
        }
      } catch (error) {
        const msg = readErrorMessage(error, "Failed to respond to permission.");
        setActionError(msg);
        toast.error(msg);
      } finally {
        setPendingPermissionKey(null);
      }
    },
    [respondPermissionRpc, toast],
  );

  const saveQuestionDraft = useCallback(
    async (key: string, draft: QuestionDraft) => {
      try {
        await saveDraftRpc({ key, draft });
      } catch {
        // Draft remains in local component state if transient save fails.
      }
    },
    [saveDraftRpc],
  );

  const submitQuestion = useCallback(
    async (key: string, draft: QuestionDraft) => {
      setPendingQuestionKey(key);
      setQuestionError(key, null);
      try {
        const res = await submitQuestionRpc({ key, draft });
        if (!res.ok) {
          const msg = res.error ?? "Failed to submit question answers.";
          setQuestionError(key, msg);
          toast.error(msg);
          return;
        }
        toast.show(
          res.mode === "deferred-message" ? "Answers sent to chat" : "Question answers submitted",
          { variant: "success" },
        );
      } catch (error) {
        const msg = readErrorMessage(error, "Failed to submit question answers.");
        setQuestionError(key, msg);
        toast.error(msg);
      } finally {
        setPendingQuestionKey(null);
      }
    },
    [setQuestionError, submitQuestionRpc, toast],
  );

  const dismissQuestion = useCallback(
    async (key: string) => {
      setPendingQuestionKey(key);
      setQuestionError(key, null);
      try {
        const res = await dismissQuestionRpc({ key });
        if (!res.ok) {
          const msg = res.error ?? "Failed to dismiss question.";
          setQuestionError(key, msg);
          toast.error(msg);
        }
      } catch (error) {
        const msg = readErrorMessage(error, "Failed to dismiss question.");
        setQuestionError(key, msg);
        toast.error(msg);
      } finally {
        setPendingQuestionKey(null);
      }
    },
    [dismissQuestionRpc, setQuestionError, toast],
  );

  const stopAgent = useCallback(
    async (targetAgentId: string) => {
      setPendingStopAgentId(targetAgentId);
      setActionError(null);
      try {
        const res = await stopAgentRpc({ agentId: targetAgentId });
        if (!res.ok) {
          const msg = res.error ?? "Failed to stop child agent.";
          setActionError(msg);
          toast.error(msg);
          return;
        }
        toast.show("Stop requested", { variant: "success" });
      } catch (error) {
        const msg = readErrorMessage(error, "Failed to stop child agent.");
        setActionError(msg);
        toast.error(msg);
      } finally {
        setPendingStopAgentId(null);
      }
    },
    [stopAgentRpc, toast],
  );

  return {
    state,
    initialized,
    streamError: streamState.status === "error" ? streamState.error.message : null,
    pendingPermissionKey,
    pendingQuestionKey,
    pendingStopAgentId,
    pendingAutoApprove,
    actionError,
    questionErrorByKey,
    toggleAutoApprove,
    respondPermission,
    saveQuestionDraft,
    submitQuestion,
    dismissQuestion,
    stopAgent,
  };
}
