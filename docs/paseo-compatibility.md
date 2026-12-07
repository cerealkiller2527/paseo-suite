# Paseo Compatibility

- **Local Paseo daemon:** `0.19.1` (requirements floor `>=0.19.0`)
- **Pinned SDK package:** `@getpaseo/plugin@0.19.1` (matches local daemon until host upgrades to `0.20.1+`)
- **Latest upstream stable Paseo:** `0.20.1` (`2026-12-07`)
- **Stage 1 upstream watcher:** `.github/workflows/paseo-upstream-watch.yml` checks stable `getpaseo/paseo/releases/latest` (ignoring prereleases) and npm `@getpaseo/plugin` daily, opening/updating a `paseo-compat` issue so redundant code is caught before work starts.
- **Stage 2 opt-in Auto-Maintainer (Sprint 6):** Opt-in Paseo worktree schedule (`chore/paseo-upgrade-X.Y.Z`) that uses a coding agent to bump `@getpaseo/plugin`, migrate DOM workarounds to new official APIs, delete redundant plugins/code, update docs in place, verify `npm run check`, and open a PR for Madhav's review (never auto-merges).

## Native Paseo `0.20.0` / `0.20.1` features to adopt upon host upgrade

When updating the local daemon from `0.19.1` to `0.20.1`+:

- **Fast workspace switcher (`#12116`, `Ctrl+Tab` / `Alt+\``):** Retire `paseo-switcher` (`tomgrin10/switcher`) once on `0.20+`.
- **Plugin keyboard shortcuts API (`#12122`):** Use Paseo's native shortcut registration with collision warnings and Command Center badges instead of raw DOM `keydown` listeners (`native-sidechat`, `native-chat-ux`, `native-image-studio`).
- **Command Center sub-lists (`#12115`):** Lean on built-in models, profiles, files, and themes pickers instead of duplicating them.
- **Native LaTeX math rendering (`#11966`):** Do not add custom math renderers.

## Official Paseo `0.19.x` APIs relied on

- Plugin registration & IPC: `defineRpc`, `defineSubscription`, `defineSettings`, `defineAttachmentSource`, `defineAgentTool`, `client.composers`, `composer.addAttachment`, `composer.removeAttachment`.
- Layout & UI: `client.workspaceLayout(workspaceId).open(...)`, `addFilePanel`, `addTimelineRenderer`, `addTimelineTransformer`, `addSidebarHeaderItem`, `addSidebarFooterItem`, `addWorkspacePanel`, `addAgentPanel`, `addSettingsScreen`, `addCommandCenterItem`.
- Nested permissions & orchestration: `agent.permission.before`, `agent.permission.after`, `PluginHookAgent.parentAgentId`, `paseo.agents.ref(id).respondToPermission(...)`.

## Isolated DOM contracts (when Paseo has no API yet)

Paseo `0.19.1` does not expose a native plugin API for two desktop/web surfaces:

1. Chat text selection coordinates and toolbar hooks (`native-chat-ux`, `better-paseo` markdown compatibility).
2. Injecting pasted raster images into the active composer input (`textarea[data-composer-input]`) and clicking/reading native attachment lightboxes (`[data-testid="attachment-lightbox"]`).

Rules whenever a plugin needs DOM selectors:

- Keep all selectors and DOM event helpers inside one file: `plugins/<slug>/client/dom-contract.ts`.
- Guard initialization with `Platform.OS === "web" && typeof document !== "undefined"`.
- Add the selector and the Paseo version it was verified on to the table below.

| Plugin                             | File | Selectors used | Verified Paseo |
| ---------------------------------- | ---- | -------------- | -------------- |
| _(none yet, added in Sprints 2-3)_ | -    | -              | `0.19.1`       |
