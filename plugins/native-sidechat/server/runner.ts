import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SidechatThread, SidechatTurn } from "../shared/contracts";
import {
  DEFAULT_SIDECHAT_SETTINGS,
  type SidechatMode,
  type SidechatSettings,
} from "../shared/settings";
import { buildInitialSidePrompt, buildMainContextDigest, buildRecoveryPrompt } from "./context";
import { resolveSideModeId, resolveTargetProviderAndModel } from "./providers";
import {
  appendTurnRecord,
  broadcastEvent,
  clearPendingDelta,
  createThreadRecord,
  emitThreadUpsert,
  emitTurnUpsert,
  ensureLoaded,
  findThreadBySideAgentId,
  findThreadsByMainAgentId,
  getActiveThreadId,
  getThread,
  markThreadArchived,
  scheduleSave,
  scheduleTurnDelta,
  setActiveThreadId,
  toThreadMeta,
} from "./store";

type PaseoApi = PluginHandlerContext["paseo"];
type AgentHandle = ReturnType<PaseoApi["agents"]["ref"]>;

interface ThreadRuntime {
  processing: boolean;
  rerunRequested: boolean;
  stopRequested: boolean;
  stoppedTurnIds: Set<string>;
  activeTurnId: string | null;
}

const TURN_TIMEOUT_MS = 5 * 60_000;
const RELOAD_TIMEOUT_MS = 8_000;
const TITLE_MAX_LEN = 54;

const runtimes = new Map<string, ThreadRuntime>();
let activeSettings: SidechatSettings = DEFAULT_SIDECHAT_SETTINGS;

export function applyRunnerSettings(next: SidechatSettings): void {
  activeSettings = next;
}

function getRuntime(threadId: string): ThreadRuntime {
  let rt = runtimes.get(threadId);
  if (!rt) {
    rt = {
      processing: false,
      rerunRequested: false,
      stopRequested: false,
      stoppedTurnIds: new Set(),
      activeTurnId: null,
    };
    runtimes.set(threadId, rt);
  }
  return rt;
}

