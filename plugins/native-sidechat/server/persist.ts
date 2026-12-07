import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SidechatThread } from "../shared/contracts";

export interface PersistedSidechatState {
  version: 1;
  threads: SidechatThread[];
  activeThreadByAgent: Record<string, string | null>;
}

function resolveStatePaths() {
  const paseoHome = process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
  const dataDir = join(paseoHome, "plugin-data", "native-sidechat");
  return {
    dataDir,
    stateFile: join(dataDir, "threads.json"),
    tempFile: join(dataDir, "threads.json.tmp"),
  };
}

let writeChain: Promise<void> = Promise.resolve();

export async function loadPersistedState(): Promise<PersistedSidechatState | null> {
  const { stateFile } = resolveStatePaths();
  try {
    const raw = await readFile(stateFile, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedSidechatState>;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.threads)) {
      return null;
    }
    return {
      version: 1,
      threads: parsed.threads,
      activeThreadByAgent:
        parsed.activeThreadByAgent && typeof parsed.activeThreadByAgent === "object"
          ? parsed.activeThreadByAgent
          : {},
    };
  } catch {
    return null;
  }
}

async function writeSnapshot(payload: string): Promise<void> {
  const { dataDir, stateFile, tempFile } = resolveStatePaths();
  try {
    await mkdir(dataDir, { recursive: true });
    await writeFile(tempFile, payload, "utf8");
    await rename(tempFile, stateFile);
  } catch (error) {
    console.error("[native-sidechat] failed to persist thread state", error);
  }
}

export function savePersistedState(state: PersistedSidechatState): Promise<void> {
  const payload = JSON.stringify(state);
  const next = (async () => {
    await writeChain.catch(() => undefined);
    await writeSnapshot(payload);
  })();
  writeChain = next;
  return next;
}
