# Task 16 evidence

Read this file to identify each capture, its data setup, and its inspection status.

All captures use browser zoom 100% and the fixed Strategy Reader auth double.
Default and successful flows use MSW on port 5192.
Loading, empty and error fixtures use the approved HTTP server on port 5193.
Each filename records the route, state, viewport and capture type.
Full-page dimensions can exceed the viewport when content overflows.

The product baseline is commit 12c9802 in a detached checkout.

- Default uses MA, RSI and Support/Resistance with weights 0.40, 0.30 and 0.30.
- Weights-two uses MA + RSI. Weights-four adds Bollinger and Support/Resistance.
- Zero-total sets every selected slider to Home. Empty-selection clears every supported checkbox.
- Saved-edit uses a new save. Dirty-dialog and restored-draft use cp-ma-rsi-sr with RSI + Bollinger.
- Current-composite captures the Backtest destination after unsaved handoff.
- Loading holds the edit list request. Error uses the existing 500 response. Missing-edit and empty-library use no items.

Inspected means the audit opened the image visually. Captured only means no visual finding relies on that image.

| Route      | State             | Viewport | Capture  | Inspection    | Image                                                     |
| ---------- | ----------------- | -------- | -------- | ------------- | --------------------------------------------------------- |
| /backtest  | current-composite | 1366x768 | full     | Captured only | [Image](backtest-current-composite-1366x768-full.png)     |
| /backtest  | current-composite | 1366x768 | viewport | Captured only | [Image](backtest-current-composite-1366x768-viewport.png) |
| /backtest  | current-composite | 1440x900 | full     | Captured only | [Image](backtest-current-composite-1440x900-full.png)     |
| /backtest  | current-composite | 1440x900 | viewport | Captured only | [Image](backtest-current-composite-1440x900-viewport.png) |
| /backtest  | current-composite | 390x844  | full     | Inspected     | [Image](backtest-current-composite-390x844-full.png)      |
| /backtest  | current-composite | 390x844  | viewport | Captured only | [Image](backtest-current-composite-390x844-viewport.png)  |
| /composite | default           | 1366x768 | full     | Inspected     | [Image](composite-default-1366x768-full.png)              |
| /composite | default           | 1366x768 | viewport | Captured only | [Image](composite-default-1366x768-viewport.png)          |
| /composite | default           | 1440x900 | full     | Inspected     | [Image](composite-default-1440x900-full.png)              |
| /composite | default           | 1440x900 | viewport | Captured only | [Image](composite-default-1440x900-viewport.png)          |
| /composite | default           | 390x844  | full     | Inspected     | [Image](composite-default-390x844-full.png)               |
| /composite | default           | 390x844  | viewport | Captured only | [Image](composite-default-390x844-viewport.png)           |
| /composite | dirty-dialog      | 1366x768 | full     | Captured only | [Image](composite-dirty-dialog-1366x768-full.png)         |
| /composite | dirty-dialog      | 1366x768 | viewport | Inspected     | [Image](composite-dirty-dialog-1366x768-viewport.png)     |
| /composite | dirty-dialog      | 1440x900 | full     | Captured only | [Image](composite-dirty-dialog-1440x900-full.png)         |
| /composite | dirty-dialog      | 1440x900 | viewport | Captured only | [Image](composite-dirty-dialog-1440x900-viewport.png)     |
| /composite | dirty-dialog      | 390x844  | full     | Captured only | [Image](composite-dirty-dialog-390x844-full.png)          |
| /composite | dirty-dialog      | 390x844  | viewport | Inspected     | [Image](composite-dirty-dialog-390x844-viewport.png)      |
| /composite | empty-library     | 1366x768 | full     | Captured only | [Image](composite-empty-library-1366x768-full.png)        |
| /composite | empty-library     | 1366x768 | viewport | Captured only | [Image](composite-empty-library-1366x768-viewport.png)    |
| /composite | empty-library     | 1440x900 | full     | Captured only | [Image](composite-empty-library-1440x900-full.png)        |
| /composite | empty-library     | 1440x900 | viewport | Captured only | [Image](composite-empty-library-1440x900-viewport.png)    |
| /composite | empty-library     | 390x844  | full     | Captured only | [Image](composite-empty-library-390x844-full.png)         |
| /composite | empty-library     | 390x844  | viewport | Captured only | [Image](composite-empty-library-390x844-viewport.png)     |
| /composite | empty-selection   | 1366x768 | full     | Captured only | [Image](composite-empty-selection-1366x768-full.png)      |
| /composite | empty-selection   | 1366x768 | viewport | Captured only | [Image](composite-empty-selection-1366x768-viewport.png)  |
| /composite | empty-selection   | 1440x900 | full     | Captured only | [Image](composite-empty-selection-1440x900-full.png)      |
| /composite | empty-selection   | 1440x900 | viewport | Captured only | [Image](composite-empty-selection-1440x900-viewport.png)  |
| /composite | empty-selection   | 390x844  | full     | Inspected     | [Image](composite-empty-selection-390x844-full.png)       |
| /composite | empty-selection   | 390x844  | viewport | Captured only | [Image](composite-empty-selection-390x844-viewport.png)   |
| /composite | error             | 1366x768 | full     | Captured only | [Image](composite-error-1366x768-full.png)                |
| /composite | error             | 1366x768 | viewport | Captured only | [Image](composite-error-1366x768-viewport.png)            |
| /composite | error             | 1440x900 | full     | Captured only | [Image](composite-error-1440x900-full.png)                |
| /composite | error             | 1440x900 | viewport | Inspected     | [Image](composite-error-1440x900-viewport.png)            |
| /composite | error             | 390x844  | full     | Captured only | [Image](composite-error-390x844-full.png)                 |
| /composite | error             | 390x844  | viewport | Captured only | [Image](composite-error-390x844-viewport.png)             |
| /composite | loading           | 1366x768 | full     | Captured only | [Image](composite-loading-1366x768-full.png)              |
| /composite | loading           | 1366x768 | viewport | Captured only | [Image](composite-loading-1366x768-viewport.png)          |
| /composite | loading           | 1440x900 | full     | Captured only | [Image](composite-loading-1440x900-full.png)              |
| /composite | loading           | 1440x900 | viewport | Captured only | [Image](composite-loading-1440x900-viewport.png)          |
| /composite | loading           | 390x844  | full     | Captured only | [Image](composite-loading-390x844-full.png)               |
| /composite | loading           | 390x844  | viewport | Inspected     | [Image](composite-loading-390x844-viewport.png)           |
| /composite | majority          | 1366x768 | full     | Captured only | [Image](composite-majority-1366x768-full.png)             |
| /composite | majority          | 1366x768 | viewport | Captured only | [Image](composite-majority-1366x768-viewport.png)         |
| /composite | majority          | 1440x900 | full     | Captured only | [Image](composite-majority-1440x900-full.png)             |
| /composite | majority          | 1440x900 | viewport | Captured only | [Image](composite-majority-1440x900-viewport.png)         |
| /composite | majority          | 390x844  | full     | Inspected     | [Image](composite-majority-390x844-full.png)              |
| /composite | majority          | 390x844  | viewport | Captured only | [Image](composite-majority-390x844-viewport.png)          |
| /composite | missing-edit      | 1366x768 | full     | Captured only | [Image](composite-missing-edit-1366x768-full.png)         |
| /composite | missing-edit      | 1366x768 | viewport | Captured only | [Image](composite-missing-edit-1366x768-viewport.png)     |
| /composite | missing-edit      | 1440x900 | full     | Captured only | [Image](composite-missing-edit-1440x900-full.png)         |
| /composite | missing-edit      | 1440x900 | viewport | Captured only | [Image](composite-missing-edit-1440x900-viewport.png)     |
| /composite | missing-edit      | 390x844  | full     | Captured only | [Image](composite-missing-edit-390x844-full.png)          |
| /composite | missing-edit      | 390x844  | viewport | Inspected     | [Image](composite-missing-edit-390x844-viewport.png)      |
| /composite | restored-draft    | 1366x768 | full     | Captured only | [Image](composite-restored-draft-1366x768-full.png)       |
| /composite | restored-draft    | 1366x768 | viewport | Captured only | [Image](composite-restored-draft-1366x768-viewport.png)   |
| /composite | restored-draft    | 1440x900 | full     | Captured only | [Image](composite-restored-draft-1440x900-full.png)       |
| /composite | restored-draft    | 1440x900 | viewport | Captured only | [Image](composite-restored-draft-1440x900-viewport.png)   |
| /composite | restored-draft    | 390x844  | full     | Inspected     | [Image](composite-restored-draft-390x844-full.png)        |
| /composite | restored-draft    | 390x844  | viewport | Captured only | [Image](composite-restored-draft-390x844-viewport.png)    |
| /composite | saved-edit        | 1366x768 | full     | Captured only | [Image](composite-saved-edit-1366x768-full.png)           |
| /composite | saved-edit        | 1366x768 | viewport | Captured only | [Image](composite-saved-edit-1366x768-viewport.png)       |
| /composite | saved-edit        | 1440x900 | full     | Captured only | [Image](composite-saved-edit-1440x900-full.png)           |
| /composite | saved-edit        | 1440x900 | viewport | Captured only | [Image](composite-saved-edit-1440x900-viewport.png)       |
| /composite | saved-edit        | 390x844  | full     | Inspected     | [Image](composite-saved-edit-390x844-full.png)            |
| /composite | saved-edit        | 390x844  | viewport | Captured only | [Image](composite-saved-edit-390x844-viewport.png)        |
| /composite | weights-four      | 1366x768 | full     | Inspected     | [Image](composite-weights-four-1366x768-full.png)         |
| /composite | weights-four      | 1366x768 | viewport | Captured only | [Image](composite-weights-four-1366x768-viewport.png)     |
| /composite | weights-four      | 1440x900 | full     | Inspected     | [Image](composite-weights-four-1440x900-full.png)         |
| /composite | weights-four      | 1440x900 | viewport | Captured only | [Image](composite-weights-four-1440x900-viewport.png)     |
| /composite | weights-four      | 390x844  | full     | Inspected     | [Image](composite-weights-four-390x844-full.png)          |
| /composite | weights-four      | 390x844  | viewport | Captured only | [Image](composite-weights-four-390x844-viewport.png)      |
| /composite | weights-three     | 1366x768 | full     | Captured only | [Image](composite-weights-three-1366x768-full.png)        |
| /composite | weights-three     | 1366x768 | viewport | Captured only | [Image](composite-weights-three-1366x768-viewport.png)    |
| /composite | weights-three     | 1440x900 | full     | Captured only | [Image](composite-weights-three-1440x900-full.png)        |
| /composite | weights-three     | 1440x900 | viewport | Captured only | [Image](composite-weights-three-1440x900-viewport.png)    |
| /composite | weights-three     | 390x844  | full     | Captured only | [Image](composite-weights-three-390x844-full.png)         |
| /composite | weights-three     | 390x844  | viewport | Captured only | [Image](composite-weights-three-390x844-viewport.png)     |
| /composite | weights-two       | 1366x768 | full     | Inspected     | [Image](composite-weights-two-1366x768-full.png)          |
| /composite | weights-two       | 1366x768 | viewport | Captured only | [Image](composite-weights-two-1366x768-viewport.png)      |
| /composite | weights-two       | 1440x900 | full     | Captured only | [Image](composite-weights-two-1440x900-full.png)          |
| /composite | weights-two       | 1440x900 | viewport | Captured only | [Image](composite-weights-two-1440x900-viewport.png)      |
| /composite | weights-two       | 390x844  | full     | Captured only | [Image](composite-weights-two-390x844-full.png)           |
| /composite | weights-two       | 390x844  | viewport | Captured only | [Image](composite-weights-two-390x844-viewport.png)       |
| /composite | zero-total        | 1366x768 | full     | Captured only | [Image](composite-zero-total-1366x768-full.png)           |
| /composite | zero-total        | 1366x768 | viewport | Captured only | [Image](composite-zero-total-1366x768-viewport.png)       |
| /composite | zero-total        | 1440x900 | full     | Captured only | [Image](composite-zero-total-1440x900-full.png)           |
| /composite | zero-total        | 1440x900 | viewport | Captured only | [Image](composite-zero-total-1440x900-viewport.png)       |
| /composite | zero-total        | 390x844  | full     | Inspected     | [Image](composite-zero-total-390x844-full.png)            |
| /composite | zero-total        | 390x844  | viewport | Captured only | [Image](composite-zero-total-390x844-viewport.png)        |

90 images. 18 images received visual inspection.
