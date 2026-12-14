# Accounts, usage and handoff

Date: 2026-12-15. Paseo: latest release `v0.21.3` (source read at that tag, `references/paseo`), SDK checked: `0.19.1` (installed in this repo).
Others read: zerosub `0a2abe2` (v1.35.0, 2026-11-26), OpenUsage `cfe5f94` (2026-12-12), openai/codex `66b32db` (2026-12-14), Claude Code docs.

## Question

Madhav's top feature: really good native accounts per provider (Claude, Codex), a usage tracker that is more reliable and nicer, and a proper context handoff when switching accounts or providers. What does Paseo do today, what do zerosub and OpenUsage do, what can actually move between accounts, and what is a plugin versus a Paseo PR?

## What we looked at

- Paseo `v0.21.3`:
  - `packages/server/src/server/plugins/usage-sources/{index.ts,provider-env.ts}`
  - `plugins/claude-usage-source/`, `plugins/codex-usage-source/` (the built-in usage sources are plugins, in the Paseo repo)
  - `packages/server/src/server/agent/{provider-switch/handoff-context.ts,provider-switch-turn.ts,agent-manager.ts}`
  - `packages/server/src/server/agent/providers/claude/{project-dir.ts,rate-limit-usage.ts,agent.ts}`, `providers/codex-app-server-agent.ts`
  - `public-docs/{custom-providers.md,agent-profiles.md}`, `public-docs/plugins/{reference.md,hooks.md}`
