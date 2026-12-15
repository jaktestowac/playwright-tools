import type { Page, Locator } from "@playwright/test";
import { safeNavigate, waitForPageIdle } from "./navigation";
import { takeTimestampedScreenshot, debugScreenshot as _debugScreenshot } from "./screenshots";
import { measureTime, waitForTextInAnyElement, waitForAnyCondition } from "./waiting";
import { safeClick, safeFill, fillForm } from "./interactions";
import {
  waitForElements,
  elementExists,
  getTextsFromElements,
  getAttributesFromElements,
  isElementEnabled,
  extractElementData,
} from "./element-queries";
import { retryAction } from "./retry";
import { checkAccessibility } from "./accessibility";
import { handleStorage } from "./storage";
import { waitForNetworkRequest } from "./network";
import { handleDialog } from "./dialogs";
import { extractTableData } from "./tables";
import { pressKeyCombo, dragAndDrop, handleFileUpload } from "./advanced-interactions";
import { getDefaultTimeout } from "./config";
import { FormField, PageObjectOptions } from "./types";

/** The object returned by {@link createPageObject}. Use it to type variables and parameters. */
export type PageObject = ReturnType<typeof createPageObject>;

export interface WithComponentsOptions {
  /**
   * When true, the components factory runs on first access of `page.components`.
   * The result is cached.
   */
  lazy?: boolean;
}

export type ComponentsFactory<TComponents extends object> = (pageObject: PageObject) => TComponents;

export interface BulkElementOperation {
  locators: Locator[];
  timeout?: number;
}

/** Options for the page object's `cleanup()`. Without them, `cleanup()` behaves as in 0.1.x. */
export interface PageObjectCleanupOptions {
  /**
   * Clear `localStorage`. Default: true only when `options.baseUrl` was passed to
   * `createPageObject` (the 0.1.x behaviour).
   */
  clearStorage?: boolean;
  /** Wait for the `networkidle` load state first. Default: true. */
  waitForNetworkIdle?: boolean;
}

/** Options accepted by the page object's `navigate()` and `measureNavigate()`. */
export interface PageObjectNavigateOptions {
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  expectedUrlPattern?: RegExp;
  timeout?: number;
}

/**
 * The page object's `getBy*` locator factories. Each has a signature typed like the
 * matching `Page` method (for autocompletion), followed by the 0.1.x loose signature.
 */
export interface PageObjectLocatorFactories {
  getByRole(...args: Parameters<Page["getByRole"]>): Locator;
  getByRole(role: any, options?: any): Locator;
  getByText(...args: Parameters<Page["getByText"]>): Locator;
  getByText(text: string | RegExp, options?: any): Locator;
  getByLabel(...args: Parameters<Page["getByLabel"]>): Locator;
  getByLabel(text: string | RegExp, options?: any): Locator;
  getByPlaceholder(...args: Parameters<Page["getByPlaceholder"]>): Locator;
  getByPlaceholder(text: string | RegExp, options?: any): Locator;
  getByAltText(...args: Parameters<Page["getByAltText"]>): Locator;
  getByAltText(text: string | RegExp, options?: any): Locator;
  getByTitle(...args: Parameters<Page["getByTitle"]>): Locator;
  getByTitle(text: string | RegExp, options?: any): Locator;
}

/**
 * Picks the object a page-object method should call other methods on: `this` when the
 * method was called on an object (so a method replaced on that object is used), otherwise
 * the page object itself (the method was destructured or passed as a callback).
 */
function receiver<T>(ctx: T, holder: { self?: unknown }): T {
  if (ctx !== null && typeof ctx === "object" && (ctx as unknown) !== globalThis) return ctx;
  return holder.self as T;
}

