# AGENTS.md

Start here if you are a coding agent (Claude, Codex, or other).

## Read first

1. [`CLAUDE.md`](CLAUDE.md): the rules. They apply to every agent, not just Claude.
2. The doc for your task, from the routing table at the bottom of `CLAUDE.md`.
3. [`docs/standards/definition-of-done.md`](docs/standards/definition-of-done.md): when you can start and when you are done.

New plugin or non-trivial feature? Write the [research note](docs/standards/research.md) before any code.

## Work

- One story per worktree. Don't switch branches in someone else's checkout.
- Branch names: `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, `docs/<slug>`.
- Fixing a bug? Write a failing test first.
- Run `npm ci` if `node_modules` is missing.
- Run `npm run check` before you call anything done.

## Commit

- Small commits, one thing each.
- One short line: `feat:`, `fix:`, `bug:`, `docs:`, `chore:`, or `ci:`.
- No `Co-Authored-By` lines, even if your tool adds them by default.

## Ship

- Never push to `main`. It is protected: PR, passing `check` CI, squash merge only, linear history.
- Push your branch or open a PR only if your task says to.

## Final report

Include all four. Say so if one is empty.

1. **Changes:** what changed and which files.
2. **Tests:** names of the tests you added or changed.
3. **Check:** the last few lines of `npm run check`. If it failed, say that.
4. **Open questions:** anything unsure, skipped, or not tested.
