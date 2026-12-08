import type { PluginHandlerContext, PluginHookPayload, PluginHooks } from "@getpaseo/plugin/server";
import type { AgentOrchestrationState, ChatUxStreamEvent } from "../shared/contracts";
import type { QuestionDraft } from "../shared/questions";
import { DEFAULT_CHAT_UX_SETTINGS, type ChatUxSettings } from "../shared/settings";
import { LineageRegistry } from "./lineage";
import { PermissionBroker } from "./permission-broker";
import { loadPersistedState, savePersistedState } from "./persist";
import { QuestionStore, toErrorMessage } from "./question-store";
import { AgentStreamBus, defaultExecFile, type ExecFileFn } from "./stream-bus";
import { WorkspaceRoots } from "./workspace-roots";

type PaseoApi = PluginHandlerContext["paseo"];
type Hook<Name extends keyof PluginHooks> = PluginHookPayload<Name>;

export type { ExecFileFn } from "./stream-bus";

export interface OrchestratorOptions {
  execFile?: ExecFileFn;
  now?: () => number;
}

export class ChatUxOrchestrator {
  private readonly lineage = new LineageRegistry();
  private readonly streamBus = new AgentStreamBus();
  private readonly permissionBroker: PermissionBroker;
  private readonly questionStore: QuestionStore;
  private readonly execFile: ExecFileFn;
  private readonly workspaceRoots: WorkspaceRoots;

  private settings: ChatUxSettings = DEFAULT_CHAT_UX_SETTINGS;
  private initPromise: Promise<void> | null = null;
  private seeded = false;

  constructor(options: OrchestratorOptions = {}) {
    const now = options.now ?? Date.now;
    this.execFile = options.execFile ?? defaultExecFile;
    this.permissionBroker = new PermissionBroker(now);
    this.workspaceRoots = new WorkspaceRoots(this.execFile, now);
    this.questionStore = new QuestionStore(now);
  }

  setSettings(next: ChatUxSettings): void {
    this.settings = next;
  }

  getLineage(): LineageRegistry {
    return this.lineage;
  }

