# Upstream asks

Things a plugin can't do well. We should propose them to [`getpaseo/paseo`](https://github.com/getpaseo/paseo).

Status: `idea` (nothing filed), `discussed` (thread exists), `PR open`. Some links are other people's work, so check them before filing anything new. Last checked 2026-12-07 on `v0.20.1`.

| Ask                                        | Why                                                        | Status  | Link                                                                                                                                      |
| ------------------------------------------ | ---------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Move a live agent between workspaces       | No API. We hit this on 2026-12-07.                         | PR open | [#5887](https://github.com/getpaseo/paseo/pull/5887) (moves the tab, agent keeps its directory)                                           |
| Official text selection and attachment API | We rely on DOM selectors in `dom-contract.ts`              | PR open | [#10485](https://github.com/getpaseo/paseo/pull/10485) (iOS only), [discussion #7566](https://github.com/getpaseo/paseo/discussions/7566) |
| Persistent question cards                  | Plugins can't change the native card, so we keep a 2nd one | idea    | -                                                                                                                                         |
| Image attachments from a plugin            | Attachment items are text only                             | idea    | -                                                                                                                                         |
| Hook for clicked file and folder links     | Needed for the link router (#16)                           | idea    | -                                                                                                                                         |
| Export `Button` to plugins                 | Plugins hand-style `Pressable`, which core's design bans   | idea    | -                                                                                                                                         |
