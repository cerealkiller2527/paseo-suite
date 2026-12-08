import { execFile as nodeExecFile } from "node:child_process";
import { promisify } from "node:util";
import type { ChatUxStreamEvent } from "../shared/contracts";

export type ExecFileFn = (
  file: string,
  args: readonly string[],
  options: { timeout: number },
) => Promise<{ stdout: string; stderr: string }>;

export const defaultExecFile: ExecFileFn = promisify(nodeExecFile);

type StreamListener = (event: ChatUxStreamEvent) => Promise<void> | void;

export class AgentStreamBus {
  private readonly subscribers = new Map<string, Set<StreamListener>>();

  subscribe(agentId: string, listener: StreamListener): () => void {
    let group = this.subscribers.get(agentId);
    if (!group) {
      group = new Set();
      this.subscribers.set(agentId, group);
    }
    group.add(listener);
    return () => {
      const current = this.subscribers.get(agentId);
      if (!current) return;
      current.delete(listener);
      if (current.size === 0) {
        this.subscribers.delete(agentId);
      }
    };
  }

  async publishMany(
    agentIds: Iterable<string>,
    buildEvent: (agentId: string) => Promise<ChatUxStreamEvent>,
  ): Promise<void> {
    const targets = new Set(Array.from(agentIds).filter((id) => id && this.subscribers.has(id)));
    for (const targetId of targets) {
      const listeners = this.subscribers.get(targetId);
      if (!listeners || listeners.size === 0) continue;
      const event = await buildEvent(targetId);
      for (const listener of Array.from(listeners)) {
        try {
          await listener(event);
        } catch {
          // Subscriber cleanup runs when its AbortSignal fires.
        }
      }
    }
  }
}
