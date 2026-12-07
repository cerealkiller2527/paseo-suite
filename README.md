# paseo-suite

A monorepo of first-party-style Paseo plugins designed around quiet native UI, strict client/server boundaries, and zero runtime npm bloat.

## Why this repo exists

Most third-party Paseo plugins ship their own custom theme colors, selection toolbars, or extra side screens that clash with each other and break between Paseo updates. `paseo-suite` replaces that patchwork with one cohesive set of plugins built with Paseo's own primitives and coding standards.

## Planned and active plugins

| Plugin                 | Status                       | Purpose                                                                                  |
| ---------------------- | ---------------------------- | ---------------------------------------------------------------------------------------- |
| `compact-host-monitor` | Baseline (Sprint 1 refactor) | Transport-agnostic CPU, RAM, disk, and GPU monitor across connected Paseo daemons        |
| `native-sidechat`      | Baseline (Sprint 1 polish)   | Parallel side chat next to the main agent without interrupting active turns              |
| `native-chat-ux`       | Planned (Sprint 2)           | Parent-child permissions, persistent question tray, reference quote chips, turn controls |
| `native-image-studio`  | Planned (Sprint 3)           | Base64 browser screenshots, clipboard image copy, canvas annotation with callout chips   |
| `native-docs`          | Planned (Sprint 4)           | Native document/folder tabs and in-app chat file link routing                            |
| `native-secret-broker` | Planned (Sprint 5)           | Blind secret injection for browser forms and desktop login windows                       |
| `native-config-sync`   | Planned (Sprint 5)           | Git profile backup plus live daemon-to-daemon plugin/settings sync                       |
| `native-provider-hub`  | Planned (Sprint 6)           | Multi-account switching and guarded Claude/Codex failover                                |
| `ssh-audit`            | Planned (Sprint 6)           | Zero-MCP cross-agent SSH/SCP/rsync activity tracking                                     |

## Local setup

```bash
npm ci
npm run check
```

Every plugin under `plugins/` ships plain TypeScript with zero runtime `dependencies` and zero build scripts, matching Paseo's official plugin rubric.

See `CLAUDE.md` and `docs/MASTER-PLAN.md` for architecture, codebase rules, and the current sprint roadmap.
