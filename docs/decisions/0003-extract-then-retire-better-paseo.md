# 0003: Extract parts of better-paseo, then retire it

## Context

`better-paseo` has useful workflow tools (tasks, turn diffs, table export). It also overrides themes and fonts, and its enhanced user bubble broke the native Rewind and Fork menu.

## Decision

Rebuild only the workflow tools in our plugins, with MIT attribution. Turn off its overrides now. Uninstall it once ours cover what we use.

## Consequences

- No cosmetic skins in this repo.
- Both run side by side for a while, so avoid duplicate toolbars.
- We maintain the copied code.
