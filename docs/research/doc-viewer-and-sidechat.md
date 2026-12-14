# Doc viewer and side chat

Date: 2026-12-15. Paseo: latest release `v0.21.3` (source read at that tag). SDK checked: `@getpaseo/plugin` `0.19.1` in `node_modules` (no `AgentChat`, `HtmlFrame` or `addComposerPillItem` there yet), `0.21.3` source for the rest.

## Question

A. Can Paseo show PDF, Word, PowerPoint (and maybe Excel) files natively on desktop, web and mobile, and how do we do it under our "no runtime dependencies" rule?

B. Can a proper side chat (like `/btw` in Claude, `/side` in Codex) be built mostly from native Paseo parts, or should it be a Paseo PR?

## What we looked at

- Paseo `v0.21.3` source in `references/paseo` (gitignored).
  - `packages/plugin/src/client/{contracts,file,ui}.ts`
  - `packages/app/src/file-panels/`, `packages/app/src/html-frame/`
  - `public-docs/plugins/{reference,publishing}.md`, `public-docs/sdk/reference.md`, `CHANGELOG.md`
  - `plugin-examples/{pdf-panel,agent-chat}`
- Paseo threads: [PR #7411 file panels](https://github.com/getpaseo/paseo/pull/7411) (merged 2026-10-21), [discussion #3109](https://github.com/getpaseo/paseo/discussions/3109) (PPTX/PDF/XLSX preview), closed PRs [#6626](https://github.com/getpaseo/paseo/pull/6626) and [#6627](https://github.com/getpaseo/paseo/pull/6627) (Word to PDF, offline PDF.js), [discussion #3758](https://github.com/getpaseo/paseo/discussions/3758) and [#3794](https://github.com/getpaseo/paseo/discussions/3794) (side questions).
- Codex: [Work with files](https://learn.chatgpt.com/docs/artifacts-viewer.md), [slash commands](https://learn.chatgpt.com/docs/reference/slash-commands.md), and the open-source CLI: [`side_conversation.rs`](https://github.com/openai/codex/blob/main/codex-rs/context-fragments/src/side_conversation.rs), [`tui/src/app/side.rs`](https://github.com/openai/codex/blob/main/codex-rs/tui/src/app/side.rs).
- Claude: [`/btw`](https://code.claude.com/docs/en/interactive-mode.md), [Desktop docs](https://code.claude.com/docs/en/desktop.md).
- Cloned into `references/` and read only: [nkwib/paseo-doc-viewer](https://github.com/nkwib/paseo-doc-viewer) `0.8.0`, [no-carve-only-pizza/paseo-document-viewer](https://github.com/no-carve-only-pizza/paseo-document-viewer) `0.3.0`, [bendavid/paseo-editor-plus](https://github.com/bendavid/paseo-editor-plus), [Moyf/paseo-sidechat](https://github.com/Moyf/paseo-sidechat), [getpaseo/plugins](https://github.com/getpaseo/plugins) (the registry).
- Ours: `plugins/native-sidechat`, `docs/decisions/0001-zero-runtime-deps.md`, `docs/research/desktop-parity.md`.

---

## A. Viewing PDF, Word, PowerPoint, Excel

### What Paseo gives us

- **File panels exist.** `client.addFilePanel({ id, title, icon, files: { extensions }, Component })` puts a plugin component in the file tab (`packages/plugin/src/client/contracts.ts:308-320`). The component gets a `file` handle with `readBytes()`, `url()`, `watch()` (`file.ts:3-40`). It works for remote hosts too (reference.md:2667-2746).
- **Built-ins only cover Markdown, HTML and images.** `catalog.ts:3-22`. Everything else says "Binary preview unavailable" unless a plugin claims it. No built-in PDF in `0.21.3`.
- **`DocumentFrame` shows a file URL in the platform's own viewer** (`ui.ts:231`):
  - Web and desktop: a sandboxed `<iframe>` on a blob URL. PDFs get no sandbox, because Chromium's PDF viewer refuses to run in one (`document-frame/index.web.tsx:30-40`, `sandbox.ts:1-9`). Guess: desktop (Electron) uses the same web build, so it works there too. Not tested.
  - iOS: a `WebView` with JavaScript off (`document-frame/index.tsx:46-63`). Guess: iOS WebKit also shows Word, Excel and PowerPoint files this way. Not tested.
  - Android: only html, xml, svg, txt, json and images. Anything else shows "unsupported" (`index.tsx:10-26`, `:42-44`). The Paseo reply on [#3720](https://github.com/getpaseo/paseo/issues/3720) says the same.
- **`HtmlFrame` runs our own HTML in a sandbox** (`ui.ts:282-318`, added in `0.20.0`, CHANGELOG.md:260).
  - Inline scripts, `unsafe-eval` and `blob:` scripts run. No network (`connect-src 'none'`) unless we list https origins (`html-preview-csp.ts:51-65`).
  - Host and page talk with `postMessage`, 4 MB per message (`html-frame/messages.ts:6`).
  - Works on web, iOS and Android.
- **The official PDF example is 20 lines.** `plugin-examples/pdf-panel` is `addFilePanel` plus `useFileUrl` plus `DocumentFrame`. It has no dependencies.
- **Paseo core will not do this itself.** Maintainers closed both PDF/Word PRs (#6626, #6627) on 2026-11-30 with "not picked up", and their standard reply is "build a plugin". Treat core as a low-odds route for the viewer itself.

### What Codex and Claude do

| App                         | Preview                                                                                                                                                                                                                             | Source                                                                                                                   |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Codex (ChatGPT desktop app) | Previews generated documents, presentations, spreadsheets and PDFs next to the chat. Can open one automatically when a task ends. Annotations: point at part of a preview and ask for a revision. How it renders is not documented. | [Work with files](https://learn.chatgpt.com/docs/artifacts-viewer.md)                                                    |
| Claude Desktop              | Clicking an HTML, PDF or video path in the chat opens it in the Browser pane (local sessions). The file pane edits text files. Word, Excel and PowerPoint previews are not documented. You can attach PDFs to a prompt.             | [desktop.md](https://code.claude.com/docs/en/desktop.md) (sections: attach files, preview your app, open and edit files) |

So the bar: PDF, plus Office, in a pane beside the chat, auto-opened, with a way to point at a part and comment. Paseo's `native-chat-ux` reference chips could do the "point at it" part later. Not in this note.

### Existing plugins

The registry has more than eight document plugins (`references/paseo-registry/plugins/`: `nkwib/doc-viewer`, `bendavid/pdfjs-viewer`, `tlamadon/pdf-viewer`, `moft82/document-view`, `jerryliu369/office-reader`, `apple-ouyang/office-preview`, `allrested/office`, `gil-pingping/file-preview`, `fu021/omni-reader`). I read the code of the first three in the table below. The rest are unread.

| Plugin                             | PDF                                                                         | Word                                                            | PowerPoint                                  | Excel                                               | Where it runs                                              | Dependencies                                                                                                     |
| ---------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `nkwib/doc-viewer` `0.8.0`         | pdfium (WASM) on the daemon, sends page images                              | `mammoth` to HTML. A reading view, no page layout, no footnotes | Slide text and pictures in order, no layout | Grid of cell values, paged, formulas shown as saved | Daemon. Phone gets images and text only, works over relay  | 12 runtime deps (`mammoth`, `@hyzyla/pdfium`, `hyparquet`, ...) plus `build: npm ci --omit=dev --ignore-scripts` |
| `no-carve/document-viewer` `0.3.0` | PDF.js in an iframe, worker inlined as base64 in a generated `.ts` file     | No                                                              | No                                          | No                                                  | Client iframe. Phone shows a notice. Needs Paseo 0.11 only | `pdfjs-dist` at build time, a `build` script generates the viewer                                                |
| `bendavid/editor-plus`             | PDF.js only for LaTeX output. Downloaded on user confirm into `plugin-data` | No                                                              | No                                          | No                                                  | Client iframe, bytes served by the plugin server           | `npm ci` at runtime into `$PASEO_HOME/plugin-data/...`                                                           |

Sources: `references/paseo-doc-viewer/{OVERVIEW.md,package.json,paseo-plugin.json}`, `references/paseo-document-viewer/{README.md,scripts/build.mjs}`, `references/paseo-editor-plus/README.md:104-116,150-160`.

What nkwib found: Office files render fine as a _reading view_. Nobody does layout-exact Word or PowerPoint without LibreOffice.

### Can we stay at zero runtime dependencies?

Rule: `plugins/*/package.json` has `devDependencies` only (`docs/decisions/0001`).

| Format                 | Zero-dep way                                                                                                                                                                                         | Cost                                                                                                                                | Layout                             |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| PDF, web, desktop, iOS | `DocumentFrame` (platform viewer)                                                                                                                                                                    | About 20 lines. Free                                                                                                                | Exact                              |
| PDF, Android           | Vendored PDF.js (one committed file, not a dependency) inside `HtmlFrame`, fed by `file.readBytes()` in chunks under 4 MB                                                                            | Biggest cost. About 1 MB or more of third-party code in git (size is a guess). Apache-2.0 notice. Mobile postMessage speed untested | Exact                              |
| Word                   | Daemon-side: read the `.docx` zip with `node:zlib` (Node's built-in), turn `word/document.xml` into escaped HTML (headings, paragraphs, bold and italic, lists, tables, images). Show in `HtmlFrame` | Our own parser, about 300 lines (guess). Zip-bomb and size caps needed                                                              | Reading view only                  |
| Excel                  | Same zip reader. `sharedStrings.xml` plus sheet XML to an HTML table, paged                                                                                                                          | About 200 lines (guess). No formulas calculated, same as nkwib                                                                      | Values only                        |
| PowerPoint             | Same zip reader. Per-slide text and pictures                                                                                                                                                         | About 200 lines (guess)                                                                                                             | Reading view only, no slide layout |
| Exact Office layout    | `soffice --headless --convert-to pdf` if LibreOffice is on the daemon host, then the PDF path above                                                                                                  | Optional, only where it is installed. Not found on this Mac (`which soffice`)                                                       | Exact                              |

OS tools are a trap. `textutil` and `qlmanage` exist on this Mac, but they are macOS only, and the daemon can be a Linux box (discussion #3109 is exactly that case). Skip them.

Why the daemon does the Office work: the plugin server runs next to the file, so it works on remote hosts and phones, and the client only gets small escaped HTML. The `HtmlFrame` sandbox (no network, no storage) is the right place to show it.

### Should the rule bend?

Not for the first two tiers. Paseo's own rules are looser than ours, so bending is allowed if we ever need it:

- Registry plugins may use runtime npm dependencies with a committed lockfile and `"build": [["npm","ci","--omit=dev","--ignore-scripts"]]` (`public-docs/plugins/publishing.md:268-282`, registry `REVIEW.md`, "Dependency installation must use a lockfile").
- Our `paseo-conventions.md` row 9 already says the "4/4" is a reviewer outcome, not a coding rule.

The cost of bending is real: nkwib needs `npm` on the daemon host, a network at install time, and twelve packages to audit. editor-plus hit a Paseo limit with this (plugin server can't find its own folder, #6257). I did not re-check the current state of #6257: its title now reads like a different problem.

Pick: **keep the rule.** If Android PDF is worth it later, bend in one narrow way: allow one pinned, vendored, license-noted file under `plugins/native-docs/vendor/`, committed as a generated `.ts` string. Not `dependencies`, not `build`. Write a decision note first (`docs/decisions/`).

### Plugin or PR?

| Piece                                                          | Route                                                                                                                                                                           |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PDF panel (web, desktop, iOS)                                  | Plugin now                                                                                                                                                                      |
| Word, Excel, PowerPoint reading views                          | Plugin now                                                                                                                                                                      |
| PDF on Android                                                 | Plugin (vendored PDF.js). A core PR to make `DocumentFrame` use Android's `PdfRenderer` would be better, but core has said no twice. Guess: low odds. Ask in a discussion first |
| Optional LibreOffice conversion                                | Plugin, later                                                                                                                                                                   |
| Pointing at a page or slide and sending a comment to the agent | Plugin (reference chips). Core file-selection API is already in `docs/upstream.md`                                                                                              |
| Auto-open a changed document after a turn                      | Plugin, later (nkwib has "turn cards" for this)                                                                                                                                 |

### Proposed design: `native-docs`

`native-docs` already exists in the plan (#15). This replaces its scope. The file-tab part only. No folder browser, no Documents sidebar (see `desktop-parity.md`).

1. **PDF panel.** `addFilePanel` for `pdf` with `useFileUrl` and `DocumentFrame`, copied from the official example. Test on web and desktop. Needs Paseo `>=0.13.0`. Ships on its own.
2. **Zip reader and caps.** `server/zip.ts` with `node:zlib`: central directory read, entry size limit, total size limit, entry count limit. Tests with a zip bomb and a bad path.
3. **Word.** `server/docx.ts` to escaped HTML, and an RPC `docs.render` that takes a file path in the workspace and returns `{ html, truncated }`. Panel shows it in `HtmlFrame` with `fill`. Needs Paseo `>=0.20.0` for `HtmlFrame`.
4. **Excel.** Same RPC, HTML table per sheet, sheet tabs in the panel, 200 rows per page.
5. **PowerPoint.** Same RPC, one block per slide, text and pictures.
6. **Reload on change.** The panel uses `file.watch` and asks for new HTML. Keep the scroll spot if it is cheap. Cap file size at about 50 MB (a guess, nkwib uses 64 MiB).
7. **Android PDF and LibreOffice (separate, only if it hurts).** Decision note first, then the vendored PDF.js in `HtmlFrame`. LibreOffice step behind a "found on host" check.
8. **Retire** `paseo-doc-viewer` and `editor-plus`' PDF use per `docs/plugins.md` when 1 to 5 land.

Not checked: whether `HtmlFrame` handles a few hundred KB of HTML smoothly on a phone; how iOS shows Office files in `DocumentFrame`; Electron behaviour of `DocumentFrame` for PDFs; the other seven registry viewers.

---

## B. Side chat

### How the other apps do it

|                                            | Sees the main chat?                                                                                                       | Forks the session?                                                                                | Can act (tools)?                                                                                                                                         | Notes                                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Claude Code `/btw`                         | Yes, all of it so far, except the reply still being written. Also replays your last 20 side exchanges                     | No. Question and answer never enter history. Uses the live session's prompt cache, so it is cheap | **No tools.** One reply, no follow-up turns. `f` forks the question into a background subagent with tools (local sessions)                               | [interactive-mode.md](https://code.claude.com/docs/en/interactive-mode.md#side-questions-with-btw) |
| Claude Desktop side chat (`Cmd+;`, `/btw`) | "Can read everything in the main thread up to that point"                                                                 | Docs don't say                                                                                    | Docs don't say. Unverified                                                                                                                               | [desktop.md, "Ask a side question"](https://code.claude.com/docs/en/desktop.md)                    |
| Codex `/side`                              | Yes. It is a fork of the parent thread with a hidden "boundary" message that says the inherited history is reference only | **Yes**, a fork thread, temporary or attached                                                     | **Allowed, but told not to mutate** files, git, permissions or config unless you explicitly ask after the boundary. Sub-agents off limits. No scheduling | `side_conversation.rs`, `tui/src/app/side.rs`                                                      |

Codex also: only one side chat at a time, `/side` is blocked until the main chat has started, and the footer shows the main chat's state ("main needs approval", "main finished") so you don't lose track of it.

The Claude Agent SDK has a real `askSideQuestion` request behind `/btw` ([discussion #3758](https://github.com/getpaseo/paseo/discussions/3758), comment by KosmoCHE). I did not check the SDK source myself. Another comment there measured the plugin workaround that copies the session (`--resume --fork-session`) at about $1.50 to $2.40 for the first question on a 300k-token chat, against about $0.06 for the real `/btw`. Those numbers are theirs, not ours.

### What our plugin and moyf's do

Both do the same thing, and both are "a side agent with a text summary of the main chat":

|            | `plugins/native-sidechat` (ours)                                                                                                                                               | `Moyf/paseo-sidechat`                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| Context    | Last 8 turns, 1,600 chars per message, 12,000 chars total. Tool calls reduced to names, max 6 (`server/context.ts:7-8`, `buildMainContextDigest`)                              | Last 8 messages, 1,500 chars each, 12,000 total. User and assistant text only (`server/context.ts:7-9`) |
| Side agent | New background agent with `parent` set, in the same workspace (`server/turn-executor.ts:124-136`)                                                                              | New `[btw]` temporary agent                                                                             |
| Read-only  | Asked in the prompt, plus the provider's plan or read-only mode if it has one (`server/context.ts:119-123`)                                                                    | Prompt says "no tools", plan mode                                                                       |
| Can act    | Yes, `/side` = "task" mode in workspace mode                                                                                                                                   | "Work" mode                                                                                             |
| UI         | Its own chat UI: about 1,500 lines for turn cards, list, stream state, composer, queue (`client/turn-*.tsx`, `stream-state.ts`, `composer-box.tsx`, `use-sidechat-session.ts`) | `client/panel.tsx` 703 lines plus its own 416-line Markdown renderer                                    |
| Entry      | `/btw`, `/side`, Command Center, a pill per agent                                                                                                                              | `/btw`, Command Center                                                                                  |

The jank, in order of how much it matters:

1. **The context is a lossy summary, not the chat.** A side agent can't answer "what did that test output say?" because tool output is dropped. That is the main gap vs Codex and Claude.
2. **We rebuild a chat UI.** Streaming, tool rows, markdown, approvals, queueing and keys are all things the native agent chat already does. Our own FIFO queue (`server/runner.ts`) and `client/web-keys.ts` duplicate the native composer.
3. **A pill per agent by hand.** `index.client.tsx:34-131` lists every agent and calls `addComposerPill` for each one, then keeps the list in sync. `addComposerPillItem` (0.20.0) does this declaratively.
4. **Read-only is a request, not a rule.** The prompt says stay read-only, and a mode is chosen if the provider has one (`context.ts:119-123`). The SDK has `config.toolPolicy` (`public-docs/sdk/reference.md:79-100`: `preapproved` list plus `unmatched: "deny"`) and the `0.19.1` types already include it (`node_modules/@getpaseo/client/dist/index.d.ts`).
5. **Names are flipped against Codex.** Ours: `/btw` asks, `/side` edits. Codex: `/side` is the question chat and it only edits when asked.
6. **5-minute turn limit** (`TURN_TIMEOUT_MS`, `turn-executor.ts:24`) and its own JSON store in `plugin-data`.
7. **Other plugins now exist.** The registry has at least `Moyf/sidechat`, `pocharlies-org/btw`, `norman-else/better-sidechat`, `casonmo/bytheway`, `961853266hyt/better-btw`. I didn't read the last four.

### What Paseo `0.20+` gives us

| Native part                                                              | What it replaces                                                                                                                                                                                                    | Source                                                      |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `<AgentChat agentId composer={{ controls: "none" }} />`                  | Our whole chat UI. Gives the host's own timeline, streaming, permissions and questions answered in the chat, rewind, archived and error states. Fills its parent, no header. Read-only mode with `composer={false}` | `reference.md:1526-1600`, `ui.ts:326-351`, added `0.20.0`   |
| `addAgentPanel` with `locations: ["explorer","workspace"]`               | Already used by us                                                                                                                                                                                                  | `index.client.tsx:159-166`                                  |
| `addComposerPillItem` plus `<ComposerPill>`                              | The per-agent pill loop. Can show "side chat running" or "answer ready" per agent                                                                                                                                   | `reference.md:3455-3475`, `0.20.0`                          |
| `addChatFooterItem`                                                      | A small card at the bottom of the main chat: "Side chat answered. Open". Paseo draws its own approvals closer to the composer                                                                                       | `reference.md:1853-1869`, `0.20.3`                          |
| `addSlashCommand` with args                                              | `/btw <q>` and `/side <q>`. Already used                                                                                                                                                                            | [#3794](https://github.com/getpaseo/paseo/discussions/3794) |
| `agents.create({ parent, background, labels, toolPolicy, attachments })` | Side agent that is a real child, with real read-only enforcement                                                                                                                                                    | `public-docs/sdk/reference.md:60-100`                       |

What is still **not** there:

- **No plugin binding for fork context.** The daemon already has `agent.fork_context` (`daemon-client-core.ts:4911-4945`). The app's native Fork uses it to build a `chat_history` text attachment (`use-fork-agent.ts:56-83`), and the server treats that attachment specially (`prompt-attachments.ts:36`). But it is not in the plugin `PaseoApi` (`grep fork_context packages/plugin` finds nothing), and I found no open PR for it. Discussion #3758's first post asks for exactly this.
- **No `askSideQuestion` binding.** Not anywhere in `v0.21.3` (`grep -rI askSideQuestion packages docs public-docs` finds nothing).
- Guess: the `attachments` field of `agents.create` accepts a text attachment with `contextKind: "chat_history"`. The reference only lists the field name. Needs a test.
- `AgentChat` with `controls: "none"` has no model picker. Pick the model before creating the side agent (our `provider-picker.tsx` can stay for that, or reuse Paseo's `Select` composer control). Unverified.

### Options

| Option                                                       | Good                                                                                 | Bad                                                                                                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Keep our plugin as is                                     | Works today                                                                          | All seven jank points above                                                                                                           |
| 2. Rebuild on native parts, keep the digest                  | Deletes about 1,500 lines of UI. Real approvals and tool rows. Needs no Paseo change | Still a lossy summary. Needs SDK and daemon `>=0.20.0` (local daemon is still `0.19.1`)                                               |
| 3. Option 2 plus a Paseo PR exposing fork context to plugins | Side agent starts from the real chat, tool output included (Codex-style)             | One small core change, review time. Probably costs a full cache write per side chat, like the copy workaround above (guess)           |
| 4. PR for `askSideQuestion` on the agent handle              | Matches Claude `/btw` cost and sees the running turn                                 | Claude only. No tools. Answers can be longer than the 60 s plugin RPC limit, so it needs a long-running or job style call (per #3758) |
| 5. Whole side chat as a core feature                         | One consistent feature                                                               | Core said "build a plugin" for specialised workflow, and the thread is still in Ideas. Slowest                                        |

### Pick

**Option 2 now, with 3 filed as a small PR. Option 4 as a second, optional PR.** Do not propose option 5.

- Codex's design is the one to copy: the side agent is a real child, starts from the real history, is told history is reference only, may use tools to read, and does not change anything unless asked.
- Keep the two commands, but make both open the same ask-first chat. "Can edit" is a switch the user turns on, not a different command.

### Proposed design: `native-sidechat` v3

1. **Bump the SDK.** `@getpaseo/plugin` to `0.21.x`, `requirements.paseo` to `>=0.20.3`. Upgrade the local daemon from `0.19.1` first (`desktop-parity.md`).
2. **Side agent with real limits.** Create it with `parent`, `background: true`, `labels`, and `toolPolicy: { preapproved: [read, grep, glob tools by provider], unmatched: "deny" }`. Tool names differ per provider (`Bash` vs `shell`), so keep a small table. Test with Claude and Codex. This fixes jank 4 without any Paseo change.
3. **Show it with `<AgentChat>`.** Replace `turn-card`, `turn-list`, `turn-status`, `stream-state`, `composer-box`, `use-sidechat-session`, `web-keys` with one panel: thread pills on top (`thread-bar.tsx` stays), `<AgentChat composer={{ controls: "none" }} />` below. Delete our queue and use the native one. Keep the fallback "Open agent" if `AgentChat` is undefined.
4. **Entry points.** One `addComposerPillItem` (replaces `startComposerPills`), `/btw` and `/side` both open the ask-first chat, Command Center item stays. Add an `addChatFooterItem` card on the main chat when a side answer finished. Hide the pill when no side thread exists.
5. **Context, step one.** Keep the digest, but add the last tool outputs (cap each at about 1,000 chars) and say in the prompt that this is a summary. Add the Codex-style boundary text: "history is reference only, only the message after this is active".
6. **Context, step two (PR).** File a Paseo PR that exposes fork context on the plugin agent handle, for example `agents.ref(id).forkContext({ boundary? })` returning the same `chat_history` attachment the app builds. Then the plugin passes it to `agents.create({ attachments })`. Use the PR template in `docs/upstream.md` and add a row there. Check the `attachments` guess first.
7. **Optional PR.** `askSideQuestion` for Claude agents, as a long-running call. Only if the cost of step 6 hurts in real use.
8. **Cleanup.** Archive the side agent when the thread is archived (already done by the `agent.archive.after` hook), and drop the 5-minute limit.
9. **Retire** `moyf/sidechat` (already removed per `docs/plugins.md`) and don't adopt the newer registry ones.

Not checked: how Claude Desktop's side chat treats tools; whether `AgentChat` lets us pick a model for a created agent; the `attachments` shape on `agents.create`; how the other four registry side-chat plugins work; cost of step 6 on real chats.

---

## Pick

- **A:** build `native-docs` as file panels only. PDF first (20 lines, official example), then Word, Excel and PowerPoint as daemon-rendered reading views shown in `HtmlFrame`. Keep the zero-dependency rule. Android PDF is the only thing that would make us vendor a file.
- **B:** rebuild `native-sidechat` on `<AgentChat>`, `addComposerPillItem` and `toolPolicy`, and file one small Paseo PR to expose fork context to plugins.

## Can a plugin do this cleanly, or does Paseo core need a change?

| Need                                         | Plugin only?                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------- |
| PDF panel on web, desktop, iOS               | Yes                                                                        |
| Word, Excel, PowerPoint reading views        | Yes (daemon renders, `HtmlFrame` shows)                                    |
| PDF on Android                               | Plugin with a vendored file works. Core would be cleaner, but is unlikely  |
| Exact Office layout                          | Only if LibreOffice is on the host. Plugin, optional                       |
| Side chat UI, entry points, read-only limits | Yes, with Paseo `>=0.20.3`                                                 |
| Side agent that starts from the real chat    | No. Needs fork context on the plugin API (add a row to `docs/upstream.md`) |
| Claude `/btw` at real cost                   | No. Needs `askSideQuestion` on the plugin API (second row)                 |
