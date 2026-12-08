import type { PluginHandlerContext, PluginHookPayload } from "@getpaseo/plugin/server";
import type { TrackedQuestionItem } from "../shared/contracts";
import {
  buildQuestionAnswers,
  createEmptyQuestionDraft,
  formatDeferredAnswersMarkdown,
  parseQuestionItems,
  shouldSubmitEmptyOnDismiss,
  type QuestionDraft,
} from "../shared/questions";

type PaseoApi = PluginHandlerContext["paseo"];
type PermissionBeforePayload = PluginHookPayload<"agent.permission.before">;
type PermissionAfterPayload = PluginHookPayload<"agent.permission.after">;

function toPlainRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  return { ...(value as Record<string, unknown>) };
}

export function toErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message.trim().length > 0 ? error.message : fallback;
}

async function isStillPending(paseo: PaseoApi, item: TrackedQuestionItem): Promise<boolean> {
  try {
    const result = await paseo.agents.ref(item.targetAgentId).refresh();
    return result?.agent.pendingPermissions.some((req) => req.id === item.requestId) ?? false;
  } catch {
    return false;
  }
}

export class QuestionStore {
  private readonly items = new Map<string, TrackedQuestionItem>();
  private readonly dismissedKeys = new Set<string>();

  constructor(private readonly now: () => number) {}

  loadFromRecord(record: Record<string, TrackedQuestionItem>): void {
    for (const [key, item] of Object.entries(record)) {
      this.items.set(key, item);
    }
  }

  toRecord(): Record<string, TrackedQuestionItem> {
    const out: Record<string, TrackedQuestionItem> = {};
    for (const [key, item] of this.items.entries()) {
      out[key] = item;
    }
    return out;
  }

  hasLiveForAgent(agentId: string): boolean {
    for (const item of this.items.values()) {
      if (item.targetAgentId === agentId && item.status === "live") {
        return true;
      }
    }
    return false;
  }

  reconcileFromEntries(
    entries: ReadonlyArray<{
      agent: { id: string; pendingPermissions?: ReadonlyArray<{ id: string }> };
    }>,
  ): boolean {
    const pendingByAgent = new Map<string, Set<string>>();
    for (const entry of entries) {
      pendingByAgent.set(
        entry.agent.id,
        new Set((entry.agent.pendingPermissions ?? []).map((req) => req.id)),
      );
    }
    let changed = false;
    for (const item of this.items.values()) {
      if (item.status !== "live") continue;
      const pendingIds = pendingByAgent.get(item.targetAgentId);
      if (pendingIds && !pendingIds.has(item.requestId)) {
        item.status = "deferred";
        item.updatedAt = this.now();
        changed = true;
      }
    }
    return changed;
  }

  trackLive(payload: PermissionBeforePayload, rootParentId: string): boolean {
    const { agent, request } = payload;
    const parsed = parseQuestionItems(request.input);
    if (parsed.length === 0) return false;

    const key = `${agent.id}:${request.id}`;
    const existing = this.items.get(key);
    const title = request.title?.trim() || parsed[0]?.question.slice(0, 120) || "Question";

    this.items.set(key, {
      key,
      requestId: request.id,
      targetAgentId: agent.id,
      targetAgentTitle: agent.title,
      isChild: agent.id !== rootParentId,
      title,
      description: request.description ?? null,
      questions: parsed,
      rawInput: toPlainRecord(request.input),
      status: "live",
      draft: existing?.draft ?? createEmptyQuestionDraft(),
      updatedAt: this.now(),
    });
    return true;
  }

  // A deny can also be Paseo cancelling the prompt, so only our own dismiss deletes.
  resolveAfter(key: string, resolution: PermissionAfterPayload["resolution"]): boolean {
    const tracked = this.items.get(key);
    if (!tracked) return false;

    const explicitDismiss = this.dismissedKeys.delete(key);
    if (resolution.behavior === "allow" || explicitDismiss) {
      this.items.delete(key);
    } else {
      tracked.status = "deferred";
      tracked.updatedAt = this.now();
    }
    return true;
  }

  deferLiveForAgent(agentId: string): boolean {
    let changed = false;
    for (const item of this.items.values()) {
      if (item.targetAgentId === agentId && item.status === "live") {
        item.status = "deferred";
        item.updatedAt = this.now();
        changed = true;
      }
    }
    return changed;
  }

  deleteForAgent(agentId: string): boolean {
    let changed = false;
    for (const [key, item] of this.items.entries()) {
      if (item.targetAgentId === agentId) {
        this.items.delete(key);
        this.dismissedKeys.delete(key);
        changed = true;
      }
    }
    return changed;
  }

