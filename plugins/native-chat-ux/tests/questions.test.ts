import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PluginHandlerContext, PluginHookAgent } from "@getpaseo/plugin/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatUxOrchestrator } from "../server/orchestrator";
import { flushPersistedWrites } from "../server/persist";
import {
  chatUxAgentStream,
  chatuxRespondPermissionRpc,
  chatuxSubmitQuestionRpc,
} from "../shared/contracts";
import {
  applyCustomTextToDraft,
  applyOptionToggleToDraft,
  areAllQuestionsAnswered,
  buildQuestionAnswers,
  createEmptyQuestionDraft,
  formatDeferredAnswersMarkdown,
  getDraftSelectedLabels,
  getQuestionDraftKeys,
  isQuestionItemAnswered,
  parseQuestionItems,
  shouldSubmitEmptyOnDismiss,
} from "../shared/questions";
import { DEFAULT_CHAT_UX_SETTINGS, chatUxSettings } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];

const tempDirs: string[] = [];
const prevPaseoHome = process.env.PASEO_HOME;

function useTempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-ux-questions-"));
  tempDirs.push(dir);
  process.env.PASEO_HOME = dir;
  return dir;
}

afterEach(async () => {
  await flushPersistedWrites();
  if (prevPaseoHome === undefined) {
    delete process.env.PASEO_HOME;
  } else {
    process.env.PASEO_HOME = prevPaseoHome;
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeAgent(id: string, parentAgentId: string | null = null): PluginHookAgent {
  return {
    id,
    workspaceId: "wks_1",
    parentAgentId,
    provider: "claude",
    cwd: "/tmp/repo",
    title: `Agent ${id}`,
    background: false,
    metadata: {},
  };
}

function createMockPaseo(overrides: { sendReject?: boolean } = {}) {
  const respondSpy = vi.fn().mockResolvedValue(undefined);
  const sendSpy = overrides.sendReject
    ? vi.fn().mockRejectedValue(new Error("agent offline"))
    : vi.fn().mockResolvedValue(undefined);

  const refreshSpy = vi.fn().mockResolvedValue(null);

  const paseo = {
    agents: {
      list: vi.fn().mockResolvedValue({ entries: [] }),
      ref: vi.fn(() => ({
        respondToPermission: respondSpy,
        send: sendSpy,
        refresh: refreshSpy,
      })),
    },
  } as unknown as PaseoApi;

  return { paseo, respondSpy, sendSpy, refreshSpy };
}

function questionRequest(agent: PluginHookAgent, id: string) {
  return {
    agent,
    request: {
      id,
      provider: "claude",
      name: "Question",
      kind: "question" as const,
      input: { questions: [{ header: "H", question: "Q?", options: [{ label: "Yes" }] }] },
    },
  };
}

describe("question parsing and answer builders", () => {
  it("parses Paseo QuestionFormCard items including fallback headers and isOther", () => {
    const items = parseQuestionItems({
      questions: [
        {
          id: "db",
          question: "Which database should we use?",
          options: [
            { label: "SQLite", description: "Local file", preview: "sqlite3" },
            { label: "Postgres" },
          ],
          isOther: true,
          placeholder: "Custom engine",
        },
        {
          header: "Features",
          question: "Pick optional extras",
          options: [{ label: "Auth" }, { label: "Metrics" }],
          multiSelect: true,
          allowOther: true,
        },
        {
          header: "Notes",
          question: "Anything else?",
          options: [],
          allowEmpty: true,
          dismissLabel: "Skip",
        },
      ],
    });

    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({
      id: "db",
      header: "Question 1",
      question: "Which database should we use?",
      options: [
        { label: "SQLite", description: "Local file", preview: "sqlite3" },
        { label: "Postgres" },
      ],
      multiSelect: false,
      allowOther: true,
      allowEmpty: false,
      placeholder: "Custom engine",
    });
    expect(items[1]?.multiSelect).toBe(true);
    expect(items[2]?.allowEmpty).toBe(true);
    expect(items[2]?.dismissLabel).toBe("Skip");
    expect(parseQuestionItems(null)).toEqual([]);
    expect(parseQuestionItems({ questions: [{}] })).toEqual([]);
  });

  it("evaluates completion and builds single, multi, Other, and empty answers", () => {
    const items = parseQuestionItems({
      questions: [
        {
          header: "Framework",
          question: "Choose framework",
          options: [{ label: "React" }, { label: "Vue" }],
          allowOther: true,
        },
        {
          header: "Checks",
          question: "Which checks?",
          options: [{ label: "Lint" }, { label: "Types" }],
          multiSelect: true,
          allowOther: true,
        },
        {
          header: "Notes",
          question: "Optional notes",
          options: [],
          allowEmpty: true,
        },
      ],
    });

    expect(isQuestionItemAnswered(items[0]!, [], "")).toBe(false);
    expect(isQuestionItemAnswered(items[0]!, [], "  Svelte  ")).toBe(true);
    expect(isQuestionItemAnswered(items[1]!, ["Lint"], "")).toBe(true);
    expect(isQuestionItemAnswered(items[2]!, [], "")).toBe(true);

    const draft = {
      activeIndex: 1,
      selectedLabels: {
        Framework: ["React"],
        Checks: ["Lint", "Types"],
      },
      customText: {
        Framework: "  Solid  ",
        Checks: "  Vitest ",
      },
    };

    expect(areAllQuestionsAnswered(items, draft)).toBe(true);
    expect(buildQuestionAnswers(items, draft)).toEqual({
      Framework: "Solid",
      Checks: "Lint, Types, Vitest",
      Notes: "",
    });

    const md = formatDeferredAnswersMarkdown("Setup choices", items, draft);
    expect(md).toContain("Answers for **Setup choices**:");
    expect(md).toContain("- **Framework** (Choose framework): Solid");
    expect(md).toContain("- **Checks** (Which checks?): Lint, Types, Vitest");
    expect(md).toContain("- **Notes** (Optional notes): (skipped)");

    // Draft mutation helpers enforce single-select vs multi-select semantics.
    let mutDraft = createEmptyQuestionDraft();
    mutDraft = applyOptionToggleToDraft(mutDraft, items, 0, "React");
    expect(mutDraft.selectedLabels.Framework).toEqual(["React"]);
    mutDraft = applyCustomTextToDraft(mutDraft, items, 0, "Svelte");
    expect(mutDraft.selectedLabels.Framework).toEqual([]);
    expect(mutDraft.customText.Framework).toBe("Svelte");
    mutDraft = applyOptionToggleToDraft(mutDraft, items, 0, "Vue");
    expect(mutDraft.selectedLabels.Framework).toEqual(["Vue"]);
    expect(mutDraft.customText.Framework).toBeUndefined();

    mutDraft = applyOptionToggleToDraft(mutDraft, items, 1, "Lint");
    mutDraft = applyOptionToggleToDraft(mutDraft, items, 1, "Types");
    mutDraft = applyOptionToggleToDraft(mutDraft, items, 1, "Lint");
    expect(mutDraft.selectedLabels.Checks).toEqual(["Types"]);
  });

  it("keeps drafts and answers apart when questions share a header", () => {
    const items = parseQuestionItems({
      questions: [
        { header: "Env", question: "Build env?", options: [{ label: "A" }, { label: "B" }] },
        { header: "Env", question: "Deploy env?", options: [{ label: "A" }, { label: "B" }] },
      ],
    });
    expect(getQuestionDraftKeys(items)).toEqual(["Env", "Env#2"]);

    let draft = applyOptionToggleToDraft(createEmptyQuestionDraft(), items, 0, "A");
    expect(getDraftSelectedLabels(items, 1, draft)).toEqual([]);
    expect(areAllQuestionsAnswered(items, draft)).toBe(false);
    draft = applyOptionToggleToDraft(draft, items, 1, "B");
    expect(getDraftSelectedLabels(items, 0, draft)).toEqual(["A"]);

    // Paseo reads the header first, and Claude can also read the question text.
    expect(buildQuestionAnswers(items, draft)).toEqual({ Env: "A", "Deploy env?": "B" });
    const md = formatDeferredAnswersMarkdown("Envs", items, draft);
    expect(md).toContain("- **Env** (Build env?): A");
    expect(md).toContain("- **Env** (Deploy env?): B");
  });

  it("sends no extra key when duplicate questions also share their text", () => {
    const question = { header: "Env", question: "Which env?", options: [{ label: "A" }] };
    const items = parseQuestionItems({
      questions: [question, { ...question, options: [{ label: "B" }] }],
    });
    let draft = applyOptionToggleToDraft(createEmptyQuestionDraft(), items, 0, "A");
    draft = applyOptionToggleToDraft(draft, items, 1, "B");

    expect(buildQuestionAnswers(items, draft)).toEqual({ Env: "A" });
    const md = formatDeferredAnswersMarkdown("Envs", items, draft);
    expect(md).toContain("- **Env** (Which env?): A");
    expect(md).toContain("- **Env** (Which env?): B");
  });

  it("does not use a question text that is another question's header as a key", () => {
    const items = parseQuestionItems({
      questions: [
        { header: "Env", question: "Build?", options: [{ label: "A" }] },
        { header: "Env", question: "Region", options: [{ label: "B" }] },
        { header: "Region", question: "Where?", options: [{ label: "C" }] },
      ],
    });
    let draft = createEmptyQuestionDraft();
    draft = applyOptionToggleToDraft(draft, items, 0, "A");
    draft = applyOptionToggleToDraft(draft, items, 1, "B");
    draft = applyOptionToggleToDraft(draft, items, 2, "C");

    expect(buildQuestionAnswers(items, draft)).toEqual({ Env: "A", Region: "C" });
  });

  it("does not read another question's draft through the index fallback", () => {
    const items = parseQuestionItems({
      questions: [
        { id: "1", header: "First", question: "A?", options: [{ label: "Yes" }] },
        { header: "Second", question: "B?", options: [{ label: "Yes" }] },
      ],
    });
    const draft = applyOptionToggleToDraft(createEmptyQuestionDraft(), items, 0, "Yes");
    expect(getDraftSelectedLabels(items, 1, draft)).toEqual([]);
  });

  it("detects shouldSubmitEmptyOnDismiss only when every question is optional free text", () => {
    const optionalTextOnly = parseQuestionItems({
      questions: [
        { header: "Q1", question: "Any notes?", options: [], allowEmpty: true },
        { header: "Q2", question: "Links?", options: [], allowEmpty: true },
      ],
    });
    expect(shouldSubmitEmptyOnDismiss(optionalTextOnly)).toBe(true);

    const mixed = parseQuestionItems({
      questions: [
        { header: "Q1", question: "Pick one", options: [{ label: "A" }], allowEmpty: true },
      ],
    });
    expect(shouldSubmitEmptyOnDismiss(mixed)).toBe(false);
    expect(shouldSubmitEmptyOnDismiss([])).toBe(false);
  });

  it("validates settings and contract schemas strictly", () => {
    expect(chatUxSettings.schema.parse({})).toEqual(DEFAULT_CHAT_UX_SETTINGS);
    expect(chatUxSettings.schema.parse({ persistQuestions: "bad" })).toEqual(
      DEFAULT_CHAT_UX_SETTINGS,
    );
    expect(() => chatUxAgentStream.input.parse({ agentId: "" })).toThrow();
    expect(() =>
      chatuxRespondPermissionRpc.input.parse({
        targetAgentId: "a",
        requestId: "r",
        behavior: "maybe",
      }),
    ).toThrow();
    expect(() => chatuxSubmitQuestionRpc.input.parse({ key: "", draft: {} })).toThrow();
  });
});

describe("orchestrator persistent question lifecycle", () => {
  it("retains drafts across turn interruption, disk reload, and submits deferred markdown", async () => {
    useTempHome();
    const { paseo, respondSpy, sendSpy } = createMockPaseo();
    let clock = 1000;
    const orchestrator = new ChatUxOrchestrator({ now: () => ++clock });
    const agent = makeAgent("agt_main");

    await orchestrator.handlePermissionBefore(
      {
        agent,
        request: {
          id: "q_req_1",
          provider: "claude",
          name: "AskUserQuestion",
          kind: "question",
          title: "Deploy target",
          input: {
            questions: [
              {
                header: "Env",
                question: "Which environment?",
                options: [{ label: "Staging" }, { label: "Prod" }],
              },
            ],
          },
        },
      },
      paseo,
    );

    const key = "agt_main:q_req_1";
    const draft = {
      activeIndex: 0,
      selectedLabels: { Env: ["Staging"] },
      customText: {},
    };
    await orchestrator.saveQuestionDraft(paseo, { key, draft });

    // User sends another message in chat before answering: turns question deferred instead of deleting.
    await orchestrator.handleTurnBefore({ agent, turnId: "turn_2" }, paseo);
    await flushPersistedWrites();

    // Reload into a fresh orchestrator instance (simulates daemon restart / tab reopen).
    const reloaded = new ChatUxOrchestrator({ now: () => ++clock });
    const snap = await reloaded.buildSnapshot(paseo, "agt_main");
    expect(snap.questions).toHaveLength(1);
    expect(snap.questions[0]?.status).toBe("deferred");
    expect(snap.questions[0]?.draft).toEqual(draft);

    const submitResult = await reloaded.submitQuestion(paseo, { key, draft });
    expect(submitResult).toEqual({ ok: true, mode: "deferred-message" });
    expect(respondSpy).not.toHaveBeenCalled();
    expect(sendSpy).toHaveBeenCalledWith(
      "Answers for **Deploy target**:\n- **Env** (Which environment?): Staging",
    );

    const afterSubmit = await reloaded.buildSnapshot(paseo, "agt_main");
    expect(afterSubmit.questions).toHaveLength(0);
  });

  it("submits live questions via respondToPermission and handles explicit dismiss vs external deny", async () => {
    useTempHome();
    const { paseo, respondSpy } = createMockPaseo();
    const orchestrator = new ChatUxOrchestrator();
    const agent = makeAgent("agt_1");

    await orchestrator.handlePermissionBefore(
      {
        agent,
        request: {
          id: "req_live",
          provider: "claude",
          name: "Question",
          kind: "question",
          title: "Pick mode",
          input: {
            questions: [
              {
                header: "Mode",
                question: "Pick mode",
                options: [{ label: "Fast" }, { label: "Safe" }],
              },
            ],
          },
        },
      },
      paseo,
    );

    const res = await orchestrator.submitQuestion(paseo, {
      key: "agt_1:req_live",
      draft: { activeIndex: 0, selectedLabels: { Mode: ["Safe"] }, customText: {} },
    });
    expect(res).toEqual({ ok: true, mode: "permission" });
    expect(respondSpy).toHaveBeenCalledWith({
      requestId: "req_live",
      response: {
        behavior: "allow",
        updatedInput: {
          questions: [
            {
              header: "Mode",
              question: "Pick mode",
              options: [{ label: "Fast" }, { label: "Safe" }],
            },
          ],
          answers: { Mode: "Safe" },
        },
      },
    });

    // External deny keeps question as deferred, while explicit dismiss removes it.
    await orchestrator.handlePermissionBefore(questionRequest(agent, "req_deny"), paseo);
    await orchestrator.handlePermissionAfter(
      { agent, requestId: "req_deny", resolution: { behavior: "deny", message: "Interrupted" } },
      paseo,
    );
    expect((await orchestrator.buildSnapshot(paseo, "agt_1")).questions[0]?.status).toBe(
      "deferred",
    );

    await orchestrator.handlePermissionBefore(
      {
        agent,
        request: {
          id: "req_opt",
          provider: "claude",
          name: "Question",
          kind: "question",
          input: {
            questions: [{ header: "Opt", question: "Any note?", options: [], allowEmpty: true }],
          },
        },
      },
      paseo,
    );
    const dismissRes = await orchestrator.dismissQuestion(paseo, { key: "agt_1:req_opt" });
    expect(dismissRes).toEqual({ ok: true });
    expect(respondSpy).toHaveBeenLastCalledWith({
      requestId: "req_opt",
      response: {
        behavior: "allow",
        updatedInput: {
          questions: [{ header: "Opt", question: "Any note?", options: [], allowEmpty: true }],
          answers: { Opt: "" },
        },
      },
    });
  });

  it.each(["Dismissed by user", "Permission request canceled", "anything else", undefined])(
    "keeps an externally denied question as deferred and dismisses it without an rpc: %s",
    async (message) => {
      useTempHome();
      const { paseo, respondSpy } = createMockPaseo();
      const orchestrator = new ChatUxOrchestrator();
      const agent = makeAgent("agt_deny");
      await orchestrator.handlePermissionBefore(questionRequest(agent, "req_1"), paseo);

      await orchestrator.handlePermissionAfter(
        { agent, requestId: "req_1", resolution: { behavior: "deny", message } },
        paseo,
      );
      const snap = await orchestrator.buildSnapshot(paseo, "agt_deny");
      expect(snap.questions[0]?.status).toBe("deferred");

      expect(await orchestrator.dismissQuestion(paseo, { key: "agt_deny:req_1" })).toEqual({
        ok: true,
      });
      expect(respondSpy).not.toHaveBeenCalled();
      expect((await orchestrator.buildSnapshot(paseo, "agt_deny")).questions).toHaveLength(0);
    },
  );

  it.each([
    { name: "still pending", pending: [{ id: "req_1" }], status: "live" },
    { name: "gone", pending: [], status: "deferred" },
    { name: "from a missing agent", pending: null, status: "deferred" },
    { name: "unknown", pending: "throws", status: "deferred" },
  ])("after a failed live submit, request $name means $status", async ({ pending, status }) => {
    useTempHome();
    const { paseo, respondSpy, refreshSpy } = createMockPaseo();
    respondSpy.mockRejectedValue(new Error("socket closed"));
    if (pending === "throws") {
      refreshSpy.mockRejectedValue(new Error("daemon unreachable"));
    } else {
      refreshSpy.mockResolvedValue(pending && { agent: { pendingPermissions: pending } });
    }
    const orchestrator = new ChatUxOrchestrator();
    const agent = makeAgent("agt_flaky");
    await orchestrator.handlePermissionBefore(questionRequest(agent, "req_1"), paseo);

    const draft = { activeIndex: 0, selectedLabels: { H: ["Yes"] }, customText: {} };
    const result = await orchestrator.submitQuestion(paseo, { key: "agt_flaky:req_1", draft });
    expect(result).toEqual({ ok: false, mode: "permission", error: "socket closed" });

    const snap = await orchestrator.buildSnapshot(paseo, "agt_flaky");
    expect(snap.questions[0]?.status).toBe(status);
    expect(snap.questions[0]?.draft).toEqual(draft);
  });

  it.each([
    { kind: "required", options: [{ label: "Yes" }], allowEmpty: false },
    { kind: "optional", options: [], allowEmpty: true },
  ])("lets a $kind prompt be dismissed after its request dies", async (question) => {
    useTempHome();
    const { paseo, respondSpy } = createMockPaseo();
    respondSpy.mockRejectedValue(new Error("No pending permission request"));
    const orchestrator = new ChatUxOrchestrator();
    const agent = makeAgent("agt_dead");
    const request = questionRequest(agent, "req_1");
    request.request.input.questions = [{ header: "H", question: "Q?", ...question }];
    await orchestrator.handlePermissionBefore(request, paseo);

    const key = "agt_dead:req_1";
    expect((await orchestrator.dismissQuestion(paseo, { key })).ok).toBe(false);
    const snap = await orchestrator.buildSnapshot(paseo, "agt_dead");
    expect(snap.questions[0]?.status).toBe("deferred");

    expect(await orchestrator.dismissQuestion(paseo, { key })).toEqual({ ok: true });
    expect(respondSpy).toHaveBeenCalledTimes(1);
  });

  it("retains deferred questions if sending to chat fails", async () => {
    useTempHome();
    const { paseo } = createMockPaseo({ sendReject: true });
    const orchestrator = new ChatUxOrchestrator();
    const agent = makeAgent("agt_fail");

    await orchestrator.handlePermissionBefore(
      {
        agent,
        request: {
          id: "req_1",
          provider: "claude",
          name: "Question",
          kind: "question",
          input: { questions: [{ header: "H", question: "Q?", options: [{ label: "Yes" }] }] },
        },
      },
      paseo,
    );
    await orchestrator.handleTurnBefore({ agent, turnId: "t1" }, paseo);

    const draft = createEmptyQuestionDraft();
    draft.selectedLabels = { H: ["Yes"] };
    const result = await orchestrator.submitQuestion(paseo, { key: "agt_fail:req_1", draft });
    expect(result).toEqual({
      ok: false,
      mode: "deferred-message",
      error: "agent offline",
    });
    const snap = await orchestrator.buildSnapshot(paseo, "agt_fail");
    expect(snap.questions).toHaveLength(1);
    expect(snap.questions[0]?.draft.selectedLabels).toEqual({ H: ["Yes"] });
  });
});
