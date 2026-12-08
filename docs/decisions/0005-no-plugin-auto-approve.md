# 0005: No auto-approve in plugins

## Context

`native-chat-ux` had a scoped auto-approve toggle for child agents. Three review rounds on #26 each found new ways past it: edit-then-run chains, symlinks, git flags and repo config that runs programs, steered roots, multi-file requests, and unchecked search paths. Every fix was another blocklist, and the next review found the next gap.

## Decision

Remove plugin auto-approve. Child approvals always bubble to the parent for a human to answer. For hands-off runs, use the provider's own auto mode (Claude auto mode, Codex auto-review), which sees the full tool call and uses a real classifier.

## Consequences

- Plugins in this repo never answer a permission request on their own.
- Old saved auto-approve flags and settings are ignored on load.
- Long child runs need more clicks unless the provider's auto mode is on.
