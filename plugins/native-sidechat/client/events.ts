import type { SidechatMode } from "../shared/settings";

export interface SidechatPanelIntent {
  agentId: string;
  mode?: SidechatMode;
  focusInput?: boolean;
}

type IntentListener = (intent: SidechatPanelIntent) => void;

const listeners = new Set<IntentListener>();

export function emitSidechatIntent(intent: SidechatPanelIntent): void {
  for (const listener of listeners) {
    listener(intent);
  }
}

export function subscribeSidechatIntent(listener: IntentListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
