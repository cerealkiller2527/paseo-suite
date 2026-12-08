# Master Plan

Living plan for `paseo-suite`. Update the relevant section directly when scope or architecture changes. Never append changelog notes to the bottom.

## Goal

Use Paseo as our one app for coding agents (Claude Code, Codex, and Antigravity) on desktop, web, and mobile, without going back to Claude Desktop or Codex Desktop.

What matters most:

- It looks and feels like Paseo (see `docs/design-system.md`).
- Better workflows, not new themes or fonts.
- The best parts of Claude Code Desktop, Codex Desktop, and OpenCode, built on Paseo `0.19.x`+ plugin APIs.
- No runtime dependencies or build scripts in any plugin.
- Everything we keep ends up in this repo, including good MIT utilities (with attribution), so it is tested in one place.

## Daily-driver UX targets

Every custom plugin closes one concrete gap between raw Paseo + third-party plugins and Claude/Codex Desktop:

1. **Forking and prompt rewind:** Keep Paseo's native Rewind/Fork menu on prompts (broken by `better-paseo` `enhancedUserBubble: true`), plus clean focused turn and cross-provider reference forks.
2. **Copy/paste and reference chips:** 1-click Copy Chat, Copy Reply, Copy Code, Copy Table (Markdown or PNG), 1-click Copy Image (PNG bytes), `Cmd+V` local file paste, and selecting text/code/docs/image callouts as `composer.addAttachment` reference chips rather than dumping text into the input box.
3. **Single-chat orchestration:** Monitor and control child/grandchild agents (even across Claude, Codex, and Antigravity in worktrees) directly inside one Parent Chat, with bubbled child approvals, optional experimental auto-approval for read-only child requests (reads, filename search, `git status`/`git log`; edits and test runs always ask), and a Persistent Question Tray so typing a reply never discards unanswered questions.
4. **In-Paseo media, docs, and links:** View base64 MCP/browser screenshots on phone and desktop, annotate images from anywhere with numbered callouts + structured metadata, browse folders and PDF/Office/CSV/Markdown files inside Paseo tabs, and route clicked file/folder links into Paseo split panes instead of popping open Finder or Preview unless `Cmd+Click` is held.
5. **Selective `better-paseo` extraction:** Keep useful workflow controls (multi-agent Tasks/Review control lanes, turn file-change diffs, table export), drop cosmetic theme/font/translation clutter, and retire `better-paseo` once our replacements cover the workflow pieces.
6. **Multi-host ops, accounts, and secrets:** Transport-agnostic daemon monitoring across MacBook + Mac Mini (works over LAN, Tailscale, Paseo Relay), Git + live daemon config/plugin/skill sync, clean multi-account switching with guarded Claude<->Codex failover, zero-MCP SSH audit for WPI Turing and Mac Mini, and blind secret injection for browser forms and desktop login windows (like Bambu Studio).

## Milestones

Tracked on the [project board](https://github.com/users/cerealkiller2527/projects/4). Process: `docs/standards/definition-of-done.md`.

Done before M1: repo setup, `compact-host-monitor` v2, and `native-sidechat` v2 (#4–#8).

### M1: v0.1 Trustworthy core

`native-chat-ux` (subagent approvals, question tray, quotes, fork, tasks, turn diffs) with its review findings fixed, plus the project standards. #9–#12, #26–#29.

### M2: v0.2 Media and docs

`native-image-studio` and `native-docs`: view and annotate images, open documents and folders inside Paseo. #13–#16.

### M3: v0.3 Multi-host and accounts

`native-config-sync`, `native-provider-hub`, and `ssh-audit`. #18–#20.

### M4: v0.4 Secret broker

`native-secret-broker`: fill logins without the model ever seeing the secret. #17.

### M5: v1.0 Public release and upstream

Opt-in release auto-maintainer, move the remaining MIT utilities in, and send upstream proposals (`docs/upstream.md`). #21, #22.
