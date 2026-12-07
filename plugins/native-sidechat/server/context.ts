import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import type { SidechatMode } from "../shared/settings";
import type { SidechatTurn } from "../shared/contracts";

type PaseoApi = PluginHandlerContext["paseo"];

const MAX_CHARS_PER_MESSAGE = 1600;
const MAX_TOTAL_CHARS = 12000;

function truncate(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `${trimmed.slice(0, maxChars)}...`;
}

interface TurnBucket {
  userText: string | null;
  assistantTexts: string[];
  toolNames: string[];
}

/**
 * Reads the last N turns from the main agent timeline without mutating anything.
 */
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
    const renderedBlocks: string[] = [];
    let totalChars = 0;

    for (let i = recentTurns.length - 1; i >= 0; i -= 1) {
      const turn = recentTurns[i];
      if (!turn) continue;
      const parts: string[] = [];
      if (turn.userText) {
        parts.push(`User: ${turn.userText}`);
      }
      if (turn.assistantTexts.length > 0) {
        const merged = truncate(turn.assistantTexts.join("\n\n"), MAX_CHARS_PER_MESSAGE);
        parts.push(`Assistant: ${merged}`);
      } else if (turn.toolNames.length > 0) {
        parts.push(`Assistant tools: ${turn.toolNames.join(", ")}`);
      }
      if (parts.length === 0) continue;

      const block = parts.join("\n");
      if (totalChars + block.length > MAX_TOTAL_CHARS && renderedBlocks.length > 0) {
        break;
      }
      totalChars += block.length + 2;
      renderedBlocks.unshift(block);
    }

    return renderedBlocks.join("\n\n");
  } catch (error) {
    console.error("[native-sidechat] failed to read main agent context", error);
    return "";
  }
}

export function buildInitialSidePrompt(
  digest: string,
  userPrompt: string,
  mode: SidechatMode,
): string {
  const contextSection = digest
    ? `Recent main-session context (oldest to newest):\n\n<main_context>\n${digest}\n</main_context>\n\n`
    : "No prior main-session context was available. Answer based directly on the prompt below.\n\n";

  if (mode === "task") {
    return (
      `${contextSection}` +
      `Side task from the user:\n\n<task>\n${userPrompt}\n</task>\n\n` +
      `Instructions:\n` +
      `- Complete this side task cleanly in the workspace while keeping changes tightly scoped to what was asked.\n` +
      `- Report what you did, any files changed, and key findings concisely in Markdown.`
    );
  }

  return (
    `${contextSection}` +
    `Side question from the user:\n\n<question>\n${userPrompt}\n</question>\n\n` +
    `Instructions:\n` +
    `- Answer directly and concisely in Markdown.\n` +
    `- Stay read-only: do not modify files, create files, or run mutating commands. Rely on the context above and only use read-only inspection if truly needed.`
  );
}

export function buildRecoveryPrompt(
  digest: string,
  priorTurns: readonly SidechatTurn[],
  currentPrompt: string,
  mode: SidechatMode,
): string {
  const historyLines: string[] = [];
  for (const turn of priorTurns.slice(-6)) {
    if (turn.prompt) {
      historyLines.push(`Side User: ${truncate(turn.prompt, 800)}`);
    }
    if (turn.answer) {
      historyLines.push(`Side Assistant: ${truncate(turn.answer, 1000)}`);
    }
  }
  const historyBlock =
    historyLines.length > 0
      ? `\n\nPrior sidechat history:\n\n<sidechat_history>\n${historyLines.join("\n\n")}\n</sidechat_history>`
      : "";
  return buildInitialSidePrompt(`${digest}${historyBlock}`.trim(), currentPrompt, mode);
}
