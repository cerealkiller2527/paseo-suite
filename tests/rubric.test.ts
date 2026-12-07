import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkRepoRubric } from "../scripts/check-paseo-rubric.mjs";
import { syncKit } from "../scripts/sync-kit.mjs";

const tempDirs: string[] = [];

function makeTempRepo(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paseo-suite-test-"));
  tempDirs.push(dir);
  const kitDir = path.join(dir, "templates", "paseo-kit");
  fs.mkdirSync(kitDir, { recursive: true });
  fs.writeFileSync(path.join(kitDir, "theme.ts"), "export const sample = 1;\n", "utf8");
  return dir;
}

function writePlugin(
  repoRoot: string,
  slug: string,
  options: {
    dependencies?: Record<string, string>;
    scripts?: Record<string, string>;
    clientCode?: string;
    serverCode?: string;
    sharedCode?: string;
  } = {},
): string {
  const pluginDir = path.join(repoRoot, "plugins", slug);
  fs.mkdirSync(path.join(pluginDir, "client"), { recursive: true });
  fs.mkdirSync(path.join(pluginDir, "server"), { recursive: true });
  fs.mkdirSync(path.join(pluginDir, "shared"), { recursive: true });

  fs.writeFileSync(
    path.join(pluginDir, "paseo-plugin.json"),
    JSON.stringify({ id: slug, requirements: { paseo: ">=0.19.0" } }),
    "utf8",
  );
  fs.writeFileSync(
    path.join(pluginDir, "package.json"),
    JSON.stringify({
      name: slug,
      private: true,
      ...(options.dependencies ? { dependencies: options.dependencies } : {}),
      scripts: options.scripts ?? { typecheck: "tsc --noEmit", test: "vitest run" },
    }),
    "utf8",
  );
  fs.writeFileSync(
    path.join(pluginDir, "client", "view.tsx"),
    options.clientCode ??
      'import { useToast } from "@getpaseo/plugin/client";\nexport const v = 1;\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(pluginDir, "server", "run.ts"),
    options.serverCode ?? 'import fs from "node:fs";\nexport const s = typeof fs;\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(pluginDir, "shared", "schema.ts"),
    options.sharedCode ?? 'import { z } from "zod";\nexport const S = z.string();\n',
    "utf8",
  );
  return pluginDir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("checkRepoRubric", () => {
  it("passes on a compliant zero-dep plugin", () => {
    const repo = makeTempRepo();
    writePlugin(repo, "clean-plugin");
    const result = checkRepoRubric(repo);
    expect(result).toEqual({ ok: true, checkedPlugins: 1, errors: [] });
  });

  it("rejects runtime dependencies and install lifecycle scripts", () => {
    const repo = makeTempRepo();
    writePlugin(repo, "bloated-plugin", {
      dependencies: { lodash: "^4.17.21" },
      scripts: { postinstall: "node evil.mjs", build: "tsc" },
    });
    const result = checkRepoRubric(repo);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      "bloated-plugin/package.json: runtime dependencies are forbidden",
      'bloated-plugin/package.json: script "postinstall" is forbidden',
      'bloated-plugin/package.json: script "build" is forbidden',
    ]);
  });

  it("rejects client/server SDK boundary leaks and Alert.alert()", () => {
    const repo = makeTempRepo();
    writePlugin(repo, "leaky-plugin", {
      clientCode:
        'import fs from "node:fs";\nimport { Alert } from "react-native";\nAlert.alert("hi");\nexport const x = typeof fs;\n',
      serverCode: 'import { View } from "react-native";\nexport const s = View;\n',
      sharedCode: 'import "@getpaseo/plugin/server";\nexport const n = 1;\n',
    });
    const result = checkRepoRubric(repo);
    expect(result.ok).toBe(false);
    expect(result.errors).toHaveLength(4);
  });
});

describe("syncKit", () => {
  it("writes client/theme.ts and detects drift until re-synced", () => {
    const repo = makeTempRepo();
    const pluginDir = writePlugin(repo, "synced-plugin");

    expect(syncKit({ repoRoot: repo, check: true }).ok).toBe(false);

    const written = syncKit({ repoRoot: repo, check: false });
    expect(written.ok).toBe(true);
    expect(written.updated).toEqual([path.join("plugins", "synced-plugin", "client", "theme.ts")]);
    expect(syncKit({ repoRoot: repo, check: true }).ok).toBe(true);

    fs.writeFileSync(path.join(pluginDir, "client", "theme.ts"), "stale", "utf8");
    const drifted = syncKit({ repoRoot: repo, check: true });
    expect(drifted.ok).toBe(false);
    expect(drifted.drifted).toEqual([path.join("plugins", "synced-plugin", "client", "theme.ts")]);
  });
});
