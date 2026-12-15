# Changelog

## 0.2.0

New options, aliases and types; no export was removed, renamed or narrowed. Calls that pass none of the new options behave as in 0.1.9, except for the items under "Behaviour changes you may notice".

### Added

- **Global default timeout:** `configureTools({ defaultTimeout })`, `getToolsConfig()`, `resetToolsConfig()` and `getDefaultTimeout()`, also available as `playwright-tools/config`. Helpers that defaulted to 30 s read this setting; an explicit `timeout` still wins. The setting is shared by the package root and every subpath import.
- **URL matching:** `match: 'substring' | 'regex' | 'glob'` on `waitForNetworkRequest`, the network monitor's `urlFilter` and `getEventsByUrl(pattern, match?)`. Glob follows `page.waitForURL`. Without `match`, each keeps its old matching.
- **Navigation:**
  - `waitUntil` on `waitForPageLoad`, `waitForPageIdle`, `isPageReady` and `navigateSPA`.
  - `waitForPageIdle`: `settleTime` (default 100 ms).
  - `navigateWithRetry`: `shouldRetry(error, attempt)`.
  - `navigateSPA`: `clientSide` (History API navigation without a reload).
  - `safeNavigate` `expectedUrlPattern` accepts a string (contained in the URL).
- **Retry:** `retryAction` options `timeout` (overall deadline) and `shouldRetry(error, attempt)`.
- **Network monitoring:** `report.events`, an alias of `report.requests` (non-enumerable, so JSON output is unchanged). Monitor methods work when destructured.
- **Errors and performance:** `PlaywrightToolsError<C>` and `createError<C>` for a typed context; `PerformanceMetrics.failed`.
- **Interactions:**
  - `testDispatcher` option `forbidRunOnly`.
  - `handleFileUpload` option `maxFileSize`.
  - `dragAndDrop` options `sourcePosition` and `targetPosition`.
  - `scrollToElement` accepts `behavior: "auto"`.
  - `extractTableData` overloads with a precise return type per `format`/`transformCell`.
  - `takeTimestampedScreenshot` and `debugScreenshot` options `fullPage`, `clip`, `omitBackground`, `type` and `quality`.
  - `checkAccessibility` options `checkExpanded`, `checkPressed`, `checkChecked` and `checkSelected`.
  - `extractElementData` option `includeComputedStyles`.
- **Components:**
  - `{ exact: true }` on dropdown `selectByText`, tabs `selectTabByText`, table `findRowByCellText`, combobox `selectRowByCellText` and radio group `selectByLabelText`. It matches the whole trimmed text, case-sensitive.
  - `panel?: Locator` on `createDropdown` and `createComboboxWithGrid`.
  - `searchInputSelector` on `createDropdown`.
  - `bodyRowSelector` on `createTableComponent`; `"tbody tr"` skips the header row.
  - `waitForVisible(timeout?)` on every component, and `tabs.getActivePanel()`.
  - `ComponentOptions.timeout` now works and wins over `defaultTimeout`.
- **Page objects:**
  - `measureNavigate()`, which always returns `{ result, duration, name }`.
  - `cleanup({ clearStorage?, waitForNetworkIdle? })`.
  - The `safeClick`, `safeFill`, `handleDialog` and `waitForNetworkRequest` wrappers accept every option of the helpers they wrap.
  - Typed `getBy*` overloads.
  - Methods work when destructured, and a replaced `waitForReady` or `navigate` is still used by the other methods.
- **Locator decorator:**
  - `isEnabledAndVisible(options?)`.
  - `EnhancedLocator<TCustom>`, `CustomLocatorMethod<TCustom>` and `createEnhancedLocator<TCustom>()` are generic.
  - `extendPage<P = any>()` is generic, and the new `EnhancedPage` type can be passed to it.
- **Types:**
  - New: `ComponentTextMatchOptions`, `PageObjectCleanupOptions`, `PageObjectNavigateOptions`, `PageObjectLocatorFactories`, `EnhancedLocatorMethods`, `TypedEnhancedLocator<T>`, `ToolsConfig`.
  - `AccessibilityData` gains `accessibleName` and `accessibleDescription`.
  - `ElementData` gains `style_*` and attribute keys.
  - `DialogOptions` gains `timeout` and `requireDialog`; `FileUploadOptions` gains `uploadTimeout`.
  - Helpers now use the named option types: `DialogOptions`, `ScrollOptions`, `ScreenshotOptions`, `PageIdleOptions`, `NetworkRequestOptions`, `RetryOptions`, `NavigationOptions` and others.

### Deprecated

These still work and will be removed in 1.0.

