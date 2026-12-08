# 0001: Zero runtime dependencies per plugin

## Context

Paseo's plugin review rubric favors plain TypeScript plugins. Dependencies and build scripts make installs and updates more fragile.

## Decision

Each `plugins/*/package.json` has `devDependencies` only. No `dependencies`, `postinstall`, or build step.

## Consequences

- Daemons load plugins and updates directly.
- We write small helpers ourselves, or use what Node and Paseo provide.
- Heavy formats (PDF, Office) need care.
- `npm run check:rubric` enforces this.
