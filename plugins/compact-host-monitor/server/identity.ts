import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Reads Paseo's daemon server ID from `$PASEO_HOME/server-id`, falling back to hostname. */
export function readHostIdentity(
  home = process.env.PASEO_HOME ?? path.join(os.homedir(), ".paseo"),
): string {
  try {
    const id = readFileSync(path.join(home, "server-id"), "utf8").trim();
    if (id.length > 0) return id;
  } catch {
    // Running outside a provisioned Paseo home still needs a stable fallback label.
  }
  return os.hostname();
}
