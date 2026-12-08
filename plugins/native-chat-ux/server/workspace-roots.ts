import fs from "node:fs";
import path from "node:path";
import type { ExecFileFn } from "./stream-bus";

const CACHE_TTL_MS = 60_000;

interface CachedCommonDir {
  at: number;
  value: Promise<string | null>;
}

function realpathOrNull(target: string): string | null {
  try {
    return fs.realpathSync.native(target);
  } catch {
    return null;
  }
}

function isInsideOrEqual(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

// Scoped auto-approve trusts only the root parent's cwd. A child's cwd is added
// only when git says it is a worktree of the same repo, so no ancestor or child
// can widen the scope by picking its own cwd.
export class WorkspaceRoots {
  private readonly commonDirs = new Map<string, CachedCommonDir>();

  constructor(
    private readonly execFile: ExecFileFn,
    private readonly now: () => number,
  ) {}

  async resolve(rootCwd: string | undefined, childCwd: string): Promise<string[]> {
    const root = rootCwd ? realpathOrNull(rootCwd) : null;
    if (!root) return [];
    const child = realpathOrNull(childCwd);
    if (!child || isInsideOrEqual(child, root) || isInsideOrEqual(root, child)) {
      return [root];
    }
    const [rootCommon, childCommon] = await Promise.all([
      this.gitCommonDir(root),
      this.gitCommonDir(child),
    ]);
    return rootCommon && rootCommon === childCommon ? [root, child] : [root];
  }

  private gitCommonDir(cwd: string): Promise<string | null> {
    const cached = this.commonDirs.get(cwd);
    if (cached && this.now() - cached.at < CACHE_TTL_MS) return cached.value;
    const value = this.execFile("git", ["-C", cwd, "rev-parse", "--git-common-dir"], {
      timeout: 5_000,
    }).then(
      ({ stdout }) => {
        const dir = stdout.trim();
        return dir ? realpathOrNull(path.resolve(cwd, dir)) : null;
      },
      () => null,
    );
    this.commonDirs.set(cwd, { at: this.now(), value });
    return value;
  }
}