/**
 * Create an enhanced page object with comprehensive functionality.
 * Provides a rich set of utilities for page interactions, testing, and automation.
 *
 * Methods can be destructured (`const { reload } = loginPage`). Methods that call other
 * methods (e.g. `reload` calls `waitForReady`) call them through the page object, so a
 * method you replace (directly or with `extend`) is used by the others too.
 *
 * Timeouts default to `options.defaultTimeout`, else to the library default set with
 * `configureTools({ defaultTimeout })` (30000 ms unless changed), read on every call.
 *
 * @param page - The Playwright page instance
 * @param baseUrl - Base URL for the page
 * @param options - Optional configuration for the page object
 * @returns Enhanced page object with extensive capabilities
 *
 * @example
 * ```typescript
 * const loginPage = createPageObject(page, '/login', {
 *   defaultTimeout: 10000,
 *   enableAccessibilityChecks: true
 * });
 *
 * await loginPage.navigate();
 * await loginPage.waitForReady();
 * await loginPage.fillForm([
 *   { locator: loginPage.getByLabel('Username'), value: 'john.doe' },
 *   { locator: loginPage.getByLabel('Password'), value: 'secret123' }
 * ]);
 * await loginPage.safeClick(loginPage.getByRole('button', { name: 'Login' }));
 * ```
 */
