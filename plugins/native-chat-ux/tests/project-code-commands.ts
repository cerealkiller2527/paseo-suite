// Each of these runs code from the workspace, so none is auto-approved.
export const PROJECT_CODE_COMMANDS = [
  "npm test",
  "npm test -- --run",
  "npm run test",
  "npm run check",
  "npm run lint",
  "npm run typecheck",
  "npx vitest run tests/a.test.ts",
  "npx tsc --noEmit",
  "pytest -q",
  "cargo test --lib",
  "go test ./...",
  "go test -v -race -count=1 ./pkg/...",
  "pytest -k smoke",
  "cargo test --workspace -- --nocapture",
  "npx vitest run src/a.test.ts",
];
