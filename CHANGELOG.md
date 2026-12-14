# Changelog

## 0.1.7

Bug-fix release. No public signature was removed or narrowed. A few calls that used to misbehave now do what their names and docs say; those are listed under "Behaviour fixes you may notice".

### Fixed

- **Components:**
  - Comma-separated selectors are now grouped before text, value or state filters are appended. Affected methods:
    - `tabs.selectTabByText` and `getActiveTab`
    - `radioGroup.selectByValue`
    - `pagination.goTo` and `getCurrentPage`
    - `dropdown.selectByText`, `open` and `isOpen`
    - `table.findRowByCellText`
    - `datePicker.selectDate`
    - the combobox's `open`, `isOpen` and `selectRowByCellText`

    Previously these acted on the first element of the list, whatever its text was.
  - `datePicker.selectDate(date)` formats a `Date` in local time. It used `toISOString()`, which picks the previous day in UTC+ timezones.
  - `textInput.getValue()` works for `contenteditable` elements, which the default selector matches.
  - `pagination.getCurrentPage()` finds `a.page.active`, and returns `null` instead of `0` for an empty label.
  - `accordion.isExpanded()` without `aria-expanded` checks panel visibility immediately, so `expand()` no longer waits for the full timeout first.
- **Locator decorator:** `waitForEnabled()` and `waitForDisabled()` wait for the state. Before, they checked it once and returned. They now throw after the timeout.
- **Tables:** `findTableCell(..., { throwIfNotFound: false })` returns a locator that matches nothing (`count()` is 0) on a miss. It used to return the last cell.
- **Dialogs (`handleDialog`):**
  - A mismatched `expectedMessage` fails the call itself. The dialog is still answered, so the page is not left blocked.
  - `promptText: ""` is sent as the answer.
  - `accept: false` dismisses prompts too.
  - The call returns as soon as the dialog is handled.
- **Performance:** `PerformanceAlertMonitor` raises alerts. Before, the alert check was never called.
- **Navigation:** `waitForPageIdle()` with the default `noAnimations: true` no longer times out on every page. It uses `document.getAnimations()` and ignores infinite animations such as spinners.
- **Retry and options:** an explicit `0` is honoured instead of being replaced by the default. This covers:
  - `retryAction`: `maxRetries`, `baseDelay`, `maxDelay`
  - `dragAndDrop`: `delay`, `steps`
  - `handleFileUpload`: `uploadTimeout`
  - `waitForVisibleWithRetry`: `retries`
  - `createPageObject`: `defaultTimeout`
  - `waitForPageIdle` and `waitForNetworkRequest`: `timeout`

  `elementExists` and `isElementEnabled` with `timeout: 0` check immediately.
- **Interactions:**
  - `safeClick` and `safeFill` apply `timeout` to the click/fill itself, not only to the visibility wait.
  - On error, `catchErrors: true` returns promptly even when the element does not exist.
  - `safeFill` no longer forwards the click-only `trial` option to `fill()`.
- **Screenshots:** the `debugScreenshot` overlay shows one annotation per line and renders annotation text as plain text. The overlay and highlight borders are removed even if the screenshot fails. Highlighted elements get their own inline `border` and `box-shadow` back.
- **Network monitoring:**
  - Responses are always paired with their request. A fast response could arrive before the request was registered.
  - `stop()` waits for event handlers that are still running, so a report taken right after it is complete.
  - Explicit `undefined` options fall back to the defaults.
  - `/g` URL filters no longer skip every other request.
  - A restarted monitor reports a correct duration.
- **Network:** `waitForNetworkRequest` no longer throws inside its predicate for strings that are not valid regular expressions (`"**/api"`, `"?q=["`). It also accepts a `RegExp`.

### Added

- `handleDialog` options `timeout` (how long to wait for a dialog after the action; default 100 ms, as before) and `requireDialog` (throw when no dialog appears; default `false`).
- Subpath exports `playwright-tools/components` and `playwright-tools/locator-decorator`. Both were already available from the package root.
- Real-browser regression tests (`npm run test:browser`) and a CI workflow.

### Behaviour fixes you may notice

- `waitForEnabled` and `waitForDisabled` now throw when the state is not reached in time. They used to resolve silently.
- `handleDialog` with `accept: false` and `promptText` now dismisses the prompt. It used to accept it.
- `safeClick` and `safeFill` with `timeout` can now fail faster when the element is covered or disabled.

### Internal

- Lint works again: the ESLint config name was wrong and the scripts pointed at a missing `examples/` folder. All sources are formatted with Prettier.
- Type declarations are generated once, by `tsc`. tsup no longer emits `.d.ts`/`.d.mts`, which `tsc` overwrote anyway.
