# Master Plan

Living plan for `paseo-suite`. Update the relevant section directly when scope or architecture changes. Never append changelog notes to the bottom.

## Goal

Make Paseo our single daily-driver app for coding agents (Claude Code, Codex, and Antigravity) across desktop, web, and mobile, without jumping back to Claude Desktop or Codex Desktop.

What matters most:

- Quiet, native Paseo look and feel (from `getpaseo/paseo/docs/design.md` and `tomgrin10` plugins).
- Full control over workflows instead of decorative theme/font skins.
- Claude Code Desktop + Codex Desktop + OpenCode UX parity built natively on Paseo `0.19.x`+ APIs.
- Zero runtime dependencies and zero build scripts per plugin (Paseo 4/4 plugin review rubric).
- Unified ownership: every plugin capability we want to keep (including good MIT utilities like file transfer, interactive UI blocks, MCP toggles, search, and diff/turn review) will eventually live inside `paseo-suite` with proper MIT attribution so our entire daily setup stays consistent and tested in one repo.

## Daily-driver UX targets

Every custom plugin closes one concrete gap between raw Paseo + third-party plugins and Claude/Codex Desktop:

1. **Forking and prompt rewind:** Keep Paseo's native Rewind/Fork menu on prompts (broken by `better-paseo` `enhancedUserBubble: true`), plus clean focused turn and cross-provider reference forks.
2. **Copy/paste and reference chips:** 1-click Copy Chat, Copy Reply, Copy Code, Copy Table (Markdown or PNG), 1-click Copy Image (PNG bytes), `Cmd+V` local file paste, and selecting text/code/docs/image callouts as `composer.addAttachment` reference chips rather than dumping text into the input box.
3. **Single-chat orchestration:** Monitor and control child/grandchild agents (even across Claude, Codex, and Antigravity in worktrees) directly inside one Parent Chat, with bubbled child approvals, optional scoped auto-approval for safe workspace tests/edits, and a Persistent Question Tray so typing a reply never discards unanswered questions.
4. **In-Paseo media, docs, and links:** View base64 MCP/browser screenshots on phone and desktop, annotate images from anywhere with numbered callouts + structured metadata, browse folders and PDF/Office/CSV/Markdown files inside Paseo tabs, and route clicked file/folder links into Paseo split panes instead of popping open Finder or Preview unless `Cmd+Click` is held.
5. **Selective `better-paseo` extraction:** Keep useful workflow controls (multi-agent Tasks/Review control lanes, turn file-change diffs, table export), drop cosmetic theme/font/translation clutter, and retire `better-paseo` once our replacements cover the workflow pieces.
6. **Multi-host ops, accounts, and secrets:** Transport-agnostic daemon monitoring across MacBook + Mac Mini (works over LAN, Tailscale, Paseo Relay), Git + live daemon config/plugin/skill sync, clean multi-account switching with guarded Claude<->Codex failover, zero-MCP SSH audit for WPI Turing and Mac Mini, and blind secret injection for browser forms and desktop login windows (like Bambu Studio).

## Sprint roadmap (Scrum on GitHub Projects v2)

