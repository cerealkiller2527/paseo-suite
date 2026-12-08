# Worktrees, Live QA, and Milestones

## Git branches and Paseo worktrees

`/Users/madhavlodha/dev/paseo-suite` always stays checked out on `main`. Live Paseo installs point to `/Users/madhavlodha/dev/paseo-suite/plugins/<slug>` so daily work keeps running cleanly while features are built.

Ready and done are defined in [`standards/definition-of-done.md`](standards/definition-of-done.md). This page is the how.

Every story gets its own worktree:

1. Check the issue is ready: acceptance criteria, research note, milestone.
2. Create a worktree workspace from Paseo (`isolation: "worktree"`, `mode: "branch-off"`, `baseBranch: "main"`, branch `feat/<issue>-<slug>`, `fix/<issue>-<slug>`, or `docs/<slug>`).
3. Paseo copies `references/` via `.worktreeinclude` and runs `npm ci` via `paseo.json`.
4. Assign one coding agent to that worktree and one story (`Closes #<N>`).

## Review and live QA

1. For bugs, write the failing test first.
2. When `npm run check` passes, open a PR on `cerealkiller2527/paseo-suite`. Keep it under about 400 changed lines.
3. Get an independent review in a fresh context: Claude `/code-review`, plus the checklist in `codebase-standard.md` and `testing-and-qa.md`. Fix the findings or file them as issues.
4. The lead mounts the plugin in live Paseo, tests it, and adds screenshots to the PR:
   ```bash
   ./scripts/qa-mount.sh <plugin-id> <worktree-path>
   ```
5. Madhav QAs.
6. To go back to `main` without losing work:
   ```bash
   ./scripts/qa-restore.sh <plugin-id>
   ```
7. After approval, merge (rebase or squash), delete the branch, pull `main`, run `qa-restore.sh`, and archive the worktree.

## Milestones

- Work is grouped into GitHub milestones M1 to M5 (see `MASTER-PLAN.md`).
- Before starting a milestone or story, run `gh api repos/getpaseo/paseo/releases/latest` and check the `@getpaseo/plugin` types, so we drop anything Paseo now does itself.
- When a milestone ships, update `MASTER-PLAN.md` in place.
