# Desktop parity: Codex and Claude vs Paseo

Date: 2026-12-07. Paseo: latest release `v0.20.1` (source read at that tag), local daemon `0.19.1`, SDK checked: `0.19.1`.
Codex: ChatGPT desktop app 26.1120, CLI 0.174.0. Claude: Claude Code 2.1.339, Claude Desktop v2.37337.0.

## Question

What does a daily user do in Codex Desktop and Claude Desktop that Paseo can't do yet? Which of those gaps are worth a plugin, and what is the smallest set of plugins to build first?

## What we looked at

- Codex. It is no longer its own app: since 26.707 (2026-07-09) it is the Codex mode of the ChatGPT desktop app ([changelog](https://learn.chatgpt.com/docs/changelog)). Old `developers.openai.com/codex` links redirect to `learn.chatgpt.com/docs`.
  - [code review](https://learn.chatgpt.com/docs/code-review), [slash commands](https://learn.chatgpt.com/docs/reference/slash-commands), [commands and shortcuts](https://learn.chatgpt.com/docs/reference/commands), [permission modes](https://learn.chatgpt.com/docs/permission-modes), [worktrees](https://learn.chatgpt.com/docs/environments/git-worktrees), [subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents), [image inputs](https://learn.chatgpt.com/docs/image-inputs), [artifacts viewer](https://learn.chatgpt.com/docs/artifacts-viewer), [mobile](https://learn.chatgpt.com/docs/mobile), [remote connections](https://learn.chatgpt.com/docs/remote-connections), [automations](https://learn.chatgpt.com/docs/automations)
- Claude: [desktop](https://code.claude.com/docs/en/desktop) (the main source), [changelog](https://code.claude.com/docs/en/changelog), [remote control](https://code.claude.com/docs/en/remote-control), [scheduled tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Paseo: `references/paseo` at `v0.20.1`.
  - `CHANGELOG.md`
  - `packages/app/src/{subagents,review,git,attachments,file-panels,usage,command-center}/`
  - `docs/*.md`, `public-docs/*`
- Installed plugins: `paseo plugin ls` (2026-12-07), [`docs/plugins.md`](../plugins.md)
- GitHub issues #9–#22, #26–#29

## What we found

### Paseo already covers most of the list

Codex and Claude docs are paraphrased from the pages linked above. Paseo evidence is from the `v0.20.1` source and changelog, and the PR number in the Paseo column is where the feature landed.

In the "Fix by" column, "plugin" means a plugin can close the gap, "core" means Paseo itself has to change, and "fine" means there is nothing to fix. The "Covered now by" column names the plugin that covers the gap today, if one does.

| Capability                                                        | Codex                                     | Claude Desktop                                 | Paseo today                                                                                                         | Gap?                                               | Fix by                 | Covered now by                               |
| ----------------------------------------------------------------- | ----------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ---------------------- | -------------------------------------------- |
| Streaming chat, markdown, model and effort picker                 | Yes, plus `/model`, `/reasoning`, `/fast` | Yes, model and effort menus, view modes        | Yes. LaTeX math since `0.20.0`                                                                                      | No                                                 | fine                   | -                                            |
| Plan mode                                                         | `/plan`                                   | Plan mode                                      | Plan cards per provider                                                                                             | No                                                 | fine                   | -                                            |
| Steer or queue a message mid-run                                  | Setting                                   | Yes                                            | Yes, defaults to steer ([#11915](https://github.com/getpaseo/paseo/pull/11915))                                     | No                                                 | fine                   | -                                            |
| Subagents visible in the parent                                   | Subagent threads with summaries           | Background tasks card                          | Subagents track above the composer: open, archive, detach. Parent is told when a child finishes or needs permission | No                                                 | fine                   | `native-chat-ux` duplicates it               |
| Approve a child's permission from the parent                      | Not documented                            | Not documented                                 | Track shows "attention". You open the child to approve                                                              | Small                                              | plugin                 | `native-chat-ux` (#9)                        |
| Permission modes                                                  | Ask, Approve for me, Full access          | Manual, Accept edits, Plan, Auto, Bypass       | Mode picker, Shift+Tab, Auto Review, session-wide approval                                                          | No                                                 | fine                   | -                                            |
| Questions (AskUserQuestion)                                       | Answer fields                             | Waits for the answer                           | Native question cards for Claude, Codex, OpenCode, ACP                                                              | Small: a card can't be kept while you type a reply | plugin, better in core | `native-chat-ux` (#10)                       |
| Diff pane with inline comments                                    | Yes, plus stage or revert a hunk          | Yes, Cmd+Shift+D                               | Yes, inline comments and Send feedback ([#6455](https://github.com/getpaseo/paseo/pull/6455))                       | Hunk stage or revert not checked                   | core                   | -                                            |
| Structured code review (`/review`, findings card, "Fix this one") | `/review` posts inline comments           | Code review card with Apply fixes              | Not found                                                                                                           | Medium                                             | plugin                 | -                                            |
| Commit, push, PR, merge                                           | Yes, PR Chat                              | Create PR, auto-fix CI, merge when ready       | Commit, push, PR, merge, PR pane                                                                                    | Small: no CI auto-fix                              | plugin                 | -                                            |
| Fork a chat                                                       | `/fork` into a chat or worktree           | Fork session                                   | Fork into a tab or worktree, from any turn, while running                                                           | No                                                 | fine                   | `better-paseo` `enhancedUserBubble` hides it |
| Rewind or checkpoints                                             | Not found                                 | Rewind                                         | Rewind chat or files from any user message                                                                          | No                                                 | fine                   | -                                            |
| Paste or drag images                                              | Yes                                       | Yes, plus PDFs                                 | Yes, with lightbox, on mobile too                                                                                   | Small: no PDF attachments                          | core                   | -                                            |
| `@` file mentions                                                 | Cmd+P file search                         | Yes                                            | Yes                                                                                                                 | No                                                 | fine                   | -                                            |
| Agent screenshots shown inline                                    | Yes                                       | Yes                                            | Yes. Browser screenshots and "Annotate element"                                                                     | Small: old MCP base64 images not checked           | plugin                 | `inline-image-preview`                       |
| Quote part of a reply as a reference chip                         | Not found (annotations on files only)     | Not found (element select in the browser only) | Copy quote ([#10608](https://github.com/getpaseo/paseo/pull/10608)). No plugin API for chat selection               | Medium, Madhav-specific                            | core                   | `native-sidechat` reference bus, partly      |
| Copy reply, code, table                                           | Yes                                       | Yes                                            | Copy on replies, code block copy                                                                                    | Small: table export                                | plugin                 | `better-paseo`                               |
| File tree and editor                                              | Tree, editor with annotations             | File pane with editing                         | Explorer with Files and Changes tabs                                                                                | No                                                 | fine                   | `editor-plus`                                |
| Preview Markdown, HTML, images                                    | Yes                                       | Yes                                            | Yes, built-in file panels                                                                                           | No                                                 | fine                   | -                                            |
| Preview PDF, CSV, Office                                          | CSV, ZIP, PDF, HTML                       | Not documented                                 | Not native. File panel API exists (`plugin-examples/pdf-panel`)                                                     | Medium                                             | plugin                 | `paseo-doc-viewer`                           |
| Click a file link in chat to open it in Paseo                     | Not documented                            | Not documented                                 | No hook                                                                                                             | Small                                              | core                   | -                                            |
| Built-in browser                                                  | Yes, comments on elements                 | Yes, select elements, per-site approval        | Yes, profiles, annotate and screenshot element                                                                      | No                                                 | fine                   | -                                            |
| Worktrees per chat                                                | Local, Worktree, Cloud, handoff           | Worktree per session, Continue in cloud        | Native worktrees, setup scripts, `.worktreeinclude`, archive with undo                                              | Small: no cloud                                    | fine                   | -                                            |
| Remote machines                                                   | SSH hosts                                 | SSH, WSL                                       | Connected hosts, relay, agents across machines                                                                      | No, Paseo is ahead                                 | fine                   | `transfer`                                   |
| Usage and limits                                                  | `/status`, `/usage`                       | Usage ring, `/context`                         | Usage dialog with Claude, Codex and Antigravity sources                                                             | No                                                 | fine                   | `zerosub` overlaps                           |
| Switch accounts                                                   | Yes                                       | No                                             | No                                                                                                                  | Small                                              | plugin                 | `switch-provider`, `zerosub`                 |
| MCP, skills, plugins, hooks settings                              | In app                                    | Customize panel                                | Skills install, provider settings. MCP only in config                                                               | Small: no MCP toggles                              | plugin                 | -                                            |
| Side chat                                                         | `/side`                                   | `/btw`, Cmd+;                                  | Not found                                                                                                           | Yes                                                | plugin                 | `native-sidechat`                            |
| Command palette and shortcuts                                     | Cmd+K, Cmd+/                              | Cmd+/, Ctrl+Tab                                | Command Center, rebindable shortcuts, Ctrl+Tab switcher (`0.20.0`)                                                  | No on `0.20.1`. Yes on our `0.19.1` daemon         | fine (upgrade)         | `paseo-switcher`                             |
| Terminal                                                          | Per chat                                  | Yes                                            | Yes                                                                                                                 | No                                                 | fine                   | -                                            |
| Scheduled tasks                                                   | Automations                               | Scheduled tasks                                | Schedules and heartbeats                                                                                            | No                                                 | fine                   | -                                            |
| Voice                                                             | Voice chat                                | Not documented                                 | Dictation, local STT and TTS, voice mode                                                                            | No                                                 | fine                   | -                                            |
| Notifications                                                     | Yes                                       | Yes                                            | Desktop, web, mobile push                                                                                           | No                                                 | fine                   | -                                            |
| Mobile                                                            | Pair a computer from ChatGPT iOS          | Remote Control on iOS and Android              | Native iOS and Android apps                                                                                         | No, Paseo is ahead                                 | fine                   | -                                            |
| Host health (CPU, RAM, GPU)                                       | No                                        | No                                             | No                                                                                                                  | Not a parity item                                  | plugin                 | `compact-host-monitor`                       |
| Secrets and blind fill                                            | No                                        | No                                             | Agent `request_secret` MCP tool                                                                                     | Not a parity item                                  | plugin                 | `secure-input`                               |

### Reading the table

- Most of what Madhav listed is already native in Paseo `0.20.1`: rewind and fork, the subagents track, diff comments, image paste, usage cards, the browser, Ctrl+Tab. Several planned stories rebuild those features.
- `better-paseo` is a reason native fork and rewind looked missing: its `enhancedUserBubble` override hides them (see [`MASTER-PLAN.md`](../MASTER-PLAN.md)).
- The local daemon is still on `0.19.1`, so the Ctrl+Tab switcher, plugin keybindings, and LaTeX are not live yet.

## Top gaps that hurt daily use

Ranked by how often they come up in a normal day, and by whether Paseo really lacks the feature.

| Rank | Gap                                      | Why it hurts                                                    | Fix by                          | Existing work                  |
| ---- | ---------------------------------------- | --------------------------------------------------------------- | ------------------------------- | ------------------------------ |
| 1    | Daemon on `0.19.1`                       | Ctrl+Tab, keybinding API, LaTeX, and security fixes are missing | Upgrade, not a plugin           | `paseo-compatibility.md`       |
| 2    | Questions get lost when you type a reply | Partial answers are lost and the agent waits forever            | Plugin now, core later          | #10 done, #27 done             |
| 3    | Child approvals need a tab switch        | Many children means a lot of clicking around                    | Plugin                          | #9 done, #26, #28 open         |
| 4    | Side chat                                | Both desktop apps have it. Paseo doesn't                        | Plugin                          | `native-sidechat` done         |
| 5    | PDF, CSV, and Office previews            | Agents produce these and Paseo opens them outside the app       | Plugin (file panels)            | #15                            |
| 6    | Structured code review                   | No findings card with "fix this one"                            | Plugin (timeline item or panel) | Not filed. Part of #12 at most |
| 7    | Quote a reply as a reference chip        | Needs chat selection, which plugins can't get                   | Core first                      | #11, `upstream.md`             |
| 8    | Account switching                        | Rare, but painful when limits hit                               | Third-party is good enough      | #19                            |

## Options

| Option                                 | Good                                                                    | Bad                                                                  |
| -------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Keep the full M1–M5 plan               | Covers everything Madhav listed                                         | About half of it rebuilds Paseo features, and it's a lot to maintain |
| Small core set (below), defer the rest | Closes the gaps that are real, fewer plugins to keep in sync with Paseo | Some nice-to-haves wait                                              |
| Use third-party plugins only           | No work                                                                 | Quality varies, several of them override Paseo UI                    |

## Pick: the core set

Build or finish these three, and stop there until they are solid.

| Core plugin                     | Scope                                                                                                                                                                              | Issues                        | Retires                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------- |
| `native-chat-ux`                | Keep: question tray, child approvals in the parent, scoped auto-approve. Cut: its own subagent list, since the native track already has one (keep only the approval rows and pill) | #9, #10 (done), #26, #28, #29 | `better-paseo` (turn its overrides off now) |
| `native-sidechat`               | Done. Bug fixes only                                                                                                                                                               | #8 (done)                     | -                                           |
| `native-docs`, file panels only | PDF, CSV/JSONL, DOCX, XLSX through `addFilePanel`                                                                                                                                  | #15                           | `paseo-doc-viewer`                          |

`compact-host-monitor` stays as it is (done, not a parity item). No new work.

### Cut or defer

| Planned                                    | Verdict           | Why                                                                                                                      |
| ------------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------ |
| #11 turn fork                              | Cut               | Native fork and rewind cover it. Turn `enhancedUserBubble` off                                                           |
| #11 quote chips, copy menu                 | Defer             | Needs a chat selection API (`upstream.md`). Native copy covers the rest                                                  |
| #12 task and review lanes, turn diffs      | Cut               | Native diff pane, comments, and Send feedback. File a small "review findings" story only if it still hurts after the cut |
| #12 table export                           | Defer             | Nice to have                                                                                                             |
| #13 tool screenshot preview                | Defer             | Native screenshots and lightbox. Check old MCP base64 images first, keep `inline-image-preview` until then               |
| #14 annotator and callout chips            | Defer             | Native browser "Annotate element". Image attachments from plugins need core                                              |
| #16 folder browser and link router         | Defer             | Native explorer. The link hook needs core                                                                                |
| #19 provider hub                           | Defer             | Native Usage covers the cards. `switch-provider` is good enough for swapping                                             |
| #18 config sync, #20 ssh-audit             | Defer             | Not parity gaps                                                                                                          |
| #17 secret broker                          | Defer             | `secure-input` is good enough for now                                                                                    |
| #21 auto-maintainer, #22 MIT consolidation | Defer             | After the core set is stable                                                                                             |
| `native-github-sprints`                    | Cut               | Native PR pane, and nobody has asked for it                                                                              |
| `paseo-switcher`                           | Retire on upgrade | Native Ctrl+Tab in `0.20.0`                                                                                              |

## Can a plugin do this cleanly, or does Paseo core need a change?

| Need                                    | Plugin only?                                                                               |
| --------------------------------------- | ------------------------------------------------------------------------------------------ |
| Question tray, child approvals          | Yes, but a second card. Core should let a question card persist (already in `upstream.md`) |
| Side chat                               | Yes                                                                                        |
| PDF, CSV, Office panels                 | Yes, `addFilePanel`                                                                        |
| Review findings card                    | Yes, timeline items or a panel. Not tested                                                 |
| Quote chips from chat                   | No, needs a selection API (in `upstream.md`)                                               |
| File link routing                       | No (in `upstream.md`)                                                                      |
| PDF and image attachments from a plugin | No (in `upstream.md`)                                                                      |
