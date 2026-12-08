import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { trackedQuestionSchema } from "../shared/contracts";

export const persistedStateSchema = z.object({
  version: z.literal(1).default(1),
  questions: z.record(z.string(), trackedQuestionSchema).default({}),
  autoApproveParents: z.record(z.string(), z.boolean()).default({}),
  taskReviews: z.record(z.string(), z.unknown()).optional(),
  savedQuotes: z.record(z.string(), z.unknown()).optional(),
});

export type PersistedChatUxState = z.infer<typeof persistedStateSchema>;

export function emptyPersistedState(): PersistedChatUxState {
  return {
    version: 1,
    questions: {},
    autoApproveParents: {},
  };
}

export function resolveStatePaths() {
  const paseoHome = process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
  const dataDir = join(paseoHome, "plugin-data", "native-chat-ux");
  return {
    dataDir,
    stateFile: join(dataDir, "state.json"),
    tempFile: join(dataDir, "state.json.tmp"),
  };
}

let writeChain: Promise<void> = Promise.resolve();

export async function loadPersistedState(): Promise<PersistedChatUxState> {
  const { stateFile } = resolveStatePaths();
  try {
    const raw = await readFile(stateFile, "utf8");
    const parsedJson: unknown = JSON.parse(raw);
    const result = persistedStateSchema.safeParse(parsedJson);
    if (!result.success) {
      return emptyPersistedState();
    }
    return result.data;
  } catch {
    return emptyPersistedState();
  }
}

async function writeSnapshot(
  paths: ReturnType<typeof resolveStatePaths>,
  payload: string,
): Promise<void> {
  try {
    await mkdir(paths.dataDir, { recursive: true });
    await writeFile(paths.tempFile, payload, "utf8");
    await rename(paths.tempFile, paths.stateFile);
  } catch (error) {
    console.error("[native-chat-ux] failed to persist state", error);
  }
}

export function savePersistedState(state: PersistedChatUxState): Promise<void> {
  const paths = resolveStatePaths();
  const payload = JSON.stringify(state);
  const next = (async () => {
    await writeChain.catch(() => undefined);
    await writeSnapshot(paths, payload);
  })();
  writeChain = next;
  return next;
}

export async function flushPersistedWrites(): Promise<void> {
  await writeChain.catch(() => undefined);
}
