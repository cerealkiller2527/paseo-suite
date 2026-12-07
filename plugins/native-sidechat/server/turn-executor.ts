import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SidechatThread, SidechatTurn } from "../shared/contracts";
import type { SidechatSettings } from "../shared/settings";
import {
  buildInitialSidePrompt,
  buildMainContextDigest,
  buildRecoveryPrompt,
  formatFollowupPrompt,
} from "./context";
import { resolveSideModeId } from "./providers";
import { emitThreadUpsert, emitTurnUpsert, scheduleSave } from "./store";
import { clearPendingDelta, scheduleTurnDelta } from "./stream";

export type PaseoApi = PluginHandlerContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

export interface ThreadRuntime {
  processing: boolean;
  stoppedTurnIds: Set<string>;
  activeTurnId: string | null;
  abortActiveTurn: ((turnId: string) => void) | null;
}

const TURN_TIMEOUT_MS = 5 * 60_000;

function describeToolCall(
  name: string,
  detail: { type: string; filePath?: string; command?: string; query?: string },
): string {
  if (detail.type === "read" && detail.filePath) {
    return `Reading ${detail.filePath.split("/").pop() || detail.filePath}...`;
  }
  if ((detail.type === "edit" || detail.type === "write") && detail.filePath) {
    return `Updating ${detail.filePath.split("/").pop() || detail.filePath}...`;
  }
  if (detail.type === "shell" && detail.command) {
    const shortCmd = detail.command.replace(/\s+/g, " ").trim().slice(0, 36);
    return `Running ${shortCmd}...`;
  }
  if (detail.type === "search" && detail.query) {
    return `Searching ${detail.query.slice(0, 30)}...`;
  }
  return `Using ${name}...`;
}

async function fetchFinalTurnText(handle: AgentHandle, fallbackText: string): Promise<string> {
  try {
    let page: Awaited<ReturnType<typeof handle.timeline.refetch>>;
    try {
      page = await handle.timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true });
    } catch {
      page = await handle.timeline.refetch({ direction: "tail", limit: 40 });
    }

    const items = page.entries.map((entry) => entry.item);
    let lastUserIndex = -1;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i]?.type === "user_message") {
        lastUserIndex = i;
        break;
      }
    }

    const assistantParts: string[] = [];
    for (let i = lastUserIndex + 1; i < items.length; i += 1) {
      const item = items[i];
      if (item?.type === "assistant_message" && item.text.trim().length > 0) {
        assistantParts.push(item.text);
      }
    }
    if (assistantParts.length > 0) {
      return assistantParts.join("\n\n");
    }
  } catch {
    // Ignore refetch error; fall back to streamed or lastMessage text.
  }
  return fallbackText;
}

async function ensureSideAgentHandle(
  paseo: PaseoApi,
  thread: SidechatThread,
  turn: SidechatTurn,
  settings: SidechatSettings,
  isStopped: () => boolean,
): Promise<{ handle: AgentHandle; isNewSession: boolean; initialPrompt: string } | null> {
  if (thread.sideAgentId) {
    try {
      const existing = await paseo.agents.ref(thread.sideAgentId).refresh();
      if (existing && !existing.agent.archivedAt) {
        return {
          handle: paseo.agents.ref(thread.sideAgentId),
          isNewSession: false,
          initialPrompt: "",
        };
      }
    } catch {
      // Side agent was removed externally; fall through to recreate with context.
    }
    thread.sideAgentId = null;
    emitThreadUpsert(thread);
  }

  if (isStopped()) return null;

  const mainRef = await paseo.agents.ref(thread.mainAgentId).refresh();
  const main = mainRef?.agent ?? null;
  const workspaceId = main?.workspaceId ?? thread.workspaceId;

  const digest = await buildMainContextDigest(paseo, thread.mainAgentId, settings.contextTurns);
  if (isStopped()) return null;

  const modeId = await resolveSideModeId(
    paseo,
    thread.provider,
    main?.cwd,
    thread.mode,
    main?.provider ?? thread.provider,
    main?.currentModeId ?? null,
  );
  if (isStopped()) return null;

  const prefix = thread.mode === "ask" ? "[Sidechat · Ask]" : "[Sidechat · Task]";
  const handle = await paseo.workspaces.ref(workspaceId).agents.create({
    config: {
      provider: `${thread.provider}/${thread.model}`,
      ...(modeId ? { modeId } : {}),
    },
    title: `${prefix} ${thread.title}`,
    background: true,
    labels: {
      "native-sidechat": "thread",
      "sidechat-mode": thread.mode,
    },
    ...(settings.attachToMain ? { parent: thread.mainAgentId } : {}),
  });

  if (isStopped()) {
    void handle.archive().catch(() => {});
    return null;
  }

  thread.sideAgentId = handle.id;
  emitThreadUpsert(thread);

  const priorTurns = thread.turns.filter(
    (item) => item.id !== turn.id && (item.status === "done" || item.status === "stopped"),
  );
  const initialPrompt =
    priorTurns.length > 0
      ? buildRecoveryPrompt(digest, priorTurns, turn.prompt, thread.mode, turn.reference)
      : buildInitialSidePrompt(digest, turn.prompt, thread.mode, turn.reference);

  return { handle, isNewSession: true, initialPrompt };
}

