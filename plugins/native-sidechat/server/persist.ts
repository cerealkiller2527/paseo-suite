import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { SidechatThread } from "../shared/contracts";

export interface PersistedSidechatState {
  version: 1;
  threads: SidechatThread[];
  activeThreadByAgent: Record<string, string | null>;
}

function resolveDataDir(): string {
  const paseoHome = process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
  return join(paseoHome, "plugin-data", "native-sidechat");
}

const DATA_DIR = resolveDataDir();
const STATE_FILE = join(DATA_DIR, "threads.json");
const TEMP_FILE = join(DATA_DIR, "threads.json.tmp");

let writeChain: Promise<void> = Promise.resolve();

export async function loadPersistedState(): Promise<PersistedSidechatState | null> {
  try {
    const raw = await readFile(STATE_FILE, "utf8");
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

export function savePersistedState(state: PersistedSidechatState): Promise<void> {
  const payload = JSON.stringify(state);
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      try {
        await mkdir(DATA_DIR, { recursive: true });
        await writeFile(TEMP_FILE, payload, "utf8");
        await rename(TEMP_FILE, STATE_FILE);
      } catch (error) {
        console.error("[native-sidechat] failed to persist thread state", error);
      }
    });
  return writeChain;
}
