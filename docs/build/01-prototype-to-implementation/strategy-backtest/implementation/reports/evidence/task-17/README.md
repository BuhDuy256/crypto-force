# Task 17 evidence

Read this file to identify each capture, its data setup, and its inspection status.

All captures use browser zoom 100% and the fixed Strategy Reader auth double.
Default and successful flows use MSW on port 5192.
Loading, empty and error fixtures use the approved HTTP server on port 5193.
Each filename records the route, state, viewport and capture type.
Full-page dimensions can exceed the viewport when content overflows.

The source baseline is commit 12c9802 in the detached review checkout.

- Default uses BTCUSDT, 5m, 2025-05-01 to 2025-05-15, capital 100, fee 0.08% and slippage 5 bps.
- Validation sets To to 2025-04-01 and capital to zero.
- Running uses the existing run-observation gate. Conflict uses its hidden create-run flow.
- Cancelled shows R-1044 after conflict cancellation. Completed and run-detail show the replacement or previous completed run.
- Failed uses SOLUSDT from 2019-06-01.
- Trades-last-page uses 25 rows and Page 8.
- Price-chart and costs viewport captures scroll to the named section. Their full captures include the whole page.
- Long-title states use the 60-character Name in the report, saved through the existing Strategy UI.
- Unsaved-composite uses RSI + Bollinger with Majority vote and Backtest now.
- Changed-inputs uses ETHUSDT, 1h, capital 1000, fee 0.12% and slippage 10 bps.
- Loading/error/empty and detail states use the existing request gate, empty list and 500 response.
- Strategy-loaded uses strategyItem for st-e2e-contrast. Strategy-load-error returns 500 for that same URL.

Inspected means the audit opened the image visually. Captured only means no visual finding relies on that image.

