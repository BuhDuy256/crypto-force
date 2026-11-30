# Task 15: Strategy Engine and Library UI review

Read this file to audit the running UI and propose refinements without product edits.

**Read first:**

- [Global Constraints](../README.md#global-constraints) and [Phase 1c Scope and Execution](../README.md#phase-1c-scope-and-execution).
- `.agents/skills/ui-design-review/SKILL.md`.
- `.agents/skills/playwright-cli/SKILL.md`.
- `.agents/skills/review-change/SKILL.md`.
- `.agents/skills/commit-push/SKILL.md`.
- `.agents/skills/asd-ste100/SKILL.md`.
- `docs/conventions/docs.md` and `LESSONS.md`.
- `apps/web/playwright.strategy-backtest.config.ts`.
- `apps/web/e2e/strategy-backtest/flows.spec.ts` (lines 1-55, auth and MSW setup).
- `apps/web/e2e/strategy-backtest/states.spec.ts` (HTTP state fixtures).
- `docs/design/prototype/screens/Strategy.dc.html` (rendered markup and interaction handlers, not requirement documents).
- `docs/design/prototype/screens/Library.dc.html` (rendered markup and interaction handlers, not requirement documents).
- `docs/design/prototype/screens/AppHeader.dc.html` (rendered markup and interaction handlers, not requirement documents).

**Files:**

- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md` (Task 15 status and report link only).
- Change: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-15-strategy-library-ui-review.md` (checkboxes only).
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-15-strategy-library-ui-review.md`.
- Create or update: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md` (report index).
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/evidence/task-15/README.md` (evidence index).
- Create: `docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/evidence/task-15/*.png` (screenshots and annotated proposals).
- Change: `CHANGELOG.md` (commit-push summary only).

**Interfaces:**

- Reads the running app at `http://localhost:5190` with MSW enabled.
- Routes: `/strategy`, `/library`.
- Produces a report with Findings, Coverage, Proposals, Commands, and Limitations sections.
- Produces no function, schema, component, endpoint, test, or runtime configuration.

**STOP when:**

- Phase 1b is not Done.
- A command differs from Expected. The document baseline exception below is an expected result.
- A file or feature differs from the task description.
- The task needs an unspecified decision.
- The same step fails twice.
- A required route or state cannot be reached without product changes.

**Forbidden:**

- Change a file outside Files. Never edit product code, fixtures, tests, or prototype files.
- Delete, skip, or weaken a test or check.
- Add lint-disable directives, `@ts-expect-error`, or comments to bypass checks.
- Write temporary implementations or throwaway tests to discover expected results.
- Infer expected behavior from product output. Compare it with approved decisions and prototype code.
- Apply proposed CSS or DOM changes to the app before design approval.
- Install tools, stop unrelated services, or expand the audit to unrelated routes.
- Commit or push before verification and independent review.

- [x] **Step 1: Establish the browser session**

Run from the repository root in Git Bash:

```bash
node --version
pnpm --version
playwright-cli --version
WEB_PORT=5190 VITE_API_MOCKING=true API_PROXY_TARGET=http://127.0.0.1:1 VITE_CACHE_DIR=node_modules/.vite-ui-review pnpm --filter @crypto-force/web dev
```

Expected: Node >=22.22, pnpm 9, and an available browser CLI.
The foreground server command stays running and prints the local URL on port 5190.
Use a managed terminal session for that command. Do not wait for a server exit code.
Reuse an existing review server only after checking its command and environment match these values.
Do not reuse an unrelated service on port 5190.

Run `playwright-cli open http://localhost:5190` in another terminal session.
Expected: a browser session opens. Expect sign-in redirection before session setup.
Use the following browser automation to provide the same fixed auth double as the MSW flow suite.
This double provides access to UI review. It does not prove Auth behavior.

```bash
playwright-cli run-code 'async page => {
  await page.context().route("**/api/auth/get-session", route => route.fulfill({ json: {
    session: { id: "strategy-session", userId: "strategy-user", expiresAt: "2099-01-01T00:00:00Z", token: "test" },
    user: { id: "strategy-user", name: "Strategy Reader", email: "strategy@example.test", emailVerified: true, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }
  } }));
  await page.goto("http://localhost:5190/strategy");
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}'
```

Expected: the route opens with an active MSW controller. Browser or network errors are FAIL.
Use only browser automation and the existing HTTP fixtures to expose review states.
Do not save a new driver or test file.

- [x] **Step 2: Capture and inspect the review matrix**

| Area             | Required coverage                                                                                         |
| ---------------- | --------------------------------------------------------------------------------------------------------- |
| Strategy Engine  | Describe and URL modes, preview, validation, save area, long prompt, and restored draft                   |
| Strategy Library | Mixed item types, search/filter, long names/tags, empty/no-match states, drawer, rename, delete, and undo |
| Shared workspace | Header, active location, breadcrumbs, content width, consistent page margins, and keyboard entry          |

Run these commands for the three review sizes:

```bash
playwright-cli resize 1366 768
playwright-cli snapshot
playwright-cli resize 1440 900
playwright-cli snapshot
playwright-cli resize 390 844
playwright-cli snapshot
```

Expected: each resize and snapshot succeeds. Rendered layout defects become findings, not command failures.
At each size, inspect default, long-content, loading, empty, error, and dialog states that exist for this task.
Use the existing states.spec.ts response fixtures for loading, empty, and error interception.
Never replace the MSW data path for default and successful user flows.
Record each browser override in the report. Clear overrides before checking another state.
Use keyboard navigation to check focus order, visible focus, dialog dismissal, and return focus.
Inspect each saved screenshot visually before making a finding.

Save viewport and full-page images with this permanent naming rule:
`docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/evidence/task-15/<route>-<state>-<width>x<height>-<viewport|full>.png`.
Use the route name without its leading slash. Use lowercase kebab-case state names.
Use `playwright-cli run-code` with `page.screenshot({ path, fullPage })` for these exact paths.
Each capture must record route, data setup, zoom, and viewport in the evidence index.
Wait for the relevant visible state, not a fixed delay.

- [x] **Step 3: Record findings and visual proposals**

Use this finding format:
`ID | Route | Viewport | State | Screenshot | Observation | User impact | Severity | Proposed change | Verification`.
Use IDs `UI15-01`, `UI15-02`, and successive numbers.
Do not claim a defect from a personal preference alone.

| Signal                                            | Action                                                       |
| ------------------------------------------------- | ------------------------------------------------------------ |
| A core action is hidden, clipped, or inaccessible | Record High with the blocked action and screenshot           |
| Alignment, spacing, or density impairs reading    | Record Medium with the affected content and visible evidence |
| Aesthetic preference without observed obstruction | Record Low and label it Visual preference                    |
| The prototype feature is missing                  | Record a parity gap. Keep it in expected scope               |
| A standard criterion is relevant                  | Check its primary source before citing it                    |
| A review state does not apply                     | Record Not applicable with a reason                          |
| No row matches                                    | Add the item to the report. Do not change it                 |

For each layout proposal, show current evidence next to an annotated image or diagram of the intended arrangement.
Name the changed proportions, grouping, alignment, and action placement.
Keep the proposal separate from current evidence. Label it Proposed, not Implemented.
Do not manufacture a new brand direction or add features.
All proposals remain subject to product-owner design approval.

- [x] **Step 4: Check evidence and documents**

Create the evidence index and report. Link every screenshot from the evidence index.
Link the evidence index from the report. Link the report from the reports index and implementation README.
The first paragraph after each H1 states the file purpose.
Record every matrix cell as Reviewed, Not applicable, or Blocked.
Reviewed requires visual inspection and the stated interaction checks.
Any Blocked cell prevents task completion.
An audit can be Done with UI findings. It cannot mark those findings fixed.

Run:

```bash
uv run python -I .agents/skills/asd-ste100/scripts/ste-lint.py docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-15-strategy-library-ui-review.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/evidence/task-15/README.md
pnpm exec prettier --ignore-path /dev/null --check docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/task-15-strategy-library-ui-review.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/evidence/task-15/README.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/README.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/reports/README.md docs/build/01-prototype-to-implementation/strategy-backtest/implementation/plan/task-15-strategy-library-ui-review.md
pnpm check:docs
```

Expected: STE and Prettier exit 0.
For check:docs, accept exit 0 without findings.
Also accept exit 1 with exactly 28 findings, all under `docs/knowledge/261125-market-data-deep-dive/self-resolve/`.
STOP for another count, another path, or a finding in changed files.
Record baseline document errors as unresolved. Do not call the full document check passed.
Do not run product tests or typecheck for report-only changes.

- [x] **Step 5: Review, report, commit, and STOP**

Invoke `$review-change` with the report diff, standards, commands, and screenshot evidence.
Use a new reviewer without inherited context. Do not edit files during review.
Fix findings within Files. STOP for findings outside Files.
Mark this task Done only after evidence coverage and document checks meet Expected.
Record commands, exit codes, browser overrides, review findings, and limitations in the report.
Update the task checkboxes and both report links. Repeat affected document checks.
Invoke `$commit-push`. Include only reviewed task files and evidence.
Update CHANGELOG through that skill. Keep it below 50 lines.
Report the commit ID and push result in the response.
STOP for report and design approval. Do not implement visual changes or mark Phase 1c Done.
