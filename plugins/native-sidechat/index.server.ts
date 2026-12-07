import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  sidechatArchiveThreadRpc,
  sidechatCancelQueuedRpc,
  sidechatProvidersRpc,
  sidechatSelectThreadRpc,
  sidechatSendRpc,
  sidechatStopRpc,
  sidechatStream,
} from "./shared/contracts";
import { DEFAULT_SIDECHAT_SETTINGS, sidechatSettings } from "./shared/settings";
import { listUniversalProviders } from "./server/providers";
import {
  applyRunnerSettings,
  archiveSidechatThread,
  cancelQueuedSidechatTurn,
  handleAgentArchivedCleanup,
  stopSidechatThread,
  submitSidechatPrompt,
} from "./server/runner";
import {
  clearAllPendingTimers,
  ensureLoaded,
  flushSave,
  getAgentStateSnapshot,
  setActiveThreadId,
} from "./server/store";
import { addStreamSubscriber } from "./server/stream";

function syncSettings(state: { status: string; values?: typeof DEFAULT_SIDECHAT_SETTINGS }): void {
  applyRunnerSettings(
    state.status === "ready" && state.values ? state.values : DEFAULT_SIDECHAT_SETTINGS,
  );
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(sidechatSettings);

  void (async () => {
    try {
      syncSettings(await settings.read());
    } catch {
      // Fall back to default settings if initial read fails.
    }
  })();
  const unsubSettings = settings.subscribe(syncSettings);

  server.handle(sidechatStream, async ({ agentId }, { push, signal }) => {
    await ensureLoaded();
    if (signal.aborted) return;

    const unsubscribe = addStreamSubscriber(agentId, push);
    try {
      const snapshot = getAgentStateSnapshot(agentId);
      await push({
        type: "snapshot",
        threads: snapshot.threads,
        activeThreadId: snapshot.activeThreadId,
      });

      await new Promise<void>((resolve) => {
        if (signal.aborted) {
          resolve();
          return;
        }
        signal.addEventListener("abort", () => resolve(), { once: true });
      });
    } finally {
      unsubscribe();
    }
  });

  server.handle(sidechatProvidersRpc, async ({ cwd }, { paseo }) => {
    const providers = await listUniversalProviders(paseo, cwd);
    return { providers };
  });

  server.handle(sidechatSendRpc, async (input, { paseo }) => {
    return submitSidechatPrompt(paseo, input);
  });

  server.handle(sidechatStopRpc, async ({ agentId, threadId }, { paseo }) => {
    const stopped = await stopSidechatThread(paseo, agentId, threadId);
    return { stopped };
  });

  server.handle(sidechatCancelQueuedRpc, async ({ agentId, threadId, turnId }) => {
    const canceled = await cancelQueuedSidechatTurn(agentId, threadId, turnId);
    return { canceled };
  });

  server.handle(sidechatSelectThreadRpc, async ({ agentId, threadId }) => {
    await ensureLoaded();
    const activeThreadId = setActiveThreadId(agentId, threadId);
    return { activeThreadId };
  });

  server.handle(sidechatArchiveThreadRpc, async ({ agentId, threadId }, { paseo }) => {
    return archiveSidechatThread(paseo, agentId, threadId);
  });

  const unsubArchiveHook = server.addHook("agent.archive.after", async ({ agent }, { paseo }) => {
    await handleAgentArchivedCleanup(paseo, agent.id);
  });

  return async () => {
    unsubSettings();
    unsubArchiveHook();
    clearAllPendingTimers();
    await flushSave();
  };
}
