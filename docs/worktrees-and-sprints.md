# Worktrees, Live QA, and Sprints

## Git branches and Paseo worktrees

`/Users/madhavlodha/dev/paseo-suite` always stays checked out on `main`. Live Paseo installs point to `/Users/madhavlodha/dev/paseo-suite/plugins/<slug>` so daily work keeps running cleanly while features are built.

Every story gets its own isolated Paseo git worktree:

1. Create a worktree workspace from Paseo (`isolation: "worktree"`, `mode: "branch-off"`, `baseBranch: "main"`, branch `feat/<issue-number>-<slug>`).
2. Paseo copies `references/` via `.worktreeinclude` and runs `npm ci` via `paseo.json`.
3. Assign a Codex or Claude coding agent to that worktree, targeting one story issue (`Closes #<N>`).

## Cross-provider review and live QA gate

1. When `npm run check` passes inside the worktree, open a PR on `cerealkiller2527/paseo-suite`.
2. An agent on the other provider (Claude reviews Codex work; Codex reviews Claude work) runs the 5-question anti-bloat review from `docs/codebase-standard.md` plus `docs/testing-and-qa.md` checks.
3. Once CI and peer review are green, mount just that plugin in live Paseo for Madhav's QA:
   ```bash
   ./scripts/qa-mount.sh <plugin-id> <worktree-path>
   ```
4. If changes are needed, restore `main` in 1 second without losing work:
   ```bash
   ./scripts/qa-restore.sh <plugin-id>
   ```
5. Once Madhav approves, merge with rebase/squash, delete the branch, pull `main`, run `./scripts/qa-restore.sh <plugin-id>`, and archive the Paseo worktree.

## Scrum workflow (GitHub Projects v2)

- **Pre-story upstream check:** Before opening a sprint or worktree, run `gh api repos/getpaseo/paseo/releases/latest` and inspect `@getpaseo/plugin` `.d.ts` files so we prune anything Paseo now handles natively.
- **Project board:** `Paseo Suite Sprints` (fields: `Sprint`, `Points`, `Epic`).
- **Sprints:** `Sprint 0` through `Sprint 6`, each mapped to a GitHub Milestone.
- **Ceremonies:**
  - _Sprint Planning:_ Agree on Sprint Goal and move selected Backlog stories into `Sprint N`.
  - _Sprint Review:_ Demo each PR via `qa-mount.sh` and get Madhav's sign-off before merging/closing.
  - _Sprint Retro:_ Edit `docs/MASTER-PLAN.md` in place with lessons learned and updated priorities before starting `Sprint N+1`.
