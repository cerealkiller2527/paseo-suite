import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SYNC_HEADER = "// Synced from templates/paseo-kit/theme.ts via npm run sync:kit.\n\n";

export function findPluginDirs(pluginsRoot) {
  if (!fs.existsSync(pluginsRoot)) {
    return [];
  }
  return fs
    .readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(pluginsRoot, entry.name))
    .filter((dir) => fs.existsSync(path.join(dir, "paseo-plugin.json")))
    .toSorted();
}

export function syncKit({ repoRoot, check = false }) {
  const templatePath = path.join(repoRoot, "templates", "paseo-kit", "theme.ts");
  const expected = SYNC_HEADER + fs.readFileSync(templatePath, "utf8");
  const plugins = findPluginDirs(path.join(repoRoot, "plugins"));
  const drifted = [];
  const updated = [];

  for (const pluginDir of plugins) {
    const clientDir = path.join(pluginDir, "client");
    // Only plugins with a client directory receive client/theme.ts.
    if (!fs.existsSync(clientDir)) {
      continue;
    }
    const targetPath = path.join(clientDir, "theme.ts");
    const current = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, "utf8") : null;
    if (current === expected) {
      continue;
    }
    const rel = path.relative(repoRoot, targetPath);
    if (check) {
      drifted.push(rel);
    } else {
      fs.writeFileSync(targetPath, expected, "utf8");
      updated.push(rel);
    }
  }

  return {
    ok: drifted.length === 0,
    checkedCount: plugins.length,
    drifted,
    updated,
  };
}

const isCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  const check = process.argv.includes("--check");
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const result = syncKit({ repoRoot, check });
  if (!result.ok) {
    console.error("Kit drift detected. Run npm run sync:kit:");
    for (const file of result.drifted) {
      console.error(`  - ${file}`);
    }
    process.exit(1);
  }
  const verb = check ? "Checked" : "Synced";
  console.log(`${verb} ${result.checkedCount} plugins (${result.updated.length} updated).`);
}
