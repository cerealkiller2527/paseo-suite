# Paseo Compatibility

- **Target Paseo daemon:** `0.19.1` (requirements floor `>=0.19.0`)
- **Pinned SDK package:** `@getpaseo/plugin@0.19.1`
- **Upstream check:** `.github/workflows/paseo-upstream-watch.yml` checks daily whether `@getpaseo/plugin` published a newer version on npm and opens a `paseo-compat` tracking issue.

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

| Plugin | File | Selectors used | Verified Paseo |
| --- | --- | --- | --- |
| _(none yet, added in Sprints 2-3)_ | - | - | `0.19.1` |
