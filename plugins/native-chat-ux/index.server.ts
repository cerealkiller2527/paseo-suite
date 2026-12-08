import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  chatUxAgentStream,
  chatuxDismissQuestionRpc,
  chatuxRespondPermissionRpc,
  chatuxSaveQuestionDraftRpc,
  chatuxSetAutoApproveRpc,
  chatuxStopAgentRpc,
  chatuxSubmitQuestionRpc,
} from "./shared/contracts";
import { DEFAULT_CHAT_UX_SETTINGS, chatUxSettings, type ChatUxSettings } from "./shared/settings";
import { ChatUxOrchestrator } from "./server/orchestrator";
import { flushPersistedWrites } from "./server/persist";

function syncSettings(
  orchestrator: ChatUxOrchestrator,
  state: { status: string; values?: ChatUxSettings },
): void {
  orchestrator.setSettings(
    state.status === "ready" && state.values ? state.values : DEFAULT_CHAT_UX_SETTINGS,
  );
}

export default function contribute(server: PluginServerContext) {
  const orchestrator = new ChatUxOrchestrator();
  const settings = server.registerSettings(chatUxSettings);

  void (async () => {
    try {
      syncSettings(orchestrator, await settings.read());
    } catch {
      // Fall back to default settings if initial read fails.
    }
  })();

  const cleanups: Array<() => void> = [];
  cleanups.push(settings.subscribe((state) => syncSettings(orchestrator, state)));

  server.handle(chatUxAgentStream, async ({ agentId }, { paseo, push, signal }) => {
    await orchestrator.ensureInitialized(paseo);
    if (signal.aborted) return;

    const unsubscribe = orchestrator.subscribeAgent(agentId, push);
    try {
      const snapshot = await orchestrator.buildSnapshot(paseo, agentId);
      if (!signal.aborted) {
        await push({ type: "snapshot", state: snapshot });
      }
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

  server.handle(chatuxSetAutoApproveRpc, async (input, { paseo }) => {
    return orchestrator.setAutoApprove(paseo, input);
  });

  server.handle(chatuxRespondPermissionRpc, async (input, { paseo }) => {
    return orchestrator.respondPermission(paseo, input);
  });

  server.handle(chatuxSaveQuestionDraftRpc, async (input, { paseo }) => {
    return orchestrator.saveQuestionDraft(paseo, input);
  });

  server.handle(chatuxSubmitQuestionRpc, async (input, { paseo }) => {
    return orchestrator.submitQuestion(paseo, input);
  });

  server.handle(chatuxDismissQuestionRpc, async (input, { paseo }) => {
    return orchestrator.dismissQuestion(paseo, input);
  });

  server.handle(chatuxStopAgentRpc, async (input, { paseo }) => {
    return orchestrator.stopAgent(paseo, input);
  });

  cleanups.push(
    server.addHook("agent.permission.before", async (payload, { paseo }) => {
      await orchestrator.handlePermissionBefore(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.permission.after", async (payload, { paseo }) => {
      await orchestrator.handlePermissionAfter(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.turn.before", async (payload, { paseo }) => {
      await orchestrator.handleTurnBefore(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.turn.after", async (payload, { paseo }) => {
      await orchestrator.handleTurnAfter(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.create.after", async (payload, { paseo }) => {
      await orchestrator.handleAgentCreateAfter(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.archive.after", async (payload, { paseo }) => {
      await orchestrator.handleAgentArchiveAfter(payload, paseo);
    }),
  );
  cleanups.push(
    server.addHook("agent.close.after", async (payload, { paseo }) => {
      await orchestrator.handleAgentCloseAfter(payload, paseo);
    }),
  );

  return async () => {
    for (const cleanup of cleanups) {
      cleanup();
    }
    await flushPersistedWrites();
  };
}
