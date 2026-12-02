# Task 16: Composite Builder UI review

Read this file to inspect the Composite Builder audit, evidence, proposals, and limits.

**Status: Done (audit).** Product fixes need design approval.
The baseline is `12c9802`. [The evidence index](evidence/task-16/README.md) links the viewport and full-page captures.

## Findings

All findings remain Open. Priority awaits the product owner.

| ID      | Route      | Viewport           | State                         | Screenshot                                                                                                                             | Observation                                                                                                     | User impact                                                              | Severity               | Proposed change                                                          | Verification                                                                                            |
| ------- | ---------- | ------------------ | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------- |
| UI16-01 | /composite | 390x844            | Expanded weights, four blocks | [Current](evidence/task-16/composite-weights-four-390x844-full.png)                                                                    | Numeric weights and Signal are outside the initially visible table area.                                        | Adjusting a slider and reading its value requires horizontal scrolling.  | Medium                 | Stack the existing fields per block on mobile. See proposal A.           | Check two and four blocks. Each slider, value and signal must remain readable together.                 |
| UI16-02 | /composite | 1366x768, 1440x900 | Default and expanded weights  | [Default](evidence/task-16/composite-default-1366x768-full.png), [expanded](evidence/task-16/composite-weights-four-1440x900-full.png) | Six full-width block rows precede settings, snapshot and actions. Actions lie below the first viewport.         | Users scroll past broad rows to reach Save and Backtest.                 | Medium                 | Use two desktop columns for selection and configuration. See proposal B. | Compare the same default and expanded states at both desktop sizes. Keep all six rows and both actions. |
| UI16-03 | /composite | 390x844            | Default and edit              | [Current](evidence/task-16/composite-default-390x844-full.png)                                                                         | Primary actions appear as short strips. The measured edit Save height is 20 pixels on mobile and 40 on desktop. | Action sizes differ from the nearby voting controls and desktop actions. | Low, Visual preference | Retain the existing desktop action height on mobile. See proposal A.     | Measure Save and Backtest after mobile reflow. Check that both labels fit.                              |

The numeric heights come from browser bounding boxes. They are not a standards threshold.
No finding claims a WCAG or measured contrast failure.
The illustrative score stays +0.62 when selections change. Its label states that it does not recalculate.

## Coverage

| Area                   | 1366x768 | 1440x900 | 390x844  | Recorded checks                                                                                      |
| ---------------------- | -------- | -------- | -------- | ---------------------------------------------------------------------------------------------------- |
| Blocks and voting      | Reviewed | Reviewed | Reviewed | Four supported controls, disabled SMC/Wyckoff, all three Quick picks, Majority vote and Weighted.    |
| Weights and validation | Reviewed | Reviewed | Reviewed | Collapsed, two/three/four rows, labels and values, Home/End, zero total, empty selection.            |
| Save and edit          | Reviewed | Reviewed | Reviewed | New save through Enter, edit banner, dirty Stop editing, Escape, Keep editing and Discard changes.   |
| Draft recovery         | Reviewed | Reviewed | Reviewed | Seeded edit reload, Keep retains Bollinger, Discard restores saved Support/Resistance.               |
| Backtest handoff       | Reviewed | Reviewed | Reviewed | Unsaved settings reach Backtest with the current-settings source notice. No run starts in this task. |
| Signal snapshot        | Reviewed | Reviewed | Reviewed | Illustrative label, +0.62, LONG, scale labels and mobile fit.                                        |
| Exceptional states     | Reviewed | Reviewed | Reviewed | Edit request gate, 500 response, missing edit after Retry, and new Builder with an empty Library.    |

Majority vote hides sliders. End sets the MA slider to 1. SMC and Wyckoff remain disabled.
A zero total shows `Weighted vote needs a weight above zero.`
No selected block shows the existing minimum-selection toast instead of saving.
The dirty dialog keeps Tab inside its controls. Escape closes it.
The next Tab then focuses Skip to main content at all sizes.
This repeats the shared focus issue recorded in [the Library audit](task-15-strategy-library-ui-review.md).
It is not counted as another unique issue here.

