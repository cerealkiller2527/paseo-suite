# Testing and QA Guide

Adopted from `getpaseo/paseo/docs/testing.md` and `getpaseo/paseo/docs/qa.md`.

## Automated testing rules

- **Work in vertical slices:** write tests alongside each real behavior slice (test -> code -> test -> code), rather than mocking imaginary behavior up front.
- **Test behavior, not implementation details:** assert what the caller, UI state, or RPC output actually observes.
- **Keep tests deterministic:** inject clocks, subprocess runners, or temp directories rather than sleeping on real timers or calling unstable live endpoints during `npm test`. No weak `toBeTruthy()` checks where exact values can be asserted.
- **Boundary checks are mandatory:** every plugin test suite verifies `shared/` Zod schemas reject bad input and checks client/server import boundaries (`scripts/check-paseo-rubric.mjs`).

## Fallible actions in the UI

Any user button, form submit, or RPC call that can fail must show all three states directly inside Paseo's UI:

1. **Pending:** disable duplicate clicks and show subtle progress.
2. **Success:** update the visible state cleanly (or show `useToast().show(...)` when the change happens off-screen).
3. **Failure:** display an actionable inline error message (`statusDanger`) or `toast.error(...)` with a retry path. Console logs alone do not count as error handling.

## Paseo PR QA checklist

Before merging any feature or bugfix PR, the PR description must answer these four questions with concrete command output:

1. **Does it work well?** Verified on the live Paseo desktop/web host via `scripts/qa-mount.sh` and tested against light and dark themes.
2. **Does it regress anything else?** Adjacent Paseo surfaces (sidebar, composer, tabs, timeline) checked for layout shift or broken shortcuts.
3. **Was it tested on every platform it affects?** Mobile guard paths verified (`Platform.OS !== "web"`) even when a feature is desktop/web only, and mobile renderers checked when supported on iOS/Android.
4. **Is there real automated coverage?** Paste exact passing output from `npm run check` (`sync:kit:check`, `check:rubric`, `lint`, `format:check`, `typecheck`, `vitest run`).