function truncateTitle(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, " ").trim();
  if (singleLine.length <= TITLE_MAX_LEN) return singleLine;
  return `${singleLine.slice(0, TITLE_MAX_LEN - 3)}...`;
}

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
      page = await handle.timeline.refetch({
        direction: "tail",
        limit: 1,
        wholeTurns: true,
      });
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
      if (!item) continue;
      if (item.type === "assistant_message" && item.text.trim().length > 0) {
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

export async function submitSidechatPrompt(
  paseo: PaseoApi,
  input: {
    agentId: string;
    prompt: string;
    mode: SidechatMode;
    threadId?: string | null;
    provider?: string;
    model?: string;
    forceNewThread?: boolean;
  },
): Promise<{ threadId: string; turnId: string }> {
  await ensureLoaded();

  const mainRef = await paseo.agents.ref(input.agentId).refresh();
  if (!mainRef) {
    throw new Error("Main agent could not be found.");
  }
  const main = mainRef.agent;
  if (!main.workspaceId) {
    throw new Error("Main agent is not attached to a workspace.");
  }

  const resolved = await resolveTargetProviderAndModel(
    paseo,
    main.cwd,
    input.provider,
    input.model,
    main.provider,
    main.model ?? null,
  );

  let thread: SidechatThread | undefined;
  if (!input.forceNewThread) {
    if (input.threadId) {
      const candidate = getThread(input.threadId);
      if (candidate && candidate.mainAgentId === input.agentId && !candidate.archived) {
        const matchesConfig =
          candidate.mode === input.mode &&
          candidate.provider === resolved.provider &&
          candidate.model === resolved.model;
        if (candidate.turns.length === 0 || matchesConfig) {
          thread = candidate;
        }
      }
    } else {
      const activeId = getActiveThreadId(input.agentId);
      if (activeId) {
        const candidate = getThread(activeId);
        if (
          candidate &&
          candidate.mainAgentId === input.agentId &&
          !candidate.archived &&
          candidate.mode === input.mode &&
          (!input.provider || candidate.provider === resolved.provider) &&
          (!input.model || candidate.model === resolved.model)
        ) {
          thread = candidate;
        }
      }
    }
  }

  if (!thread) {
    thread = createThreadRecord({
      mainAgentId: input.agentId,
      workspaceId: main.workspaceId,
      title: truncateTitle(input.prompt),
      mode: input.mode,
      provider: resolved.provider,
      model: resolved.model,
    });
  } else {
    setActiveThreadId(input.agentId, thread.id);
  }

  const turn = appendTurnRecord(thread, {
    mode: thread.mode,
    prompt: input.prompt,
    provider: thread.provider,
    model: thread.model,
  });

  const rt = getRuntime(thread.id);
  rt.stopRequested = false;
  void drainThreadQueue(paseo, thread.id);

  return { threadId: thread.id, turnId: turn.id };
}

async function drainThreadQueue(paseo: PaseoApi, threadId: string): Promise<void> {
  const rt = getRuntime(threadId);
  if (rt.processing) {
    rt.rerunRequested = true;
    return;
  }
  rt.processing = true;

  try {
    do {
      rt.rerunRequested = false;
      while (true) {
        const thread = getThread(threadId);
        if (!thread || thread.archived || rt.stopRequested) break;

        const nextTurn = thread.turns.find((item) => item.status === "queued");
        if (!nextTurn) break;

        rt.activeTurnId = nextTurn.id;
        nextTurn.status = "running";
        nextTurn.startedAt = Date.now();
        nextTurn.activeActivity = "Preparing...";
        emitTurnUpsert(thread, nextTurn);

        await executeTurn(paseo, thread, nextTurn, rt);
        rt.activeTurnId = null;

        if (rt.stopRequested) {
          break;
        }
      }
    } while (rt.rerunRequested && !rt.stopRequested);
  } finally {
    rt.processing = false;
    rt.activeTurnId = null;
  }
}

async function ensureSideAgentHandle(
  paseo: PaseoApi,
  thread: SidechatThread,
  turn: SidechatTurn,
): Promise<{ handle: AgentHandle; isNewSession: boolean; digestUsed: string }> {
  if (thread.sideAgentId) {
    try {
      const existing = await paseo.agents.ref(thread.sideAgentId).refresh();
      if (existing && !existing.agent.archivedAt) {
        return {
          handle: paseo.agents.ref(thread.sideAgentId),
          isNewSession: false,
          digestUsed: "",
        };
      }
    } catch {
      // Side agent was removed externally; fall through to recreate with context.
    }
    thread.sideAgentId = null;
    emitThreadUpsert(thread);
  }

  const mainRef = await paseo.agents.ref(thread.mainAgentId).refresh();
  const main = mainRef?.agent ?? null;
  const workspaceId = main?.workspaceId ?? thread.workspaceId;

  const digest = await buildMainContextDigest(
    paseo,
    thread.mainAgentId,
    activeSettings.contextTurns,
  );
  const modeId = await resolveSideModeId(
    paseo,
    thread.provider,
    main?.cwd,
    thread.mode,
    main?.provider ?? thread.provider,
    main?.currentModeId ?? null,
  );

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
    ...(activeSettings.attachToMain ? { parent: thread.mainAgentId } : {}),
  });

  thread.sideAgentId = handle.id;
  emitThreadUpsert(thread);

  const priorTurns = thread.turns.filter(
    (item) => item.id !== turn.id && (item.status === "done" || item.status === "stopped"),
  );
  const fullPrompt =
    priorTurns.length > 0
      ? buildRecoveryPrompt(digest, priorTurns, turn.prompt, thread.mode)
      : buildInitialSidePrompt(digest, turn.prompt, thread.mode);

  return { handle, isNewSession: true, digestUsed: fullPrompt };
}

