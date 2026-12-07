import type { SidechatReference } from "../shared/contracts";
import type { SidechatMode } from "../shared/settings";

export const SIDECHAT_BUS_SYMBOL = Symbol.for("paseo-suite.sidechat-bus.v1");
export const SIDECHAT_INTENT_TTL_MS = 5000;

export interface SidechatPanelIntent {
  agentId: string;
  workspaceId?: string;
  mode?: SidechatMode;
  focusInput?: boolean;
  draftPrompt?: string;
  reference?: SidechatReference;
}

export type SidechatIntentListener = (intent: SidechatPanelIntent) => void;

export interface SidechatIntentBus {
  emit(intent: SidechatPanelIntent): void;
  subscribe(listener: SidechatIntentListener): () => void;
  consumePending(agentId: string): SidechatPanelIntent | null;
}

interface PendingEntry {
  intent: SidechatPanelIntent;
  expiresAt: number;
}

export function createSidechatBus(now: () => number = () => Date.now()): SidechatIntentBus {
  const listeners = new Set<SidechatIntentListener>();
  const pending = new Map<string, PendingEntry>();

  const pruneExpired = (currentTime: number) => {
    for (const [agentId, entry] of pending) {
      if (entry.expiresAt <= currentTime) {
        pending.delete(agentId);
      }
    }
  };

  return {
    emit(intent) {
      const currentTime = now();
      pruneExpired(currentTime);
      pending.set(intent.agentId, {
        intent,
        expiresAt: currentTime + SIDECHAT_INTENT_TTL_MS,
      });
      for (const listener of Array.from(listeners)) {
        listener(intent);
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    consumePending(agentId) {
      const currentTime = now();
      pruneExpired(currentTime);
      const entry = pending.get(agentId);
      if (!entry) return null;
      pending.delete(agentId);
      return entry.intent;
    },
  };
}

function isValidBus(value: unknown): value is SidechatIntentBus {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SidechatIntentBus>;
  return (
    typeof candidate.emit === "function" &&
    typeof candidate.subscribe === "function" &&
    typeof candidate.consumePending === "function"
  );
}

// Store on globalThis so sibling plugins (native-chat-ux, native-image-studio) can dispatch intents.
export function getGlobalSidechatBus(): SidechatIntentBus {
  const existing = Reflect.get(globalThis, SIDECHAT_BUS_SYMBOL);
  if (isValidBus(existing)) {
    return existing;
  }
  const bus = createSidechatBus();
  Reflect.set(globalThis, SIDECHAT_BUS_SYMBOL, bus);
  return bus;
}

export function emitSidechatIntent(intent: SidechatPanelIntent): void {
  getGlobalSidechatBus().emit(intent);
}

export function subscribeSidechatIntent(listener: SidechatIntentListener): () => void {
  return getGlobalSidechatBus().subscribe(listener);
}

export function consumePendingSidechatIntent(agentId: string): SidechatPanelIntent | null {
  return getGlobalSidechatBus().consumePending(agentId);
}
