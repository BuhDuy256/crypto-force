# Task 17: Backtest UI review

Read this file to inspect the Backtest UI audit, evidence, proposals, and limits.

**Status: Audit complete. Delivery awaits document checks and independent review.**
The product baseline is `12c9802` in the detached review checkout.
[The evidence index](evidence/task-17/README.md) identifies each capture and its data setup.

## Findings

All findings remain Open. Priority awaits the product owner.
The first finding concerns behavior. Its proposed remedy needs separate product approval.

| ID      | Route                              | Viewport           | State                                | Screenshot                                                                                                                                                             | Observation                                                                                                         | User impact                                                                                   | Severity | Proposed change                                                                                                                 | Verification                                                                                                        |
| ------- | ---------------------------------- | ------------------ | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| UI17-01 | /backtest?strategy=st-e2e-contrast | All three sizes    | Saved strategy list returns 500      | [Success control](evidence/task-17/backtest-strategy-loaded-390x844-viewport.png), [error outcome](evidence/task-17/backtest-strategy-load-error-390x844-viewport.png) | The same URL selects E2E_Contrast on success but MA Crossover on 500. No load error appears. Run remains enabled.   | The requested strategy is unavailable. A user may run a different strategy without a warning. | High     | Keep the requested context. Show retrieval error and Retry before permitting a substitute. This behavior change needs approval. | Use the same ID with the existing success and 500 fixtures. Check selection, error visibility and Run availability. |
| UI17-02 | /backtest                          | 390x844            | Long strategy title                  | [Runs viewport](evidence/task-17/backtest-long-title-runs-390x844-viewport.png), [full page](evidence/task-17/backtest-long-title-runs-390x844-full.png)               | A 60-character name expands document width to 536 pixels. The title extends outside the card and viewport.          | Users must scroll horizontally to read the full strategy identity. Open remains visible.      | Medium   | Wrap names within their containers. Separate name and market-period metadata. See proposal A.                                   | Repeat setup, completed results, list and detail with the recorded name at all sizes.                               |
| UI17-03 | /backtest                          | 1366x768, 1440x900 | Resize after the mobile default view | [Current](evidence/task-17/backtest-default-1366x768-full.png)                                                                                                         | Time-series data stays near the right edge after the viewport grows. Most plotting width is blank.                  | Larger charts do not provide a useful wider overview in this state.                           | Medium   | Refit untouched charts after resize while preserving a user-selected range. See proposal B.                                     | Open at 390x844, then resize to both desktop sizes. Check default fit and deliberate zoom separately.               |
| UI17-04 | /backtest                          | 390x844            | Normal price chart                   | [Current](evidence/task-17/backtest-price-chart-390x844-viewport.png), [fullscreen workaround](evidence/task-17/backtest-chart-fullscreen-390x844-viewport.png)        | The LONG entry annotation crosses the left plot edge and loses its first letters.                                   | A chart annotation cannot be read fully in the normal mobile panel.                           | Medium   | Keep annotations within plot boundaries. Preserve fullscreen and attribution. See proposal B.                                   | Inspect the first entry label in normal and fullscreen mobile views.                                                |
| UI17-05 | /backtest                          | 390x844            | Default results, ten trade cards     | [Full page](evidence/task-17/backtest-costs-390x844-full.png), [cost section](evidence/task-17/backtest-costs-390x844-viewport.png)                                    | Cost breakdown follows the charts and ten trade cards. Its measured top is 4368 CSS pixels from the document start. | Comparing net return with fee and slippage impact requires a long scroll.                     | Medium   | Place the existing cost section before trade cards and nearer the result summary. See proposal C.                               | Compare the same ten-row state at all sizes. Keep every trade field and page control.                               |

The long name is `RSI_Bollinger_Bands_Long_Strategy_With_A_Detailed_Trading_Na`.
The audit created it through the existing Strategy UI and used Backtest it.
The name-overflow finding does not claim that Open is inaccessible.
The cost position is a browser measurement for the default seeded result, not a design threshold.
No finding claims WCAG conformance or a measured contrast failure.

## Coverage

Reviewed means visual inspection and the recorded interactions occurred. It does not mean every outcome passed without a finding.

| Area                    | 1366x768 | 1440x900 | 390x844  | Recorded checks                                                                                                                                |
| ----------------------- | -------- | -------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup and handoff       | Reviewed | Reviewed | Reviewed | Built-in and saved strategy selection, unsaved RSI + Bollinger handoff, period, capital, fee and slippage.                                     |
| Validation and feedback | Reviewed | Reviewed | Reviewed | To before From and capital zero show two errors and disable Run. Restored values permit Run. Changed inputs retain the previous-result notice. |
| Run lifecycle           | Reviewed | Reviewed | Reviewed | Running/progress chip, Completed, Failed, Cancelled detail, conflict dialog, dismissal and replacement.                                        |
| Results                 | Reviewed | Reviewed | Reviewed | Summary, equity, drawdown, price, three attribution links, cost breakdown, assumptions and fullscreen.                                         |
| Trade pages             | Reviewed | Reviewed | Reviewed | Ten rows and Page 18 are available. Twenty-five rows yield Page 8 with 176–178 of 178 and Next disabled.                                       |
| Runs                    | Reviewed | Reviewed | Reviewed | List, completed/cancelled detail, long titles, All runs and Copy settings navigation.                                                          |
| Exceptional states      | Reviewed | Reviewed | Reviewed | List and detail loading/error, empty list, Retry, saved-strategy loading and saved-strategy 500 outcome.                                       |
| Keyboard and shell      | Reviewed | Reviewed | Reviewed | History navigation through Enter, conflict Tab/Escape, header location and progress. Mobile Menu opens with Enter and closes with Escape.      |

