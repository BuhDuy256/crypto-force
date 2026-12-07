# Task 15 evidence

Read this file to identify each capture, its data setup, and its inspection status.

All captures use browser zoom 100% and the fixed Strategy Reader auth double.
Default and successful flows use MSW on port 5190.
Loading, empty and error fixtures use the approved HTTP server on port 5191.
Each filename records the route, state, viewport and capture type.
Full-page dimensions can exceed the viewport when content overflows.

Data setup:

- Default, filtered and no-match use seeded Library items.
- The report defines the long prompt, Name, tag and URL data.
- Saved uses UI audit plus viewport width. Drawer uses the first seeded strategy.
- Loading holds the existing request gate. Empty returns no items. Error uses the existing 500 response.
- Keyboard states follow the actions in the finding table.
- Blocked-http-fixtures retains the original blank shell, not a product loading state.

Inspected means the audit opened the image visually. Captured only means no visual finding relies on that image.

| Route     | State                 | Viewport | Capture  | Inspection    | Image                                                        |
| --------- | --------------------- | -------- | -------- | ------------- | ------------------------------------------------------------ |
| /library  | blocked-http-fixtures | 1366x768 | full     | Captured only | [Image](library-blocked-http-fixtures-1366x768-full.png)     |
| /library  | blocked-http-fixtures | 1366x768 | viewport | Captured only | [Image](library-blocked-http-fixtures-1366x768-viewport.png) |
| /library  | blocked-http-fixtures | 1440x900 | full     | Captured only | [Image](library-blocked-http-fixtures-1440x900-full.png)     |
| /library  | blocked-http-fixtures | 1440x900 | viewport | Captured only | [Image](library-blocked-http-fixtures-1440x900-viewport.png) |
| /library  | blocked-http-fixtures | 390x844  | full     | Inspected     | [Image](library-blocked-http-fixtures-390x844-full.png)      |
| /library  | blocked-http-fixtures | 390x844  | viewport | Captured only | [Image](library-blocked-http-fixtures-390x844-viewport.png)  |
| /library  | default               | 1366x768 | full     | Inspected     | [Image](library-default-1366x768-full.png)                   |
| /library  | default               | 1366x768 | viewport | Captured only | [Image](library-default-1366x768-viewport.png)               |
| /library  | default               | 1440x900 | full     | Captured only | [Image](library-default-1440x900-full.png)                   |
| /library  | default               | 1440x900 | viewport | Inspected     | [Image](library-default-1440x900-viewport.png)               |
| /library  | default               | 390x844  | full     | Inspected     | [Image](library-default-390x844-full.png)                    |
| /library  | default               | 390x844  | viewport | Captured only | [Image](library-default-390x844-viewport.png)                |
| /library  | delete-dialog         | 1366x768 | full     | Captured only | [Image](library-delete-dialog-1366x768-full.png)             |
| /library  | delete-dialog         | 1366x768 | viewport | Inspected     | [Image](library-delete-dialog-1366x768-viewport.png)         |
| /library  | delete-dialog         | 1440x900 | full     | Captured only | [Image](library-delete-dialog-1440x900-full.png)             |
| /library  | delete-dialog         | 1440x900 | viewport | Inspected     | [Image](library-delete-dialog-1440x900-viewport.png)         |
| /library  | delete-dialog         | 390x844  | full     | Captured only | [Image](library-delete-dialog-390x844-full.png)              |
| /library  | delete-dialog         | 390x844  | viewport | Inspected     | [Image](library-delete-dialog-390x844-viewport.png)          |
| /library  | drawer                | 1366x768 | full     | Captured only | [Image](library-drawer-1366x768-full.png)                    |
| /library  | drawer                | 1366x768 | viewport | Captured only | [Image](library-drawer-1366x768-viewport.png)                |
| /library  | drawer                | 1440x900 | full     | Inspected     | [Image](library-drawer-1440x900-full.png)                    |
| /library  | drawer                | 1440x900 | viewport | Inspected     | [Image](library-drawer-1440x900-viewport.png)                |
| /library  | drawer                | 390x844  | full     | Inspected     | [Image](library-drawer-390x844-full.png)                     |
| /library  | drawer                | 390x844  | viewport | Captured only | [Image](library-drawer-390x844-viewport.png)                 |
| /library  | empty                 | 1366x768 | full     | Captured only | [Image](library-empty-1366x768-full.png)                     |
| /library  | empty                 | 1366x768 | viewport | Captured only | [Image](library-empty-1366x768-viewport.png)                 |
| /library  | empty                 | 1440x900 | full     | Captured only | [Image](library-empty-1440x900-full.png)                     |
| /library  | empty                 | 1440x900 | viewport | Inspected     | [Image](library-empty-1440x900-viewport.png)                 |
| /library  | empty                 | 390x844  | full     | Inspected     | [Image](library-empty-390x844-full.png)                      |
| /library  | empty                 | 390x844  | viewport | Captured only | [Image](library-empty-390x844-viewport.png)                  |
| /library  | error                 | 1366x768 | full     | Captured only | [Image](library-error-1366x768-full.png)                     |
| /library  | error                 | 1366x768 | viewport | Inspected     | [Image](library-error-1366x768-viewport.png)                 |
| /library  | error                 | 1440x900 | full     | Captured only | [Image](library-error-1440x900-full.png)                     |
| /library  | error                 | 1440x900 | viewport | Captured only | [Image](library-error-1440x900-viewport.png)                 |
| /library  | error                 | 390x844  | full     | Captured only | [Image](library-error-390x844-full.png)                      |
| /library  | error                 | 390x844  | viewport | Inspected     | [Image](library-error-390x844-viewport.png)                  |
| /library  | filtered              | 1366x768 | full     | Captured only | [Image](library-filtered-1366x768-full.png)                  |
| /library  | filtered              | 1366x768 | viewport | Captured only | [Image](library-filtered-1366x768-viewport.png)              |
| /library  | filtered              | 1440x900 | full     | Captured only | [Image](library-filtered-1440x900-full.png)                  |
| /library  | filtered              | 1440x900 | viewport | Captured only | [Image](library-filtered-1440x900-viewport.png)              |
| /library  | filtered              | 390x844  | full     | Inspected     | [Image](library-filtered-390x844-full.png)                   |
| /library  | filtered              | 390x844  | viewport | Captured only | [Image](library-filtered-390x844-viewport.png)               |
| /library  | keyboard-return       | 1366x768 | full     | Captured only | [Image](library-keyboard-return-1366x768-full.png)           |
| /library  | keyboard-return       | 1366x768 | viewport | Inspected     | [Image](library-keyboard-return-1366x768-viewport.png)       |
| /library  | keyboard-return       | 1440x900 | full     | Captured only | [Image](library-keyboard-return-1440x900-full.png)           |
| /library  | keyboard-return       | 1440x900 | viewport | Captured only | [Image](library-keyboard-return-1440x900-viewport.png)       |
| /library  | keyboard-return       | 390x844  | full     | Captured only | [Image](library-keyboard-return-390x844-full.png)            |
| /library  | keyboard-return       | 390x844  | viewport | Inspected     | [Image](library-keyboard-return-390x844-viewport.png)        |
| /library  | loading               | 1366x768 | full     | Captured only | [Image](library-loading-1366x768-full.png)                   |
| /library  | loading               | 1366x768 | viewport | Inspected     | [Image](library-loading-1366x768-viewport.png)               |
| /library  | loading               | 1440x900 | full     | Captured only | [Image](library-loading-1440x900-full.png)                   |
| /library  | loading               | 1440x900 | viewport | Captured only | [Image](library-loading-1440x900-viewport.png)               |
| /library  | loading               | 390x844  | full     | Inspected     | [Image](library-loading-390x844-full.png)                    |
| /library  | loading               | 390x844  | viewport | Captured only | [Image](library-loading-390x844-viewport.png)                |
| /library  | no-match              | 1366x768 | full     | Captured only | [Image](library-no-match-1366x768-full.png)                  |
| /library  | no-match              | 1366x768 | viewport | Captured only | [Image](library-no-match-1366x768-viewport.png)              |
| /library  | no-match              | 1440x900 | full     | Captured only | [Image](library-no-match-1440x900-full.png)                  |
| /library  | no-match              | 1440x900 | viewport | Captured only | [Image](library-no-match-1440x900-viewport.png)              |
| /library  | no-match              | 390x844  | full     | Inspected     | [Image](library-no-match-390x844-full.png)                   |
| /library  | no-match              | 390x844  | viewport | Captured only | [Image](library-no-match-390x844-viewport.png)               |
| /library  | rename-long           | 1366x768 | full     | Captured only | [Image](library-rename-long-1366x768-full.png)               |
| /library  | rename-long           | 1366x768 | viewport | Captured only | [Image](library-rename-long-1366x768-viewport.png)           |
| /library  | rename-long           | 1440x900 | full     | Captured only | [Image](library-rename-long-1440x900-full.png)               |
| /library  | rename-long           | 1440x900 | viewport | Captured only | [Image](library-rename-long-1440x900-viewport.png)           |
| /library  | rename-long           | 390x844  | full     | Captured only | [Image](library-rename-long-390x844-full.png)                |
| /library  | rename-long           | 390x844  | viewport | Inspected     | [Image](library-rename-long-390x844-viewport.png)            |
| /strategy | default               | 1366x768 | full     | Inspected     | [Image](strategy-default-1366x768-full.png)                  |
| /strategy | default               | 1366x768 | viewport | Inspected     | [Image](strategy-default-1366x768-viewport.png)              |
| /strategy | default               | 1440x900 | full     | Inspected     | [Image](strategy-default-1440x900-full.png)                  |
| /strategy | default               | 1440x900 | viewport | Captured only | [Image](strategy-default-1440x900-viewport.png)              |
| /strategy | default               | 390x844  | full     | Inspected     | [Image](strategy-default-390x844-full.png)                   |
| /strategy | default               | 390x844  | viewport | Captured only | [Image](strategy-default-390x844-viewport.png)               |
| /strategy | error                 | 1366x768 | full     | Captured only | [Image](strategy-error-1366x768-full.png)                    |
| /strategy | error                 | 1366x768 | viewport | Captured only | [Image](strategy-error-1366x768-viewport.png)                |
| /strategy | error                 | 1440x900 | full     | Inspected     | [Image](strategy-error-1440x900-full.png)                    |
| /strategy | error                 | 1440x900 | viewport | Captured only | [Image](strategy-error-1440x900-viewport.png)                |
| /strategy | error                 | 390x844  | full     | Inspected     | [Image](strategy-error-390x844-full.png)                     |
| /strategy | error                 | 390x844  | viewport | Captured only | [Image](strategy-error-390x844-viewport.png)                 |
| /strategy | keyboard-tab          | 1366x768 | full     | Captured only | [Image](strategy-keyboard-tab-1366x768-full.png)             |
| /strategy | keyboard-tab          | 1366x768 | viewport | Captured only | [Image](strategy-keyboard-tab-1366x768-viewport.png)         |
| /strategy | keyboard-tab          | 1440x900 | full     | Captured only | [Image](strategy-keyboard-tab-1440x900-full.png)             |
| /strategy | keyboard-tab          | 1440x900 | viewport | Captured only | [Image](strategy-keyboard-tab-1440x900-viewport.png)         |
| /strategy | keyboard-tab          | 390x844  | full     | Captured only | [Image](strategy-keyboard-tab-390x844-full.png)              |
| /strategy | keyboard-tab          | 390x844  | viewport | Inspected     | [Image](strategy-keyboard-tab-390x844-viewport.png)          |
| /strategy | loading               | 1366x768 | full     | Captured only | [Image](strategy-loading-1366x768-full.png)                  |
| /strategy | loading               | 1366x768 | viewport | Captured only | [Image](strategy-loading-1366x768-viewport.png)              |
| /strategy | loading               | 1440x900 | full     | Captured only | [Image](strategy-loading-1440x900-full.png)                  |
| /strategy | loading               | 1440x900 | viewport | Inspected     | [Image](strategy-loading-1440x900-viewport.png)              |
| /strategy | loading               | 390x844  | full     | Inspected     | [Image](strategy-loading-390x844-full.png)                   |
| /strategy | loading               | 390x844  | viewport | Captured only | [Image](strategy-loading-390x844-viewport.png)               |
| /strategy | long-preview          | 1366x768 | full     | Inspected     | [Image](strategy-long-preview-1366x768-full.png)             |
| /strategy | long-preview          | 1366x768 | viewport | Captured only | [Image](strategy-long-preview-1366x768-viewport.png)         |
| /strategy | long-preview          | 1440x900 | full     | Inspected     | [Image](strategy-long-preview-1440x900-full.png)             |
| /strategy | long-preview          | 1440x900 | viewport | Captured only | [Image](strategy-long-preview-1440x900-viewport.png)         |
| /strategy | long-preview          | 390x844  | full     | Inspected     | [Image](strategy-long-preview-390x844-full.png)              |
| /strategy | long-preview          | 390x844  | viewport | Captured only | [Image](strategy-long-preview-390x844-viewport.png)          |
| /strategy | restored-draft        | 1366x768 | full     | Captured only | [Image](strategy-restored-draft-1366x768-full.png)           |
| /strategy | restored-draft        | 1366x768 | viewport | Captured only | [Image](strategy-restored-draft-1366x768-viewport.png)       |
| /strategy | restored-draft        | 1440x900 | full     | Inspected     | [Image](strategy-restored-draft-1440x900-full.png)           |
| /strategy | restored-draft        | 1440x900 | viewport | Captured only | [Image](strategy-restored-draft-1440x900-viewport.png)       |
| /strategy | restored-draft        | 390x844  | full     | Inspected     | [Image](strategy-restored-draft-390x844-full.png)            |
| /strategy | restored-draft        | 390x844  | viewport | Captured only | [Image](strategy-restored-draft-390x844-viewport.png)        |
| /strategy | saved                 | 1366x768 | full     | Inspected     | [Image](strategy-saved-1366x768-full.png)                    |
| /strategy | saved                 | 1366x768 | viewport | Captured only | [Image](strategy-saved-1366x768-viewport.png)                |
| /strategy | saved                 | 1440x900 | full     | Inspected     | [Image](strategy-saved-1440x900-full.png)                    |
| /strategy | saved                 | 1440x900 | viewport | Captured only | [Image](strategy-saved-1440x900-viewport.png)                |
| /strategy | saved                 | 390x844  | full     | Inspected     | [Image](strategy-saved-390x844-full.png)                     |
| /strategy | saved                 | 390x844  | viewport | Captured only | [Image](strategy-saved-390x844-viewport.png)                 |
| /strategy | url-preview           | 1366x768 | full     | Inspected     | [Image](strategy-url-preview-1366x768-full.png)              |
| /strategy | url-preview           | 1366x768 | viewport | Captured only | [Image](strategy-url-preview-1366x768-viewport.png)          |
| /strategy | url-preview           | 1440x900 | full     | Inspected     | [Image](strategy-url-preview-1440x900-full.png)              |
| /strategy | url-preview           | 1440x900 | viewport | Captured only | [Image](strategy-url-preview-1440x900-viewport.png)          |
| /strategy | url-preview           | 390x844  | full     | Inspected     | [Image](strategy-url-preview-390x844-full.png)               |
| /strategy | url-preview           | 390x844  | viewport | Captured only | [Image](strategy-url-preview-390x844-viewport.png)           |
| /strategy | url-validation        | 1366x768 | full     | Inspected     | [Image](strategy-url-validation-1366x768-full.png)           |
| /strategy | url-validation        | 1366x768 | viewport | Captured only | [Image](strategy-url-validation-1366x768-viewport.png)       |
| /strategy | url-validation        | 1440x900 | full     | Inspected     | [Image](strategy-url-validation-1440x900-full.png)           |
| /strategy | url-validation        | 1440x900 | viewport | Captured only | [Image](strategy-url-validation-1440x900-viewport.png)       |
| /strategy | url-validation        | 390x844  | full     | Inspected     | [Image](strategy-url-validation-390x844-full.png)            |
| /strategy | url-validation        | 390x844  | viewport | Captured only | [Image](strategy-url-validation-390x844-viewport.png)        |

120 images. 44 images received visual inspection.