  listForSubtree(targetAgentId: string, descendantIds: ReadonlySet<string>): TrackedQuestionItem[] {
    return Array.from(this.items.values())
      .filter(
        (item) => item.targetAgentId === targetAgentId || descendantIds.has(item.targetAgentId),
      )
      .map((item) => ({
        ...item,
        isChild: item.targetAgentId !== targetAgentId,
      }))
      .toSorted((a, b) => {
        if (a.status !== b.status) {
          return a.status === "live" ? -1 : 1;
        }
        return b.updatedAt - a.updatedAt;
      });
  }

  saveDraft(key: string, draft: QuestionDraft): { ok: boolean; targetAgentId?: string } {
    const item = this.items.get(key);
    if (!item) return { ok: false };
    item.draft = draft;
    item.updatedAt = this.now();
    return { ok: true, targetAgentId: item.targetAgentId };
  }

  // Deferred always has a way out, so a card stays live only if Paseo confirms the request.
  private async deferUnlessPending(paseo: PaseoApi, item: TrackedQuestionItem): Promise<void> {
    if (await isStillPending(paseo, item)) return;
    item.status = "deferred";
    item.updatedAt = this.now();
  }

  async submit(
    paseo: PaseoApi,
    key: string,
    draft: QuestionDraft,
  ): Promise<{
    ok: boolean;
    mode: "permission" | "deferred-message";
    error?: string;
    targetAgentId?: string;
    changed: boolean;
  }> {
    const item = this.items.get(key);
    if (!item) {
      return {
        ok: false,
        mode: "deferred-message",
        error: "Question is no longer tracked.",
        changed: false,
      };
    }

    item.draft = draft;
    item.updatedAt = this.now();

    if (item.status === "live") {
      const answers = buildQuestionAnswers(item.questions, draft);
      const updatedInput = { ...item.rawInput, answers };
      try {
        await paseo.agents.ref(item.targetAgentId).respondToPermission({
          requestId: item.requestId,
          response: { behavior: "allow", updatedInput },
        });
        this.items.delete(key);
        return { ok: true, mode: "permission", targetAgentId: item.targetAgentId, changed: true };
      } catch (error) {
        await this.deferUnlessPending(paseo, item);
        return {
          ok: false,
          mode: "permission",
          error: toErrorMessage(error, "Failed to submit answers."),
          targetAgentId: item.targetAgentId,
          changed: true,
        };
      }
    }

    const markdown = formatDeferredAnswersMarkdown(item.title, item.questions, draft);
    try {
      await paseo.agents.ref(item.targetAgentId).send(markdown);
      this.items.delete(key);
      return {
        ok: true,
        mode: "deferred-message",
        targetAgentId: item.targetAgentId,
        changed: true,
      };
    } catch (error) {
      return {
        ok: false,
        mode: "deferred-message",
        error: toErrorMessage(error, "Failed to send deferred answers."),
        targetAgentId: item.targetAgentId,
        changed: true,
      };
    }
  }

  async dismiss(
    paseo: PaseoApi,
    key: string,
  ): Promise<{ ok: boolean; error?: string; targetAgentId?: string; changed: boolean }> {
    const item = this.items.get(key);
    if (!item) {
      return { ok: false, error: "Question is no longer tracked.", changed: false };
    }

    if (item.status === "live") {
      if (shouldSubmitEmptyOnDismiss(item.questions)) {
        const answers = buildQuestionAnswers(item.questions, createEmptyQuestionDraft());
        const updatedInput = { ...item.rawInput, answers };
        try {
          await paseo.agents.ref(item.targetAgentId).respondToPermission({
            requestId: item.requestId,
            response: { behavior: "allow", updatedInput },
          });
        } catch (error) {
          await this.deferUnlessPending(paseo, item);
          return {
            ok: false,
            error: toErrorMessage(error, "Failed to skip optional prompt."),
            targetAgentId: item.targetAgentId,
            changed: true,
          };
        }
      } else {
        this.dismissedKeys.add(key);
        try {
          await paseo.agents.ref(item.targetAgentId).respondToPermission({
            requestId: item.requestId,
            response: { behavior: "deny", message: "Dismissed by user" },
          });
        } catch (error) {
          this.dismissedKeys.delete(key);
          await this.deferUnlessPending(paseo, item);
          return {
            ok: false,
            error: toErrorMessage(error, "Failed to dismiss prompt."),
            targetAgentId: item.targetAgentId,
            changed: true,
          };
        }
      }
    }

    this.items.delete(key);
    this.dismissedKeys.delete(key);
    return { ok: true, targetAgentId: item.targetAgentId, changed: true };
  }
}
