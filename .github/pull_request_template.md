## Summary

Closes #

## Paseo QA Checklist

1. **Does it work well?**
   - Tested live in Paseo via `./scripts/qa-mount.sh <plugin> <worktree>` on light and dark themes.
2. **Does it regress anything else?**
   - Adjacent sidebar, composer, tab, and timeline flows still work cleanly.
3. **Was it tested on every platform it affects?**
   - Desktop/web checked; mobile guards (`Platform.OS !== "web"`) verified.
4. **Is there real automated coverage?**
   - `npm run check` output pasted below.

## Anti-Bloat & Standards Check

- [ ] No unused helpers, wrappers, or runtime `dependencies` in `plugins/*/package.json`
- [ ] Plain human comments and concise commits (no AI boilerplate)

## Done Checklist

See `docs/standards/definition-of-done.md`.

- [ ] Bugs: failing test written first
- [ ] `npm run check` green
- [ ] Under about 400 changed lines
- [ ] Independent `/code-review` in a fresh context, findings fixed or filed
- [ ] Lead live-tested in Paseo, screenshots attached
- [ ] Madhav QA sign-off