Tracked on [Paseo Suite Sprints](https://github.com/users/cerealkiller2527/projects/4) (GitHub Project #4) with Scrum milestones, story points, and epics (#4 through #22).

### Sprint 0: Foundation, Standards, GitHub Sprints, and Clean Baseline (Done)

- Created `/Users/madhavlodha/dev/paseo-suite` and `cerealkiller2527/paseo-suite` (#4).
- Set up `CLAUDE.md`, `AGENTS.md`, `docs/`, `templates/paseo-kit/`, `scripts/check-paseo-rubric.mjs`, `scripts/sync-kit.mjs`, `scripts/qa-mount.sh`, CI, and Stage 1 of the Paseo release watcher (`paseo-upstream-watch.yml` checking stable `getpaseo/paseo` releases) (#5).
- Imported baseline `compact-host-monitor` and `native-sidechat` cleanly onto `main` (#6).
- Seeded GitHub Milestones, Issues (#4-#22), and the GitHub Projects v2 Sprint board (`Sprint`, `Points`, `Epic`).
- Registered `paseo-suite` in Paseo, stripped cosmetic overrides in `better-paseo` (`accent: "host"`, `enhancedUserBubble: false`), disabled `genui` auto-instructions, and removed `paseo-canvas` and `paseo-sidechat` (#6).

### Sprint 1: `compact-host-monitor` v2 and `native-sidechat` v2 (Done)

- **`compact-host-monitor` v2 (#7):** Removed `processes.ts`, `ssh-probe.ts`, `http-server.ts`, and `peers.ts`. Implemented Paseo daemon-to-daemon federation (`useHosts()` + client-realm RPC registry keyed by `$PASEO_HOME/server-id`) so connected hosts appear together in one panel over LAN, Tailscale, or Relay. Kept rootless Apple Silicon `ioreg` GPU stats + Linux `nvidia-smi`, rebuilt the UI on `@getpaseo/plugin/client/ui` + `client/theme.ts`, and added Vitest suites.
- **`native-sidechat` v2 (#8):** Split the panel into small modules on `@getpaseo/plugin/client/ui` + `client/theme.ts`, added web `Enter`/`Shift+Enter`/`Escape` shortcuts, strict FIFO queueing, clean stop/cleanup, context budget clipping, 1-click Copy Answer, and a global `Symbol.for("paseo-suite.sidechat-bus.v1")` reference bus with Vitest coverage.

### Sprint 2: `native-chat-ux` (Orchestration, Persistent Questions, Quotes, Turn Controls)

- **Single-chat subagent control & nested permissions:** Hook `agent.permission.before` / `agent.permission.after`, walk `parentAgentId` across Claude, Codex, and Antigravity, bubble child/grandchild approvals and questions into a quiet card in the parent chat, call `respondToPermission`, and allow per-parent scoped auto-approval for safe workspace file edits and `npm test` (never `git push`, destructive ops, network commands, or questions).
- **Persistent Question Tray:** Watch native `request.kind === "question"` items so replying in chat, switching tabs, or reloading preserves unanswered questions and partial picks in a collapsible composer pill/drawer (Claude Code Desktop parity).
- **`better-paseo`-compatible Reference Quotes & Copy:** Single clean selection toolbar across replies, code blocks, diffs, and prompts (`better-paseo` `selectionActions: false` to avoid duplicate popups). Attaches numbered `composer.addAttachment` chips with optional comments, click-to-jump highlight, 1-click Copy (Text/Markdown/Code), focused turn fork, and Ask in Sidechat.
- **Tasks/Turn controls extraction:** Extract clean multi-agent Tasks board and turn file-change review controls from `better-paseo` without theme/font overrides.

### Sprint 3: `native-image-studio`

- **Unified media renderer:** Render base64 MCP/browser screenshots cleanly on iOS/Android and desktop/web (replacing `inline-image-preview`), with 1-click Copy Image (converts JPEG/WebP/SVG to clipboard PNG bytes).
- **Universal attach & annotate:** Attach from chat, `better-paseo` viewer, composer pills, clipboard, workspace files, or macOS `/usr/sbin/screencapture -i -x`.
- **Paseo-themed annotator:** Numbered callouts (`1`, `2`, `3` with per-pin notes), arrow, box, circle, pen, line, text, blur redaction, crop, undo/redo. Sends full-res PNG to composer plus structured JSON coordinates/notes via `composer.addAttachment` chip.

### Sprint 4: `native-docs` and In-Paseo Link Router

- **Clean file tabs:** Use official `addFilePanel` for `.pdf`, `.docx`, `.xlsx`, `.csv`, `.tsv`, `.jsonl`, and collaborative `.md`, using Chromium/WebKit native PDF rendering + Node `node:zlib` XML/sheet readers + virtualized `tabular-nums` grids (retires `paseo-doc-viewer` and `editor-plus`).
- **Folder browser & in-app link router:** Open folders in a clean Paseo tab (`workspaceLayout.open(..., { placement: { type: "beside" } })`), route code links (`path#L10-L20`) to `paseo/file`, images to `native-image-studio`, docs/folders to `native-docs`, and reserve Reveal in Finder for explicit `Cmd+Click` or header action. Attach doc pages, spreadsheet rows, and text ranges via `composer.addAttachment`.

### Sprint 5: `native-secret-broker` and `native-config-sync`

- **`native-secret-broker`:** Daemon-side blind-injection tools (`blind_fill_browser`, `blind_fill_app_window`) taking `si-secret-*` paths or macOS Keychain names + target browser/app (e.g., Bambu Studio). Daemon reads in memory, fills via CDP or transient `ConcealedType` paste + clipboard restore, and returns only `{ ok: true }` so secrets never touch LLM history.
- **`native-config-sync`:** Sync plugin pins, sanitized settings, Paseo profiles, `~/.agents/skills/`, and optional encrypted host-list backup across two transports: private Git profile repo (`paseo-profile`) and live MacBook<->Mac Mini daemon diff/apply (`Preview -> Backup -> Apply -> Verify`).

### Sprint 6: `native-provider-hub`, `ssh-audit`, Auto-Maintainer, and Upstream PRs

- **`native-provider-hub`:** Audit `kevguy/claude-codex-accounts`, `zhjiang22/ferry`, and `zerosub`. Ship unified Usage cards, credential-only Claude/Codex account swap, usage-API preemptive within-provider failover, lossless manual handoff, and guarded turn-boundary auto Claude<->Codex exhaustion fork (retires `switch-provider` and `zerosub`).
- **`ssh-audit`:** Zero-MCP `PATH` shim (`ssh`, `scp`, `sftp`, `rsync`) + `command.run.before` logging into `$PASEO_HOME/plugin-data/ssh-audit/events.jsonl` keyed by `PASEO_AGENT_ID`, plus host activity view for WPI Turing and Mac Mini.
- **`native-github-sprints` (optional if needed after `pr-radar`/`issues-workspaces` audit):** Native Paseo sidebar Sprint Iteration board over `gh api graphql` `projectV2`.
- **Stage 2 Opt-In Paseo Release Auto-Maintainer:** An opt-in toggle and Paseo worktree schedule that triggers on stable `getpaseo/paseo` releases, launches a Codex/Claude maintainer agent on branch `chore/paseo-upgrade-X.Y.Z` to bump `@getpaseo/plugin`, migrate workarounds to new official APIs (such as `0.20.0` shortcuts `#12122`), delete newly redundant plugins/code, edit `docs/MASTER-PLAN.md` and `docs/paseo-compatibility.md` in place, run `npm run check`, and open a PR for human approval. Can generalize later to watch upstream dependencies for any project in Paseo.
- **Upstream `getpaseo/paseo` PRs/Discussions:** Package reusable core hooks/APIs (persistent question cards, official selection/attachment APIs) to contribute upstream.
