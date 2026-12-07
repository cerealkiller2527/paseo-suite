import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SidechatReference, SidechatTurn } from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";

type PaseoApi = PluginHandlerContext["paseo"];

export const MAX_CHARS_PER_MESSAGE = 1600;
export const MAX_TOTAL_CHARS = 12000;

function truncate(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (maxChars <= 0) return "";
  if (trimmed.length <= maxChars) return trimmed;
  if (maxChars <= 3) return trimmed.slice(0, maxChars);
  return `${trimmed.slice(0, maxChars - 3)}...`;
}

function escapeXmlAttr(value: string): string {
  return value
    .replace(/\s+/g, " ")
    .trim()
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function joinBlocksWithinBudget(blocks: readonly string[], maxChars: number): string {
  if (maxChars <= 0 || blocks.length === 0) return "";
  const selected: string[] = [];
  let used = 0;

  for (let i = blocks.length - 1; i >= 0; i -= 1) {
    const block = blocks[i]?.trim();
    if (!block) continue;

    if (selected.length === 0) {
      const fitted = block.length > maxChars ? truncate(block, maxChars) : block;
      selected.unshift(fitted);
      used = fitted.length;
      continue;
    }

    const nextUsed = used + 2 + block.length;
    if (nextUsed > maxChars) break;
    selected.unshift(block);
    used = nextUsed;
  }

  return selected.join("\n\n");
}

function fitContextBudget(
  digest: string,
  historyBlocks: readonly string[],
  maxBudget = MAX_TOTAL_CHARS,
): { digest: string; history: string } {
  const cleanDigest = digest.trim();
  if (historyBlocks.length === 0) {
    const blocks = cleanDigest ? cleanDigest.split(/\n\n+/) : [];
    return { digest: joinBlocksWithinBudget(blocks, maxBudget), history: "" };
  }

  // Reserve at least 45% of the context budget for recent sidechat turns on recovery.
  const minHistoryShare = Math.floor(maxBudget * 0.45);
  const historyCap = Math.max(minHistoryShare, maxBudget - cleanDigest.length);
  const history = joinBlocksWithinBudget(historyBlocks, historyCap);

  const separatorCost = history.length > 0 ? 2 : 0;
  const remainingForDigest = Math.max(0, maxBudget - history.length - separatorCost);
  const digestBlocks = cleanDigest ? cleanDigest.split(/\n\n+/) : [];
  const boundedDigest = joinBlocksWithinBudget(digestBlocks, remainingForDigest);

  return { digest: boundedDigest, history };
}

export function formatReferenceBlock(reference: SidechatReference): string {
  const labelAttr = `label="${escapeXmlAttr(reference.label)}"`;
  const trimmedSource = reference.source?.trim();
  const sourceAttr = trimmedSource ? ` source="${escapeXmlAttr(trimmedSource)}"` : "";
  return `<reference ${labelAttr}${sourceAttr}>\n${reference.quote.trim()}\n</reference>`;
}

export function formatFollowupPrompt(
  userPrompt: string,
  mode: SidechatMode,
  reference?: SidechatReference,
): string {
  if (!reference) return userPrompt;
  const tag = mode === "task" ? "task" : "question";
  return `${formatReferenceBlock(reference)}\n\n<${tag}>\n${userPrompt}\n</${tag}>`;
}

function renderPromptSections(
  digest: string,
  history: string,
  userPrompt: string,
  mode: SidechatMode,
  reference?: SidechatReference,
): string {
  const contextSection = digest
    ? `Recent main-session context (oldest to newest):\n\n<main_context>\n${digest}\n</main_context>\n\n`
    : "No prior main-session context was available. Answer based directly on the prompt below.\n\n";
  const historySection = history
    ? `Prior sidechat history:\n\n<sidechat_history>\n${history}\n</sidechat_history>\n\n`
    : "";
  const refSection = reference ? `${formatReferenceBlock(reference)}\n\n` : "";

  if (mode === "task") {
    return (
      `${contextSection}${historySection}${refSection}` +
      `Side task from the user:\n\n<task>\n${userPrompt}\n</task>\n\n` +
      `Instructions:\n` +
      `- Complete this side task cleanly in the workspace while keeping changes tightly scoped to what was asked.\n` +
      `- Report what you did, any files changed, and key findings concisely in Markdown.`
    );
  }

  return (
    `${contextSection}${historySection}${refSection}` +
    `Side question from the user:\n\n<question>\n${userPrompt}\n</question>\n\n` +
    `Instructions:\n` +
    `- Answer directly and concisely in Markdown.\n` +
    `- Stay read-only: do not modify files, create files, or run mutating commands. Rely on the context above and only use read-only inspection if truly needed.`
  );
}

interface TurnBucket {
  userText: string | null;
  assistantTexts: string[];
  toolNames: string[];
}

export async function buildMainContextDigest(
  paseo: PaseoApi,
  agentId: string,
  maxTurns: number,
): Promise<string> {
  const clampedTurns = Math.max(0, Math.min(40, Math.floor(maxTurns)));
  if (clampedTurns === 0) return "";

  try {
    const timeline = paseo.agents.ref(agentId).timeline;
    const limit = Math.min(200, Math.max(40, clampedTurns * 8));
    let page: Awaited<ReturnType<typeof timeline.refetch>>;
    try {
      page = await timeline.refetch({ direction: "tail", limit, wholeTurns: true });
    } catch {
      page = await timeline.refetch({ direction: "tail", limit });
    }

    const buckets: TurnBucket[] = [];
    let current: TurnBucket | null = null;

    for (const entry of page.entries) {
      const item = entry.item;
      if (item.type === "user_message") {
        current = {
          userText: truncate(item.text, MAX_CHARS_PER_MESSAGE),
          assistantTexts: [],
          toolNames: [],
        };
        buckets.push(current);
      } else if (item.type === "assistant_message") {
        if (!current) {
          current = { userText: null, assistantTexts: [], toolNames: [] };
          buckets.push(current);
        }
        const text = truncate(item.text, MAX_CHARS_PER_MESSAGE);
        if (text) current.assistantTexts.push(text);
      } else if (item.type === "tool_call") {
        if (!current) {
          current = { userText: null, assistantTexts: [], toolNames: [] };
          buckets.push(current);
        }
        if (item.name && current.toolNames.length < 6) {
          current.toolNames.push(item.name);
        }
      }
    }

    const recentTurns = buckets.slice(-clampedTurns);
    const blocks: string[] = [];
    for (const turn of recentTurns) {
      const parts: string[] = [];
      if (turn.userText) parts.push(`User: ${turn.userText}`);
      if (turn.assistantTexts.length > 0) {
        const merged = truncate(turn.assistantTexts.join("\n\n"), MAX_CHARS_PER_MESSAGE);
        parts.push(`Assistant: ${merged}`);
      } else if (turn.toolNames.length > 0) {
        parts.push(`Assistant tools: ${turn.toolNames.join(", ")}`);
      }
      if (parts.length > 0) blocks.push(parts.join("\n"));
    }

    return joinBlocksWithinBudget(blocks, MAX_TOTAL_CHARS);
  } catch (error) {
    console.error("[native-sidechat] failed to read main agent context", error);
    return "";
  }
}

export function buildInitialSidePrompt(
  digest: string,
  userPrompt: string,
  mode: SidechatMode,
  reference?: SidechatReference,
): string {
  const fitted = fitContextBudget(digest, [], MAX_TOTAL_CHARS);
  return renderPromptSections(fitted.digest, "", userPrompt, mode, reference);
}

export function buildRecoveryPrompt(
  digest: string,
  priorTurns: readonly SidechatTurn[],
  currentPrompt: string,
  mode: SidechatMode,
  reference?: SidechatReference,
): string {
  const historyBlocks: string[] = [];
  for (const turn of priorTurns.slice(-6)) {
    const parts: string[] = [];
    if (turn.reference) {
      parts.push(
        `Side Ref (${truncate(turn.reference.label, 80)}): ${truncate(turn.reference.quote, 300)}`,
      );
    }
    if (turn.prompt) {
      parts.push(`Side User: ${truncate(turn.prompt, 800)}`);
    }
    if (turn.answer) {
      parts.push(`Side Assistant: ${truncate(turn.answer, 1000)}`);
    }
    if (parts.length > 0) historyBlocks.push(parts.join("\n"));
  }

  const fitted = fitContextBudget(digest, historyBlocks, MAX_TOTAL_CHARS);
  return renderPromptSections(fitted.digest, fitted.history, currentPrompt, mode, reference);
}
