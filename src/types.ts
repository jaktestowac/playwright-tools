import type { Page, Locator } from "@playwright/test";

// Common option interfaces
export interface TimeoutOptions {
  timeout?: number;
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. Use Playwright's `locator.waitFor({ state, timeout })` options instead.
 */
export interface WaitOptions extends TimeoutOptions {
  state?: "visible" | "hidden" | "attached" | "detached";
}

// Element interaction options
export interface ElementInteractionOptions extends TimeoutOptions {
  force?: boolean;
  noWaitAfter?: boolean;
  trial?: boolean;
}

// Safe interaction options with error handling
export interface SafeInteractionOptions extends ElementInteractionOptions {
  catchErrors?: boolean;
  onError?: (error: Error, context: string) => void;
}

// Form data interface
export interface FormField {
  locator: Locator;
  value: string;
}

/** Options of `takeTimestampedScreenshot` (and the screenshot part of `debugScreenshot`). */
export interface ScreenshotOptions {
  /** Directory the file is saved in. Default: the current working directory. */
  path?: string;
  /** Capture the full scrollable page. Default: true. */
  fullPage?: boolean;
  /** Capture only this area of the page. */
  clip?: { x: number; y: number; width: number; height: number };
  /** Hide the default white background, so the screenshot can have transparency (PNG only). */
  omitBackground?: boolean;
  /** Image format; also sets the file extension (`.png` or `.jpeg`). Default: "png". */
  type?: "png" | "jpeg";
  /** JPEG quality, 0-100. Only used with `type: "jpeg"`. */
  quality?: number;
}

// Navigation options
/** Options accepted by `safeNavigate` and `navigateWithRetry` (a subset of `SafeNavigateOptions`). */
export interface NavigationOptions extends TimeoutOptions {
  /** RegExp to test, or a string the final URL must contain. */
  expectedUrlPattern?: RegExp | string;
  /** Default in `safeNavigate`: `'networkidle'`, which Playwright discourages; prefer `'load'`. */
  waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
}

// Retry options
/** Options accepted by `retryAction`. */
export interface RetryOptions {
  maxRetries?: number;
  baseDelay?: number;
  maxDelay?: number;
  backoffMultiplier?: number;
  onRetry?: (attempt: number, error: Error) => void;
  /** Overall deadline in ms across all attempts and delays. Default: none. */
  timeout?: number;
  /** Return `false` to stop retrying and throw `error`. `attempt` is the failed attempt's number (1 for the first). */
  shouldRetry?: (error: any, attempt: number) => boolean;
}

// Network monitoring options
export interface NetworkMonitoringOptions {
  captureRequestBodies?: boolean;
  captureResponseBodies?: boolean;
  maxBodySize?: number;
  /** Record only requests whose URL matches. A string is matched per `match` (default: substring). */
  urlFilter?: RegExp | string;
  /**
   * How a string `urlFilter` is matched: `"substring"` (the default when omitted), `"regex"` or `"glob"`
   * (`page.waitForURL` rules: `*`, `**`, relative patterns resolved against the request's origin).
   * Ignored for a RegExp `urlFilter`.
   */
  match?: "substring" | "regex" | "glob";
  methodFilter?: string[];
  resourceTypeFilter?: string[];
  /**
   * @deprecated No effect: timings and `performanceMetrics` are always collected. Remove the option.
   */
  trackPerformance?: boolean;
  /** Fill the report's `slowRequests`. Default: true. With `false`, `slowRequests` is an empty array. */
  analyzeSlowRequests?: boolean;
  slowRequestThreshold?: number;
  maxEvents?: number;
  onError?: (error: Error, context: string) => void;
}

/** Options of `checkAccessibility`. Each `check*` flag adds one key to the result. */
export interface AccessibilityOptions {
  /** Add `role`: the explicit `role` attribute, else the implicit role of the native element. */
  checkRole?: boolean;
  /** Add `accessibleName`. */
  checkLabel?: boolean;
  /** Add `accessibleDescription`. */
  checkDescription?: boolean;
  /**
   * @deprecated No effect: `focusable` is always part of the result. Remove the option.
   */
  checkFocusable?: boolean;
  /** Add `expanded` (from `aria-expanded`, or `open` on `<details>`); left out when the element has no such state. */
  checkExpanded?: boolean;
  /** Add `pressed` (from `aria-pressed`; `"mixed"` reads as false); left out when the element has no such state. */
  checkPressed?: boolean;
  /**
   * Add `checked` (native checkbox/radio state, else `aria-checked`; `"mixed"` and indeterminate read as false);
   * left out when the element has no such state.
   */
  checkChecked?: boolean;
  /** Add `selected` (native `<option>` state, else `aria-selected`); left out when the element has no such state. */
  checkSelected?: boolean;
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. `handleStorage` takes the storage type as its
 * fifth argument (`"local"` or `"session"`).
 */
export interface StorageOptions {
  type?: "localStorage" | "sessionStorage";
}

/** Options of `handleFileUpload`. */
export interface FileUploadOptions {
  /** Wait for a common upload progress indicator to appear and then disappear. Never throws. */
  waitForUpload?: boolean;
  /** How long to wait for the progress indicators to disappear, in ms. Default: the configured default timeout (30000). */
  uploadTimeout?: number;
  /** Check file extensions against `allowedTypes`. */
  validateFileTypes?: boolean;
  /** Allowed extensions, e.g. `['.pdf', '.jpg']`; case-insensitive, the dot is optional. */
  allowedTypes?: string[];
  /** Maximum size of each file in bytes; a larger file makes the call throw before anything is uploaded. */
  maxFileSize?: number;
}

/** Options of `scrollToElement`. */
export interface ScrollOptions {
  /** Scroll behaviour. Default: "smooth". `"auto"` follows the page's CSS `scroll-behavior`. */
  behavior?: "auto" | "smooth" | "instant";
  block?: "start" | "center" | "end" | "nearest";
  inline?: "start" | "center" | "end" | "nearest";
  offset?: { x?: number; y?: number };
}

// Page idle options
/** Options of `waitForPageIdle`. */
export interface PageIdleOptions extends TimeoutOptions {
  /** Wait for `networkidle` (default: true). Playwright discourages it; prefer `waitUntil: 'load'`. */
  networkIdle?: boolean;
  /** Load state to wait for instead of `networkidle`; overrides `networkIdle`. */
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  /** Wait for finite CSS animations and transitions to finish (default: true). */
  noAnimations?: boolean;
  /** Wait for `[data-loading="true"]`, `.loading` and `.spinner` to disappear (default: false). */
  noTimers?: boolean;
  /** Wait until the DOM has had no mutations for `settleTime` ms (default: false). */
  noMutations?: boolean;
  /** Fixed wait after the other checks, and the quiet period for `noMutations`, in ms (default: 100). */
  settleTime?: number;
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. Use `ExtractTableDataOptions` (the options of
 * `extractTableData`) instead.
 */
export interface TableExtractionOptions {
  includeHeaders?: boolean;
  includeRowNumbers?: boolean;
  filterEmptyRows?: boolean;
  customHeaders?: string[];
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. Define your own type for test data factories instead.
 */
export interface TestDataOptions {
  unique?: boolean;
  length?: number;
  format?: string;
  locale?: string;
}

// Page object options
export interface PageObjectOptions {
  baseUrl?: string;
  defaultTimeout?: number;
  selectors?: Record<string, string>;
  enablePerformanceMonitoring?: boolean;
  enableAccessibilityChecks?: boolean;
}

/**
 * Options for assertion functions
 */
export interface AssertionOptions extends TimeoutOptions {
  message?: string;
  /** Whether to use soft assertions (continue on failure) */
  soft?: boolean;
  timeout?: number;
  /** Whether to run assertions concurrently for better performance */
  concurrent?: boolean;
}

/** Options of `handleDialog`. */
export interface DialogOptions {
  /** Accept the dialog (default: true); false dismisses it. */
  accept?: boolean;
  /** Text to enter in a prompt dialog (an empty string is a valid answer). */
  promptText?: string;
  /** Expected message: a RegExp to match, or a string for an exact match. */
  expectedMessage?: string | RegExp;
  /** How long to wait for the dialog after the action resolves, in ms. Default: 100. */
  timeout?: number;
  /** Throw if no dialog appeared within `timeout`. Default: false (the call returns null). */
  requireDialog?: boolean;
}

/** Options of `pressKeyCombo`. */
export interface KeyboardComboOptions {
  /** Element to focus before pressing the keys. */
  element?: Locator;
  /** Pause after each modifier key goes down, in ms. */
  delay?: number;
}

/** Options of `dragAndDrop`. */
export interface DragDropOptions {
  /** Number of intermediate mouse moves. Default: 5. */
  steps?: number;
  /** Pause after each move, in ms. Default: 100. */
  delay?: number;
  /** Point to grab, relative to the top-left corner of the source element. Default: its center. */
  sourcePosition?: { x: number; y: number };
  /** Point to drop on, relative to the top-left corner of the target element. Default: its center. */
  targetPosition?: { x: number; y: number };
}

// Network request options
/** Options of `waitForNetworkRequest`. */
export interface NetworkRequestOptions extends TimeoutOptions {
  /** HTTP method to match, case-insensitive. Default: any. */
  method?: string;
  /** Response status to match. Default: any. */
  status?: number;
  /**
   * How a string URL pattern is matched: `"substring"`, `"regex"` or `"glob"`. Recommended. When omitted,
   * a string matches as a substring or, when it is a valid regex, as a regex (legacy behaviour).
   */
  match?: "substring" | "regex" | "glob";
  /**
   * @deprecated Ignored: `waitForNetworkRequest` takes the URL pattern as its second argument. Pass it there instead.
   */
  urlPattern?: RegExp | string;
}

/** Options of `extractElementData`. */
export interface ElementDataOptions {
  /** Attribute names to read; each becomes a top-level key of the result (value `string | null`). */
  attributes?: string[];
  /** Add `text` (the text content). Default: true. */
  includeText?: boolean;
  /** CSS properties to read; each becomes a `style_<property>` key of the result. */
  includeStyles?: string[];
  /** Add `computedStyles`: every computed CSS property of the element. Default: false. */
  includeComputedStyles?: boolean;
}

/**
 * What `extractElementData` returns: `text`, one top-level key per requested attribute (`string | null`),
 * one `style_<property>` key per requested style, and `computedStyles` when asked for.
 */
export interface ElementData {
  /** Text content (`""` when the element has none). Present unless `includeText: false`. */
  text?: string;
  /** @deprecated Never returned: attributes are top-level keys (`data.id`, `data.href`). Use `data[name]` instead. */
  attributes?: Record<string, string>;
  /** @deprecated Never returned: styles are flat `style_<property>` keys. Use `data["style_color"]` instead. */
  styles?: Record<string, string>;
  /** Every computed CSS property, present only with `includeComputedStyles: true`. */
  computedStyles?: Record<string, string>;
  /** A requested style, e.g. `style_color`. */
  [style: `style_${string}`]: string;
  /** A requested attribute (`string | null`), or any of the keys above. */
  [key: string]: unknown;
}

/** What `checkAccessibility` returns. Only the keys asked for are present, except `focusable`, which always is. */
export interface AccessibilityData {
  /**
   * Explicit or implicit ARIA role (with `checkRole`). At runtime it is `null` when no role could be determined.
   */
  role?: string;
  /** Accessible name (with `checkLabel`). */
  accessibleName?: string;
  /** Accessible description (with `checkDescription`), or null when the element has none. */
  accessibleDescription?: string | null;
  /** @deprecated Never returned. Use `accessibleName` instead. */
  label?: string;
  /** @deprecated Never returned. Use `accessibleDescription` instead. */
  description?: string;
  /** Whether the element can receive keyboard focus. Always present. */
  focusable?: boolean;
  /** Expanded state (with `checkExpanded`), when the element has one. */
  expanded?: boolean;
  /** Pressed state (with `checkPressed`), when the element has one. */
  pressed?: boolean;
  /** Checked state (with `checkChecked`), when the element has one. */
  checked?: boolean;
  /** Selected state (with `checkSelected`), when the element has one. */
  selected?: boolean;
}

export interface NetworkRequestData {
  id: string;
  timestamp: number;
  url: string;
  method: string;
  headers: Record<string, string>;
  postData?: string;
  resourceType: string;
  timing: {
    startTime: number;
    endTime?: number;
    duration?: number;
  };
}

export interface NetworkResponseData {
  id: string;
  timestamp: number;
  url: string;
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body?: string;
  /** Response size in bytes, when known (from `content-length` or the captured body). */
  size?: number;
  timing: {
    responseTime: number;
    duration: number;
  };
}

export interface NetworkEvent {
  id: string;
  type: "request" | "response" | "requestfailed";
  timestamp: number;
  request?: NetworkRequestData;
  response?: NetworkResponseData;
  error?: string;
}

export interface NetworkMonitoringReport {
  summary: {
    totalRequests: number;
    totalResponses: number;
    failedRequests: number;
    averageResponseTime: number;
    slowestRequest?: NetworkEvent;
    fastestRequest?: NetworkEvent;
    totalDataTransferred: number;
    monitoringDuration: number;
  };
  /**
   * Every captured event (requests, responses and failures), not only requests.
   * The same array is available as `events`, the clearer name.
   */
  requests: NetworkEvent[];
  /**
   * Every captured event; the same array as `requests`. Set by `getReport()` (non-enumerable, so it is
   * not duplicated in JSON output or object spreads). Optional here so hand-built reports stay valid.
   */
  events?: NetworkEvent[];
  slowRequests: NetworkEvent[];
  failedRequests: NetworkEvent[];
  performanceMetrics: {
    requestsPerSecond: number;
    averageRequestSize: number;
    averageResponseSize: number;
    cacheHitRate?: number;
  };
  urlAnalysis: {
    mostFrequentUrls: Array<{ url: string; count: number }>;
    largestResponses: Array<{ url: string; size: number }>;
    slowestEndpoints: Array<{ url: string; averageTime: number }>;
  };
}

/** A test entry for `testDispatcher` (the default of its type parameter). */
export interface TestConfig {
  /** Leave this entry out (ignored when any entry has `runOnly`). */
  skip?: boolean;
  /** Run only the entries that have this flag. */
  runOnly?: boolean;
  [key: string]: any;
}

/** Options of `testDispatcher`. */
export interface TestDispatcherOptions<T = any> {
  /** Throw on invalid input (null, undefined or a non-array) instead of returning `[]`. Default: false. */
  shouldThrow?: boolean;
  /** Extra filter applied to the selected entries. */
  customFilter?: (test: T) => boolean;
  /**
   * Throw when any entry has `runOnly: true`, like Playwright's `forbidOnly`. Set it on CI, e.g.
   * `forbidRunOnly: !!process.env.CI`, so a `runOnly` left in by mistake cannot silently skip tests.
   * Default: false.
   */
  forbidRunOnly?: boolean;
}

// Performance measurement types
export interface PerformanceMetrics {
  duration: number;
  startTime: number;
  endTime: number;
  memoryUsage?: {
    rss: number;
    heapTotal: number;
    heapUsed: number;
    external: number;
    arrayBuffers: number;
  };
  /**
   * Context passed to the measurement. On failure the monitor also sets `context.error = true`;
   * that flag is kept for compatibility but deprecated: read `failed` instead.
   */
  context?: Record<string, any>;
  /** `true` when the measured operation threw or rejected. */
  failed?: boolean;
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. Define your own result type instead.
 */
export interface Result<T> {
  success: boolean;
  data?: T;
  error?: Error;
  duration?: number;
}

/**
 * @deprecated Unused by any helper; will be removed in 1.0. Define your own result type instead.
 */
export interface BulkResult<T> {
  results: Array<Result<T>>;
  successful: number;
  failed: number;
  total: number;
}

// Component abstractions
export interface ComponentOptions extends TimeoutOptions {
  /**
   * Timeout in milliseconds for the component's waits (`waitForReady`, `isVisible`,
   * `waitForVisible`, waiting for a dropdown/combobox panel to open).
   * Takes precedence over `defaultTimeout`. When neither is set, the library-wide default
   * applies (30000 unless changed with `configureTools({ defaultTimeout })`).
   */
  timeout?: number;
  /**
   * @deprecated Not used: components take their root as a Locator argument. Use the `root` argument instead.
   */
  selector?: string;
  /**
   * Timeout in milliseconds for the component's waits. Same as `timeout`; `timeout` wins when both are set.
   */
  defaultTimeout?: number;
  /**
   * @deprecated Not used by any component; setting it has no effect. Use `checkAccessibility` (or `createPageObject({ enableAccessibilityChecks })`) instead.
   */
  enableAccessibilityChecks?: boolean;
}

/** Text matching for component methods that find an element by its text. */
export interface ComponentTextMatchOptions {
  /**
   * `true`: the element's whole text, trimmed, must equal the given text (case-sensitive).
   * Default `false`: case-insensitive substring match, so "Apple" also matches "Pineapple".
   */
  exact?: boolean;
}

export interface ComponentBase {
  page: Page;
  root: Locator;
  options?: ComponentOptions;
  locator(selector: string): Locator;
  waitForReady(timeout?: number): Promise<void>;
  /**
   * Waits up to `timeout` (default: the component's timeout) for the root to become visible
   * and resolves `true`, or `false` when it does not. It does not return the current state
   * at once; for that use `root.isVisible()`. Same as {@link ComponentBase.waitForVisible}.
   */
  isVisible(timeout?: number): Promise<boolean>;
  /**
   * Waits up to `timeout` (default: the component's timeout) for the root to become visible.
   * Resolves `true` when it does, `false` when the timeout passes. Never throws on timeout.
   */
  waitForVisible(timeout?: number): Promise<boolean>;
  extend<T>(extensions: T): this & T;
}

// Combobox whose dropdown items are a grid
export interface ComboboxWithGridOptions extends ComponentOptions {
  openOnFocus?: boolean;
  /** Selector for click/focus target to open the combobox */
  triggerSelector?: string;
  dropdownSelector?: string; // selector for dropdown panel
  gridSelector?: string; // selector for grid inside dropdown
  rowSelector?: string; // selector for each row inside grid
  cellSelector?: string; // default cell selector within a row
  /**
   * @deprecated Not used; `search()` is always available and looks for `searchInputSelector`. Use `searchInputSelector` instead.
   */
  searchable?: boolean;
  /** Selector for search input within the combobox root */
  searchInputSelector?: string;
  /**
   * The dropdown panel itself. When set, it is used as is, ahead of `dropdownSelector`
   * and the trigger's aria-controls / aria-owns.
   */
  panel?: Locator;
}

export interface ComboboxWithGrid extends ComponentBase {
  open(): Promise<void>;
  close(): Promise<void>;
  isOpen(): Promise<boolean>;
  toggle(): Promise<void>;
  search?(query: string): Promise<void>;
  getRows(): Locator;
  getRow(index: number): Locator;
  getCell(rowIndex: number, cellSelector?: string): Locator;
  selectRow(index: number): Promise<void>;
  /** Clicks the first row with a cell matching `cellSelector` whose text contains `text` (or equals it with `{ exact: true }`). */
  selectRowByCellText(cellSelector: string, text: string, options?: ComponentTextMatchOptions): Promise<void>;
}

// Modal / Dialog
export interface ModalOptions extends ComponentOptions {
  titleSelector?: string;
  contentSelector?: string;
  confirmSelector?: string;
  cancelSelector?: string;
  closeSelector?: string;
}

export interface Modal extends ComponentBase {
  open(): Promise<void>;
  close(): Promise<void>;
  isOpen(): Promise<boolean>;
  getTitle(): Promise<string>;
  getContent(): Promise<string>;
  confirm(): Promise<void>;
  cancel(): Promise<void>;
}

// Dropdown (simple)
export interface DropdownOptions extends ComponentOptions {
  triggerSelector?: string;
  panelSelector?: string;
  optionSelector?: string;
  /**
   * @deprecated Not used; `search()` is always available and looks for `searchInputSelector`. Use `searchInputSelector` instead.
   */
  searchable?: boolean;
  /**
   * The dropdown panel itself. When set, it is used as is, ahead of `panelSelector`
   * and the trigger's aria-controls / aria-owns.
   */
  panel?: Locator;
  /**
   * Selector for the search input inside the root, used by `search()`.
   * Default: `input[type="search"], input[placeholder], input[aria-label*="search"]`.
   */
  searchInputSelector?: string;
}

export interface Dropdown extends ComponentBase {
  open(): Promise<void>;
  close(): Promise<void>;
  isOpen(): Promise<boolean>;
  getOptions(): Locator;
  /** Clicks the first visible option whose text contains `text` (or equals it with `{ exact: true }`). */
  selectByText(text: string, options?: ComponentTextMatchOptions): Promise<void>;
  selectByIndex(index: number): Promise<void>;
  search?(query: string): Promise<void>;
}

// Table component helpers
export interface TableComponentOptions extends ComponentOptions {
  headerSelector?: string;
  /** Selector for rows. Default: `"tr"`. `bodyRowSelector` takes precedence when both are set. */
  rowSelector?: string;
  cellSelector?: string;
  /**
   * Selector for the data rows used by `getRows`, `getRow`, `getCell`, `extractRowData`,
   * `findRowByCellText` and `selectRow`. Default: `rowSelector`, then `"tr"`, which also counts
   * the header row. Use `"tbody tr"` to skip the header so index 0 is the first data row.
   */
  bodyRowSelector?: string;
  /**
   * @deprecated Not used by `createTableComponent`; setting it has no effect. Use `bodyRowSelector: "tbody tr"` to leave out the header row instead.
   */
  includeHeaders?: boolean;
}

export interface TableComponent extends ComponentBase {
  getHeaders(): Promise<string[]>;
  getRows(): Locator;
  getRow(index: number): Locator;
  getCell(rowIndex: number, colIndex: number): Locator;
  extractRowData(index: number): Promise<string[]>;
  /**
   * Rows whose text contains `text`. With `{ exact: true }`: rows with a cell
   * (`cellSelector`) whose trimmed text equals `text`.
   */
  findRowByCellText(text: string, options?: ComponentTextMatchOptions): Locator;
  selectRow(index: number): Promise<void>;
}

// DatePicker
export interface DatePickerOptions extends ComponentOptions {
  inputSelector?: string;
  calendarButtonSelector?: string;
  dayCellSelector?: string;
  /**
   * Selector for the opened calendar popup. Day cells are only searched inside it.
   * Default: `[role="dialog"], [role="grid"], .calendar, .datepicker, .ui-datepicker,
   * .flatpickr-calendar, .react-datepicker` (inside the root first, then visible ones on the page).
   */
  calendarSelector?: string;
}

export interface DatePicker extends ComponentBase {
  openCalendar(): Promise<void>;
  selectDate(date: string | Date): Promise<void>;
  setDate(value: string): Promise<void>;
  getValue(): Promise<string>;
  clear(): Promise<void>;
}

// Tabs
export interface TabsOptions extends ComponentOptions {
  tabSelector?: string;
  /**
   * Selector for tab panels, used by `getActivePanel()` when the active tab has no
   * aria-controls. Default: `[role="tabpanel"], .tab-panel`.
   */
  panelSelector?: string;
}

export interface Tabs extends ComponentBase {
  selectTab(index: number): Promise<void>;
  /** Clicks the first tab whose text contains `text` (or equals it with `{ exact: true }`). */
  selectTabByText(text: string, options?: ComponentTextMatchOptions): Promise<void>;
  getActiveTab(): Locator;
  getTabs(): Locator;
  /**
   * The panel of the active tab: the element named by its aria-controls, or else the first
   * visible `panelSelector` match inside the root.
   */
  getActivePanel(): Promise<Locator>;
}

// Pagination
export interface PaginationOptions extends ComponentOptions {
  nextSelector?: string;
  prevSelector?: string;
  pageSelector?: string;
  currentSelector?: string;
}

export interface Pagination extends ComponentBase {
  next(): Promise<void>;
  prev(): Promise<void>;
  goTo(pageNumber: number): Promise<void>;
  getCurrentPage(): Promise<number | null>;
  totalPages(): Promise<number | null>;
}

// Text input
export interface TextInputOptions extends ComponentOptions {
  inputSelector?: string;
}

export interface TextInput extends ComponentBase {
  getInput(): Locator;
  fill(value: string): Promise<void>;
  clear(): Promise<void>;
  getValue(): Promise<string>;
  focus(): Promise<void>;
  press(key: string): Promise<void>;
}

// Checkbox
export interface CheckboxOptions extends ComponentOptions {
  checkboxSelector?: string;
}

export interface Checkbox extends ComponentBase {
  getCheckbox(): Locator;
  check(): Promise<void>;
  uncheck(): Promise<void>;
  toggle(): Promise<void>;
  isChecked(): Promise<boolean>;
}

// Radio group
export interface RadioGroupOptions extends ComponentOptions {
  radioSelector?: string;
}

export interface RadioGroup extends ComponentBase {
  getRadios(): Locator;
  selectByValue(value: string): Promise<void>;
  /** Clicks the first `<label>` whose text contains `text` (or equals it with `{ exact: true }`). */
  selectByLabelText(text: string, options?: ComponentTextMatchOptions): Promise<void>;
}

// Alert / Toast
export interface AlertOptions extends ComponentOptions {
  messageSelector?: string;
  closeSelector?: string;
}

export interface Alert extends ComponentBase {
  getText(): Promise<string>;
  close(): Promise<void>;
}

// Accordion
export interface AccordionOptions extends ComponentOptions {
  headerSelector?: string;
  panelSelector?: string;
}

export interface Accordion extends ComponentBase {
  getHeader(): Locator;
  getPanel(): Locator;
  isExpanded(): Promise<boolean>;
  expand(): Promise<void>;
  collapse(): Promise<void>;
  toggle(): Promise<void>;
}
