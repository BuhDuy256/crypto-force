# Task 15: Strategy Engine and Library UI review

Read this file to inspect the UI findings, coverage, visual proposals, and audit limits.

**Status: Done (audit).** Product files did not change. Proposals await design approval.
The reviewed build is `bb970aa` on `feat/strategy-backtest`. The phase tracker still records Phase 1c as Pending.
The product owner approved a second HTTP review server on 2026-11-30 by asking the audit to continue.

## Findings

All findings remain Open. Priority awaits the product owner. Severity uses the task scale.
The [evidence index](evidence/task-15/README.md) lists every capture and distinguishes inspected images from captures only.

| ID      | Route     | Viewport           | State                       | Screenshot                                                                                                                                     | Observation                                                                                           | User impact                                                            | Severity           | Proposed change                                                                         | Verification                                                                          |
| ------- | --------- | ------------------ | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| UI15-01 | /strategy | 390x844            | Long preview with JSON open | [Current](evidence/task-15/strategy-long-preview-390x844-full.png)                                                                             | The full-page image is 740 pixels wide for a 390-pixel viewport.                                      | Rules and the complete save area extend outside the viewport.          | High               | Constrain grid children. Keep JSON scroll inside its panel. See proposal A.             | Repeat the same state at all sizes. Check page width and Save visibility.             |
| UI15-02 | /library  | 390x844, 1440x900  | Delete after a long rename  | [Mobile](evidence/task-15/library-delete-dialog-390x844-viewport.png), [desktop](evidence/task-15/library-delete-dialog-1440x900-viewport.png) | The continuous name extends beyond the dialog panel. Mobile text exits the viewport.                  | The deletion target cannot be read inside the dialog.                  | Medium             | Wrap the full name and explanation. Keep both actions inside the panel. See proposal B. | Repeat the recorded rename. Check containment at all sizes.                           |
| UI15-03 | /strategy | 1366x768, 1440x900 | Default and preview         | [Default](evidence/task-15/strategy-default-1366x768-viewport.png), [preview](evidence/task-15/strategy-long-preview-1440x900-full.png)        | Validation occupies another row under Input. The default preview column leaves a large gap beside it. | Reviewing rules and saving requires extra page travel.                 | Medium             | Group validation and Save after Preview in the review column. See proposal A.           | Compare the same states at both desktop sizes.                                        |
| UI15-04 | /strategy | All three sizes    | Keyboard input tabs         | [Current](evidence/task-15/strategy-keyboard-tab-390x844-viewport.png)                                                                         | ArrowRight leaves Describe it selected. The prototype supports arrow navigation.                      | Users cannot switch these tabs with the prototype keyboard shortcut.   | Medium, parity gap | Retain Tab access and restore arrow navigation.                                         | Focus Describe it. Press ArrowRight. Check selection and focus on Import from a link. |
| UI15-05 | /library  | All three sizes    | Drawer closes with Escape   | [Current](evidence/task-15/library-keyboard-return-390x844-viewport.png)                                                                       | The next Tab focuses Skip to main content.                                                            | Keyboard users restart navigation instead of continuing from the item. | Medium             | Return focus to the invoking item after close.                                          | Focus an item, press Enter and Escape, then inspect focus and the next Tab.           |

The long preview uses this sentence 15 times: `Buy when RSI is below 30. Exit when RSI exceeds 70. Stop loss 2%. `
Open Show checks and Show JSON. Add `LongStrategyTag`.
The URL preview uses `https://medium.com/example/strategy`. URL validation submits an empty input.
Set Name to `RSI_Bollinger_Bands_Long_Strategy_With_A_Detailed_Trading_Name`.
For the delete finding, rename the first Library item to that string.
The input stores the first 60 characters: `RSI_Bollinger_Bands_Long_Strategy_With_A_Detailed_Trading_Na`.
The audit opened Delete, used Escape, then deleted and restored the item with Undo.

## Coverage

Reviewed means visual inspection and the recorded interactions occurred. It does not mean the UI has no defect.

| Area                                        | 1366x768 | 1440x900 | 390x844  | Evidence and interactions                                                                                                                                                    |
| ------------------------------------------- | -------- | -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Describe, URL, preview, validation and save | Reviewed | Reviewed | Reviewed | Default, long preview, empty URL validation, URL preview and save captures. Save through Enter succeeded at each size.                                                       |
| Long prompt and restored draft              | Reviewed | Reviewed | Reviewed | 990-character prompt, long name and tags. Reload, Keep and Discard succeeded at each size.                                                                                   |
| Library items, search and filter            | Reviewed | Reviewed | Reviewed | Mixed seeded items, Composites filter, no-match search and empty list. Filter and search repeated at each size.                                                              |
| Drawer, rename, delete and Undo             | Reviewed | Reviewed | Reviewed | Drawer and long-name dialog captures. Enter, Escape, rename, delete and Undo repeated at each size.                                                                          |
| Loading, empty, error and Retry             | Reviewed | Reviewed | Reviewed | Library request gate, empty response and 500. Preview request gate and 500. Retry reached empty Library and the existing preview fixture.                                    |
| Workspace shell and keyboard                | Reviewed | Reviewed | Reviewed | Active Strategy Engine location, Library breadcrumb, page margins, visible tab/textarea focus and drawer return focus. Mobile Menu opened with Enter and closed with Escape. |