export function createPageObject(page: Page, baseUrl: string, options: PageObjectOptions = {}) {
  const ownDefaultTimeout = options.defaultTimeout;
  /** The page object's default timeout, read at call time so `configureTools` applies. */
  const defaultTimeout = () => ownDefaultTimeout ?? getDefaultTimeout();
  const enablePerformanceMonitoring = options.enablePerformanceMonitoring || false;
  const enableAccessibilityChecks = options.enableAccessibilityChecks || false;
  const holder: { self?: unknown } = {};

  const runNavigate = (navOptions?: PageObjectNavigateOptions) =>
    safeNavigate(page, baseUrl, {
      ...navOptions,
      timeout: navOptions?.timeout ?? defaultTimeout(),
    });

  function getByRole(...args: Parameters<Page["getByRole"]>): Locator;
  function getByRole(role: any, options?: any): Locator;
  function getByRole(role: any, options?: any): Locator {
    return page.getByRole(role, options);
  }

  function getByText(...args: Parameters<Page["getByText"]>): Locator;
  function getByText(text: string | RegExp, options?: any): Locator;
  function getByText(text: string | RegExp, options?: any): Locator {
    return page.getByText(text, options);
  }

  function getByLabel(...args: Parameters<Page["getByLabel"]>): Locator;
  function getByLabel(text: string | RegExp, options?: any): Locator;
  function getByLabel(text: string | RegExp, options?: any): Locator {
    return page.getByLabel(text, options);
  }

  function getByPlaceholder(...args: Parameters<Page["getByPlaceholder"]>): Locator;
  function getByPlaceholder(text: string | RegExp, options?: any): Locator;
  function getByPlaceholder(text: string | RegExp, options?: any): Locator {
    return page.getByPlaceholder(text, options);
  }

  function getByAltText(...args: Parameters<Page["getByAltText"]>): Locator;
  function getByAltText(text: string | RegExp, options?: any): Locator;
  function getByAltText(text: string | RegExp, options?: any): Locator {
    return page.getByAltText(text, options);
  }

  function getByTitle(...args: Parameters<Page["getByTitle"]>): Locator;
  function getByTitle(text: string | RegExp, options?: any): Locator;
  function getByTitle(text: string | RegExp, options?: any): Locator {
    return page.getByTitle(text, options);
  }

  const locatorFactories: PageObjectLocatorFactories = {
    getByRole,
    getByText,
    getByLabel,
    getByPlaceholder,
    getByAltText,
    getByTitle,
  };

  const pageObject = {
    page,
    baseUrl,
    options,

    // Core Navigation Methods
    /**
     * Navigates to `baseUrl`. Returns `{ result, duration, name }` when the page object was
     * created with `enablePerformanceMonitoring: true`, otherwise nothing.
     * Use `measureNavigate()` when you always want the measured shape.
     */
    async navigate(navOptions?: {
      waitUntil?: "load" | "domcontentloaded" | "networkidle";
      expectedUrlPattern?: RegExp;
      timeout?: number;
    }) {
      return enablePerformanceMonitoring
        ? measureTime(() => runNavigate(navOptions), `navigate-${baseUrl}`)
        : runNavigate(navOptions);
    },

    /**
     * Navigates to `baseUrl` and always returns `{ result, duration, name }`,
     * whatever `enablePerformanceMonitoring` is set to.
     */
    async measureNavigate(navOptions?: PageObjectNavigateOptions) {
      return measureTime(() => runNavigate(navOptions), `navigate-${baseUrl}`);
    },

    async waitForReady(timeout: number = defaultTimeout()) {
      await waitForPageIdle(page, { timeout });
    },

    async reload(options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" }) {
      const po = receiver(this, holder);
      await page.reload(options);
      await po.waitForReady();
    },

    async goBack() {
      const po = receiver(this, holder);
      await page.goBack();
      await po.waitForReady();
    },

    async goForward() {
      const po = receiver(this, holder);
      await page.goForward();
      await po.waitForReady();
    },

    // Enhanced Element Interactions
    /**
     * Clicks with {@link safeClick}. Accepts all of its options (`force`, `catchErrors`,
     * `onError`, ...) plus `retries`. With `catchErrors: true` a failed click returns false
     * and is not retried.
     */
    async safeClick(
      locator: Locator,
      clickOptions?: NonNullable<Parameters<typeof safeClick>[1]> & { retries?: number },
    ) {
      const { retries, ...rest } = clickOptions ?? {};
      const operation = () => safeClick(locator, { ...rest, timeout: rest.timeout ?? defaultTimeout() });

      if (retries) {
        return retryAction(operation, { maxRetries: retries });
      }
      return operation();
    },

    /**
     * Fills with {@link safeFill}. Accepts all of its options (`force`, `catchErrors`,
     * `onError`, ...) plus `retries`. With `catchErrors: true` a failed fill returns false
     * and is not retried.
     */
    async safeFill(
      locator: Locator,
      text: string,
      fillOptions?: NonNullable<Parameters<typeof safeFill>[2]> & { retries?: number },
    ) {
      const { retries, ...rest } = fillOptions ?? {};
      const operation = () => safeFill(locator, text, { ...rest, timeout: rest.timeout ?? defaultTimeout() });

      if (retries) {
        return retryAction(operation, { maxRetries: retries });
      }
      return operation();
    },

    async fillForm(formFields: FormField[], formOptions?: { timeout?: number; validateAfterFill?: boolean }) {
      await fillForm(formFields, { timeout: formOptions?.timeout ?? defaultTimeout() });

      if (formOptions?.validateAfterFill) {
        // Validate all fields were filled correctly
        for (const field of formFields) {
          const value = await field.locator.inputValue();
          if (value !== field.value) {
            throw new Error(`Form field validation failed. Expected: ${field.value}, Actual: ${value}`);
          }
        }
      }
    },

    // Bulk Element Operations
    async waitForElements(locators: Locator[], timeout: number = defaultTimeout()) {
      return waitForElements(locators, { timeout });
    },

    async getTextsFromElements(locators: Locator[]) {
      return getTextsFromElements(locators);
    },

    async getAttributesFromElements(locators: Locator[], attributeName: string) {
      return getAttributesFromElements(locators, attributeName);
    },

    async checkElementsExistence(locators: Locator[], timeout: number = defaultTimeout()) {
      const checks = locators.map((locator) => elementExists(locator, { timeout }));
      return Promise.all(checks);
    },

    async validateElementsEnabled(locators: Locator[], timeout: number = defaultTimeout()) {
      const checks = locators.map((locator) => isElementEnabled(locator, { timeout }));
      return Promise.all(checks);
    },

    // Advanced Interactions
    async dragAndDrop(
      sourceLocator: Locator,
      targetLocator: Locator,
      dropOptions?: {
        steps?: number;
        delay?: number;
      },
    ) {
      return dragAndDrop(sourceLocator, targetLocator, dropOptions);
    },

    async handleFileUpload(
      fileInputLocator: Locator,
      filePaths: string[],
      uploadOptions?: {
        waitForUpload?: boolean;
        validateFileTypes?: boolean;
        allowedTypes?: string[];
      },
    ) {
      return handleFileUpload(fileInputLocator, filePaths, uploadOptions);
    },

    async pressKeyCombo(keys: string, keyOptions?: { element?: Locator }) {
      return pressKeyCombo(page, keys, keyOptions);
    },

    // Enhanced Screenshots and Visual Testing
    async takeScreenshot(
      name: string,
      screenshotOptions?: {
        path?: string;
        fullPage?: boolean;
        clip?: { x: number; y: number; width: number; height: number };
      },
    ) {
      return takeTimestampedScreenshot(page, name, screenshotOptions);
    },
    async debugScreenshot(
      name: string,
      debugOptions?: {
        path?: string;
        highlightElements?: Locator[];
        annotations?: string[];
      },
    ) {
      return _debugScreenshot(page, name, debugOptions);
    },

    async takeElementScreenshot(locator: Locator, name: string) {
      const elementHandle = await locator.elementHandle();
      if (elementHandle) {
        return elementHandle.screenshot({ path: `${name}-${Date.now()}.png` });
      }
      throw new Error(`Element not found for screenshot: ${name}`);
    },

    // Performance Monitoring
    /** Measures `navigate()` (called through the page object, so a replaced `navigate` is measured). */
    async measurePageLoad() {
      const po = receiver(this, holder);
      return measureTime(() => po.navigate(), `page-load-${baseUrl}`);
    },

    async measureOperation<T>(operation: () => Promise<T>, operationName: string) {
      return measureTime(operation, operationName);
    },

    // Page State and Information
    async extractAllText() {
      return (await page.textContent("body")) || "";
    },

    async getPageTitle() {
      return page.title();
    },

    async getCurrentUrl() {
      return page.url();
    },

    async getPageMetadata() {
      return page.evaluate(() => {
        const title = document.title;
        const description = document.querySelector('meta[name="description"]')?.getAttribute("content") || "";
        const keywords = document.querySelector('meta[name="keywords"]')?.getAttribute("content") || "";
        const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute("href") || "";

        return { title, description, keywords, canonical, url: window.location.href };
      });
    },

    async getPagePerformanceMetrics() {
      return page.evaluate(() => {
        const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
        return {
          domContentLoaded: navigation.domContentLoadedEventEnd - navigation.domContentLoadedEventStart,
          loadComplete: navigation.loadEventEnd - navigation.loadEventStart,
          totalLoadTime: navigation.loadEventEnd - navigation.fetchStart,
          firstByte: navigation.responseStart - navigation.requestStart,
        };
      });
    },

    // Element Queries and Validation
    async elementExists(locator: Locator, timeout: number = defaultTimeout()) {
      return elementExists(locator, { timeout });
    },

    async isElementEnabled(locator: Locator, timeout: number = defaultTimeout()) {
      return isElementEnabled(locator, { timeout });
    },

    async extractElementData(
      locator: Locator,
      extractOptions?: {
        attributes?: string[];
        includeText?: boolean;
        includeStyles?: string[];
      },
    ) {
      return extractElementData(locator, extractOptions);
    },

    async waitForTextInElements(locators: Locator[], text: string, timeout: number = defaultTimeout()) {
      return waitForTextInAnyElement(locators, text, { timeout });
    },

    async waitForAnyCondition(conditions: (() => Promise<void>)[], timeout: number = defaultTimeout()) {
      return waitForAnyCondition(conditions, { timeout });
    },

    // Accessibility Testing
    async checkAccessibility(
      locator: Locator,
      a11yOptions?: {
        checkRole?: boolean;
        checkLabel?: boolean;
        checkDescription?: boolean;
      },
    ) {
      if (enableAccessibilityChecks || a11yOptions) {
        return checkAccessibility(locator, a11yOptions);
      }
      return null;
    },

    async validatePageAccessibility(elements: Locator[]) {
      if (!enableAccessibilityChecks) return [];

      const results = [];
      for (const element of elements) {
        try {
          const a11yData = await checkAccessibility(element, {
            checkRole: true,
            checkLabel: true,
            checkDescription: true,
          });
          results.push({ element, accessibility: a11yData, valid: true });
        } catch (error) {
          results.push({ element, error, valid: false });
        }
      }
      return results;
    },

    // Storage Management
    async setLocalStorage(key: string, value: string) {
      return handleStorage(page, "set", key, value, "local");
    },

    async getLocalStorage(key: string) {
      return handleStorage(page, "get", key, undefined, "local");
    },

    async removeLocalStorage(key: string) {
      return handleStorage(page, "remove", key, undefined, "local");
    },

    async clearLocalStorage() {
      return handleStorage(page, "clear", undefined, undefined, "local");
    },

    async setSessionStorage(key: string, value: string) {
      return handleStorage(page, "set", key, value, "session");
    },

    async getSessionStorage(key: string) {
      return handleStorage(page, "get", key, undefined, "session");
    },

    // Network and API Monitoring
    /** Waits for a request with {@link waitForNetworkRequest}; `urlPattern` may be a string or a RegExp. */
    async waitForNetworkRequest(
      urlPattern: Parameters<typeof waitForNetworkRequest>[1],
      requestOptions?: Parameters<typeof waitForNetworkRequest>[2],
    ) {
      return waitForNetworkRequest(page, urlPattern, {
        ...requestOptions,
        timeout: requestOptions?.timeout ?? defaultTimeout(),
      });
    },

    async monitorNetworkRequests(duration = 5000) {
      const requests: any[] = [];
      const responseHandler = (response: any) => {
        requests.push({
          url: response.url(),
          method: response.request().method(),
          status: response.status(),
          timestamp: Date.now(),
        });
      };

      page.on("response", responseHandler);
      try {
        await page.waitForTimeout(duration);
      } finally {
        page.off("response", responseHandler);
      }

      return requests;
    },

    // Dialog Handling
    /**
     * Runs `action` and answers the dialog it opens, with {@link handleDialog}. Accepts all of
     * its options (`promptText`, `timeout`, `requireDialog`, `expectedMessage` as string or RegExp).
     */
    async handleDialog(action: () => Promise<void>, dialogOptions?: Parameters<typeof handleDialog>[2]) {
      return handleDialog(page, action, dialogOptions);
    },

    // Table Operations
    async extractTableData(
      tableLocator: Locator,
      tableOptions?: {
        includeHeaders?: boolean;
        headerSelector?: string;
        rowSelector?: string;
        cellSelector?: string;
      },
    ) {
      return extractTableData(tableLocator, tableOptions);
    },

    // Utility Methods
    async scrollToTop() {
      await page.keyboard.press("Home");
    },

    async scrollToBottom() {
      await page.keyboard.press("End");
    },

    async refresh() {
      const po = receiver(this, holder);
      await page.reload();
      await po.waitForReady();
    },

    /**
     * @deprecated Returns an ElementHandle, which Playwright discourages. Use
     * `locator(selector).waitFor({ timeout })` instead.
     */
    async waitForSelector(selector: string, timeout: number = defaultTimeout()) {
      return page.waitForSelector(selector, { timeout });
    },

    async hover(locator: Locator) {
      await locator.hover();
    },

    async focus(locator: Locator) {
      await locator.focus();
    },

    async selectOption(locator: Locator, value: string | string[]) {
      await locator.selectOption(value);
    },

    async check(locator: Locator) {
      await locator.check();
    },

    async uncheck(locator: Locator) {
      await locator.uncheck();
    },

    // Locator Factory Methods
    locator(selector: string) {
      return page.locator(selector);
    },

    ...locatorFactories,

    getByTestId(testId: string) {
      return page.getByTestId(testId);
    },

    // Advanced Locator Methods
    /**
     * @deprecated Matches every `:first-child` element in the document, not the first match of
     * a locator. Use `locator.first()` instead.
     */
    first() {
      return receiver(this, holder).locator(":first-child");
    },

    /**
     * @deprecated Matches every `:last-child` element in the document, not the last match of
     * a locator. Use `locator.last()` instead.
     */
    last() {
      return receiver(this, holder).locator(":last-child");
    },

    /**
     * @deprecated Matches every `:nth-child(index + 1)` element in the document, not the nth
     * match of a locator. Use `locator.nth(index)` instead.
     */
    nth(index: number) {
      return receiver(this, holder).locator(`:nth-child(${index + 1})`);
    },

    // Error Handling and Retry
    async retryOperation<T>(
      operation: () => Promise<T>,
      retryOptions?: {
        maxRetries?: number;
        baseDelay?: number;
        maxDelay?: number;
      },
    ) {
      return retryAction(operation, retryOptions);
    },

    // Cleanup and State Management
    /**
     * Waits for the network to go idle, then clears `localStorage` when `options.baseUrl`
     * was given to `createPageObject`. Pass `cleanupOptions` to choose either step.
     */
    async cleanup(cleanupOptions?: PageObjectCleanupOptions) {
      const po = receiver(this, holder);

      // Clear any pending operations
      if (cleanupOptions?.waitForNetworkIdle !== false) {
        await page.waitForLoadState("networkidle");
      }

      // Clear local storage if needed
      if (cleanupOptions?.clearStorage ?? Boolean(options.baseUrl)) {
        await po.clearLocalStorage();
      }
    },

    // Custom Extensions (for inheritance)
    /** Adds `extensions` to the page object (mutating it) and returns it. */
    extend<T>(extensions: T): typeof this & T {
      return Object.assign(receiver(this, holder), extensions);
    },
  };

  holder.self = pageObject;
  return pageObject;
}

