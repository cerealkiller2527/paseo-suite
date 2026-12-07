Sidechat lets you ask quick side questions and run focused side tasks alongside any Paseo agent without adding noise to the main conversation timeline.

Every new side thread reads a concise digest of recent turns from the active agent, then runs as a separate background agent in the same workspace. Ask mode (`/btw`) uses read-only or plan mode where the provider offers one, while Task mode (`/side`) runs in workspace mode for scoped helper edits or checks.

## Setup

Sidechat requires Paseo 0.19.0 or later and works with any provider enabled on the daemon.

## Capabilities and settings

- Sidechat panel in the workspace Explorer or main panes, accessible from the `/btw` and `/side` slash commands, the `Sidechat` composer pill, or the Command Center (`Open Sidechat`).
- Provider and model picker defaults to the active main agent and supports switching to any available provider on the daemon.
- Follow-up messages queue sequentially while a reply streams, with an explicit Stop button to interrupt an active turn.
- One-click **Insert to chat** quotes any side answer into the main agent's composer for review before sending, alongside a **Copy** action.
- Plugin settings control how many main-session turns are included in new thread digests (default 8), whether side threads attach as child agents (default enabled), and the default panel mode.
- Side thread metadata and history are stored locally under `$PASEO_HOME/plugin-data/native-sidechat/` (or `~/.paseo/plugin-data/native-sidechat/`).