The initial lifecycle sequence used the existing MSW run gate.
A first Cancel action ended at Completed in this simulation. The audit does not report that attempt as successful cancellation.
The conflict flow then cancelled R-1044 and completed its replacement.
The audit opened R-1044 from Runs and captured its Cancelled detail.
The Failed case used SOLUSDT with From `2019-06-01`.
Its visible reason said that the mock history starts on 11 Aug 2020. This is fixture behavior, not independently checked exchange history.

The conflict dialog kept Tab inside its controls and closed with Escape at every size.
The next Tab reached Skip to main content. This repeats [the shared focus issue](task-15-strategy-library-ui-review.md).
Fullscreen opened through Enter. Escape closed it and returned focus to Full screen.
Pagination and validation interactions repeated at all sizes. The lifecycle actions used one sequence with each state captured at all sizes.

The setup edit case used ETHUSDT, 1h, capital 1000, fee 0.12% and slippage 10 bps.
The unsaved composite remained selected and showed the current-settings notice.
No engine correctness claim follows from those UI values.

## Proposals

These diagrams show Proposed arrangements. They preserve the current visual palette and existing product fields.
The strategy-load remedy is a separate behavior decision. The remaining proposals concern presentation.

### Proposal A: Contain long identities

Current evidence: [long run title](evidence/task-17/backtest-long-title-runs-390x844-full.png).

```text
Proposed run row
+----------------------------------+
| Full strategy name               |
| wraps inside the row             |
| Pair / timeframe / period        |
| Run ID / version / timestamps    |
| Status / result           Open   |
+----------------------------------+
```

Constrain names to the available width in setup notices, run cards, lists and detail.
Keep market and period metadata together after the name.
Keep Open and status aligned within the row. Preserve the full accessible strategy name.

### Proposal B: Use chart space and contain labels

Current evidence: [desktop series placement](evidence/task-17/backtest-default-1366x768-full.png) and [mobile annotation](evidence/task-17/backtest-price-chart-390x844-viewport.png).

```text
Proposed normal chart
+----------------------------------+
| Title / legend        Fullscreen |
+----------------------------+-----+
| Labels remain inside       |Axis |
| the plot boundary          |     |
|                            |     |
| Series use the plot width  |     |
| at the default fitted view |     |
+----------------------------+-----+
| Volume / time / attribution      |
+----------------------------------+
```

Use the available panel width after resize. Preserve deliberate zoom and pan.
Keep entry annotations inside the plot. Retain the normal/fullscreen controls and TradingView attribution.
Do not change the sample period, shown trades or computed metrics.

### Proposal C: Bring cost review before detailed trades

Current evidence: [mobile cost position](evidence/task-17/backtest-costs-390x844-full.png).

```text
Proposed result order
+----------------------------------+
| Run identity and summary metrics |
+----------------------------------+
| Cost breakdown and assumptions   |
+----------------------------------+
| Account value and drawdown       |
+----------------------------------+
| Price and trades                 |
+----------------------------------+
| Detailed trades and pagination   |
+----------------------------------+
```

Move the existing cost and assumptions sections nearer the summary.
Keep charts and trade details available below them. Preserve all values and pagination choices.
Compare the resulting chart discovery and scroll burden before design approval.

## Commands

| Command or operation | Result                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Runtime              | Node 22.23.5, pnpm 9.15.9 and playwright-cli 0.1.24 from the Task 15 environment checks.                                     |
| Baseline             | Detached checkout at 12c9802. Source web diff exited 0 before this audit.                                                    |
| Review servers       | MSW 5192 and HTTP 5193 from the fixed checkout, with distinct Vite caches and proxy http://127.0.0.1:1.                      |
| Browser CLI          | run-code, resize and snapshot. The six task resize/snapshot commands ran on Backtest.                                        |
| MSW state control    | The existing holdNextRunDetail browser gate and hidden create-run request from flows.spec.ts. Responses still came from MSW. |
| HTTP state control   | Existing empty/list, strategyItem, completedRun, request gate and 500 response fixtures. No production endpoint was used.    |
| Browser results      | Pagination, validation, conflict replacement, run history, fullscreen and handoff results appear above.                      |
| Text checks          | Pending final STE, Prettier and document checks.                                                                             |

Two automation locators needed revision: the already-disabled Run action during repeated validation, and the fee label matching its help button.
The cancellation wait also needed a different state path. The first attempt completed. The later conflict cancellation supplied the Cancelled evidence.
The audit did not change product code or test files to reach these states.

## Limitations

The fixed session is an Auth double. Successful flows use MSW.
Exceptional states use the approved HTTP approach with service workers blocked.
Overrides include active run null, strategies gate/success/500, run list gate/empty/success/500, and run detail gate/500.
The audit cleared these temporary HTTP handlers after each exceptional-state sequence.
Intentional 409 and 500 responses produce expected resource errors. Fresh default-route checks reported zero console errors.
Development font and dialog warnings remain outside any accessibility conformance claim.

The run gate controls observations of an accelerated mock. It does not prove worker cancellation, races, durable persistence or real market data behavior.
The report does not check the engine, profitability, production Auth, screen readers or full accessibility compliance.
No product fixes belong to this change. Concurrent UI edits in the main workspace remain outside the audit.
All proposals await approval. Phase 1c does not close from these audit results.