- `waitForVisibleWithRetry`: use `expect(locator).toBeVisible({ timeout })`.
- Page object `first()`, `last()` and `nth()`: use `locator.first()`, `last()` and `nth()`.
- Page object `waitForSelector()`: use `locator(selector).waitFor()`.
- Enhanced `isEnabled()`: use `isEnabledAndVisible()`. It shadows the native `Locator.isEnabled` with different semantics.
- `AccessibilityData.label` and `description`: use `accessibleName` and `accessibleDescription`.
- `ElementData.attributes` and `styles`, which were never returned.
- `PerformanceMetrics.context.error` as a failure flag: use `failed`.
- Options that never had an effect: `AccessibilityOptions.checkFocusable`, `NetworkMonitoringOptions.trackPerformance`, `NetworkRequestOptions.urlPattern`, `ComponentOptions.selector`, `ComponentOptions.enableAccessibilityChecks`, `DropdownOptions.searchable`, `ComboboxWithGridOptions.searchable` and `TableComponentOptions.includeHeaders`.
- Unused types: `WaitOptions`, `StorageOptions`, `TableExtractionOptions`, `TestDataOptions`, `Result` and `BulkResult`.

### Fixed

- `isEnhancedLocator` returns `true` for locators created with `enableEnhancedMethods: false`, and `getOriginalLocator` returns the wrapped Playwright locator for them.
- Enhanced `isEnabled({ timeout })` uses the timeout instead of always waiting 5 s.

### Behaviour changes you may notice

