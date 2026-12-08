# Paseo native fork, rewind, subagents and questions

Date: 2026-12-07. Paseo: latest release `v0.20.1` (source read at tag, commit `ccec072`), SDK checked: `0.19.1`.
Codex source: `openai/codex` main at `d280a50` (2026-12-08). Claude: docs at `code.claude.com` read on 2026-12-07.

Follows up on [`desktop-parity.md`](desktop-parity.md), which marked all four features "fine". This note checks how they work under the hood.

## Question

Paseo ships native fork, rewind, subagents and question cards. How do they work under the hood, are they done properly or janky, and how do Claude Code / Claude Desktop and Codex do the same things?

## What we looked at

- Paseo `v0.20.1`, cloned into `references/paseo` (gitignored). Paths below are relative to that repo root.
  - `docs/glossary.md`, `docs/agent-lifecycle.md`, `CHANGELOG.md`
  - `packages/server/src/server/agent/{activity-curator,prompt-attachments,agent-manager}.ts`
  - `packages/server/src/server/agent/rewind/`, `providers/claude/`, `providers/codex/`, `providers/codex-app-server-agent.ts`
  - `packages/app/src/{hooks/use-fork-agent.ts,components/rewind/,subagents/,components/question-form-card*.ts*}`
- Paseo threads: [discussion #4678](https://github.com/getpaseo/paseo/discussions/4678), [PR #10382](https://github.com/getpaseo/paseo/pull/10382), [PR #4594](https://github.com/getpaseo/paseo/pull/4594), [issue #7039](https://github.com/getpaseo/paseo/issues/7039)
- Claude: [sessions](https://code.claude.com/docs/en/sessions), [checkpointing](https://code.claude.com/docs/en/checkpointing), [sub-agents](https://code.claude.com/docs/en/sub-agents), [desktop](https://code.claude.com/docs/en/desktop), Agent SDK [TypeScript](https://code.claude.com/docs/en/agent-sdk/typescript), [sessions](https://code.claude.com/docs/en/agent-sdk/sessions), [file checkpointing](https://code.claude.com/docs/en/agent-sdk/file-checkpointing), [subagents](https://code.claude.com/docs/en/agent-sdk/subagents), [user input](https://code.claude.com/docs/en/agent-sdk/user-input)
- Codex: `openai/codex` source (paths relative to `codex-rs/`), [slash commands](https://learn.chatgpt.com/docs/reference/slash-commands), [subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)

Four read-only research agents read the Paseo source, and one read the Claude and Codex material. The main points and line numbers were then rechecked by hand against the source.

## What we found

### Verdict

| Feature   | How Paseo does it                                                                                                                                                            | How Claude / Codex do it                                                                                                                                    | Solid or jank                                                                                                    | Worth                                                                                 |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Fork      | Copies the chat into a new session as text (max 100k chars). The provider session isn't forked, for any provider                                                             | Claude: `/branch`, `--fork-session`, SDK `forkSession` copy the real session. Codex: `thread/fork` copies the real thread, at any turn                      | Half jank. Works everywhere and mid-run, but the new agent loses reasoning, tool structure and the prompt cache  | Upstream PR. Already in progress: #10382, discussion #4678. Support it, don't fork it |
| Rewind    | Real provider rewind. Claude: SDK `forkSession` + `rewindFiles`. Codex: `thread/fork` (+ `thread/rollback` on old threads), chat only. No Paseo file snapshots               | Claude: `/rewind` restores code and/or chat from checkpoints, Bash edits not tracked. Codex: Esc-Esc backtrack and `thread/revert`, chat only, no file undo | Solid. Same limits as the providers. The UI doesn't say Codex keeps files                                        | Small upstream PR (say when files stay). No plugin                                    |
| Subagents | Claude: live from SDK task events and `parent_tool_use_id` frames, rebuilt from sidechain JSONL on reopen. Codex: each child is its own thread, routed live. Read-only panes | Claude: `/tasks` and Desktop background tasks pane, can stop one. Codex: Subagents view and `/subagents`, read-only, stop by asking Codex                   | Solid on viewing. Jank on control: no stop button for a provider subagent. Long tail of status bugs in changelog | Upstream PR: per-subagent stop. No plugin                                             |
| Questions | Claude `AskUserQuestion` and Codex `requestUserInput` both become a permission of kind `question` and share one card. Multi-question, multiSelect, Other, previews           | Claude: 1-4 questions, `multiSelect`, host adds Other, no timeout. Codex: 1-3 questions, Other forced on, `isSecret` masked, Plan mode by default           | Mostly solid on Claude. Janky on Codex: silent default answer, comma splitting, secrets shown. Drafts lost       | Upstream PR for Codex fixes. Keep the `native-chat-ux` tray until card drafts persist |

### Fork

Paseo's fork is a text copy. The glossary says so: the fork "does **not** resume or branch the provider-side session, and the source session keeps running untouched" (`docs/glossary.md:64`).

- The client asks the daemon for `agent.fork_context` with a turn boundary (`packages/protocol/src/messages.ts:2372-2378`). It puts the result on a new draft as a `chat_history` attachment, with the same provider, model and mode (`packages/app/src/hooks/use-fork-agent.ts:72-108`).
- The server keeps only user messages, assistant messages and tool calls (`packages/server/src/server/agent/activity-curator.ts:16-21`). It wraps them in `<chat-history-summary>` and caps them at `MAX_FORK_CONTEXT_CHARS = 100_000`. When the chat is too long, the oldest part is dropped, and one huge message is cut in the middle (`activity-curator.ts:13`, `:320-359`). Reasoning blocks are dropped.
- The text goes in front of the first prompt of a brand-new provider session (`packages/server/src/server/agent/prompt-attachments.ts:33-43`).
- Fork from a running turn works: with no boundary it takes everything so far (`activity-curator.ts:266-272`, `docs/glossary.md:64`).
- "Fork in a new workspace" makes a normal worktree from a base ref (`packages/app/src/screens/new-workspace-screen.tsx:336-389`). The files are not rolled back to that turn. Guess: uncommitted changes don't come along either. I didn't test it.
- Paseo already calls the real fork APIs, but only for rewind: Claude `forkSession` (`packages/server/src/server/agent/providers/claude/rewind.ts:135`) and Codex `thread/fork` (`packages/server/src/server/agent/providers/codex/rewind.ts:71`). Nothing uses `resumeSessionAt` or `--fork-session`.

Claude and Codex fork the real session:

- Claude Code: `/branch` copies the conversation and switches you into the copy. `--resume ... --fork-session` does the same from the CLI ([sessions](https://code.claude.com/docs/en/sessions#branch-a-session)). The SDK has `forkSession(sessionId, { upToMessageId })`, which copies the transcript up to a message ([TS SDK](https://code.claude.com/docs/en/agent-sdk/typescript)). Forks copy the chat, not the files ([SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions)).
- Codex: `thread/fork` takes `lastTurnId` (through a turn) or `beforeTurnId` (before a turn) (`app-server-protocol/src/protocol/v2/thread.rs:575-612`). The TUI `/fork` offers a new chat or a worktree, but always forks the whole chat (`tui/src/app_server_session.rs:1480-1498`).

According to [PR #10382](https://github.com/getpaseo/paseo/pull/10382), the maintainer said on Discord that they plan to build native fork themselves. The PR is a reference for it: a "Branch session" group next to the current "Copy chat history". It is still open. The text fork is still the only option for cross-provider forks, so it should stay as the fallback.

### Rewind

Rewind is a real provider rewind with no Paseo layer of its own.

- UI: a menu on each user message with "Rewind conversation", "Rewind files" and "Rewind conversation and files", shown per capability flag. It says "This action cannot be undone" (`packages/app/src/components/rewind/use-rewind-capabilities.ts:43-80`, `packages/app/src/i18n/resources/en.ts:2419-2425`). After a chat rewind, your old prompt goes back into the composer.
- Claude, chat: SDK `forkSession(sessionId, { upToMessageId })`, then Paseo switches the agent to the new session. The old session stays on disk (`providers/claude/rewind.ts:123-140`, `providers/claude/agent.ts:3598-3622`).
- Claude, files: `query.rewindFiles(messageId)` from the SDK's file checkpoints, turned on with `enableFileCheckpointing: true` (`providers/claude/rewind.ts:142-152`, `providers/claude/agent.ts:4323-4324`). "Both" does files first, then chat (`agent.ts:3646-3653`).
- Codex: chat only (`supportsRewindFiles: false`, `packages/server/src/server/agent/providers/codex-app-server-agent.ts:304-309`). On Codex 0.156 and later it calls `thread/fork` with `beforeTurnId`. On older threads it forks, then calls `thread/rollback` on the fork (`providers/codex/rewind.ts:127-155`). The code says: "Codex rollback is chat-only by design. File edits from rewound turns stay on disk" (`codex/rewind.ts:148-149`).
- Paseo's timeline rows aren't deleted, only marked retired in SQLite. A half-failed rewind locks new prompts until a reload settles it (`packages/server/src/server/agent/agent-manager.ts:5800-5822`).
- Running agent: the turn is cancelled first, and if that fails the rewind fails (`agent-manager.ts:5686-5694`, `:5752`).

This matches the providers:

- Claude Code's own `/rewind` uses the same checkpoints. Edits made only through Bash "aren't tracked", and subagent edits usually aren't restored ([checkpointing](https://code.claude.com/docs/en/checkpointing)). Paseo's own e2e test tells the model "Use the Write tool, not Bash" so the test passes (`packages/server/src/server/daemon-e2e/claude-rewind.real.e2e.test.ts:147`).
- Codex removed `thread/rollback` on main. Its replacement, `thread/revert`, "does not revert local file changes" (`app-server/README.md:710-719`, `app-server-protocol/src/protocol/v2/thread.rs:1369-1379`). The old ghost-snapshot undo is only kept so old config still loads (`config/src/config_toml.rs:539-542`). Codex has no file undo today, so Paseo can't do better without its own snapshots.
- Paseo only takes the rollback path below 0.156, so the removal doesn't break it.

The one gap is wording. A Codex rewind only offers "Rewind conversation", and nothing tells you the edits stay. Guess: Claude SDK forks don't copy file checkpoints ([TS SDK](https://code.claude.com/docs/en/agent-sdk/typescript)), so after a chat rewind, "Rewind files" to a message from before it may fail with "No file checkpoint found". Not tested.

### Subagents

There are two kinds, and they share one track above the composer (`packages/app/src/subagents/track.tsx`):

- **Paseo subagents** are real Paseo agents made with the `create_agent` MCP tool. You can open, prompt, archive and detach them. The parent gets a `steer` message when one finishes or needs permission, with a `<permission-request>` block it can answer (`packages/server/src/server/agent/finish-subscriptions/internal/notification.ts:46-89`).
- **Provider subagents** are Claude Task/Agent runs and Codex child threads. They "are not inserted into `AgentManager` as managed agents" and arrive on their own `agent.provider_subagents.*` stream (`docs/agent-lifecycle.md:487`).

Claude subagents are live data, not parsed after the fact:

- Status comes from SDK task events, and the child's own messages come from frames tagged `parent_tool_use_id`, routed to the child's timeline (`packages/server/src/server/agent/providers/claude/subagents/live-source.ts:14-34`, `providers/claude/agent.ts:5344-5383`). Paseo sets `forwardSubagentText: true` so the pane shows the child's transcript (`agent.ts:4331-4332`).
- On reopen, Paseo rebuilds children from `subagents/agent-<id>.jsonl` sidechain files (`providers/claude/subagents/replay-source.ts:13-20`).
- Gap: background subagents send no `parent_tool_use_id` frames, so their pane shows status but no live transcript (`docs/agent-lifecycle.md:504`).

Codex subagents are live too. Each child is its own Codex thread, and notifications are routed by `threadId` (`codex-app-server-agent.ts:6490-6520`, `:6599-6643`). Child history is reloaded breadth-first, up to 100 threads (`:4543-4612`).

Control is the weak part:

- A provider subagent pane is read-only, "with no composer, archive, detach, rewind, or fork actions" (`docs/agent-lifecycle.md:489`). "Provider-owned rows have no individual Paseo lifecycle controls" (`:510`).
- Paseo sets `perTaskStopAffordance: true`. That tells the Claude SDK that Paseo has a per-task stop button, so Stop spares background subagents (`providers/claude/agent.ts:4333-4337`). But Paseo has no such button: background work drops subagent tasks and only lets `local_bash` stop (`providers/claude/background-work.ts:11-24`). A runaway Claude background subagent can only be stopped by asking Claude to call `TaskStop`. [PR #4594](https://github.com/getpaseo/paseo/pull/4594) proposed the button and was closed.
- The changelog has a long tail of subagent status fixes: rows stuck on running, canceled or stale after reopen, rewind or restart (`CHANGELOG.md`, for example #10848, #11594, #11602, #9013, #10171, #8408). It works, but it is fragile, because it depends on undocumented Claude sidecar files (`providers/claude/subagents/replay-source.ts:31-35`).

Claude and Codex:

- Claude Code: `/tasks` lists subagents and `x` stops one. The Desktop "Background tasks" pane lets you "click any entry to see its output… or stop it" ([sub-agents](https://code.claude.com/docs/en/sub-agents), [desktop](https://code.claude.com/docs/en/desktop)). The SDK has `Query.stopTask(taskId)`.
- Codex: subagent threads are read-only in the app's Subagents view. You stop one by asking Codex, and only the IDE panel can "stop all" ([subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents)). The TUI has `/subagents` and `/agents` (`tui/src/slash_command.rs:85-86`, `:149-150`).

Paseo is on par with Codex for viewing, and behind Claude for stopping.

### Questions

Both providers turn into one shared card.

- Claude: `AskUserQuestion` is caught in `canUseTool` and becomes a permission of kind `question` (`providers/claude/agent.ts:1188-1189`, `:5985-6080`). Paseo adds `allowOther: true` to every question, because Claude expects the host to supply "Other" (`agent.ts:199-222`). The answer goes back as `updatedInput.answers` keyed by question text. An allow with no usable answer is an error, and the question stays open (`agent.ts:288-335`).
- Codex: `item/tool/requestUserInput` is a server-to-client JSON-RPC request. Paseo answers with `{answers: {[id]: {answers: string[]}}}` (`codex-app-server-agent.ts:4471-4480`, `:1471-1508`). Codex "async" questions are answered as a plain chat message, "Answers to your questions: ..." (`packages/server/src/server/agent/providers/codex/async-questions.ts:122-126`).
- Card (`packages/app/src/components/question-form-card.tsx`): it has tabs for several questions, checkboxes for multiSelect, an "Other" text field, Markdown descriptions and previews. Dismiss sends "Dismissed by user" (`:446-449`).

What's janky:

- **Drafts aren't kept.** Choices live in React `useState` (`question-form-card.tsx:348-352`). Typing a normal message answers the question for you: `clearPendingPermissions: true`, "A typed or spoken message from the human answers any permission the agent is blocked on" (`packages/server/src/server/session.ts:4890-4894`). Claude gets "The user answered with a message instead of approving" (`providers/claude/agent.ts:3376-3385`). Our `native-chat-ux` question tray exists because of this.
- **Codex picks an answer for you.** If an allow has no answers Paseo can map, Paseo quietly sends the first option of each question (`codex-app-server-agent.ts:5446-5458`). Claude throws an error in the same case.
- **Commas break multiSelect on Codex.** The joined answer is split on `","`, so an option label with a comma becomes two answers (`codex-app-server-agent.ts:1495-1499`).
- **Codex secrets show in plain text.** `isSecret` is parsed on the server (`codex-app-server-agent.ts:1391`) but never used in `packages/app/src`. The Codex TUI masks it with `*` (`tui/src/bottom_pane/request_user_input/render.rs:395-399`). [Issue #7039](https://github.com/getpaseo/paseo/issues/7039) reported this and was closed by the stale bot, not fixed.
- **Restart loses questions.** Pending questions live in memory and are sent in every agent snapshot, so reconnecting and mobile are fine (`packages/server/src/server/agent/agent-projections.ts:164`). A daemon restart drops them (`agent-projections.ts:323`). On a Codex restart, a pending `requestUserInput` gets `{decision: "cancel"}`, which isn't the answers shape that method expects (`codex-app-server-agent.ts:5998-6012`). Guess: Codex reads that as no answer.
- Mobile uses the same React Native card. Guess: it behaves the same. I didn't check it on a phone.
- There are no timeouts, which matches both providers ([Claude user input](https://code.claude.com/docs/en/agent-sdk/user-input): "can stay pending indefinitely").

## Options

| Option                                            | Good                                                                     | Bad                                                                                  |
| ------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Leave all four alone                              | No work                                                                  | Forks lose context, Codex questions can send wrong or exposed answers                |
| Plugins for fork and subagent stop                | We control the timing                                                    | A plugin can't call the provider SDK inside Paseo's session. It would duplicate core |
| Upstream PRs (fork, stop button, Codex questions) | Fixes it for everyone, on every platform, and nothing for us to maintain | Waits on maintainer review. Fork is already claimed by the maintainer                |
| Keep the `native-chat-ux` question tray           | Saves drafts today                                                       | A second card next to the native one                                                 |

## Pick

- **Fork:** don't build anything. Follow discussion #4678 and PR #10382, and add our use case there. Until it lands, the local `paseo-native-fork` skill covers idle Claude sessions.
- **Rewind:** fine as it is. Small upstream PR: a line under the Codex rewind menu saying file edits stay on disk, and a Claude note that Bash edits aren't restored.
- **Subagents:** upstream PR for a stop button on provider subagent rows. Claude: `query.stopTask(taskId)` on `local_agent` tasks, which Paseo already promises the SDK through `perTaskStopAffordance`. Codex: interrupt the child thread. Cut any subagent list from our plugins. The native track is better.
- **Questions:** upstream PR with three Codex fixes: drop the first-option fallback and throw like Claude, send multiSelect as arrays instead of a comma string, and mask `isSecret` fields (reopen #7039). Keep the `native-chat-ux` tray until card drafts persist, which is the existing "Persistent question cards" ask in [`upstream.md`](../upstream.md).

## Can a plugin do this cleanly, or does Paseo core need a change?

| Need                                             | Plugin only?                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| Native fork with real provider context           | No. Needs the daemon's provider session. In progress upstream (#10382) |
| Rewind wording for Codex and Bash edits          | No, it's core UI copy. Small PR                                        |
| Stop a provider subagent                         | No. Needs the live Claude `Query` or Codex client in the daemon        |
| Codex question fixes (fallback, commas, secrets) | No, it's server answer mapping and the core card                       |
| Keep question drafts while you type              | Yes, as a second card (`native-chat-ux` tray). Core is the clean fix   |
