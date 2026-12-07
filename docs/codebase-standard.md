# Codebase Standard

This repo follows `getpaseo/paseo`'s coding standards and Paseo's 4/4 plugin review rubric. Every file should look like a careful human engineer wrote it directly for the task, without extra layers or defensive clutter.

## Plugin directory layout

Every plugin under `plugins/<slug>/` uses the same layout:

```text
plugins/<slug>/
  paseo-plugin.json    # Manifest + requirements.paseo (>=0.19.0)
  OVERVIEW.md          # Short plain-English doc for Paseo registry / users
  package.json         # devDependencies only, no runtime dependencies or build scripts
  tsconfig.json        # Extends ../../tsconfig.base.json
  index.client.tsx     # Client contribution wiring and cleanup only
  index.server.ts      # Server RPCs, hooks, subscriptions, cleanup only
  client/              # React Native / Paseo UI components + synced theme.ts
  server/              # Daemon runtime logic, OS probes, storage
  shared/              # Zod schemas, RPC/subscription contracts, pure shared helpers
  tests/               # Vitest unit, contract, and import-boundary suites
```

Files use `kebab-case.ts` / `kebab-case.tsx`. Do not add `index.ts` barrel re-export files; import directly from the module that owns the symbol.

## TypeScript and structure

- Validate external data at the edge with `zod` (RPC inputs, settings files, subprocess output, DOM attributes). Trust parsed types inside the module.
- Avoid `any`. Use `interface` for object shapes where `interface` works.
- Prefer top-level `function` declarations for named helpers and components over chained arrow assignments.
- Keep nesting shallow (`max-depth` 4) with early returns instead of nested `if/else` ladders.
- Do not duplicate logic across two files in one plugin. Extract one small shared helper instead.
- If a file in `client/` has to touch web DOM APIs (`document`, `window`, selection ranges, paste events), isolate that code in `client/dom-contract.ts` and guard entry behind `Platform.OS === "web"`.

## Comments and voice

- Write comments only when *why* something works a certain way is not obvious from the code (for example, an OS quirk or Paseo API behavior).
- Keep comments short, plain, and natural.
- Ban decorative section banners (`// ==== Helpers ====`), tutorial comments (`// Convert bytes to MB`), and vague `TODO` stubs.
- Delete commented-out code; Git tracks history.

## Commits and branches

- Branch from `main` per story: `feat/<story-slug>`, `fix/<bug-slug>`, `docs/<topic>`, `chore/<topic>`.
- Write short 1-2 line conventional commit messages (subject 72 chars or less):
  - `feat(sidechat): add FIFO message queue on active runs`
  - `fix(host-monitor): clamp idle CPU delta to zero`
  - `docs: update master plan after sprint 1`
- Do not include `Co-Authored-By` trailers, bulleted changelogs, or emojis in commit messages.

## Pre-PR anti-bloat review checklist

Every PR goes through an automated `npm run check` plus an independent code review asking these five questions before merging:

1. Is there any wrapper function, helper file, or abstraction called once that can be inlined or deleted?
2. Did any client file import Node or server code, or any server file import UI code?
3. Are all user-facing strings, comments, and docs plain English without AI boilerplate?
4. Do fallible actions show real inline feedback in Paseo UI rather than logs or `Alert.alert()`?
5. Is every changed behavior backed by real Vitest coverage?