- **Options that used to be ignored now take effect when passed:** `PageIdleOptions.noMutations`, `analyzeSlowRequests: false`, the `check*` accessibility flags, `includeComputedStyles`, `maxFileSize`, `sourcePosition`/`targetPosition` (including through the enhanced locator's `dragTo`) and the screenshot options.
- **`measurePerformance` decorator:** a decorated method that returns a plain value now returns it synchronously. It used to always return a promise, which contradicted the declared types. Async methods are unchanged.
- **New required members on exported interfaces:** `ComponentBase` has `waitForVisible`, and `Tabs` has `getActivePanel`. These only matter to code that implements the interfaces by hand.
- **More precise return types:** `extractTableData` calls with a visible `format`, and the network monitor's `getReport()`, now return more specific types. Code that cast the result to a different shape may need updating.

## 0.1.9

Bug-fix and packaging release. No public signature was removed or narrowed; the only signature changes add optional parameters or widen option types. Calls that now behave differently because they do what their names and docs say are listed under "Behaviour fixes you may notice".

### Fixed

- **Dialogs (`handleDialog`):**
  - `expectedMessage` is checked even when the `expect` argument is omitted. A mismatch throws; the dialog is still answered.
  - A dialog that opens just as `timeout` runs out is fully handled before the call returns, so an `accept()`/`dismiss()` failure is no longer lost.
- **Navigation:**
  - `safeNavigate` checks `expectedUrlPattern` even when `expect` is omitted. `navigateWithRetry` honours it too and retries on a mismatch.
  - `assertCurrentUrl` and `handleRedirect` accept globs (`**/users/*`) and relative URLs (`/dashboard`), matched the way `page.waitForURL` matches them. With `timeout`, a successful `waitForURL` is enough. Absolute URLs without globs still need an exact match.
- **Interactions:**
  - `fillForm` fills fields one after another. Filling them in parallel raced for focus and could put text in the wrong field.
  - `pressKeyCombo` releases held modifiers when a key press fails. Before, e.g. `Shift` stayed down for the rest of the test.
  - `dragAndDrop` scrolls to the source before reading positions. Elements below the fold were dragged from stale coordinates.
- **File upload (`handleFileUpload`):**
  - Extension validation handles names without an extension, dots in directory names, Windows paths and upper-case extensions. `allowedTypes` is compared case-insensitively.
  - The JSDoc example includes `validateFileTypes: true`, which validation needs.
  - The upload wait waits for indicators to disappear only if one appeared. An unreachable fallback was removed.
- **Element queries:**
  - `elementExists` and `isElementEnabled` work for locators that match several elements. They returned `false` because of strict mode.
  - `waitForVisibleWithRetry` keeps the whole wait, backoff included, within `timeout`. An explicit `0` checks once instead of using 30 s, and small timeouts are no longer raised to 1000 ms.
  - `scrollToElement` with `behavior: 'smooth'` applies `offset` after the scroll settles. The running animation used to cancel it.
- **Waiting:**
  - `waitForTextInAnyElement` respects its timeout when a locator matches nothing (it could hang with `actionTimeout: 0`) and finds text in locators that match several elements.
  - `waitForAnyCondition` honours `timeout: 0`, fails as soon as every condition has rejected, and reports the causes.
- **Retry and errors:**
  - `ERROR_RECOVERY.timeoutExceeded` passes `reducedTimeout` to the operation on retry. It was never used.
  - `withErrorHandling` keeps the original error as `cause` and uses `String(error)` as the message for non-`Error` throws. The error code is unchanged.
  - `retryAction` with `baseDelay: 0` retries without jitter or timers.
- **Components:**
  - `pagination.goTo(n)` matches the page number exactly. `goTo(1)` used to click 10–19 when it came first.
  - `pagination.getCurrentPage()` recognises `aria-current="page"` by default.
  - `dropdown` and the combobox use their own panel: the one named by the trigger's `aria-controls`/`aria-owns`, otherwise a visible panel, inside the root first. They used to take the first panel on the page, which could be hidden or belong to another widget. `dropdown.selectByText` ignores hidden options.
  - `datePicker.selectDate` looks for the day only inside the open calendar, by `data-date`, `aria-label` or the exact day number. It used to search every `td` on the page. It still falls back to typing into the input.
  - `modal.getTitle()`, `modal.getContent()` and `alert.getText()` return `""` at once when the element is missing instead of waiting for the test timeout. `alert.getText()` returns the root's text when the root is the alert.
  - `modal.isOpen()` checks the current state instead of waiting up to 30 s.
- **Locator decorator:** `waitForEnabled()` and `waitForDisabled()` use one deadline and always fail with their own message. An inner check could time out first with Playwright's error, which made them flaky under load.
- **Page objects:** an explicit `timeout: 0` is honoured in `navigate`, `safeClick`, `safeFill`, `fillForm` and `waitForNetworkRequest`. `monitorNetworkRequests` removes its listener even when waiting throws.
- **Network monitoring:**
  - `getEventsByUrl` with a `/g` or `/y` RegExp returns every match.
  - Finished requests are released. The internal request map grew for the life of the monitor and kept every `Request` alive.
  - `exportToCsv()` escapes embedded `"` (RFC 4180).
  - `totalDataTransferred`, `averageResponseSize`, `largestResponses` and the CSV size column are in bytes, from `content-length` or the captured body. They counted characters, were 0 unless `captureResponseBodies` was on, and counted the `[Binary data: ...]` placeholder.
- **Screenshots (`debugScreenshot`):** a highlight locator that matches nothing is skipped instead of waiting (forever with `actionTimeout: 0`), and every match of a locator is highlighted.
- **Accessibility (`checkAccessibility`):** `accessibleName` and `accessibleDescription` resolve `aria-labelledby`/`aria-describedby` to text instead of returning ID strings. The name also uses `<label for>`, a wrapping `<label>`, `alt`, `title` and button values.
- **Docs:** `docs/migration-guide.md` is UTF-8. It was UTF-16, which GitHub showed as binary.

### Added

- `fillForm` option `concurrent` (default `false`) to fill fields in parallel, as before.
- `handleDialog` `expectedMessage` also accepts a string (exact match).
- `handleFileUpload` `allowedTypes` entries may omit the leading dot (`'pdf'`).
- `navigateWithRetry(page, url, options, expect?)`: optional `expect`, passed to `safeNavigate`.
- `retryAction` options `backoffMultiplier` (default 2) and `onRetry(attempt, error)`, as already declared in `RetryOptions`.
- The `ERROR_RECOVERY.timeoutExceeded` operation may take the timeout as an argument.
- `DatePickerOptions.calendarSelector`: where day cells are searched.
- `NetworkResponseData.size`: response size in bytes, when known.
- `LICENSE` (Apache-2.0) and the `license` field. Earlier versions were published without a license.
- `"engines": { "node": ">=18" }`.
- The package includes `src/`, so the declaration maps resolve and "Go to definition" opens the TypeScript source.
- CI runs the type check, unit tests and browser tests against `@playwright/test` 1.31.2, the oldest version tested. The peer range stays `1.x`.

### Behaviour fixes you may notice

- `handleDialog` and `safeNavigate`/`navigateWithRetry` with `expectedMessage`/`expectedUrlPattern` and no `expect` now throw on a mismatch. The option used to be ignored.
- `fillForm` is sequential; pass `concurrent: true` for the old behaviour.
- `enhancedLocator.pressKeys(combo)` sends keys to that locator instead of whatever had focus. `options.element` still wins.
- `waitForEnabled()`/`waitForDisabled()` treat `aria-disabled="true"` (on the element or an ancestor) and a disabled `<fieldset>` as disabled.
- `isElementEnabled` on a multi-match locator returns the state of the first match instead of `false`.
- `handleFileUpload` with `validateFileTypes: true` rejects files without an extension and accepts upper-case extensions it used to reject.
- `waitForVisibleWithRetry` with a `timeout` under 1000 ms gives up within that time.
- `waitForTextInAnyElement` returns `locator.nth(i)` when the text is in one element of a multi-element locator.
- `datePicker.selectDate` no longer clicks a cell outside a recognised calendar. With a custom calendar, pass `calendarSelector`; otherwise the date is typed into the input.
- `checkAccessibility` returns implicit roles for native elements (`<button>` → `"button"`), and `focusable` is `false` for `<a>` without `href`, disabled controls, hidden inputs and `contenteditable="false"`.
- `methodFilter` in network monitoring is case-insensitive.
- `debugScreenshot` removes only its own overlay, not any element with class `debug-overlay`.
- Network report sizes are now bytes and are non-zero when bodies are not captured.

## 0.1.8

Same code as 0.1.7. Version 0.1.7 was never published to npm, so 0.1.8 is the first published release with the changes listed under 0.1.7.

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