/**
 * Attach a `components` property to an existing page object.
 *
 * This is useful for composing page objects out of smaller, reusable component factories.
 *
 * @example
 * ```ts
 * const page = createPageObject(pwPage, "/login");
 * const login = withComponents(page, (p) => ({
 *   email: createTextInput(p.page, p.getByTestId("email")),
 *   password: createTextInput(p.page, p.getByTestId("password")),
 * }));
 *
 * await login.components.email.fill("user@example.com");
 * ```
 */
export function withComponents<TComponents extends object>(
  pageObject: PageObject,
  factory: ComponentsFactory<TComponents>,
  options: WithComponentsOptions = {},
): PageObject & { components: TComponents } {
  if (options.lazy) {
    let cached: TComponents | undefined;
    Object.defineProperty(pageObject, "components", {
      enumerable: true,
      configurable: true,
      get() {
        if (!cached) cached = factory(pageObject);
        return cached;
      },
    });
    return pageObject as PageObject & { components: TComponents };
  }

  const components = factory(pageObject);
  return pageObject.extend({ components }) as PageObject & { components: TComponents };
}

/**
 * Convenience factory: create a page object and attach `components`.
 */
export function createPageObjectWithComponents<TComponents extends object>(
  page: Page,
  baseUrl: string,
  options: PageObjectOptions,
  factory: ComponentsFactory<TComponents>,
  withComponentsOptions: WithComponentsOptions = {},
): PageObject & { components: TComponents } {
  const pageObject = createPageObject(page, baseUrl, options);
  return withComponents(pageObject, factory, withComponentsOptions);
}
