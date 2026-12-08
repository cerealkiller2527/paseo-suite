# Contributing

## Setup

```bash
npm ci
npm run check
```

## The gate

`npm run check` must pass. It runs kit sync, the plugin rubric, lint, format, typecheck, and tests. CI runs the same thing.

## Pull requests

1. Open or pick an issue with acceptance criteria.
2. Branch from `main`: `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, or `docs/<slug>`.
3. Follow the [definition of done](docs/standards/definition-of-done.md). Keep PRs under about 400 changed lines.
4. Open a PR. `main` only takes squash merges with a passing `check`.

Code rules are in [`CLAUDE.md`](CLAUDE.md). Coding agents start at [`AGENTS.md`](AGENTS.md).

## Proposing a plugin

Research comes first.

1. Open a Research issue.
2. Check [`docs/plugins.md`](docs/plugins.md) in case we already considered it.
3. Write the note as described in [`docs/standards/research.md`](docs/standards/research.md).
4. Once we agree on it, open a story and start coding.
