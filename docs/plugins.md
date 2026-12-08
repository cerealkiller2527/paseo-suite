# Plugins

Every plugin we have considered. Long term, the third-party features we keep move into `plugins/` with MIT attribution, so there is one UI and one CI.

## Ours

| Plugin                  | Purpose                                              | Status             | Milestone | Issues          |
| ----------------------- | ---------------------------------------------------- | ------------------ | --------- | --------------- |
| `compact-host-monitor`  | CPU, RAM, disk, and GPU across connected hosts       | v2 merged          | before M1 | #7              |
| `native-sidechat`       | Side chat next to the main agent                     | v2 merged          | before M1 | #8              |
| `native-chat-ux`        | Subagent approvals, questions, quotes, turn controls | in progress        | M1        | #9–#12, #26–#29 |
| `native-image-studio`   | Preview, copy, and annotate images                   | planned            | M2        | #13, #14        |
| `native-docs`           | Document and folder tabs, link routing               | planned            | M2        | #15, #16        |
| `native-config-sync`    | Sync plugins, settings, and skills between hosts     | planned            | M3        | #18             |
| `native-provider-hub`   | Usage cards, account swap, provider handoff          | planned            | M3        | #19             |
| `ssh-audit`             | Log agent SSH, SCP, and rsync calls                  | planned            | M3        | #20             |
| `native-secret-broker`  | Fill logins without the model seeing secrets         | planned            | M4        | #17             |
| `native-github-sprints` | GitHub project board in the sidebar                  | optional, deferred | -         | -               |

## Third-party, installed

Checked with `paseo plugin ls` on 2026-12-07, daemon `0.19.1`.

| Plugin                     | Source                              | Fate                                                                                   |
| -------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------- |
| `genui`                    | `anh-chu/genui` `0.3.3`             | Keep, with `autoInstructions: false`                                                   |
| `better-paseo`             | `roundreddot/better-paseo`          | Overrides off. Retire after M1 replaces its tools                                      |
| `better-paseo-antigravity` | `robbin/better-paseo-antigravity`   | Keep (Antigravity provider)                                                            |
| `paseo-switcher`           | `tomgrin10/switcher` `1.2.4`        | Retire on Paseo `0.20+`, which has `Ctrl+Tab`                                          |
| `transfer`                 | `tomgrin10/transfer` `3.0.0`        | Keep. Also our host-to-host reference                                                  |
| `secure-input`             | `dutchakdev/secure-input` `0.4.2`   | Keep for now. M4 adds blind fill                                                       |
| `inline-image-preview`     | `futuregadget/inline-image-preview` | Retire when `native-image-studio` ships (M2)                                           |
| `editor-plus`              | `bendavid/editor-plus`              | Retire when `native-docs` ships (M2)                                                   |
| `paseo-doc-viewer`         | `nkwib/doc-viewer`                  | Retire when `native-docs` ships (M2)                                                   |
| `switch-provider`          | `anh-chu/switch-provider` `0.2.1`   | Retire when `native-provider-hub` ships (M3)                                           |
| `zerosub`                  | `kapybara-org/zerosub` `1.35.0`     | Compare in M3, then retire. Meant to be disabled, but was enabled and running on 12-07 |

Already removed: `paseo-canvas` (`supermomonga/canvas`, saved files outside projects) and `paseo-sidechat` (`moyf/sidechat`, replaced by ours).

## Registry plugins to look at

Look before building. Clone into `references/`, don't install blindly.

| Plugin                          | Why                                         | When |
| ------------------------------- | ------------------------------------------- | ---- |
| `djbclark/questions-please`     | Question handling, for our tray             | M1   |
| `tomgrin10/defer`               | Rubric-friendly structure, opt-out label    | M1   |
| `john-lo7798/mcp-switchboard`   | MCP on/off toggles                          | M1   |
| `iicdii/annotate`               | Attachment chips and isolated DOM selectors | M1   |
| `x-hansong/ref-fork`            | Forking by reference                        | M1   |
| `nickcis/diff-review`           | Diff review                                 | M1   |
| `skylabstechnology/turn-review` | Per-turn review                             | M1   |
| `tomgrin10/transcript-search`   | Search past chats                           | M1   |
| `po-trottier/find-in-files`     | File search                                 | M2   |
| `jjsaihub/clipboard-file-paste` | Paste local files                           | M2   |
| `kevguy/claude-codex-accounts`  | Account swap and usage cards                | M3   |
| `zhjiang22/ferry`               | Compare for provider handoff                | M3   |
| `omercnet/connected-hosts`      | Multi-host views                            | M3   |
| `donglianyou/host-power`        | Host controls                               | M3   |
| `omercnet/pr-radar`             | Decides if we need `native-github-sprints`  | -    |
| `ajma/issues-workspaces`        | Same                                        | -    |