  async ensureInitialized(paseo?: PaseoApi): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const persisted = await loadPersistedState();
        this.questionStore.loadFromRecord(persisted.questions);
        this.permissionBroker.loadAutoApprove(persisted.autoApproveParents);
      })();
    }
    await this.initPromise;
    if (paseo && !this.seeded) {
      this.seeded = true;
      try {
        const list = await paseo.agents.list({ filter: { includeArchived: false } });
        if (!Array.isArray(list.entries)) return;
        this.lineage.seedFromEntries(list.entries);
        if (this.questionStore.reconcileFromEntries(list.entries)) {
          this.scheduleSave();
        }
      } catch {
        // Minimal mocks or disconnected daemons still populate via lifecycle hooks.
      }
    }
  }

  private scheduleSave(): void {
    void savePersistedState({
      version: 1,
      questions: this.questionStore.toRecord(),
      autoApproveParents: this.permissionBroker.toAutoApproveRecord(),
    });
  }

  // The flag lives on the root parent: that is where the permission hook reads it.
  isAutoApproveEnabled(agentId: string): boolean {
    return this.permissionBroker.isAutoApproveEnabled(
      this.lineage.getRootParentId(agentId),
      this.settings.defaultScopedAutoApprove,
    );
  }

  private syncAttention(agentId: string): void {
    const needsAttention =
      this.permissionBroker.hasPendingForAgent(agentId) ||
      this.questionStore.hasLiveForAgent(agentId);
    if (needsAttention) {
      this.lineage.setAttention(agentId, true, "permission");
      return;
    }
    if (this.lineage.getNode(agentId)?.attentionReason === "permission") {
      this.lineage.setAttention(agentId, false, null);
    }
  }

  private async commitAndNotify(
    paseo: PaseoApi,
    agentId: string,
    options: { save?: boolean; targets?: readonly string[] } = {},
  ): Promise<void> {
    this.syncAttention(agentId);
    if (options.save) {
      this.scheduleSave();
    }
    const targets = options.targets ?? this.lineage.getAncestorIds(agentId);
    await this.streamBus.publishMany(targets, async (targetId) => ({
      type: "snapshot",
      state: await this.buildSnapshot(paseo, targetId),
    }));
  }

  async buildSnapshot(paseo: PaseoApi, targetAgentId: string): Promise<AgentOrchestrationState> {
    await this.ensureInitialized(paseo);
    const subagents = this.lineage.listDescendants(targetAgentId);
    const descendantIds = new Set(subagents.map((item) => item.id));
    const timelineSubagents = await this.lineage.fetchTimelineSubagents(paseo, targetAgentId);

    return {
      subagents,
      timelineSubagents,
      bubbledPermissions: this.permissionBroker.listForSubtree(targetAgentId, descendantIds),
      questions: this.questionStore.listForSubtree(targetAgentId, descendantIds),
      scopedAutoApprove: this.isAutoApproveEnabled(targetAgentId),
    };
  }

  subscribeAgent(
    agentId: string,
    listener: (event: ChatUxStreamEvent) => Promise<void> | void,
  ): () => void {
    return this.streamBus.subscribe(agentId, listener);
  }

  async handlePermissionBefore(
    payload: Hook<"agent.permission.before">,
    paseo: PaseoApi,
  ): Promise<void> {
    await this.ensureInitialized(paseo);
    const { agent, request } = payload;
    this.lineage.upsertFromHookAgent(agent);
    const ancestors = this.lineage.getAncestorIds(agent.id);
    const rootParentId = ancestors[ancestors.length - 1] ?? agent.id;

    if (request.kind === "question") {
      if (!this.settings.persistQuestions) return;
      if (!this.questionStore.trackLive(payload, rootParentId)) return;
      await this.commitAndNotify(paseo, agent.id, { save: true, targets: ancestors });
      return;
    }

    const isChild = Boolean(agent.parentAgentId) || rootParentId !== agent.id;
    if (!isChild) return;

    const bubbled = await this.permissionBroker.handleChildPermissionBefore({
      paseo,
      payload,
      allowedRoots: () =>
        this.workspaceRoots.resolve(this.lineage.getNode(rootParentId)?.cwd, agent.cwd),
      rootParentId,
      defaultAutoApprove: this.settings.defaultScopedAutoApprove,
      bubbleChildPermissions: this.settings.bubbleChildPermissions,
    });
    if (bubbled) {
      await this.commitAndNotify(paseo, agent.id, { targets: ancestors });
    }
  }

  async handlePermissionAfter(
    payload: Hook<"agent.permission.after">,
    paseo: PaseoApi,
  ): Promise<void> {
    await this.ensureInitialized(paseo);
    const { agent, requestId, resolution } = payload;
    this.lineage.upsertFromHookAgent(agent);
    const key = `${agent.id}:${requestId}`;
    const removedBubble = this.permissionBroker.deleteByKey(key);
    const questionChanged = this.questionStore.resolveAfter(key, resolution);

    if (removedBubble || questionChanged) {
      await this.commitAndNotify(paseo, agent.id, { save: questionChanged });
    } else {
      this.syncAttention(agent.id);
    }
  }

  async handleTurnBefore(payload: Hook<"agent.turn.before">, paseo: PaseoApi): Promise<void> {
    await this.ensureInitialized(paseo);
    this.lineage.upsertFromHookAgent(payload.agent, "running");
    const changed = this.questionStore.deferLiveForAgent(payload.agent.id);
    await this.commitAndNotify(paseo, payload.agent.id, { save: changed });
  }

  async handleTurnAfter(payload: Hook<"agent.turn.after">, paseo: PaseoApi): Promise<void> {
    await this.ensureInitialized(paseo);
    const { agent, outcome } = payload;
    this.lineage.upsertFromHookAgent(agent, outcome.kind === "failed" ? "error" : "idle");
    if (outcome.kind === "failed") {
      this.lineage.setAttention(agent.id, true, "error");
    }
    await this.commitAndNotify(paseo, agent.id);
  }

  async handleAgentCreateAfter(
    payload: Hook<"agent.create.after">,
    paseo: PaseoApi,
  ): Promise<void> {
    await this.ensureInitialized(paseo);
    this.lineage.upsertFromHookAgent(payload.agent, "idle");
    await this.commitAndNotify(paseo, payload.agent.id);
  }

  async handleAgentArchiveAfter(
    payload: Hook<"agent.archive.after">,
    paseo: PaseoApi,
  ): Promise<void> {
    await this.ensureInitialized(paseo);
    const agentId = payload.agent.id;
    const ancestors = this.lineage.getAncestorIds(agentId);

    this.permissionBroker.clearForAgent(agentId);
    const deletedQuestions = this.questionStore.deleteForAgent(agentId);
    const deletedAutoApprove = this.permissionBroker.deleteAutoApprove(agentId);
    this.lineage.removeAgent(agentId);
    await this.commitAndNotify(paseo, agentId, {
      save: deletedQuestions || deletedAutoApprove,
      targets: ancestors,
    });
  }

  async handleAgentCloseAfter(payload: Hook<"agent.close.after">, paseo: PaseoApi): Promise<void> {
    await this.ensureInitialized(paseo);
    const agentId = payload.agent.id;
    this.permissionBroker.clearForAgent(agentId);
    const changed = this.questionStore.deferLiveForAgent(agentId);
    this.lineage.setStatus(agentId, "closed");
    await this.commitAndNotify(paseo, agentId, { save: changed });
  }

  async setAutoApprove(
    paseo: PaseoApi,
    input: { agentId: string; enabled: boolean },
  ): Promise<{ scopedAutoApprove: boolean }> {
    await this.ensureInitialized(paseo);
    const rootId = this.lineage.getRootParentId(input.agentId);
    this.permissionBroker.setAutoApprove(rootId, input.enabled);
    const tree = [rootId, ...this.lineage.listDescendants(rootId).map((node) => node.id)];
    await this.commitAndNotify(paseo, input.agentId, { save: true, targets: tree });
    return { scopedAutoApprove: this.isAutoApproveEnabled(input.agentId) };
  }

  async respondPermission(
    paseo: PaseoApi,
    input: {
      targetAgentId: string;
      requestId: string;
      behavior: "allow" | "deny";
      selectedActionId?: string;
      message?: string;
    },
  ): Promise<{ ok: boolean; error?: string }> {
    await this.ensureInitialized(paseo);
    const result = await this.permissionBroker.respondPermission(paseo, input);
    if (result.ok) {
      await this.commitAndNotify(paseo, input.targetAgentId);
    }
    return result;
  }

  async saveQuestionDraft(
    paseo: PaseoApi,
    input: { key: string; draft: QuestionDraft },
  ): Promise<{ ok: boolean }> {
    await this.ensureInitialized(paseo);
    const result = this.questionStore.saveDraft(input.key, input.draft);
    if (!result.ok || !result.targetAgentId) return { ok: false };
    await this.commitAndNotify(paseo, result.targetAgentId, { save: true });
    return { ok: true };
  }

  async submitQuestion(
    paseo: PaseoApi,
    input: { key: string; draft: QuestionDraft },
  ): Promise<{ ok: boolean; mode: "permission" | "deferred-message"; error?: string }> {
    await this.ensureInitialized(paseo);
    const result = await this.questionStore.submit(paseo, input.key, input.draft);
    if (result.changed && result.targetAgentId) {
      await this.commitAndNotify(paseo, result.targetAgentId, { save: true });
    }
    return { ok: result.ok, mode: result.mode, ...(result.error ? { error: result.error } : {}) };
  }

  async dismissQuestion(
    paseo: PaseoApi,
    input: { key: string },
  ): Promise<{ ok: boolean; error?: string }> {
    await this.ensureInitialized(paseo);
    const result = await this.questionStore.dismiss(paseo, input.key);
    if (result.changed && result.targetAgentId) {
      await this.commitAndNotify(paseo, result.targetAgentId, { save: true });
    }
    return { ok: result.ok, ...(result.error ? { error: result.error } : {}) };
  }

  async stopAgent(
    paseo: PaseoApi,
    input: { agentId: string },
  ): Promise<{ ok: boolean; error?: string }> {
    await this.ensureInitialized(paseo);
    const cli = process.env.PASEO_CLI?.trim() || "paseo";
    try {
      await this.execFile(cli, ["agent", "stop", input.agentId], { timeout: 10_000 });
      this.lineage.setStatus(input.agentId, "idle");
      await this.commitAndNotify(paseo, input.agentId);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: toErrorMessage(error, "Failed to stop agent.") };
    }
  }
}