| Route     | State                | Viewport | Capture  | Inspection    | Image                                                        |
| --------- | -------------------- | -------- | -------- | ------------- | ------------------------------------------------------------ |
| /backtest | active-conflict      | 1366x768 | full     | Captured only | [Image](backtest-active-conflict-1366x768-full.png)          |
| /backtest | active-conflict      | 1366x768 | viewport | Captured only | [Image](backtest-active-conflict-1366x768-viewport.png)      |
| /backtest | active-conflict      | 1440x900 | full     | Captured only | [Image](backtest-active-conflict-1440x900-full.png)          |
| /backtest | active-conflict      | 1440x900 | viewport | Captured only | [Image](backtest-active-conflict-1440x900-viewport.png)      |
| /backtest | active-conflict      | 390x844  | full     | Captured only | [Image](backtest-active-conflict-390x844-full.png)           |
| /backtest | active-conflict      | 390x844  | viewport | Inspected     | [Image](backtest-active-conflict-390x844-viewport.png)       |
| /backtest | cancelled            | 1366x768 | full     | Captured only | [Image](backtest-cancelled-1366x768-full.png)                |
| /backtest | cancelled            | 1366x768 | viewport | Captured only | [Image](backtest-cancelled-1366x768-viewport.png)            |
| /backtest | cancelled            | 1440x900 | full     | Captured only | [Image](backtest-cancelled-1440x900-full.png)                |
| /backtest | cancelled            | 1440x900 | viewport | Captured only | [Image](backtest-cancelled-1440x900-viewport.png)            |
| /backtest | cancelled            | 390x844  | full     | Inspected     | [Image](backtest-cancelled-390x844-full.png)                 |
| /backtest | cancelled            | 390x844  | viewport | Captured only | [Image](backtest-cancelled-390x844-viewport.png)             |
| /backtest | changed-inputs       | 1366x768 | full     | Captured only | [Image](backtest-changed-inputs-1366x768-full.png)           |
| /backtest | changed-inputs       | 1366x768 | viewport | Captured only | [Image](backtest-changed-inputs-1366x768-viewport.png)       |
| /backtest | changed-inputs       | 1440x900 | full     | Captured only | [Image](backtest-changed-inputs-1440x900-full.png)           |
| /backtest | changed-inputs       | 1440x900 | viewport | Captured only | [Image](backtest-changed-inputs-1440x900-viewport.png)       |
| /backtest | changed-inputs       | 390x844  | full     | Captured only | [Image](backtest-changed-inputs-390x844-full.png)            |
| /backtest | changed-inputs       | 390x844  | viewport | Captured only | [Image](backtest-changed-inputs-390x844-viewport.png)        |
| /backtest | chart-fullscreen     | 1366x768 | full     | Captured only | [Image](backtest-chart-fullscreen-1366x768-full.png)         |
| /backtest | chart-fullscreen     | 1366x768 | viewport | Captured only | [Image](backtest-chart-fullscreen-1366x768-viewport.png)     |
| /backtest | chart-fullscreen     | 1440x900 | full     | Captured only | [Image](backtest-chart-fullscreen-1440x900-full.png)         |
| /backtest | chart-fullscreen     | 1440x900 | viewport | Captured only | [Image](backtest-chart-fullscreen-1440x900-viewport.png)     |
| /backtest | chart-fullscreen     | 390x844  | full     | Captured only | [Image](backtest-chart-fullscreen-390x844-full.png)          |
| /backtest | chart-fullscreen     | 390x844  | viewport | Inspected     | [Image](backtest-chart-fullscreen-390x844-viewport.png)      |
| /backtest | completed            | 1366x768 | full     | Captured only | [Image](backtest-completed-1366x768-full.png)                |
| /backtest | completed            | 1366x768 | viewport | Captured only | [Image](backtest-completed-1366x768-viewport.png)            |
| /backtest | completed            | 1440x900 | full     | Captured only | [Image](backtest-completed-1440x900-full.png)                |
| /backtest | completed            | 1440x900 | viewport | Captured only | [Image](backtest-completed-1440x900-viewport.png)            |
| /backtest | completed            | 390x844  | full     | Inspected     | [Image](backtest-completed-390x844-full.png)                 |
| /backtest | completed            | 390x844  | viewport | Captured only | [Image](backtest-completed-390x844-viewport.png)             |
| /backtest | costs                | 1366x768 | full     | Captured only | [Image](backtest-costs-1366x768-full.png)                    |
| /backtest | costs                | 1366x768 | viewport | Captured only | [Image](backtest-costs-1366x768-viewport.png)                |
| /backtest | costs                | 1440x900 | full     | Captured only | [Image](backtest-costs-1440x900-full.png)                    |
| /backtest | costs                | 1440x900 | viewport | Captured only | [Image](backtest-costs-1440x900-viewport.png)                |
| /backtest | costs                | 390x844  | full     | Captured only | [Image](backtest-costs-390x844-full.png)                     |
| /backtest | costs                | 390x844  | viewport | Inspected     | [Image](backtest-costs-390x844-viewport.png)                 |
| /backtest | default              | 1366x768 | full     | Inspected     | [Image](backtest-default-1366x768-full.png)                  |
| /backtest | default              | 1366x768 | viewport | Captured only | [Image](backtest-default-1366x768-viewport.png)              |
| /backtest | default              | 1440x900 | full     | Captured only | [Image](backtest-default-1440x900-full.png)                  |
| /backtest | default              | 1440x900 | viewport | Inspected     | [Image](backtest-default-1440x900-viewport.png)              |
| /backtest | default              | 390x844  | full     | Captured only | [Image](backtest-default-390x844-full.png)                   |
| /backtest | default              | 390x844  | viewport | Captured only | [Image](backtest-default-390x844-viewport.png)               |
| /backtest | detail-error         | 1366x768 | full     | Captured only | [Image](backtest-detail-error-1366x768-full.png)             |
| /backtest | detail-error         | 1366x768 | viewport | Captured only | [Image](backtest-detail-error-1366x768-viewport.png)         |
| /backtest | detail-error         | 1440x900 | full     | Captured only | [Image](backtest-detail-error-1440x900-full.png)             |
| /backtest | detail-error         | 1440x900 | viewport | Captured only | [Image](backtest-detail-error-1440x900-viewport.png)         |
| /backtest | detail-error         | 390x844  | full     | Captured only | [Image](backtest-detail-error-390x844-full.png)              |
| /backtest | detail-error         | 390x844  | viewport | Inspected     | [Image](backtest-detail-error-390x844-viewport.png)          |
| /backtest | detail-loading       | 1366x768 | full     | Captured only | [Image](backtest-detail-loading-1366x768-full.png)           |
| /backtest | detail-loading       | 1366x768 | viewport | Captured only | [Image](backtest-detail-loading-1366x768-viewport.png)       |
| /backtest | detail-loading       | 1440x900 | full     | Captured only | [Image](backtest-detail-loading-1440x900-full.png)           |
| /backtest | detail-loading       | 1440x900 | viewport | Captured only | [Image](backtest-detail-loading-1440x900-viewport.png)       |
| /backtest | detail-loading       | 390x844  | full     | Captured only | [Image](backtest-detail-loading-390x844-full.png)            |
| /backtest | detail-loading       | 390x844  | viewport | Captured only | [Image](backtest-detail-loading-390x844-viewport.png)        |
| /backtest | empty                | 1366x768 | full     | Captured only | [Image](backtest-empty-1366x768-full.png)                    |
| /backtest | empty                | 1366x768 | viewport | Captured only | [Image](backtest-empty-1366x768-viewport.png)                |
| /backtest | empty                | 1440x900 | full     | Captured only | [Image](backtest-empty-1440x900-full.png)                    |
| /backtest | empty                | 1440x900 | viewport | Inspected     | [Image](backtest-empty-1440x900-viewport.png)                |
| /backtest | empty                | 390x844  | full     | Captured only | [Image](backtest-empty-390x844-full.png)                     |
| /backtest | empty                | 390x844  | viewport | Captured only | [Image](backtest-empty-390x844-viewport.png)                 |
| /backtest | error                | 1366x768 | full     | Captured only | [Image](backtest-error-1366x768-full.png)                    |
| /backtest | error                | 1366x768 | viewport | Captured only | [Image](backtest-error-1366x768-viewport.png)                |
| /backtest | error                | 1440x900 | full     | Captured only | [Image](backtest-error-1440x900-full.png)                    |
| /backtest | error                | 1440x900 | viewport | Captured only | [Image](backtest-error-1440x900-viewport.png)                |
| /backtest | error                | 390x844  | full     | Captured only | [Image](backtest-error-390x844-full.png)                     |
| /backtest | error                | 390x844  | viewport | Inspected     | [Image](backtest-error-390x844-viewport.png)                 |
| /backtest | failed               | 1366x768 | full     | Captured only | [Image](backtest-failed-1366x768-full.png)                   |
| /backtest | failed               | 1366x768 | viewport | Captured only | [Image](backtest-failed-1366x768-viewport.png)               |
| /backtest | failed               | 1440x900 | full     | Captured only | [Image](backtest-failed-1440x900-full.png)                   |
| /backtest | failed               | 1440x900 | viewport | Captured only | [Image](backtest-failed-1440x900-viewport.png)               |
| /backtest | failed               | 390x844  | full     | Captured only | [Image](backtest-failed-390x844-full.png)                    |
| /backtest | failed               | 390x844  | viewport | Inspected     | [Image](backtest-failed-390x844-viewport.png)                |
| /backtest | loading              | 1366x768 | full     | Captured only | [Image](backtest-loading-1366x768-full.png)                  |
| /backtest | loading              | 1366x768 | viewport | Inspected     | [Image](backtest-loading-1366x768-viewport.png)              |
| /backtest | loading              | 1440x900 | full     | Captured only | [Image](backtest-loading-1440x900-full.png)                  |
| /backtest | loading              | 1440x900 | viewport | Captured only | [Image](backtest-loading-1440x900-viewport.png)              |
| /backtest | loading              | 390x844  | full     | Captured only | [Image](backtest-loading-390x844-full.png)                   |
| /backtest | loading              | 390x844  | viewport | Captured only | [Image](backtest-loading-390x844-viewport.png)               |
| /backtest | long-title-completed | 1366x768 | full     | Captured only | [Image](backtest-long-title-completed-1366x768-full.png)     |
| /backtest | long-title-completed | 1366x768 | viewport | Captured only | [Image](backtest-long-title-completed-1366x768-viewport.png) |
| /backtest | long-title-completed | 1440x900 | full     | Captured only | [Image](backtest-long-title-completed-1440x900-full.png)     |
| /backtest | long-title-completed | 1440x900 | viewport | Captured only | [Image](backtest-long-title-completed-1440x900-viewport.png) |
| /backtest | long-title-completed | 390x844  | full     | Captured only | [Image](backtest-long-title-completed-390x844-full.png)      |
| /backtest | long-title-completed | 390x844  | viewport | Inspected     | [Image](backtest-long-title-completed-390x844-viewport.png)  |
| /backtest | long-title-detail    | 1366x768 | full     | Captured only | [Image](backtest-long-title-detail-1366x768-full.png)        |
| /backtest | long-title-detail    | 1366x768 | viewport | Captured only | [Image](backtest-long-title-detail-1366x768-viewport.png)    |
| /backtest | long-title-detail    | 1440x900 | full     | Captured only | [Image](backtest-long-title-detail-1440x900-full.png)        |
| /backtest | long-title-detail    | 1440x900 | viewport | Captured only | [Image](backtest-long-title-detail-1440x900-viewport.png)    |
| /backtest | long-title-detail    | 390x844  | full     | Captured only | [Image](backtest-long-title-detail-390x844-full.png)         |
| /backtest | long-title-detail    | 390x844  | viewport | Captured only | [Image](backtest-long-title-detail-390x844-viewport.png)     |
| /backtest | long-title-runs      | 1366x768 | full     | Captured only | [Image](backtest-long-title-runs-1366x768-full.png)          |
| /backtest | long-title-runs      | 1366x768 | viewport | Captured only | [Image](backtest-long-title-runs-1366x768-viewport.png)      |
| /backtest | long-title-runs      | 1440x900 | full     | Captured only | [Image](backtest-long-title-runs-1440x900-full.png)          |
| /backtest | long-title-runs      | 1440x900 | viewport | Captured only | [Image](backtest-long-title-runs-1440x900-viewport.png)      |
| /backtest | long-title-runs      | 390x844  | full     | Inspected     | [Image](backtest-long-title-runs-390x844-full.png)           |
| /backtest | long-title-runs      | 390x844  | viewport | Inspected     | [Image](backtest-long-title-runs-390x844-viewport.png)       |
| /backtest | long-title-setup     | 1366x768 | full     | Captured only | [Image](backtest-long-title-setup-1366x768-full.png)         |
| /backtest | long-title-setup     | 1366x768 | viewport | Captured only | [Image](backtest-long-title-setup-1366x768-viewport.png)     |
| /backtest | long-title-setup     | 1440x900 | full     | Captured only | [Image](backtest-long-title-setup-1440x900-full.png)         |
| /backtest | long-title-setup     | 1440x900 | viewport | Captured only | [Image](backtest-long-title-setup-1440x900-viewport.png)     |
| /backtest | long-title-setup     | 390x844  | full     | Captured only | [Image](backtest-long-title-setup-390x844-full.png)          |
| /backtest | long-title-setup     | 390x844  | viewport | Captured only | [Image](backtest-long-title-setup-390x844-viewport.png)      |
| /backtest | price-chart          | 1366x768 | full     | Captured only | [Image](backtest-price-chart-1366x768-full.png)              |
| /backtest | price-chart          | 1366x768 | viewport | Captured only | [Image](backtest-price-chart-1366x768-viewport.png)          |
| /backtest | price-chart          | 1440x900 | full     | Captured only | [Image](backtest-price-chart-1440x900-full.png)              |
| /backtest | price-chart          | 1440x900 | viewport | Captured only | [Image](backtest-price-chart-1440x900-viewport.png)          |
| /backtest | price-chart          | 390x844  | full     | Captured only | [Image](backtest-price-chart-390x844-full.png)               |
| /backtest | price-chart          | 390x844  | viewport | Inspected     | [Image](backtest-price-chart-390x844-viewport.png)           |
| /backtest | run-detail           | 1366x768 | full     | Captured only | [Image](backtest-run-detail-1366x768-full.png)               |
| /backtest | run-detail           | 1366x768 | viewport | Captured only | [Image](backtest-run-detail-1366x768-viewport.png)           |
| /backtest | run-detail           | 1440x900 | full     | Captured only | [Image](backtest-run-detail-1440x900-full.png)               |
| /backtest | run-detail           | 1440x900 | viewport | Inspected     | [Image](backtest-run-detail-1440x900-viewport.png)           |
| /backtest | run-detail           | 390x844  | full     | Captured only | [Image](backtest-run-detail-390x844-full.png)                |
| /backtest | run-detail           | 390x844  | viewport | Captured only | [Image](backtest-run-detail-390x844-viewport.png)            |
| /backtest | running              | 1366x768 | full     | Captured only | [Image](backtest-running-1366x768-full.png)                  |
| /backtest | running              | 1366x768 | viewport | Captured only | [Image](backtest-running-1366x768-viewport.png)              |
| /backtest | running              | 1440x900 | full     | Captured only | [Image](backtest-running-1440x900-full.png)                  |
| /backtest | running              | 1440x900 | viewport | Captured only | [Image](backtest-running-1440x900-viewport.png)              |
| /backtest | running              | 390x844  | full     | Captured only | [Image](backtest-running-390x844-full.png)                   |
| /backtest | running              | 390x844  | viewport | Inspected     | [Image](backtest-running-390x844-viewport.png)               |
| /backtest | runs-list            | 1366x768 | full     | Captured only | [Image](backtest-runs-list-1366x768-full.png)                |
| /backtest | runs-list            | 1366x768 | viewport | Captured only | [Image](backtest-runs-list-1366x768-viewport.png)            |
| /backtest | runs-list            | 1440x900 | full     | Captured only | [Image](backtest-runs-list-1440x900-full.png)                |
| /backtest | runs-list            | 1440x900 | viewport | Captured only | [Image](backtest-runs-list-1440x900-viewport.png)            |
| /backtest | runs-list            | 390x844  | full     | Captured only | [Image](backtest-runs-list-390x844-full.png)                 |
| /backtest | runs-list            | 390x844  | viewport | Captured only | [Image](backtest-runs-list-390x844-viewport.png)             |
| /backtest | strategy-load-error  | 1366x768 | full     | Captured only | [Image](backtest-strategy-load-error-1366x768-full.png)      |
| /backtest | strategy-load-error  | 1366x768 | viewport | Captured only | [Image](backtest-strategy-load-error-1366x768-viewport.png)  |
| /backtest | strategy-load-error  | 1440x900 | full     | Captured only | [Image](backtest-strategy-load-error-1440x900-full.png)      |
| /backtest | strategy-load-error  | 1440x900 | viewport | Captured only | [Image](backtest-strategy-load-error-1440x900-viewport.png)  |
| /backtest | strategy-load-error  | 390x844  | full     | Captured only | [Image](backtest-strategy-load-error-390x844-full.png)       |
| /backtest | strategy-load-error  | 390x844  | viewport | Inspected     | [Image](backtest-strategy-load-error-390x844-viewport.png)   |
| /backtest | strategy-loaded      | 1366x768 | full     | Captured only | [Image](backtest-strategy-loaded-1366x768-full.png)          |
| /backtest | strategy-loaded      | 1366x768 | viewport | Captured only | [Image](backtest-strategy-loaded-1366x768-viewport.png)      |
| /backtest | strategy-loaded      | 1440x900 | full     | Captured only | [Image](backtest-strategy-loaded-1440x900-full.png)          |
| /backtest | strategy-loaded      | 1440x900 | viewport | Captured only | [Image](backtest-strategy-loaded-1440x900-viewport.png)      |
| /backtest | strategy-loaded      | 390x844  | full     | Captured only | [Image](backtest-strategy-loaded-390x844-full.png)           |
| /backtest | strategy-loaded      | 390x844  | viewport | Inspected     | [Image](backtest-strategy-loaded-390x844-viewport.png)       |
| /backtest | strategy-loading     | 1366x768 | full     | Captured only | [Image](backtest-strategy-loading-1366x768-full.png)         |
| /backtest | strategy-loading     | 1366x768 | viewport | Captured only | [Image](backtest-strategy-loading-1366x768-viewport.png)     |
| /backtest | strategy-loading     | 1440x900 | full     | Captured only | [Image](backtest-strategy-loading-1440x900-full.png)         |
| /backtest | strategy-loading     | 1440x900 | viewport | Captured only | [Image](backtest-strategy-loading-1440x900-viewport.png)     |
| /backtest | strategy-loading     | 390x844  | full     | Captured only | [Image](backtest-strategy-loading-390x844-full.png)          |
| /backtest | strategy-loading     | 390x844  | viewport | Captured only | [Image](backtest-strategy-loading-390x844-viewport.png)      |
| /backtest | trades-last-page     | 1366x768 | full     | Captured only | [Image](backtest-trades-last-page-1366x768-full.png)         |
| /backtest | trades-last-page     | 1366x768 | viewport | Captured only | [Image](backtest-trades-last-page-1366x768-viewport.png)     |
| /backtest | trades-last-page     | 1440x900 | full     | Captured only | [Image](backtest-trades-last-page-1440x900-full.png)         |
| /backtest | trades-last-page     | 1440x900 | viewport | Captured only | [Image](backtest-trades-last-page-1440x900-viewport.png)     |
| /backtest | trades-last-page     | 390x844  | full     | Captured only | [Image](backtest-trades-last-page-390x844-full.png)          |
| /backtest | trades-last-page     | 390x844  | viewport | Captured only | [Image](backtest-trades-last-page-390x844-viewport.png)      |
| /backtest | unsaved-composite    | 1366x768 | full     | Captured only | [Image](backtest-unsaved-composite-1366x768-full.png)        |
| /backtest | unsaved-composite    | 1366x768 | viewport | Captured only | [Image](backtest-unsaved-composite-1366x768-viewport.png)    |
| /backtest | unsaved-composite    | 1440x900 | full     | Captured only | [Image](backtest-unsaved-composite-1440x900-full.png)        |
| /backtest | unsaved-composite    | 1440x900 | viewport | Captured only | [Image](backtest-unsaved-composite-1440x900-viewport.png)    |
| /backtest | unsaved-composite    | 390x844  | full     | Captured only | [Image](backtest-unsaved-composite-390x844-full.png)         |
| /backtest | unsaved-composite    | 390x844  | viewport | Inspected     | [Image](backtest-unsaved-composite-390x844-viewport.png)     |
| /backtest | validation           | 1366x768 | full     | Captured only | [Image](backtest-validation-1366x768-full.png)               |
| /backtest | validation           | 1366x768 | viewport | Captured only | [Image](backtest-validation-1366x768-viewport.png)           |
| /backtest | validation           | 1440x900 | full     | Captured only | [Image](backtest-validation-1440x900-full.png)               |
| /backtest | validation           | 1440x900 | viewport | Captured only | [Image](backtest-validation-1440x900-viewport.png)           |
| /backtest | validation           | 390x844  | full     | Captured only | [Image](backtest-validation-390x844-full.png)                |
| /backtest | validation           | 390x844  | viewport | Inspected     | [Image](backtest-validation-390x844-viewport.png)            |

162 images. 22 images received visual inspection.