async function executeTurn(
  paseo: PaseoApi,
  thread: SidechatThread,
  turn: SidechatTurn,
  rt: ThreadRuntime,
): Promise<void> {
  let unsubscribe: ReturnType<AgentHandle["timeline"]["subscribe"]> | null = null;
  let answerBuffer = "";
  let hadToolBetweenText = false;

  try {
    const { handle, isNewSession, digestUsed } = await ensureSideAgentHandle(paseo, thread, turn);

    const isTurnStopped = () =>
      rt.stoppedTurnIds.has(turn.id) || rt.stopRequested || thread.archived;

    if (isTurnStopped()) {
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.finishedAt = Date.now();
      emitTurnUpsert(thread, turn);
      return;
    }

    unsubscribe = handle.timeline.subscribe((update) => {
      if (isTurnStopped()) return;
      const { event } = update;
      if (event.type === "timeline") {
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
          if (answerBuffer.length > 0) {
            hadToolBetweenText = true;
          }
          turn.activeActivity = describeToolCall(item.name, item.detail);
          scheduleTurnDelta(thread, turn);
        } else if (item.type === "reasoning") {
          if (!answerBuffer) {
            turn.activeActivity = "Thinking...";
            scheduleTurnDelta(thread, turn);
          }
        }
      }
    });

    await unsubscribe.ready;

    if (isTurnStopped()) {
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.finishedAt = Date.now();
      emitTurnUpsert(thread, turn);
      return;
    }

    turn.activeActivity = "Thinking...";
    scheduleTurnDelta(thread, turn);

    const promptToSend = isNewSession ? digestUsed : turn.prompt;
    const result = await handle.run(promptToSend, {
      activeTurnBehavior: "queue",
      timeoutMs: TURN_TIMEOUT_MS,
    });

    clearPendingDelta(turn.id);

    if (isTurnStopped()) {
      turn.answer = answerBuffer || turn.answer;
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.error = null;
    } else if (result.status === "idle") {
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
    if (rt.stoppedTurnIds.has(turn.id) || rt.stopRequested) {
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

export async function stopSidechatThread(
  paseo: PaseoApi,
  agentId: string,
  threadId: string,
): Promise<boolean> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return false;
  }

  const rt = getRuntime(threadId);
  rt.stopRequested = true;

  let changed = false;
  const now = Date.now();
  for (const turn of thread.turns) {
    if (turn.status === "queued") {
      turn.status = "stopped";
      turn.activeActivity = null;
      turn.error = "Canceled before running.";
      turn.finishedAt = now;
      emitTurnUpsert(thread, turn);
      changed = true;
    }
  }

  const runningTurn = thread.turns.find((item) => item.status === "running");
  if (runningTurn) {
    rt.stoppedTurnIds.add(runningTurn.id);
    changed = true;
  }

  if (thread.sideAgentId) {
    try {
      await Promise.race([
        paseo.agents.ref(thread.sideAgentId).reload(),
        new Promise<void>((resolve) => setTimeout(resolve, RELOAD_TIMEOUT_MS)),
      ]);
    } catch {
      // Session may not survive interruption; clear handle so a follow-up recreates cleanly.
      thread.sideAgentId = null;
      emitThreadUpsert(thread);
    }
  }

  if (runningTurn && runningTurn.status === "running") {
    runningTurn.status = "stopped";
    runningTurn.activeActivity = null;
    runningTurn.finishedAt = Date.now();
    emitTurnUpsert(thread, runningTurn);
  }

  return changed;
}

export async function cancelQueuedSidechatTurn(
  agentId: string,
  threadId: string,
  turnId: string,
): Promise<boolean> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return false;
  }
  const idx = thread.turns.findIndex((item) => item.id === turnId && item.status === "queued");
  if (idx < 0) return false;

  const [removed] = thread.turns.splice(idx, 1);
  if (!removed) return false;
  clearPendingDelta(removed.id);
  thread.updatedAt = Date.now();
  scheduleSave();

  broadcastEvent(thread.mainAgentId, {
    type: "turn_removed",
    threadId: thread.id,
    turnId: removed.id,
  });
  broadcastEvent(thread.mainAgentId, {
    type: "thread_upsert",
    thread: toThreadMeta(thread),
  });
  return true;
}

export async function archiveSidechatThread(
  paseo: PaseoApi,
  agentId: string,
  threadId: string,
): Promise<{ archived: boolean; nextActiveThreadId: string | null }> {
  await ensureLoaded();
  const thread = getThread(threadId);
  if (!thread || thread.mainAgentId !== agentId || thread.archived) {
    return { archived: false, nextActiveThreadId: getActiveThreadId(agentId) };
  }

  const rt = getRuntime(threadId);
  rt.stopRequested = true;

  const sideAgentId = thread.sideAgentId;
  const nextActiveThreadId = markThreadArchived(thread);

  if (sideAgentId) {
    void paseo.agents
      .ref(sideAgentId)
      .archive()
      .catch(() => {});
  }

  return { archived: true, nextActiveThreadId };
}

export async function handleAgentArchivedCleanup(
  paseo: PaseoApi,
  archivedAgentId: string,
): Promise<void> {
  await ensureLoaded();

  const sideThread = findThreadBySideAgentId(archivedAgentId);
  if (sideThread && !sideThread.archived) {
    sideThread.sideAgentId = null;
    emitThreadUpsert(sideThread);
  }

  const ownedThreads = findThreadsByMainAgentId(archivedAgentId);
  for (const thread of ownedThreads) {
    if (thread.archived) continue;
    const rt = getRuntime(thread.id);
    rt.stopRequested = true;
    const sideId = thread.sideAgentId;
    markThreadArchived(thread);
    if (sideId) {
      void paseo.agents
        .ref(sideId)
        .archive()
        .catch(() => {});
    }
  }
}
