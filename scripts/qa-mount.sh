#!/usr/bin/env bash
set -euo pipefail

if [[ $# -lt 1 || $# -gt 2 ]]; then
  echo "Usage: $0 <plugin-id> [worktree-root]" >&2
  exit 1
fi

PLUGIN_ID="$1"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
WORKTREE_ROOT="${2:-$REPO_ROOT}"
PLUGIN_DIR="$WORKTREE_ROOT/plugins/$PLUGIN_ID"
MANIFEST="$PLUGIN_DIR/paseo-plugin.json"

if [[ ! -f "$MANIFEST" ]]; then
  echo "Plugin manifest not found: $MANIFEST" >&2
  exit 1
fi

MANIFEST_ID="$(node -e 'console.log(JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")).id)' "$MANIFEST")"
if [[ "$MANIFEST_ID" != "$PLUGIN_ID" ]]; then
  echo "Manifest id ($MANIFEST_ID) does not match argument ($PLUGIN_ID)" >&2
  exit 1
fi

echo "Mounting $PLUGIN_ID from $PLUGIN_DIR..."
paseo plugin install "$PLUGIN_DIR"
paseo plugin reload "$PLUGIN_ID"
paseo plugin ls
