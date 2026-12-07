# Plugin Audit

Current inventory of all 15 plugins installed in Paseo `0.19.1` as of Sprint 0, plus overlap and retirement plan. Long-term, even kept MIT utilities will be integrated directly into `paseo-suite` (`plugins/*`) with attribution so everything shares one UI and CI pipeline.

| Plugin                     | Type / Source                                 | Keep / Change                     | Sprint Plan                                                                                                                                                       |
| -------------------------- | --------------------------------------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compact-host-monitor`     | Local (v1)                                    | Refactor                          | Migrated in Sprint 0; Sprint 1 strips top-consumers/SSH/HTTP and adds daemon federation                                                                           |
| `native-sidechat`          | Local (v1)                                    | Polish                            | Migrated in Sprint 0; Sprint 1 polishes UI, web keys, queue/stop, reference bus                                                                                   |
| `genui`                    | `anh-chu/genui` `0.3.3`                       | Keep (`autoInstructions: false`)  | Reload in Sprint 0; keep for interactive UI code blocks                                                                                                           |
| `better-paseo`             | `roundreddot/better-paseo`                    | Strip overrides now, retire later | Sprint 0 resets cosmetic theme/fonts and sets `enhancedUserBubble: false` to restore Rewind/Fork; Sprint 2 extracts useful workflow controls and later retires it |
| `better-paseo-antigravity` | `robbin/better-paseo-antigravity`             | Keep                              | Native Antigravity ACP provider integration and question support                                                                                                  |
| `paseo-switcher`           | `tomgrin10/switcher` `1.2.4`                  | Temporary -> Retire on `0.20+`    | Redundant once host upgrades from `0.19.1` to `0.20.x` (adds native `Ctrl+Tab` switcher `#12116`)                                                                 |
| `transfer`                 | `tomgrin10/transfer` `3.0.0`                  | Keep                              | Clean daemon-to-daemon file transfer; also our federation pattern reference                                                                                       |
| `secure-input`             | `dutchakdev/secure-input` `0.4.2`             | Keep for now                      | Sprint 5 adds blind browser/desktop injection (`native-secret-broker`)                                                                                            |
| `inline-image-preview`     | `futuregadget/inline-image-preview`           | Temporary bridge -> Retire        | Keep until Sprint 3 ships `native-image-studio` (base64 + copy + annotate)                                                                                        |
| `editor-plus`              | `bendavid/editor-plus`                        | Temporary bridge -> Retire        | Keep for in-repo `.md` editing until Sprint 4 ships `native-docs`                                                                                                 |
| `paseo-doc-viewer`         | `nkwib/doc-viewer` (`nkwib/paseo-doc-viewer`) | Temporary bridge -> Retire        | Keep until Sprint 4 replaces its 7 screens and 12 heavy deps with `native-docs`                                                                                   |
| `switch-provider`          | `anh-chu/switch-provider` `0.2.1`             | Temporary bridge -> Retire        | Retire in Sprint 6 when `native-provider-hub` ships                                                                                                               |
| `zerosub`                  | `kapybara-org/zerosub` `1.35.0` (disabled)    | Temporary -> Retire               | Keep disabled; inspect/compare against `kevguy` before retiring in Sprint 6                                                                                       |
| `paseo-canvas`             | `supermomonga/canvas` `0.3.1`                 | Remove in Sprint 0                | Stores markdown outside project folders; replaced by `editor-plus` / `native-docs`                                                                                |
| `paseo-sidechat`           | `moyf/sidechat`                               | Remove in Sprint 0                | Replaced by our `native-sidechat`                                                                                                                                 |

## Registry plugins to inspect (not blindly install)

When starting the relevant Sprint, inspect these in `references/` before deciding whether to install as-is, extract ideas, or skip:

- Sprint 1-2 UX: `djbclark/questions-please`, `tomgrin10/defer`, `john-lo7798/mcp-switchboard`, `jjsaihub/clipboard-file-paste`
- Sprint 2-3 review & search: `nickcis/diff-review`, `skylabstechnology/turn-review`, `x-hansong/ref-fork`, `tomgrin10/transcript-search`, `po-trottier/find-in-files`
- Multi-host / GitHub: `omercnet/connected-hosts`, `donglianyou/host-power`, `omercnet/pr-radar`, `ajma/issues-workspaces`
