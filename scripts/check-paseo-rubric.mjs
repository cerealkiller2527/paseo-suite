import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const CODE_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);
const BANNED_LIFECYCLE_SCRIPTS = new Set(["preinstall", "install", "postinstall", "prepare", "build"]);

function listFiles(dir) {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(full));
    } else if (CODE_EXTENSIONS.has(path.extname(entry.name))) {
      results.push(full);
    }
  }
  return results;
}

function extractImportSpecifiers(source) {
  const specs = [];
  const patterns = [
    /(?:^|\n)\s*(?:import|export)\b[^;\n]*?\bfrom\s*["']([^"']+)["']/g,
    /(?:^|\n)\s*import\s*["']([^"']+)["']/g,
    /\brequire\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const regex of patterns) {
    for (const match of source.matchAll(regex)) {
      if (match[1]) {
        specs.push(match[1]);
      }
    }
  }
  return specs;
}

function readJson(filePath, errors, label) {
  if (!fs.existsSync(filePath)) {
    errors.push(`Missing ${label}`);
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    errors.push(`Invalid JSON in ${label}: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }
}

export function checkRepoRubric(repoRoot) {
  const pluginsRoot = path.join(repoRoot, "plugins");
  const errors = [];
  if (!fs.existsSync(pluginsRoot)) {
    return { ok: true, checkedPlugins: 0, errors };
  }

  const pluginDirs = fs
    .readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(pluginsRoot, entry.name))
    .sort();

  for (const pluginDir of pluginDirs) {
    const pluginName = path.basename(pluginDir);
    const manifest = readJson(
      path.join(pluginDir, "paseo-plugin.json"),
      errors,
      `${pluginName}/paseo-plugin.json`,
    );
    if (manifest) {
      if (typeof manifest.id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(manifest.id)) {
        errors.push(`${pluginName}/paseo-plugin.json: invalid id "${String(manifest.id)}"`);
      }
      const paseoReq = manifest.requirements?.paseo;
      if (typeof paseoReq !== "string" || paseoReq.trim().length === 0) {
        errors.push(`${pluginName}/paseo-plugin.json: missing requirements.paseo`);
      }
    }

    const pkg = readJson(path.join(pluginDir, "package.json"), errors, `${pluginName}/package.json`);
    if (pkg) {
      if (pkg.dependencies && Object.keys(pkg.dependencies).length > 0) {
        errors.push(`${pluginName}/package.json: runtime dependencies are forbidden`);
      }
      if (pkg.scripts && typeof pkg.scripts === "object") {
        for (const scriptName of Object.keys(pkg.scripts)) {
          if (BANNED_LIFECYCLE_SCRIPTS.has(scriptName)) {
            errors.push(`${pluginName}/package.json: script "${scriptName}" is forbidden`);
          }
        }
      }
    }

    const clientFiles = [
      ...listFiles(path.join(pluginDir, "client")),
      ...["index.client.ts", "index.client.tsx"]
        .map((f) => path.join(pluginDir, f))
        .filter((f) => fs.existsSync(f)),
    ];
    const sharedFiles = listFiles(path.join(pluginDir, "shared"));
    const serverFiles = [
      ...listFiles(path.join(pluginDir, "server")),
      ...["index.server.ts", "index.server.tsx"]
        .map((f) => path.join(pluginDir, f))
        .filter((f) => fs.existsSync(f)),
    ];

    for (const file of [...clientFiles, ...sharedFiles]) {
      const specs = extractImportSpecifiers(fs.readFileSync(file, "utf8"));
      const rel = path.relative(repoRoot, file);
      for (const spec of specs) {
        if (spec.startsWith("node:") || spec === "@getpaseo/plugin/server") {
          errors.push(`${rel}: forbidden server/node import "${spec}"`);
        }
      }
    }

    for (const file of [...serverFiles, ...sharedFiles]) {
      const specs = extractImportSpecifiers(fs.readFileSync(file, "utf8"));
      const rel = path.relative(repoRoot, file);
      for (const spec of specs) {
        if (
          spec === "react" ||
          spec.startsWith("react/") ||
          spec === "react-native" ||
          spec === "@getpaseo/plugin/client"
        ) {
          errors.push(`${rel}: forbidden client UI import "${spec}"`);
        }
      }
    }

    // Check production plugin files for Alert.alert() no-op calls.
    for (const file of [...clientFiles, ...serverFiles, ...sharedFiles]) {
      const rel = path.relative(repoRoot, file);
      if (fs.readFileSync(file, "utf8").includes("Alert.alert(")) {
        errors.push(`${rel}: Alert.alert() is a no-op on Web/Electron; use useToast() or inline UI`);
      }
    }
  }

  return { ok: errors.length === 0, checkedPlugins: pluginDirs.length, errors };
}

const isCli =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
  const result = checkRepoRubric(repoRoot);
  if (!result.ok) {
    console.error("Paseo rubric check failed:");
    for (const err of result.errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(`Rubric check passed for ${result.checkedPlugins} plugins.`);
}
