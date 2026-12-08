# Ready and done

## Ready to start

- [ ] Issue has acceptance criteria
- [ ] [Research note](research.md) exists, if non-trivial
- [ ] Milestone is set

## Done

In this order:

- [ ] For bugs, a failing test was written first
- [ ] `npm run check` is green
- [ ] PR is under about 400 changed lines (split it otherwise)
- [ ] Independent Claude `/code-review` in a fresh context
- [ ] Review findings are fixed or filed as issues
- [ ] The lead live-tests in Paseo with `qa-mount.sh` and puts screenshots in the PR
- [ ] Madhav QAs
- [ ] Merge

Docs-only PRs skip the live test.

## Branches and worktrees

| Work    | Branch                |
| ------- | --------------------- |
| Feature | `feat/<issue>-<slug>` |
| Bug     | `fix/<issue>-<slug>`  |
| Docs    | `docs/<slug>`         |

- One story per worktree.
- Archive the worktree after merge.
