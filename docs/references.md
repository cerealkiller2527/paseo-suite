# References

What we study before building each plugin. Third-party repos cloned for offline reading belong under gitignored `references/` (`references/<name>/`) and must never be copied blindly into `plugins/`.

## Platform UX references

| Platform                     | Source / Docs                     | Mechanics we borrow                                                                                                                                                                               |
| ---------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code and Desktop      | Official Claude Code / Desktop UX | Single-chat subagent orchestration, persistent multi-question flows that survive chat replies, side-by-side live previews (`genui`), clean reference attachments, smooth multi-account continuity |
| OpenAI Codex Desktop and CLI | `github.com/openai/codex`         | Composer reference chips for code/diffs/images, inline diff hunk review comments sent back to the agent, per-turn keep/undo review, worktree task isolation                                       |
| OpenCode                     | `github.com/anomalyco/opencode`   | Clean client/daemon boundary, structured `@file`/range/image prompt parts, session snapshot/undo ideas, forkable threads, keyboard palette ergonomics                                             |
| Zed Agent Panel              | `github.com/zed-industries/zed`   | Clickable context chips that jump back to the exact quoted passage or file range                                                                                                                  |
| Paseo Core                   | `github.com/getpaseo/paseo`       | `docs/design.md`, `docs/coding-standards.md`, `docs/testing.md`, `docs/qa.md`, `plugins/*`, `plugin-examples/*` (`pdf-panel`, `markdown-panel`, `buttons`, `agent-tools`)                         |

## Paseo plugin code references

| Plugin                                      | What we study from it                                                                                                                     |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `tomgrin10/defer`                           | 4/4 Paseo review rubric structure, plain TS zero-runtime-deps packaging, opt-out label (`plugin-tools/enabled`)                           |
| `tomgrin10/transfer`                        | Transport-agnostic daemon-to-daemon federation (`Symbol.for(...)` client registry keyed by `$PASEO_HOME/server-id`) and `client/theme.ts` |
| `robbin/better-paseo-antigravity`           | Behavioral Vitest suites for Paseo plugins (`manifest.test.ts`, `settings.test.ts`, protocol boundary tests)                              |
| `iicdii/annotate`                           | Clean `defineAttachmentSource` + `composer.addAttachment` chip pattern and isolated `dom-contract.ts` selectors                           |
| `kevguy/claude-codex-accounts`              | Credential-only login directory swaps (`~/.claude-<name>`, `~/.codex-<name>`), native Usage cards, usage-API limit checks                 |
| `roundreddot/better-paseo` (MIT extraction) | Selective extraction of workflow controls (Tasks state board, turn file-change diffs, table copy) without cosmetic overrides              |
| `nkwib/paseo-doc-viewer` (MIT extraction)   | Reference for Office/CSV/PDF parsing helpers and coordinate math when building zero-bloat `native-docs`                                   |
