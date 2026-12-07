Sidechat lets you ask quick side questions and run focused side tasks alongside any Paseo agent without adding noise to the main conversation timeline.

Every new side thread reads a bounded digest of recent turns from the active agent, then runs as a separate background agent in the same workspace. Ask mode (`/btw`) uses read-only or plan mode where the provider offers one, while Task mode (`/side`) runs in workspace mode for scoped helper edits or checks.

## Setup

Sidechat requires Paseo 0.19.0 or later and works with any provider enabled on the daemon.

## Capabilities and settings

- Explorer or main-pane panel accessible from `/btw`, `/side`, the `Sidechat` composer pill, the Command Center (`Open Sidechat`), or cross-plugin reference intents.
- Thread selector pills in the panel header let you switch threads, start a new thread, or archive old threads cleanly.
- Attached reference chips carry quoted selections from other Paseo surfaces above the prompt input without pasting raw blocks into the text box.
- Provider and model picker defaults to the active main agent and supports switching to any available provider on the daemon.
- Follow-up messages execute in strict FIFO order while a reply streams, with web keyboard shortcuts (`Enter` to send, `Shift+Enter` for newline, `Escape` to stop or clear) and a dedicated Stop button.
- One-click **Quote to chat** inserts a side answer into the main agent's composer for review before sending, alongside a **Copy** action.
- Plugin settings control how many main-session turns are included in new thread digests (default 8), whether side threads attach as child agents (default enabled), and the default panel mode.
- Side thread metadata and history are stored locally under `$PASEO_HOME/plugin-data/native-sidechat/` (or `~/.paseo/plugin-data/native-sidechat/`).