Long content uses the four selected blocks, full indicator labels and the edit/recovery banners.
A separate blank Builder screen is Not applicable. An empty Library still permits a new composite.

## Proposals

These diagrams show Proposed arrangements. They preserve the current features and visual palette.

### Proposal A: Mobile weights and actions

Current evidence: [four weights](evidence/task-16/composite-weights-four-390x844-full.png) and [actions](evidence/task-16/composite-default-390x844-full.png).

```text
Proposed mobile weight row
+----------------------------------+
| Full indicator label      Signal |
| Slider                     Value |
+----------------------------------+
| Next indicator                   |
+----------------------------------+
| Illustrative snapshot            |
+----------------------------------+
| Save composite                   |
| Backtest now                     |
+----------------------------------+
```

Align each value with its slider. Put Signal beside the block label.
Keep both actions at the existing desktop action height.
Preserve keyboard labels, slider ranges and voting behavior.

### Proposal B: Desktop grouping

Current evidence: [desktop default](evidence/task-16/composite-default-1440x900-full.png).

```text
Proposed desktop
+------------------------+-----------------------------+
| Building blocks        | Quick picks and vote method |
| Supported rows         | Weights and numeric values  |
| Unsupported rows       +-----------------------------+
|                        | Illustrative signal snapshot |
|                        +-----------------------------+
|                        | Save       Backtest now      |
+------------------------+-----------------------------+
```

Give selection and configuration separate columns with aligned top edges.
Keep all supported and unsupported rows visible in their group.
Keep the illustrative label adjacent to the score.
Keep the existing mobile sequence, with the adaptive rows in proposal A.

## Commands

| Command or operation                   | Result                                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime commands                       | Node 22.23.5, pnpm 9.15.9, playwright-cli 0.1.24, verified during Task 15.                                                                      |
| Initial review servers                 | MSW 5190 and HTTP 5191. The product owner approved the separate HTTP path.                                                                      |
| Isolated baseline                      | Detached checkout in Temp at 12c9802. `git diff --exit-code -- apps/web` exited 0.                                                              |
| Final capture servers                  | MSW 5192 and HTTP 5193 from that checkout, with separate Vite caches. Proxy remains http://127.0.0.1:1.                                         |
| `playwright-cli run-code`              | Interactions and permanent screenshots at the three required sizes.                                                                             |
| `playwright-cli resize` and `snapshot` | The six required commands ran on the Composite route.                                                                                           |
| Browser lifecycle checks               | Save, dirty dialog, draft Keep/Discard and navigation succeeded at each size.                                                                   |
| HTTP fixtures                          | Existing strategies gate/empty/500 fixtures. The audit cleared the strategies handler afterward.                                                |
| Text checks                            | STE and Vietnamese changelog lint exit 0 with zero findings. Prettier check exits 0. check:docs exits 1 with exactly 28 baseline-only findings. |

The first draft attempt reloaded a newly saved MSW item. Reload reset the in-memory Library, so its edit ID disappeared.
The valid recovery checks instead used `cp-ma-rsi-sr`, which the seed restores after reload.
An early empty-selection attempt enumerated controls before hydration. That attempt saved the default selection.
The audit repeated it after waiting for the MA control. The valid result had zero selected blocks and did not save.
A review server later stopped responding. The audit did not treat the connection error as a UI defect.

Independent review found one Low report issue: the Commands row lacked the actual text-check results.
The row now gives those results. The reviewer found no other checklist issue.

## Limitations

Concurrent UI edits appeared in the main workspace during this task.
The audit preserved those edits and used a separate checkout for the retained screenshots.
The final captures use the same product baseline at ports 5192/5193.
Dependencies come from the existing installation through junctions. No package installation or product edit occurred.

The fixed auth double grants UI access. Successful flows use MSW. Exceptional states use controlled HTTP fixtures.
The report does not establish durable storage, real Auth, engine correctness, screen-reader behavior or full accessibility compliance.
Screenshots can include existing toasts. The index distinguishes inspected images from captures only.
The audit proposes presentation changes. It does not implement them or close Phase 1c.
