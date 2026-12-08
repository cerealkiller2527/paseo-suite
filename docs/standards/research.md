# Research

Every plugin and every non-trivial feature gets a note before coding starts.

## Steps

1. Check the latest Paseo release, so we don't rebuild something Paseo already has:
   `gh api repos/getpaseo/paseo/releases/latest`
2. Copy the template to `docs/research/<topic>.md`.
3. Fill it in. Link what you read. Mark guesses as guesses.
4. If Paseo core needs a change, add a row to [`docs/upstream.md`](../upstream.md).
5. Add the note to the [index](../research/README.md).

Non-trivial means a new surface, a new Paseo API, DOM code, or anything touching secrets, permissions, or accounts.

## Where to look

- Paseo source and docs (`github.com/getpaseo/paseo`)
- `@getpaseo/plugin` types (`node_modules/@getpaseo/plugin/dist/*.d.ts`)
- Third-party plugins (see [`docs/plugins.md`](../plugins.md))
- How Claude Code, Codex, OpenCode, and Zed behave (see [`docs/references.md`](../references.md))

## Template

```markdown
# <Topic>

Date: YYYY-MM-DD. Paseo: <latest release>, SDK checked: <version>.

## Question

## What we looked at

- <link or file path>

## What we found

## Options

| Option | Good | Bad |
| ------ | ---- | --- |

## Pick

What and why.

## Can a plugin do this cleanly, or does Paseo core need a change?
```
