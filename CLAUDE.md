# CLAUDE.md

Monorepo for first-party-style Paseo plugins targeting Paseo `0.19.x`+ on desktop, web, iOS, and Android.
Read `AGENTS.md` or this file first, then only the doc in `docs/` that matches your task.

## Repository map

- `plugins/<slug>/` - Standalone Paseo plugins, plain TypeScript, zero build step.
- `templates/paseo-kit/` - Canonical shared client helpers synced into plugins via `scripts/sync-kit.mjs`.
- `scripts/` - Repo checks (`check-paseo-rubric.mjs`, `sync-kit.mjs`) and local QA helpers (`qa-mount.sh`, `qa-restore.sh`).
- `tests/` - Repo-level Vitest tests for tooling and rubric checks.
- `docs/` - Living master plan, architecture, standards, references, and Paseo compatibility notes.
- `references/` - Gitignored local scratch dir for studying third-party or MIT reference code.

## Commands

Run everything from the repo root `/Users/madhavlodha/dev/paseo-suite`:

```bash
npm run check          # Full gate: kit sync + rubric + lint + format + typecheck + vitest
npm test               # Vitest suite across root tests/ and all plugins/*/tests/
npm run typecheck      # tsc --noEmit across all workspaces
npm run lint           # oxlint across the repo
npm run format:check   # oxfmt check
npm run sync:kit       # Sync templates/paseo-kit/theme.ts into plugins/*/client/theme.ts
```

## Non-negotiable rules

1. **Plain TypeScript plugins, zero runtime dependencies.**
   Every `plugins/*/package.json` may only use `devDependencies` (no `dependencies`, no `postinstall` or build scripts). That matches Paseo's official 4/4 plugin rubric and lets daemons load updates cleanly.

2. **Strict SDK import boundaries.**
   - `client/` and `shared/` must never import `node:*` modules or `@getpaseo/plugin/server`.
   - `server/` and `shared/` must never import `react`, `react-native`, or `@getpaseo/plugin/client`.
   - `shared/` holds only plain types, pure helpers, and Zod schemas/RPC contracts.

3. **Native Paseo UI first.**
   Build UI with `@getpaseo/plugin/client` primitives and Paseo theme tokens (see `docs/design-system.md`). Never call `Alert.alert()`, which is a no-op on Web and Electron.

4. **Attach references instead of pasting walls of text.**
   Quotes, code ranges, document excerpts, and annotated image callouts belong in `composer.addAttachment` reference chips, never dumped as raw markdown into the prompt textarea.

5. **Isolate unavoidable DOM code.**
   Prefer official SDK APIs. Any unavoidable DOM selector belongs in `client/dom-contract.ts` behind `Platform.OS === "web"` and listed in `docs/paseo-compatibility.md`.

6. **Keep commits short and code human.**
   Use 1-2 line conventional commits (`feat:`, `fix:`, `bug:`, `docs:`, `chore:`, `ci:`), short _why_-only comments, and no `Co-Authored-By` trailers. See `docs/codebase-standard.md`.

7. **Edit the Master Plan in place.**
   When scope, plugin boundaries, or milestone priorities change, update `docs/MASTER-PLAN.md` in place. Never tack append-only changelogs onto the bottom.

8. **Do not reinvent Paseo core features.**
   Before starting any milestone or story, check `gh api repos/getpaseo/paseo/releases/latest` and `@getpaseo/plugin` types so we skip or remove anything Paseo already added natively.

## Task-to-doc routing

| If you are working on                                       | Read first                             |
| ----------------------------------------------------------- | -------------------------------------- |
| Roadmap, plugin boundaries, or milestone scope              | `docs/MASTER-PLAN.md`                  |
| Plugin folder structure, TS style, or PR reviews            | `docs/codebase-standard.md`            |
| UI surfaces, spacing, typography, or colors                 | `docs/design-system.md`                |
| Unit tests, UI failure states, or PR QA evidence            | `docs/testing-and-qa.md`               |
| Reference patterns from Codex, OpenCode, Claude, Zed, Paseo | `docs/references.md`                   |
| Plugin catalog, third-party overlap, or retirement order    | `docs/plugins.md`                      |
| Starting a plugin or non-trivial feature (research first)   | `docs/standards/research.md`           |
| Past research notes and the ones we still owe               | `docs/research/README.md`              |
| Why something was decided                                   | `docs/decisions/README.md`             |
| Definition of ready and done, branch names                  | `docs/standards/definition-of-done.md` |
| Something Paseo core would need to change                   | `docs/upstream.md`                     |
| Worktree workflow, branches, and live `qa-mount.sh` testing | `docs/worktrees-and-sprints.md`        |
| Paseo SDK version and DOM selector contracts                | `docs/paseo-compatibility.md`          |