The input textarea showed a solid outline after Tab.
The initial audit reported one successful drawer focus return. The repeated checks found the restart behavior in the finding table.
No statement here certifies every keyboard path.

## Proposals

These diagrams show Proposed arrangements. They need design approval before product edits.

### Proposal A: Group review and save

Current evidence: [desktop preview](evidence/task-15/strategy-long-preview-1440x900-full.png) and [mobile overflow](evidence/task-15/strategy-long-preview-390x844-full.png).

```text
Proposed desktop
+----------------------+--------------------------------+
| Input                | Rules and assumptions          |
| Describe / URL       | JSON with internal scroll      |
| Preview action       +--------------------------------+
|                      | Validation, name, tags, source |
|                      | Save strategy                  |
+----------------------+--------------------------------+
| Recent library items                                  |
+-------------------------------------------------------+

Proposed mobile
+----------------------------------+
| Input and Preview action         |
+----------------------------------+
| Rules and assumptions            |
| JSON with internal scroll        |
+----------------------------------+
| Validation, name, tags and Save   |
+----------------------------------+
| Recent library items             |
+----------------------------------+
```

Retain a narrower input column and wider review column on desktop. Align their top edges.
Group Save after the reviewed rules. Constrain columns and JSON to their available width.
Keep mobile content inside the page margins.
Keep every recent-library field. Its horizontal table scroll is an observed tradeoff, not another reported defect.

### Proposal B: Contain the delete target

Current evidence: [mobile dialog](evidence/task-15/library-delete-dialog-390x844-viewport.png).

```text
Proposed dialog
+----------------------------------+
| Delete strategy?           Close |
| Full target name                 |
| wraps inside this panel          |
| Explanation wraps here           |
| Cancel                           |
| Delete                           |
+----------------------------------+
```

Place the full target name above the explanation. Permit breaks inside continuous names.
Keep the actions within the panel. Preserve Cancel, Escape, Delete and Undo.

## Commands

Git Bash used `/c/dev_env/nvm/v22.23.5` in its process PATH. No tool installation occurred.

| Command or operation                                           | Result                                                                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `node --version`, `pnpm --version`, `playwright-cli --version` | Exit 0: 22.23.5, 9.15.9 and 0.1.24.                                                                                 |
| MSW web server                                                 | Port 5190, VITE_API_MOCKING=true, cache node_modules/.vite-ui-review, proxy http://127.0.0.1:1.                     |
| Approved HTTP web server                                       | Port 5191, VITE_API_MOCKING=false, cache node_modules/.vite-ui-review-http, same proxy.                             |
| Server reuse check                                             | Process command lines point to this repository. Served entry modules expose the expected MSW flags and cache paths. |
| `playwright-cli run-code`                                      | Auth double, interactions, request gates, response fixtures and screenshots through the existing browser CLI.       |
| `playwright-cli resize` and `snapshot`                         | All six required commands ran at the three task sizes.                                                              |
| Browser checks                                                 | Save, Keep/Discard, Library rename/delete/Undo succeeded at each size. Keyboard observations appear above.          |
| HTTP state checks                                              | Loading, empty and 500 states appeared on port 5191. Library and preview Retry succeeded.                           |
| STE lint                                                       | Exit 0 for the report and evidence index. Zero hard findings. Vietnamese changelog lint passed.                     |
| Prettier                                                       | All changed audit documents use the repository format.                                                              |
| `pnpm check:docs`                                              | Exit 1 after resumption: exactly 28 findings in the accepted baseline folder. No new finding.                       |

Two browser automation locators needed revision: an ambiguous save-toast expression and the no-match text.
The first audit used a blocked service-worker context against the MSW server. It showed a blank shell.
The approved second server resolved that environment blocker. No product workaround was applied.
Independent review of the initial report found one phase-status error. The report now uses the recorded tracker state.
The final independent review found two Low documentation issues: missing URL data and an old partial-report label.
The report now gives the tested URL. The tracker link uses the final report label.

## Limitations

The task session is an Auth double. Default and successful flows use MSW on port 5190.
Exceptional states use the existing `states.spec.ts` responses on port 5191, with service workers blocked.
Overrides include session, active run null, strategies gate/empty/500, and preview gate/500/retry fixture.
The audit cleared the temporary strategies and preview handlers after these checks.
Intentional 500 responses produce expected resource errors. They do not prove a production service failure.
The original unauthenticated landing request produced 502 before the session double.
Default authenticated route checks reported zero console errors, with development warnings.

This audit does not test real Auth, durable persistence, engine results, screen readers or measured color contrast.
No WCAG conformance claim appears here.
Some older images contain transitions or toasts. The index retains them and labels the inspection scope.
All proposals and product fixes await design approval. Phase 1c is not Done.
