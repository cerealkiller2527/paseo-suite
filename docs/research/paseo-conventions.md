# Paseo plugin conventions

Date: 2026-12-07. Paseo: latest release `v0.20.1`, SDK checked: `0.19.1` (pinned) and the `v0.20.1` source.

## Question

What rules does a Paseo plugin follow (UI, naming, layout, settings, testing, packaging), and where do our docs and our 3 plugins break them?

## What we looked at

Paseo source at tag `v0.20.1`, cloned into `references/paseo`:

- [`docs/design.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/docs/design.md), [`docs/coding-standards.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/docs/coding-standards.md), [`docs/testing.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/docs/testing.md), [`docs/qa.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/docs/qa.md), [`docs/plugins.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/docs/plugins.md)
- [`public-docs/plugins/reference.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/public-docs/plugins/reference.md), [`publishing.md`](https://github.com/getpaseo/paseo/blob/v0.20.1/public-docs/plugins/publishing.md)
- `plugin-examples/*` and the built-ins in `plugins/*`
- Registry review policy: [`getpaseo/plugins/REVIEW.md`](https://github.com/getpaseo/plugins/blob/main/REVIEW.md)
- Third-party: `tomgrin10/paseo-switcher`, `tomgrin10/paseo-defer`, `tomgrin10/transfer`, `anh-chu/genui` (installed copies plus clones in `references/`)
- Ours: `CLAUDE.md`, `docs/design-system.md`, `docs/codebase-standard.md`, `plugins/*`

## Rules a Paseo plugin should follow

### Manifest and naming

| Rule                                                                                                                               | Source                              |
| ---------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| `id` is kebab-case, starts with a letter. It is also the config key and the default install id                                     | `reference.md` "Runtime entries"    |
| `id` says what it does, no brand prefix: `worktree-include`, `claude-usage-source`, `tailscale-funnel`                             | `plugins/*/paseo-plugin.json`       |
| `name` is optional display text for Settings → Plugins, the settings header, and the registry. Paseo's own names are sentence case | `reference.md`; `plugin-examples/*` |
| Sentence case everywhere in UI. "Title case is wrong"                                                                              | `design.md` §10                     |
| `description` is one plain sentence                                                                                                | `publishing.md` "Your listing page" |
| `icon` is a PNG in the package. Visual plugins need at least one `media` image to be listed                                        | `reference.md`, `REVIEW.md`         |
| `requirements.paseo` is `>=` a version you tested. Add `requirements.app` only if the client needs a different floor               | `reference.md` "Requirements"       |
| Screen, panel, Command Center, and slash command ids follow the same kebab rule                                                    | `reference.md` "Runtime entries"    |

### Layout and code

| Rule                                                                                                       | Source                                  |
| ---------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Only `index.client.tsx`, `index.server.ts` at the root. Everything else in `client/`, `server/`, `shared/` | `reference.md` "Runtime entries"        |
| Entries are registration wiring only                                                                       | `docs/plugins.md` "Contribute behavior" |
| Client UI comes from `@getpaseo/plugin/client/ui`; hooks from `/client`; contracts from the root           | `reference.md` "Client runtime"         |
| No DOM, no `lucide-react-native`, no `react-native-svg`. Use `Icon`                                        | `reference.md` "Client runtime"         |
| Colors only from `theme.colors`; size from `layout.compact`                                                | `reference.md` "Theme and layout"       |
| `function` over arrows, `interface` over `type`, no barrels, no `any`, no `as` casts                       | `coding-standards.md`                   |
| Filenames ending `-utils`, `-helpers`, `-manager`, `-handler` are a smell                                  | `coding-standards.md` "Structure"       |
| Server state via React Query, not `useState` + `useEffect`                                                 | `coding-standards.md` "React"           |

### UI

| Rule                                                                                                   | Source                               |
| ------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Hierarchy by weight and color, not size. Base text 14, small 12                                        | `design.md` §3                       |
| Weight `500` only for labels that name a group; row titles and body are `400`                          | `design.md` §3, §14                  |
| One accent-filled action per surface, often zero                                                       | `design.md` §3                       |
| Spacing from the scale only (2, 4, 6, 8, 12, 14, 16, 24...). `padding: 20` and `gap: 10` are wrong     | `design.md` §14, `styles/theme.ts`   |
| Status pills: status-colored text on a neutral shell, no made-up translucent fills                     | `design.md` §13                      |
| Disabled is opacity only                                                                               | `design.md` §11                      |
| Loading inline, errors at the smallest scope, no layout shift                                          | `design.md` §11                      |
| Buttons are imperative ("Save"), in-flight is "Saving...", errors are direct ("Unable to ...")         | `design.md` §10                      |
| Terms: workspace (never checkout), host, project, provider, agent vs session                           | `design.md` §10                      |
| Every fallible action shows pending, success, and failure in the UI. `Alert.alert()` is a no-op on web | `testing.md` "Fallible user actions" |

### Settings

| Rule                                                                                                   | Source                            |
| ------------------------------------------------------------------------------------------------------ | --------------------------------- |
| `defineSettings` in `shared/`, `registerSettings` on the server, `useSettings` on the client           | `reference.md` "Settings screens" |
| Build screens from `SettingsSection` / `SettingsCard` / `Settings*` rows. No own scroll view or header | `reference.md` "Settings screens" |
| Explain a section with the `info` tooltip, not a muted paragraph                                       | `design.md` §7, §14               |
| Header shows the manifest `name`, never the screen title                                               | `reference.md` "Settings screens" |

### Testing

| Rule                                                                                             | Source                             |
| ------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Tests prove behavior. Collocate: `thing.ts` + `thing.test.ts`                                    | `testing.md` "Test organization"   |
| Two kinds only: unit tests with injected adapters, and real end-to-end. No JSDOM or module mocks | `testing.md` "Two test categories" |
| Bug fix gets a test that fails on the old code                                                   | `qa.md`                            |
| PRs list what was tested per platform (iOS, Android, web, desktop)                               | `qa.md`                            |
| Plugin PRs check SDK import boundaries and both runtime loaders                                  | `qa.md`                            |

### Packaging

| Rule                                                                                                                                             | Source                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------- |
| Host libs (`@getpaseo/plugin`, react, react-native, zod, react-query) in `devDependencies`                                                       | `publishing.md`              |
| Runtime deps are allowed, but need a lockfile (`npm-shrinkwrap.json`)                                                                            | `publishing.md`, `REVIEW.md` |
| `OVERVIEW.md` next to the manifest: what, how, setup, capabilities, data access. Plain, sentence case, no install commands, badges, or changelog | `publishing.md`              |
| Registry score `4` = "passed, no caveats". Capabilities are disclosures and don't lower it                                                       | `REVIEW.md`                  |

### What good third-party plugins add

tomgrin10's plugins (`paseo-switcher`, `paseo-defer`, `transfer`) and `genui` all: ship TS with no build, keep host libs in `devDependencies`, have an `icon` and 4–6 `media` items, use only `Settings*` primitives, prefix Command Center titles with the plugin name (`Defer: all deferred messages`), and feature-detect newer APIs instead of reading the Paseo version. Their display names are Title Case (`Workspace Switcher`, `Generative UI`), which differs from Paseo's own sentence case. We follow Paseo, not them.

## Where we differ

| #   | Where                                | Ours                                                                                                   | Paseo                                                                                                  | Verdict                                                                                                            |
| --- | ------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Plugin naming                        | `compact-host-monitor` shows as "Host Vitals", "Host Fleet", and its id. `native-` prefix on 2 ids     | One functional id, optional sentence-case `name`                                                       | Change ours. See [naming](#naming)                                                                                 |
| 2   | UI string case                       | Title Case: "Subagents & Questions", "Persistent Question Tray", "Open Host Fleet", "Chat UX Settings" | Sentence case                                                                                          | Change ours                                                                                                        |
| 3   | Font sizes                           | 9, 10, 11, 13 used about 70 times across plugins                                                       | 12 (`sm`) and 14 (`base`); hierarchy by weight                                                         | Change ours: 12 and 14 only. 11 only for dense numbers in the host strip, with a comment                           |
| 4   | Spacing                              | `gap: 5`, `gap: 10`, `paddingHorizontal: 10` common                                                    | Scale only                                                                                             | Change ours                                                                                                        |
| 5   | Status fills                         | Kit `tint()` makes 12–16% translucent status fills; used 22 times                                      | Status text on neutral shell, no made-up translucent colors                                            | Change ours: status text on `surface2` + `border`. Drop `tint()` from the kit                                      |
| 6   | Weight                               | `fontWeight: "500"` 35x, `"600"` 5x, our doc says 500 for "titles/labels"                              | 500 only for group labels; never 600; row titles 400                                                   | Change ours: no 600; doc wording to "labels that name a group"                                                     |
| 7   | Test location                        | `plugins/<slug>/tests/*.test.ts`                                                                       | Collocated `thing.test.ts`                                                                             | Change ours on next touch. `genui` and Paseo built-ins collocate                                                   |
| 8   | Manifest `icon` / `media`            | None, `media: []`                                                                                      | PNG icon; visual plugins need media to be listed                                                       | Change ours before any registry submit. Not urgent for local use                                                   |
| 9   | "4/4 rubric" in `CLAUDE.md`          | Called "Paseo's official 4/4 plugin rubric"                                                            | Score 4 is the registry reviewer's "passed, no caveats", not a coding rubric                           | Change wording. Keep `check-paseo-rubric.mjs` but call it the import and packaging check                           |
| 10  | Runtime deps                         | Banned                                                                                                 | Allowed with a shrinkwrap                                                                              | Keep, because zero deps is simpler to review and sync; nothing we build needs one yet                              |
| 11  | `Alert.alert()`                      | Banned                                                                                                 | Core uses it for flow-stopping errors, but `testing.md` says it's a no-op on web                       | Keep. Plugins run on web and Electron, so toast or inline error                                                    |
| 12  | Raw `Pressable`                      | We use it in 16 files                                                                                  | Core bans it outside `components/ui/`, but the SDK has no `Button` and the plugin docs use `Pressable` | Keep, because there's no SDK `Button`. Style as a pill, medium label. Ask upstream for `Button` export             |
| 13  | DOM code                             | `client/dom-contract.ts`, web only                                                                     | "Raw DOM APIs without an `isWeb` guard" banned; plugin docs say no DOM                                 | Keep. Same rule, one file                                                                                          |
| 14  | Theme kit (`client/theme.ts` synced) | `isLight`, `withAlpha`, `tint`, `raised`, `tabular`, `mono`                                            | Only `theme.colors` exists for plugins; no spacing or font tokens                                      | Keep `tabular`, `mono`, `isLight`. Drop `tint`, `withAlpha` (see #5). Add the spacing and font scale as constants  |
| 15  | Command Center titles                | "Open Sidechat", "Chat UX Settings"                                                                    | Examples: "Open live changes", "Configure agent monitor"; tomgrin10: "Defer: ..."                      | Change ours to `<Name>: <verb>` in sentence case, e.g. "Host vitals: open". Settings items open via `openSettings` |
| 16  | `OVERVIEW.md` voice                  | Host Vitals lists `vm_stat`/`ioreg` paths; Chat UX uses bold Title Case bullets                        | Plain, sentence case; data access yes, implementation detail no                                        | Change ours. Keep what it reads (data access), drop the rest                                                       |
| 17  | Commit format                        | `feat(scope): ...` examples in `codebase-standard.md`, but `AGENTS.md` shows plain `feat:`             | Not specified for plugins                                                                              | Change `codebase-standard.md` to match `AGENTS.md` (no scope)                                                      |
| 18  | State files                          | `$PASEO_HOME/plugin-data/<manifest id>/state.json`, hardcoded id                                       | Settings are scoped to the runtime install id                                                          | Keep for now: SDK `0.19.1` has no data dir API. Derive the dir from one constant so a rename is one line           |
| 19  | Overlap with core                    | `native-chat-ux` has a "Subagents" panel and pill                                                      | Core has a Subagents track above the composer (`packages/app/src/subagents/`)                          | Change ours. See [`desktop-parity.md`](desktop-parity.md)                                                          |

Things we already match: the `client/server/shared` layout, entries as wiring, import boundaries (checked by our script), `function` + `interface`, no barrels, Zod at the edge, `defineSettings` + `Settings*` screens, `useToast`, `layout.compact`, `>=0.19.0` floor, devDependencies only.

## Naming

Today `compact-host-monitor` is the id and folder, "Host Vitals" is the manifest name and settings screen, and "Host Fleet" is a screen and command. Sidechat and Chat UX have the same problem on a smaller scale ("Sidechat" vs `native-sidechat`, "Chat UX" vs "Native Chat UX").

Paseo's own pattern: the id is a plain functional name with no brand prefix, and `name` is that same idea in sentence case.

Scheme:

1. One name per plugin. `id` = folder = kebab version of it. `name` = sentence case of the same words.
2. No `native-` or `paseo-` prefix. Users see the name inside Paseo; the prefix adds nothing.
3. Every surface reuses the name: settings header (automatic), panel title, Command Center `<Name>: <verb>`.
4. Sub-screens get a plain noun, not a second brand ("Hosts", not "Host Fleet").

| Today                  | Id            | Name        | Notes                                                      |
| ---------------------- | ------------- | ----------- | ---------------------------------------------------------- |
| `compact-host-monitor` | `host-vitals` | Host vitals | Fleet screen title "Hosts"; command "Host vitals: open"    |
| `native-sidechat`      | `sidechat`    | Sidechat    | Name already right; only the id changes                    |
| `native-chat-ux`       | `chat-ux`     | Chat UX     | Pick a better word once its scope shrinks (see parity doc) |

A rename changes the config key, so each host needs `paseo plugin remove <old>` and a reinstall. Settings live under the install id, so they reset once. Do it in one PR per plugin, and update `docs/plugins.md`, `MASTER-PLAN.md`, and `scripts/qa-mount.sh` with it.

## Pick

Follow Paseo's `design.md` and `coding-standards.md` over third-party habits. Do the cheap text fixes (#2, #9, #15, #16, #17) and the renames first, then the style fixes (#3–#6, #14) in one kit-plus-plugins PR, then move tests (#7) as files get touched.

## Can a plugin do this cleanly, or does Paseo core need a change?

All of it is ours to fix. One upstream ask: export `Button` from `@getpaseo/plugin/client/ui` so plugins stop hand-styling `Pressable` (added to [`upstream.md`](../upstream.md)).
