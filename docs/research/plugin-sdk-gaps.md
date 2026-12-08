# Plugin SDK gaps

Date: 2026-12-07. Paseo: latest release `v0.20.1`. SDK checked: `0.19.1` (pinned), compared with `0.20.1` from npm.

## Question

What does the SDK really give us for agent and workspace snapshots, text selection and attachments, file panels, and questions and permissions? A branch (#29) failed typecheck on `PluginAgentSnapshot`, `PluginWorkspaceSnapshot`, and `archivedAt`.

## What we looked at

Paths are under `node_modules/@getpaseo/`.

- `plugin/dist/index.d.ts`, `plugin/dist/contracts.d.ts`
- `plugin/dist/client/{index,contracts,client-state,composer,file}.d.ts`
- `plugin/dist/attachments.d.ts`, `plugin/dist/server/lifecycle.d.ts`
- `client/dist/index.d.ts`, `protocol/dist/{agent-types,messages}.d.ts`
- Upstream: [PR #5887](https://github.com/getpaseo/paseo/pull/5887), [PR #10485](https://github.com/getpaseo/paseo/pull/10485)

## What we found

### Snapshots

- `PluginAgentSnapshot` and `PluginWorkspaceSnapshot` **do exist** in `0.19.1`. They are exported from `@getpaseo/plugin`, not from `@getpaseo/plugin/client` (`plugin/dist/index.d.ts`). The branch imported them from `/client`. Fix: change the import. #29 says they are not exported, which is only true for `/client`.
- Neither snapshot has `archivedAt` (`plugin/dist/contracts.d.ts`). The workspace one has `archivingAt`, which is a different field.
- `archivedAt` does exist on the daemon agent handle (`client/dist/index.d.ts`) and on some server hook payloads (`plugin/dist/server/lifecycle.d.ts`).
- We checked the import errors and both `archivedAt` errors with `tsc`.

### Selection and attachments

- `composer.addAttachment` works. An item is text only: `id`, `identifier`, `title`, `subtitle`, `url`, `text`, `resourceType` (`plugin/dist/attachments.d.ts`). No field for image bytes.
- `PluginClientContext` has no hook for selected chat text and no per-message action (`plugin/dist/client/contracts.d.ts`). The only `selection` in the composer types is the cursor inside the prompt box.
- `0.20.1` does not add one.

### File panels

- `addFilePanel` matches by extension or exact filename. The panel can read, write, watch, and get a URL for the file (`plugin/dist/client/{contracts,file}.d.ts`).
- Params include `lineStart` and `lineEnd`.
- No hook for "user clicked a file link". No folder matching.

### Questions and permissions

- Server hooks `agent.permission.before` and `agent.permission.after` exist. Paseo does not wait for them and they return nothing (`plugin/dist/server/lifecycle.d.ts`).
- A question is a permission request with `kind: "question"` (`protocol/dist/agent-types.d.ts`).
- A plugin can answer with `respondToPermission` (`client/dist/index.d.ts`).
- No client API to change or replace Paseo's own question card.

### Moving agents

- No call moves an agent to another workspace. The update request only takes `name` and `labels` (`protocol/dist/messages.d.ts`), same in `0.20.1`.

### New in 0.20.1

Actions and keybindings, composer pill items, panel params, and `tab.setTitle`. None of them close the gaps above.

## Options

| Option                        | Good                  | Bad                           |
| ----------------------------- | --------------------- | ----------------------------- |
| Use what the SDK has          | No breakage           | Some features stay impossible |
| DOM code in `dom-contract.ts` | Gets selection on web | Breaks on updates, web only   |
| Propose changes upstream      | Fixes it properly     | Slow, may be declined         |

## Pick

Use the SDK where it works. Use DOM code only for text selection and image paste. Propose the rest upstream.

## Can a plugin do this cleanly, or does Paseo core need a change?

| Need                             | Plugin only?                        |
| -------------------------------- | ----------------------------------- |
| Snapshot types                   | Yes, import from `@getpaseo/plugin` |
| File panels                      | Yes                                 |
| Answer questions and permissions | Yes                                 |
| Persistent question cards        | Partly, with our own tray           |
| Chat text selection              | No                                  |
| Image attachments                | Not found in the types, not tested  |
| File link routing                | No                                  |
| Move an agent                    | No                                  |

The "no" and partial rows are in [`docs/upstream.md`](../upstream.md).