- Discussions: [#9930](https://github.com/getpaseo/paseo/discussions/9930) (multiple accounts), [#11808](https://github.com/getpaseo/paseo/discussions/11808) (plugin switch API). PR [#11410](https://github.com/getpaseo/paseo/pull/11410) (provider switching, merged 2026-11-30).
- [zerosub](https://github.com/kapybara-org/zerosub) (README, `server/homes.ts`, `server/limits.ts`, `server/handoff.ts`, `server/codex-same-conversation.ts`). Read only, nothing run.
- [OpenUsage](https://github.com/robinebers/openusage) (`docs/{refreshing,accounts,privacy,dashboard}.md`, `Sources/OpenUsage/Providers/{Claude,Codex}/`). Read only.
- Claude Code: [authentication](https://code.claude.com/docs/en/authentication), [statusline](https://code.claude.com/docs/en/statusline). [Prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching).
- Codex: `codex --help` (0.177.4, help text only), [slash commands](https://learn.chatgpt.com/docs/reference/slash-commands), source in `references/codex-src`.

## What we found

### 1. Paseo today

**Accounts are a config trick, not a feature.** `public-docs/custom-providers.md` ("Multiple profiles") says to add an `extends: "claude"` entry with its own `env`. For subscription logins that means `CLAUDE_CONFIG_DIR` or `CODEX_HOME`, then log in from a terminal with that variable set, then `paseo reload`. Discussion #9930 describes exactly this and asks for a real account concept in core (add and sign in from Settings, pick an account per agent, usage per account, later a pool that falls back). It is open, with only a bot reply about a Usage fix ([#10236](https://github.com/getpaseo/paseo/pull/10236)) and a vendor ad. No maintainer has said yes or no. My read: nobody owns it yet.

**Two different things are both called "profile".**

- _Provider profiles_: `agents.providers.<id>` with `extends` and `env`. These are the accounts.
- _Agent profiles_: named bundles of provider, model, mode, thinking and notes (`packages/protocol/src/agent-profile.ts:10-34`). These are not accounts. `list_profiles` (`packages/server/src/server/agent/tools/paseo-tools.ts:3736`) returns only agent profiles, with `usageReportIds` when a usage report matches the profile's provider and model (lines 3764-3775). So an orchestrating agent can see "this profile's usage is exhausted", but it has no notion of an account.

**How usage works.**

- A usage source is a plugin that registers `discover(scope)` and `fetch(input)` (`usage-sources/index.ts:20-34`). Claude and Codex are built-in plugins in the Paseo repo (`plugins/claude-usage-source`, `plugins/codex-usage-source`), so fixes to them are Paseo PRs, not suite plugins.
- Discovery runs in two scopes. Global discovery finds the default login. Session discovery finds the login of one agent, from that agent's launch env. Custom providers get a host scan too, but only when they set a locator env var, and only with this allowlist: `HOME`, `CLAUDE_CONFIG_DIR`, `CLAUDE_SECURESTORAGE_CONFIG_DIR`, `CODEX_HOME` and a few more (`provider-env.ts:10-29`). Tokens and API keys never reach plugins. A provider that sets `ANTHROPIC_API_KEY`, Bedrock/Vertex, a foreign base URL, or a wrapper command is skipped on purpose (`provider-env.ts:75-124`).
- Claude source: reads the Keychain item `Claude Code-credentials` (suffixed with the first 8 hex chars of the SHA-256 of `CLAUDE_CONFIG_DIR` when that is set, `usage.ts:34,510-526`), falls back to `<config dir>/.credentials.json`. Calls `GET https://api.anthropic.com/api/oauth/usage` and `/profile` with `anthropic-beta: oauth-2025-04-20` (`usage.ts:850-860`). Account key is `accountUuid.organizationUuid` (`usage.ts:863-867`). Cache is 15 minutes (`claude-usage-source/index.server.ts:5`). 429 handling: wait 5, 15, 30, 60 minutes with jitter, honours `Retry-After`, decays by one strike per success (`rate-limit.ts:1-66`). **That wait state is an in-memory `Map` (`rate-limit.ts:23`), so a daemon restart forgets it.**
- Codex source: reads `CODEX_HOME/auth.json`, calls `GET https://chatgpt.com/backend-api/wham/usage` with `ChatGPT-Account-Id` (`codex-usage-source/server/usage.ts:352`). If the token is expired it returns "expired, refreshed by codex" and does nothing else (`usage.ts:337-346`). It never renews a token. The default cache is the registry's 5 minutes (`usage-sources/index.ts:166`).
- Live readings come from the agents themselves: Claude's `rate_limit_event` (`providers/claude/agent.ts:4980-4985`, parsed in `rate-limit-usage.ts`) and Codex's `account/rateLimits/updated` (`codex-app-server-agent.ts:3583`). The registry merges them into the cached report, so the bar moves after each turn without a fetch.
- The registry keeps failed reports calm: retry after 30 s, doubling, and a vendor backoff with a cached snapshot is shown calm for 30 minutes before it turns into an error (`usage-sources/index.ts:143-146`). A usage `pace` model exists in the app (`packages/app/src/usage/pace.ts`).

**How provider switching works (#11410).**

- `switchAgentProviderUnlocked` (`agent-manager.ts:3140`): same agent ID, a new provider session is created, a `provider_switch` marker goes into the durable timeline, the old session closes, the first prompt gets a `<chat-history-summary>` text attachment prepended.
- That attachment is the last 80 timeline rows (`handoff-context.ts:15`), only user messages, assistant messages, tool calls and switch markers, tool input left out, cut to 100,000 chars (`activity-curator.ts:13`). It records what was dropped in the marker (`includedItems`, `truncated`, `omittedReasons`).
- The check is on the provider _ID_ (`agent-manager.ts:3166`). `claude-work` to `claude-personal` is a different ID, so it works today as a text handoff with a fresh Claude session. Switching to the ID you are already on throws `AgentAlreadyOnProviderError`.
- Only the app composer calls it (see nklowns' measurements in #11808: `DaemonClient.switchAgentProvider()` has one caller, `paseo agent update` has no `--provider`, `@getpaseo/plugin` has no switch).

**#11808 status.** Open, 4 comments, no maintainer reply (checked 2026-12-15). Asks: `agent.switchProvider()` on the plugin handle, and a server hook to keep, replace or drop the default handoff text. Comments add: `allowSameProvider`, a `handoffMode: "none"`, switching an idle agent without sending a prompt (delivery refuses empty text), and exposing `budgetChars`. Five failover plugins are waiting on it (Continuity, Paseo Accounts, ZeroSub, Quota Relay, HotSwap). They all create replacement agents today, which gives a new agent ID.

### 2. zerosub

What it does (README v1.35.0):

- Add Claude, ChatGPT/Codex, Grok, Cursor accounts in the app (it runs the official CLI sign-in). Also Azure OpenAI, AWS Bedrock, Pi API keys, Antigravity.
- Per-agent account button and a composer "Account" control. `/account <name>`. Default account, "next new agent" pick, disable an account for a while.
- Live usage per account, credits, Claude extra usage, banked resets ("Use reset"), Codex Fast mode timer.
- Automatic failover on limit, "Keep going after a switch" sends a follow-up message, 4 moves per 10 minutes as a stop, spreading new agents by projected 5h use (pace at 80%, week at 90%).
- Fork to the other provider when every account of one is out. Optional sharing of MCP OAuth sign-ins between Claude accounts.

How it stores accounts: each account gets a home under `$PASEO_HOME/zerosub/homes/` used as `CLAUDE_CONFIG_DIR` / `CODEX_HOME` / `GROK_HOME`. Almost everything is a symlink back to the real `~/.claude`; for Claude the shared set is `projects, file-history, todos, plans, tasks, session-env, shell-snapshots` (`server/homes.ts:1038`). `settings.json` is built from the main one plus a per-account overlay; `.claude.json` is copied per account. Credentials stay in the CLIs' stores (macOS Keychain entry per directory). The registry is `$PASEO_HOME/zerosub/state.json` with 24 rolling backups.

How it switches: a `before("agent.session_open")` hook sets the env on every open (`index.server.ts:57`). To move a live agent it reloads the session, never in the middle of a turn. The old session ID is reopened under the new `CLAUDE_CONFIG_DIR`, which works because `projects/` is shared.

How it detects a limit: it reads the finished turn from the timeline and matches the CLI's own error text with regexes ("You've hit your 5-hour limit", "You've hit your usage limit", `usage_limit_reached`) (`server/limits.ts:15-43`).

How it hands over context:

- Claude: no text handoff. The same conversation reopens on the other account.
- Codex: opens a "continuation agent" in the same workspace (one tab per account, reused). The new tab gets a `<previous-session>` block: first request, latest instructions, progress, todos, up to 40,000 chars of transcript (`server/handoff.ts:14-22`). Optional "same conversation" mode only for two members of one ChatGPT workspace whose homes link the same `sessions/` folder (`codex-same-conversation.ts`).
- Different provider: "fork" into a new agent of the other provider.

What it does badly (my read, from its own README and code):

- It is big: about 41,000 lines under `server/` (tests included), five-plus provider families, Azure, Bedrock. A lot of it is outside what Madhav asked for.
- Limit detection depends on CLI wording. It already tracks one rename ("session limit" to "5-hour limit", Claude Code 2.1.312). New wording means silent no-switch.
- Codex threads can't move, so a switch creates a new agent with a new ID. The README admits Paseo doesn't tell the parent when that new tab finishes, so subagent work gets lost. The same gap is in #11808.
- Moving is reload-based. Its own limits list a 3-second reload timeout ([#8267](https://github.com/getpaseo/paseo/issues/8267), closed), a leftover Claude process ([#9408](https://github.com/getpaseo/paseo/issues/9408), closed, still mentioned), and "password-protected daemons can't reload".
- The composer control has no idea which agent it sits in, so it writes `zerosub.agent` into metadata to find it. The account pill is a workaround for missing core UI.
- It renews expired Claude tokens by running `claude -p /usage` in the background. It copies Keychain entries through `security -i`, which breaks above about 1.9 KB.
- Shared settings apply to every account (an `apiKeyHelper` in `~/.claude/settings.json` overrides all subscriptions). MCP OAuth is per account and needs a copy hack that does not work on macOS.
- README says "Tested on ... Paseo 0.9.1" for the main path. Current Paseo is 0.21.3. Treat its claims as not re-checked.

Good things worth copying (as ideas): per-agent account is the unit, not a global switch; "never interrupt a running turn"; the handoff text is capped and shortened (keeps the first request and the latest); a hand-off is never sent twice; snapshots of the registry; accounts are named by email and plan.

### 3. OpenUsage

A macOS menu bar app. Claude, ChatGPT and a dozen others. **It never reads another tool's credentials** (`docs/privacy.md`). You sign in inside OpenUsage, it keeps its own tokens in its own Keychain service and renews them itself. That is the main difference from Paseo, which borrows the CLI's token and never renews.

Claude (`Sources/OpenUsage/Providers/Claude/`):

- `GET https://api.anthropic.com/api/oauth/usage` and `/profile`, headers `anthropic-beta: oauth-2025-04-20` and `User-Agent: claude-cli/2.1.294 (external, cli)` (`ClaudeUsageClient.swift:51-52,98-99`). A comment says another User-Agent comes back "not eligible" for reset grants (line 66). So it spoofs Claude Code's UA. Fragile, my guess.
- Refresh token with `invalid_scope` fallback to profile-only scopes (lines 1-20).
- A comment in `ClaudeSession.swift` says Anthropic budgets this endpoint at about 30 requests an hour per account, shared with Claude Code and every other monitor, and keeps a penalty up to an hour. So 429 state is saved to disk and shared by every card on the same login, and it outlives a relaunch.
- In-flight requests are shared (`usageInFlight`), so two views never fire two calls.

Codex (`Providers/Codex/`): `GET https://chatgpt.com/backend-api/wham/usage` plus `.../wham/rate-limit-reset-credits`, `ChatGPT-Account-Id` header, plus daily token reports hourly.

Reliability rules (`docs/refreshing.md`):

- Refresh every 5 minutes, parallel per account, on wake after sleep, on launch only if the saved value is 5 minutes old.
- A failed read keeps the last good values. Retry 5 minutes, doubling to an hour. Refused sign-in is one try an hour. Offline retries after 2, 4, 8, 16, 32 seconds without flagging the account.
- `Retry-After` honoured up to an hour, even for a manual refresh.
- Expired token: renew 5 minutes before expiry, on 401 renew once and retry. If renewal fails for a reason that is not "refused", keep the old token and try later.
- A 2 minute timeout per account, values older than two cycles get a clock icon, the CLI marks `"stale": true`.
- Plan name is read once an hour, not every refresh.

What makes it nice to look at (`docs/dashboard.md`, `settings.md`):

- A **Priority** tab, most urgent first: Running Out (orange/red thresholds), Burning Fast (would run out before reset at the current pace, with "Out in 1h 8m"), Used Up, About to reset mostly unused, Needs Attention (account failed, with a Fix button).
- Pace marks: a tick on each bar where an even pace would be by now.
- Accounts can be unified into one card with one bar per limit. Menu bar readings are chosen per account and dragged into order. Privacy mode blurs names. Copy usage as a picture. A JSON CLI.
- Notifications before a limit or before a weekly reset with most of it unused.

Paseo already has pace (`packages/app/src/usage/pace.ts`), live updates, pins, a sidebar summary. It lacks, as far as I could see, the Priority grouping and "burning fast" alerts. I did not check the app's notification code, so that part is unverified.

### 4. Claude Code, Codex: accounts and usage

- **Claude Code.** Docs ("Log in with multiple accounts"): one config directory per account, set `CLAUDE_CONFIG_DIR`. Each directory has its own settings, session history and login. macOS Keychain entry is keyed to the directory. `/login`, `/logout`, `claude auth login`. A console sign-in without an API key is stored outside the config dir, so two of those can't be kept apart. Usage: `/usage` command, the status line JSON has `rate_limits.five_hour.used_percentage` and `resets_at` (and `seven_day`), and the SDK emits `rate_limit_event` (Paseo reads it).
- **Codex.** `CODEX_HOME` holds `auth.json`. Credential store mode is `file` (default), `keyring`, `auto`, `ephemeral` (`codex-rs/config/src/types.rs:154-164`). `codex login`, `codex logout`, `codex login status`. `/status` shows chat ID, context usage and rate limits, `/usage` opens usage settings. App-server has `account/rateLimits/read` and a `.../updated` notification (Paseo uses the notification). Codex now lives inside the ChatGPT desktop app (see `desktop-parity.md`).
- Not checked: how the Claude desktop app and the ChatGPT desktop app switch accounts. I did not open them. I assume one signed-in account at a time. That is a guess.

### 5. Handoff, technically

**Claude, same provider, different account: the real session can move.**

- Resume is by session ID. Paseo reads the transcript from `<CLAUDE_CONFIG_DIR>/projects/<encoded cwd>/<id>.jsonl` (`providers/claude/project-dir.ts:19-45,121`; `agent.ts:6468`). The SDK also looks in the same place (`rewind.ts:19`).
- So if the other account's config dir can see the same `projects/` folder, the same ID resumes there. zerosub does it with a symlink, and it also shares `file-history/` (file checkpoints for rewind), `todos/`, `plans/`, `tasks/`. Subagent sidecars are `<session>/subagents/agent-<id>.jsonl` inside the project folder (`providers/claude/subagents/replay-source.ts:18`), so they follow `projects/` too.
- What still breaks:
  - Prompt cache. Caches are never shared across organizations (Anthropic docs). The first turn on the other account re-reads the whole history uncached. zerosub avoids moving agents that have been idle for a day for this reason. For two accounts in the same org this may not apply. I have not tested it.
  - MCP OAuth sign-ins live per account, so MCP servers ask to sign in again.
  - Shared settings, skills and plugins apply to both accounts (whatever is linked).
  - Paseo's `persistence` handle is `{provider: "claude", sessionId, ...}` (`agent.ts:3470`), with no config dir. A move has to change the launch env, not the handle.
  - Thinking-block signatures may be tied to the account. I did not check, so unknown.
- I did not switch any real account to test this. Everything above is from reading source and docs, plus zerosub's own claims.

**Codex, same provider, different account: don't count on it.**

- Resume is `thread/resume` (`codex-app-server-agent.ts:4760`), the rollout file is under `CODEX_HOME/sessions` (`codex-rs/rollout/src/lib.rs:95`), and zerosub says Codex also keeps a thread database (`CODEX_SQLITE_HOME`).
- Codex asks for `reasoning.encrypted_content` on every request (`core/src/client.rs:1425`) and replays those items from the rollout. zerosub reports the thread can't be read by another ChatGPT account: its code watches for `invalid_encrypted_content` and `organization_id mismatch` after a move (`server/codex-same-conversation.ts:14`) and falls back to a new tab. It did get one hop between two members of one workspace on 2026-11-15 with shared `sessions/`. That is one test by the author, on their own fork.
- I could not find the check in the Codex source (searched `encrypted_content` and account strings). So the cause is zerosub's claim and the error text, not something I confirmed. Guess, not tested: dropping the reasoning items from a copy of the rollout would let another account resume it, at the cost of the model's earlier thinking. Needs a try on a throwaway thread, by Madhav, not me.
- So for Codex a new account means a new thread plus a text handoff.

**Different provider (Claude to Codex and back): text only.** What carries: user and assistant messages, a one-line form of each tool call, directory, title, the visible Paseo timeline (it is durable in SQLite since #11410). What does not: the native session, reasoning and thinking, full tool output, rewind checkpoints (rewind is scoped to the segment after a switch per #11410), MCP sign-ins, native todos and plan state, subagent sessions, prompt cache, permission grants. File changes are on disk, so they carry for free.

## Options

| Option                                                   | Good                                                                                 | Bad                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| A. Use zerosub as is                                     | Exists, big feature list, no work                                                    | Heavy, text-regex limit detection, Codex gets new agent IDs, not "native"    |
| B. Write our own full zerosub                            | Full control                                                                         | Repeats 40k lines. Breaks our "don't reinvent" rule. Same missing core hooks |
| C. Fix the pieces in Paseo core, add a thin plugin after | Failover plugins get one switch that keeps the agent ID. Usage fixes help every user | Slower. Needs maintainer review. #9930 has no owner yet                      |
| D. Only improve the usage tracker                        | Small, quick, low risk                                                               | Doesn't touch accounts or handoff                                            |

## Pick

C, in small steps, usage first because it is cheap and shippable, and the handoff API second because five plugins are blocked on it. Don't clone zerosub.

Plugin or PR for each piece:

| Piece                                                                       | Where                | Why                                                                                                                                                     |
| --------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Save Claude's 429 wait to disk                                              | PR                   | The built-in plugin lives in Paseo's repo. Small: `rate-limit.ts:23` is a plain `Map`                                                                   |
| Share in-flight usage calls, and cap polls near OpenUsage's ~30 per hour    | PR                   | Same plugin                                                                                                                                             |
| Priority view (Running Out, Burning Fast, Needs Attention) with alerts      | Plugin now, PR later | A sidebar view can be a plugin. Whether a plugin can read `usage.list_reports` was not checked. Check `@getpaseo/plugin` types first                    |
| Codex token renewal                                                         | PR, careful          | The built-in source only says "expired". Renewing someone else's refresh token can log the CLI out (guess). Prefer asking `codex app-server` to read it |
| `agent.switchProvider()` on the plugin handle, `allowSameProvider`          | PR (both)            | #11808. Plugins can't reach the switch at all today                                                                                                     |
| Handoff hook (keep, replace, omit) and `handoffMode: "none"`, `budgetChars` | PR                   | Same. Lets a plugin hand over a short task note instead of 100k chars                                                                                   |
| Switch an idle agent with no prompt                                         | PR                   | Today delivery refuses empty text (nklowns, #11808)                                                                                                     |
| `paseo agent update --provider`                                             | PR                   | CLI gap from the same thread                                                                                                                            |
| Account registry, env injection per agent (`agent.open.before`)             | Plugin now           | Works today. zerosub proves it (`index.server.ts:57`). Needs the next row to stay in the same agent                                                     |
| In-place Claude account move (same session ID, shared `projects/`)          | Both                 | Plugin first with a symlinked home. A core "account" in #9930 later removes the symlink hack                                                            |
| Limit failover trigger                                                      | Plugin               | Prefer the structured signals Paseo already parses (`rate_limit_event`, `account/rateLimits/updated`) over error text                                   |
| Native account picker and "Accounts" settings                               | PR (large)           | Core UI. Only after steps below show what shape works. Comment on #9930 first                                                                           |

Steps, each its own branch and a few commits:

1. **Usage PR 1.** Persist the 429 wait, de-duplicate in-flight calls. Test: unit tests next to `rate-limit.ts` with a fake clock and a temp file. No real account.
2. **Usage PR 2.** Codex: use the app-server's rate limit read instead of a raw HTTPS call when a session is running, keep `wham/usage` as the fallback. Decide on token renewal with a maintainer.
3. **Switch API PR.** `agent.switchProvider()` on the handle, plus `allowSameProvider` and `handoffMode`, as in #11808. Offer it in that thread before coding. davisjiahao already offered about 500 lines, so ask them first to avoid two PRs.
4. **Plugin `native-accounts` v0.** Accounts are just named `CLAUDE_CONFIG_DIR` / `CODEX_HOME` pairs. A picker next to the model picker. Env injected in `agent.open.before`. Claude moves in place (shared `projects/`), Codex uses the new switch with a text handoff. Failover from the structured limit signals. No Bedrock, Azure, Grok, Cursor.
5. **Usage Priority view plugin.** Reads the same reports. Running Out, Burning Fast, Needs Attention.
6. **Core accounts proposal.** After 4 has run for a while, write up what worked in #9930 and offer the PR.

## Can a plugin do this cleanly, or does Paseo core need a change?

- Usage fixes: need Paseo core (the built-in sources are in its repo). A plugin can add a second source but would duplicate polling and hit the same Anthropic limit.
- Accounts: a plugin can do the routing (zerosub does), not cleanly the UI. No composer slot knows its agent, so zerosub uses a metadata hack.
- Handoff: a plugin cannot switch an agent today. This needs core (#11808). Without it every failover plugin makes a new agent ID.
- Add rows to [`docs/upstream.md`](../upstream.md) for: plugin `switchProvider`, handoff hook, idle switch without prompt, `paseo agent update --provider`, persistent usage backoff, native accounts. The first two and the idea of same-provider switching are `discussed` (#11808). The CLI flag, usage backoff and native accounts are `idea`, apart from #9930 for accounts (`discussed`). I did not edit that file; the orchestrator owns it.

## Could not verify

- No real account was switched and no real usage endpoint was called. All account claims come from source, docs and zerosub's README.
- Why Codex can't resume across accounts (zerosub's claim, not found in Codex source).
- Whether Claude prompt cache is shared between two accounts in one org, and whether thinking signatures are account-bound.
- How the Claude desktop app and the ChatGPT desktop app handle account switching.
- Whether plugins can read usage reports for a Priority view.
- zerosub works today on Paseo 0.21.3 (its README tests on 0.9.1 and 0.15.4).
