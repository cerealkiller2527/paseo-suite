Native Chat UX improves single-chat supervision in Paseo by showing subagents, child approvals, and persistent question prompts directly alongside the parent session.

## What is included

- **Subagent Strip:** View descendant Paseo agents across providers and worktrees with status indicators, one-click Open, and Stop controls, plus recent in-session `sub_agent` tool calls.
- **Bubbled Child Approvals:** Surface pending non-question permission requests from child and grandchild agents inside the parent panel and composer pill so you can allow or deny without switching tabs.
- **Scoped Auto-Approve:** Optional per-parent toggle that auto-approves child reads, workspace-scoped edits inside allowed roots, and read-only Git commands. Anything that runs project code (tests, npm scripts, `npx`, `pytest`, `go test`, `cargo test`) still goes to the parent for approval, as do edits to sensitive files, `.git/`, and files like `package.json` or test configs that control how commands run.
- **Persistent Question Tray:** Preserves live `question` prompts and partial selections if you reply in chat, switch tabs, or reload. Deferred prompts can be completed and sent back as a structured Markdown message.

## Commands and surfaces

- Panel: **Subagents & Questions** in the workspace Explorer or main pane (`Open Subagents & Questions` in Command Center, or `/subagents` and `/questions`).
- Composer pills: **Subagents** (highlighted when child approvals are pending) and **Questions** (shown when unanswered questions exist).
- Settings: **Chat UX** (`Chat UX Settings` in Command Center) controls child permission bubbling, question persistence, and the default scoped auto-approve state for new parent chats.
- Local state is persisted under `$PASEO_HOME/plugin-data/native-chat-ux/state.json` (or `~/.paseo/plugin-data/native-chat-ux/state.json`).