export async function executeTurn(
  paseo: PaseoApi,
  thread: SidechatThread,
  turn: SidechatTurn,
  rt: ThreadRuntime,
  settings: SidechatSettings,
): Promise<void> {
  let unsubscribe: ReturnType<AgentHandle["timeline"]["subscribe"]> | null = null;
  let answerBuffer = "";
  let hadToolBetweenText = false;

  const isTurnStopped = () => rt.stoppedTurnIds.has(turn.id) || thread.archived;

  let resolveAbort: (() => void) | null = null;
  const abortPromise = new Promise<{ kind: "aborted" }>((resolve) => {
    resolveAbort = () => resolve({ kind: "aborted" });
  });
  rt.abortActiveTurn = (targetTurnId) => {
    if (targetTurnId === turn.id) resolveAbort?.();
  };

  try {
    const prepared = await ensureSideAgentHandle(paseo, thread, turn, settings, isTurnStopped);
    if (!prepared || isTurnStopped()) {
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.error = null;
      return;
    }

    const { handle, isNewSession, initialPrompt } = prepared;

    unsubscribe = handle.timeline.subscribe((update) => {
      if (isTurnStopped()) return;
      const { event } = update;
      if (event.type !== "timeline") return;
      const item = event.item;
      if (item.type === "assistant_message") {
        if (hadToolBetweenText && answerBuffer.length > 0 && !answerBuffer.endsWith("\n\n")) {
          answerBuffer += "\n\n";
        }
        answerBuffer += item.text;
        hadToolBetweenText = false;
        turn.answer = answerBuffer;
        turn.activeActivity = null;
        scheduleTurnDelta(thread, turn);
      } else if (item.type === "tool_call") {
        if (answerBuffer.length > 0) hadToolBetweenText = true;
        turn.activeActivity = describeToolCall(item.name, item.detail);
        scheduleTurnDelta(thread, turn);
      } else if (item.type === "reasoning" && !answerBuffer) {
        turn.activeActivity = "Thinking...";
        scheduleTurnDelta(thread, turn);
      }
    });

    await unsubscribe.ready;

    if (isTurnStopped()) {
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.error = null;
      return;
    }

    turn.activeActivity = "Thinking...";
    scheduleTurnDelta(thread, turn);

    const promptToSend = isNewSession
      ? initialPrompt
      : formatFollowupPrompt(turn.prompt, thread.mode, turn.reference);

    const runPromise = handle.run(promptToSend, {
      activeTurnBehavior: "queue",
      timeoutMs: TURN_TIMEOUT_MS,
    });
    // Prevent late rejections if stop aborts the race before handle.run settles.
    void runPromise.catch(() => {});

    const raceOutcome = await Promise.race([
      runPromise.then((res) => ({ kind: "result" as const, res })),
      abortPromise,
    ]);

    clearPendingDelta(turn.id);

    if (raceOutcome.kind === "aborted" || isTurnStopped()) {
      turn.answer = answerBuffer || turn.answer;
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.error = null;
      return;
    }

    const result = raceOutcome.res;
    if (result.status === "idle") {
      const canonical = await fetchFinalTurnText(
        handle,
        result.lastMessage?.trim() ? result.lastMessage : answerBuffer,
      );
      turn.answer = canonical || answerBuffer || result.lastMessage || "";
      turn.status = "done";
      turn.activeActivity = null;
      turn.error = null;
    } else if (result.status === "permission") {
      turn.answer = answerBuffer;
      turn.status = "error";
      turn.activeActivity = null;
      turn.error =
        thread.mode === "ask"
          ? "This question triggered a tool permission check in Ask mode. Switch to Task mode (/side) to allow workspace actions."
          : "The side agent requested permission approval. Use Ask mode for read-only questions or inspect the workspace permissions.";
    } else if (result.status === "timeout") {
      turn.answer = answerBuffer;
      turn.status = "error";
      turn.activeActivity = null;
      turn.error = "Timed out waiting for a reply from the provider.";
    } else {
      turn.answer = answerBuffer;
      turn.status = "error";
      turn.activeActivity = null;
      turn.error = result.error ?? "The side agent turn ended unexpectedly.";
    }
  } catch (error) {
    clearPendingDelta(turn.id);
    if (isTurnStopped()) {
      turn.answer = answerBuffer || turn.answer;
      turn.status = "stopped";
      turn.error = null;
    } else {
      turn.answer = answerBuffer;
      turn.status = "error";
      turn.error = error instanceof Error ? error.message : String(error);
    }
    turn.activeActivity = null;
  } finally {
    rt.abortActiveTurn = null;
    rt.stoppedTurnIds.delete(turn.id);
    if (unsubscribe) {
      try {
        await unsubscribe.release();
      } catch {
        // Ignore cleanup failures.
      }
    }
    turn.finishedAt = Date.now();
    emitTurnUpsert(thread, turn);
    scheduleSave();
  }
}
