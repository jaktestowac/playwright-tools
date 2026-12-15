import type { Locator, Page } from "@playwright/test";
import { safeClick, safeFill } from "./interactions";
import {
  SafeInteractionOptions,
  ElementDataOptions,
  AccessibilityOptions,
  ElementData,
  AccessibilityData,
} from "./types";
import { extractElementData, isElementEnabled, waitForVisibleWithRetry, scrollToElement } from "./element-queries";
import { checkAccessibility } from "./accessibility";
import { handleFileUpload } from "./advanced-interactions";
import { pressKeyCombo } from "./advanced-interactions";
import { dragAndDrop } from "./advanced-interactions";
import { getDefaultTimeout } from "./config";

// Type for custom method extensions
export type CustomLocatorMethod<TCustom extends object = Record<string, any>> = (
  this: EnhancedLocator<TCustom>,
  ...args: any[]
) => any;

/**
 * The methods `createEnhancedLocator` adds, without the `[key: string]: any` index signature
 * of {@link EnhancedLocator}. Combine it with your custom methods for strict typing:
 * see {@link TypedEnhancedLocator}.
 */
export interface EnhancedLocatorMethods extends Locator {
  // Enhanced interaction methods
  safeClick(options?: SafeInteractionOptions): Promise<boolean>;
  safeFill(text: string, options?: SafeInteractionOptions): Promise<boolean>;

  // Enhanced query methods
  /**
   * @deprecated Shadows the native `Locator.isEnabled()` with different semantics: it waits
   * up to 5000 ms for the element to be visible and returns false (never throws) when it is
   * hidden, missing or disabled. Use `isEnabledAndVisible()` for that, or
   * `getOriginalLocator(locator).isEnabled()` for the native check, instead.
   * `options.timeout` is forwarded when given.
   */
  isEnabled(options?: { timeout?: number }): Promise<boolean>;
  /**
   * True when the element becomes visible within `options.timeout` (default 5000 ms; 0 checks
   * right now) and is enabled. Returns false instead of throwing.
   */
  isEnabledAndVisible(options?: { timeout?: number }): Promise<boolean>;
  waitForVisibleWithRetry(options?: { retries?: number; timeout?: number }): Promise<void>;
  extractData(options?: ElementDataOptions): Promise<ElementData>;
  checkAccessibility(options?: AccessibilityOptions): Promise<AccessibilityData>;

  // Enhanced action methods
  scrollTo(options?: {
    behavior?: "instant" | "smooth";
    block?: "start" | "center" | "end" | "nearest";
    inline?: "start" | "center" | "end" | "nearest";
    offset?: { x?: number; y?: number };
  }): Promise<void>;
  /** Focuses this locator (or `options.element`) and presses a combo such as "Control+A". */
  pressKeys(combo: string, options?: { element?: Locator; delay?: number }): Promise<void>;
  dragTo(
    target: Locator,
    options?: {
      steps?: number;
      delay?: number;
      sourcePosition?: { x: number; y: number };
      targetPosition?: { x: number; y: number };
    },
  ): Promise<void>;
  uploadFiles(
    filePaths: string | string[],
    options?: { waitForUpload?: boolean; validateFileTypes?: boolean; allowedTypes?: string[]; maxFileSize?: number },
  ): Promise<void>;

  // Utility methods
  getDescription(): Promise<string>;
  /**
   * Waits until the element is visible and enabled (not `disabled`, not inside a disabled
   * fieldset or `[aria-disabled="true"]`). Default timeout: the library default
   * (30000 ms unless changed with `configureTools`); 0 waits without limit.
   */
  waitForEnabled(timeout?: number): Promise<void>;
  /** Waits until the element is visible and disabled; see `waitForEnabled` for what counts. */
  waitForDisabled(timeout?: number): Promise<void>;
}

/**
 * The locator returned by `createEnhancedLocator`. The `[key: string]: any` index signature
 * lets you call custom methods without declaring them.
 *
 * `TCustom` is accepted so code can name the custom methods it expects; the index signature
 * stays (an interface cannot drop it based on a type parameter). For a type that checks your
 * custom methods strictly, use {@link TypedEnhancedLocator}.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export interface EnhancedLocator<TCustom extends object = Record<string, any>> extends EnhancedLocatorMethods {
  // Custom method support
  [key: string]: any;
}

/**
 * An enhanced locator typed with your own custom methods and no index signature, so a typo in
 * a method name is a compile error.
 *
 * @example
 * ```typescript
 * type WithHighlight = { highlight(): Promise<void> };
 * const button = createEnhancedLocator(page.getByRole("button"), {
 *   customMethods: { async highlight() { ... } },
 * }) as TypedEnhancedLocator<WithHighlight>;
 * await button.highlight();
 * ```
 */
export type TypedEnhancedLocator<TCustom extends object = object> = EnhancedLocatorMethods & TCustom;

/**
 * A `Page` whose locator factories return enhanced locators: the shape `extendPage` returns.
 * `extendPage` returns `any` by default (as in 0.1.x); opt into this type with
 * `extendPage<EnhancedPage>(page, config)`.
 */
export interface EnhancedPage extends Page {
  locator(...args: Parameters<Page["locator"]>): EnhancedLocator;
  getByRole(...args: Parameters<Page["getByRole"]>): EnhancedLocator;
  getByText(...args: Parameters<Page["getByText"]>): EnhancedLocator;
  getByLabel(...args: Parameters<Page["getByLabel"]>): EnhancedLocator;
  getByTestId(...args: Parameters<Page["getByTestId"]>): EnhancedLocator;
  getByPlaceholder(...args: Parameters<Page["getByPlaceholder"]>): EnhancedLocator;
  getByTitle(...args: Parameters<Page["getByTitle"]>): EnhancedLocator;
}

// Every enhanced locator is recorded with the locator it wraps. The map lives on globalThis
// under a registered symbol so the separately bundled entry points share it.
const ORIGINALS_KEY = Symbol.for("playwright-tools.enhancedLocatorOriginals");

function originals(): WeakMap<object, Locator> {
  const g = globalThis as typeof globalThis & { [ORIGINALS_KEY]?: WeakMap<object, Locator> };
  if (!g[ORIGINALS_KEY]) g[ORIGINALS_KEY] = new WeakMap();
  return g[ORIGINALS_KEY] as WeakMap<object, Locator>;
}

// Configuration for the locator decorator
export interface LocatorDecoratorConfig {
  // Whether to add enhanced methods from interactions module
  enableEnhancedMethods?: boolean;
  // Whether to allow method overrides
  allowOverrides?: boolean;
  // Custom methods to add
  customMethods?: Record<string, CustomLocatorMethod>;
  // Methods to override (original methods will be preserved with 'original' prefix)
  overrideMethods?: string[];
  // Default options for enhanced methods
  defaultOptions?: {
    safeClick?: SafeInteractionOptions;
    safeFill?: SafeInteractionOptions;
    extractData?: ElementDataOptions;
    checkAccessibility?: AccessibilityOptions;
  };
}

/**
 * Re-runs `check` until it resolves truthy, or throws once `timeout` ms have passed.
 * `locator.evaluate` reads a value once and does not wait for it to change, so a
 * single call cannot be used to wait for a state such as "enabled".
 */
async function pollUntil(check: () => Promise<unknown>, timeout: number | undefined, state: string): Promise<void> {
  const limit = timeout ?? getDefaultTimeout();
  const deadline = Date.now() + limit;
  for (;;) {
    if (await check()) return;
    if (limit > 0 && Date.now() >= deadline) {
      throw new Error(`Timed out after ${limit}ms waiting for element to be ${state}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

/** Longest a single check may wait for the element; the overall deadline is enforced by pollUntil. */
const STATE_CHECK_TIMEOUT = 1000;

/**
 * Waits until the element is visible and its disabled state equals `wantDisabled`.
 * "Disabled" means a native `disabled` control (including one inside a disabled
 * `<fieldset>`, via `:disabled`) or an element inside `[aria-disabled="true"]`.
 * Every check is bounded by a short timeout, so a timeout always ends in pollUntil's
 * own "waiting for element to be enabled/disabled" error.
 */
async function waitForDisabledState(locator: Locator, wantDisabled: boolean, timeout: number | undefined) {
  // Resolved once here and passed on, so the deadline below and pollUntil's agree.
  timeout = timeout ?? getDefaultTimeout();
  const limit = timeout;
  const deadline = Date.now() + limit;
  await pollUntil(
    async () => {
      const remaining = limit > 0 ? deadline - Date.now() : STATE_CHECK_TIMEOUT;
      const perCall = Math.max(1, Math.min(STATE_CHECK_TIMEOUT, remaining));
      try {
        if (!(await locator.isVisible())) return false;
        const disabled = await locator.evaluate(
          (el: Element) => el.matches(":disabled") || el.closest('[aria-disabled="true"]') !== null,
          undefined,
          { timeout: perCall },
        );
        return disabled === wantDisabled;
      } catch (error) {
        // The element went away between the two calls: keep polling until the deadline.
        if ((error as Error)?.name === "TimeoutError") return false;
        throw error;
      }
    },
    timeout,
    wantDisabled ? "disabled" : "enabled",
  );
}

// Default configuration
const DEFAULT_CONFIG: Required<LocatorDecoratorConfig> = {
  enableEnhancedMethods: true,
  allowOverrides: true,
  customMethods: {},
  overrideMethods: [],
  defaultOptions: {
    safeClick: {},
    safeFill: {},
    extractData: {},
    checkAccessibility: {},
  },
};

/**
 * Creates an enhanced locator with additional functionality
 *
 * @param locator - The original Playwright locator
 * @param config - Configuration for the enhanced locator
 * @returns Enhanced locator with additional methods
 *
 * @example
 * ```typescript
 * // Basic usage with default enhancements
 * const enhancedButton = createEnhancedLocator(page.getByRole('button'));
 * await enhancedButton.safeClick();
 *
 * // With custom configuration
 * const enhancedInput = createEnhancedLocator(page.getByLabel('Username'), {
 *   enableEnhancedMethods: true,
 *   allowOverrides: false,
 *   customMethods: {
 *     async typeSlowly(text: string, delay: number = 100) {
 *       for (const char of text) {
 *         await this.fill(char);
 *         await this.page().waitForTimeout(delay);
 *       }
 *     }
 *   }
 * });
 *
 * // With method overrides
 * const enhancedForm = createEnhancedLocator(page.locator('form'), {
 *   overrideMethods: ['click', 'fill'],
 *   customMethods: {
 *     async click() {
 *       console.log('Custom click behavior');
 *       return this.originalClick();
 *     }
 *   }
 * });
 * ```
 */
export function createEnhancedLocator<TCustom extends object = Record<string, any>>(
  locator: Locator,
  config: LocatorDecoratorConfig = {},
): EnhancedLocator<TCustom> {
  const finalConfig = { ...DEFAULT_CONFIG, ...config };

  // Create enhanced locator by extending the original
  const enhancedLocator = Object.create(locator) as EnhancedLocator<TCustom>;
  originals().set(enhancedLocator, locator);

  // Helper function to get page from locator
  const getPage = () => {
    // Try to get page from locator context
    try {
      return (locator as any).page?.() || (locator as any)._page;
    } catch {
      return null;
    }
  };

  // Helper function to get locator description
  const getLocatorDescription = async (): Promise<string> => {
    try {
      const selector = await locator.evaluate((el) => {
        if (el.id) return `#${el.id}`;
        if (el.className) return `.${el.className.split(" ")[0]}`;
        return el.tagName.toLowerCase();
      });
      return selector;
    } catch {
      return "element";
    }
  };

  // Add enhanced interaction methods if enabled
  if (finalConfig.enableEnhancedMethods) {
    // Safe interaction methods
    enhancedLocator.safeClick = async (options?: SafeInteractionOptions): Promise<boolean> => {
      const mergedOptions = { ...finalConfig.defaultOptions.safeClick, ...options };
      return safeClick(locator, mergedOptions);
    };

    enhancedLocator.safeFill = async (text: string, options?: SafeInteractionOptions): Promise<boolean> => {
      const mergedOptions = { ...finalConfig.defaultOptions.safeFill, ...options };
      return safeFill(locator, text, mergedOptions);
    };

    // Enhanced query methods
    enhancedLocator.isEnabled = async (options?: { timeout?: number }): Promise<boolean> => {
      // Without a timeout, call exactly as 0.1.x did (isElementEnabled's own 5000 ms default).
      return options?.timeout !== undefined
        ? isElementEnabled(locator, { timeout: options.timeout })
        : isElementEnabled(locator);
    };

    enhancedLocator.isEnabledAndVisible = async (options?: { timeout?: number }): Promise<boolean> => {
      return options?.timeout !== undefined
        ? isElementEnabled(locator, { timeout: options.timeout })
        : isElementEnabled(locator);
    };

    enhancedLocator.waitForVisibleWithRetry = async (options?: {
      retries?: number;
      timeout?: number;
    }): Promise<void> => {
      return waitForVisibleWithRetry(locator, options);
    };

    enhancedLocator.extractData = async (options?: ElementDataOptions): Promise<ElementData> => {
      const mergedOptions = { ...finalConfig.defaultOptions.extractData, ...options };
      return extractElementData(locator, mergedOptions);
    };

    enhancedLocator.checkAccessibility = async (options?: AccessibilityOptions): Promise<AccessibilityData> => {
      const mergedOptions = { ...finalConfig.defaultOptions.checkAccessibility, ...options };
      return checkAccessibility(locator, mergedOptions);
    };

    // Enhanced action methods
    enhancedLocator.scrollTo = async (options?: {
      behavior?: "instant" | "smooth";
      block?: "start" | "center" | "end" | "nearest";
      inline?: "start" | "center" | "end" | "nearest";
      offset?: { x?: number; y?: number };
    }): Promise<void> => {
      return scrollToElement(locator, options);
    };

    enhancedLocator.pressKeys = async (
      combo: string,
      options?: { element?: Locator; delay?: number },
    ): Promise<void> => {
      const page = getPage();
      if (!page) {
        throw new Error("Cannot access page from locator for keyboard operations");
      }
      // Keys go to this locator unless another element is given explicitly.
      return pressKeyCombo(page, combo, { ...options, element: options?.element ?? locator });
    };

    enhancedLocator.dragTo = async (
      target: Locator,
      options?: {
        steps?: number;
        delay?: number;
        sourcePosition?: { x: number; y: number };
        targetPosition?: { x: number; y: number };
      },
    ): Promise<void> => {
      return dragAndDrop(locator, target, options);
    };

    enhancedLocator.uploadFiles = async (
      filePaths: string | string[],
      options?: { waitForUpload?: boolean; validateFileTypes?: boolean; allowedTypes?: string[]; maxFileSize?: number },
    ): Promise<void> => {
      return handleFileUpload(locator, Array.isArray(filePaths) ? filePaths : [filePaths], options);
    };

    // Utility methods
    enhancedLocator.getDescription = getLocatorDescription;

    enhancedLocator.waitForEnabled = async (timeout?: number): Promise<void> => {
      await waitForDisabledState(locator, false, timeout);
    };

    enhancedLocator.waitForDisabled = async (timeout?: number): Promise<void> => {
      await waitForDisabledState(locator, true, timeout);
    };
  }

  // Handle method overrides if allowed
  if (finalConfig.allowOverrides) {
    for (const methodName of finalConfig.overrideMethods) {
      if (typeof locator[methodName as keyof Locator] === "function") {
        // Store original method with 'original' prefix
        (enhancedLocator as any)[`original${methodName.charAt(0).toUpperCase() + methodName.slice(1)}`] =
          locator[methodName as keyof Locator];
      }
    }
  }

  // Add custom methods
  for (const [methodName, method] of Object.entries(finalConfig.customMethods)) {
    if (finalConfig.allowOverrides || !(methodName in locator)) {
      enhancedLocator[methodName] = method.bind(enhancedLocator);
    } else {
      console.warn(`Custom method "${methodName}" conflicts with existing locator method and overrides are disabled.`);
    }
  }

  return enhancedLocator;
}

/**
 * Creates a factory function for enhanced locators with predefined configuration
 *
 * @param config - Configuration for the enhanced locators
 * @returns Factory function that creates enhanced locators
 *
 * @example
 * ```typescript
 * // Create a factory with custom configuration
 * const createMyLocator = createEnhancedLocatorFactory({
 *   enableEnhancedMethods: true,
 *   allowOverrides: true,
 *   customMethods: {
 *     async highlight() {
 *       await this.evaluate(el => {
 *         el.style.border = '2px solid red';
 *         setTimeout(() => el.style.border = '', 1000);
 *       });
 *     }
 *   }
 * });
 *
 * // Use the factory
 * const button = createMyLocator(page.getByRole('button'));
 * await button.highlight();
 * await button.safeClick();
 * ```
 */
export function createEnhancedLocatorFactory(config: LocatorDecoratorConfig) {
  return (locator: Locator): EnhancedLocator => createEnhancedLocator(locator, config);
}

/**
 * Extends a page object with enhanced locator creation methods
 *
 * @param page - The Playwright page object
 * @param config - Configuration for enhanced locators
 * @returns Page object with enhanced locator methods
 *
 * @example
 * ```typescript
 * // Extend page with enhanced locator methods
 * const enhancedPage = extendPage(page, {
 *   enableEnhancedMethods: true,
 *   customMethods: {
 *     async waitForAnimation() {
 *       await this.waitForFunction(() => {
 *         return !document.querySelector('[style*="animation"]');
 *       });
 *     }
 *   }
 * });
 *
 * // Use enhanced locators
 * const button = enhancedPage.locator('button');
 * await button.waitForAnimation();
 * await button.safeClick();
 *
 * // Typed: opt into the EnhancedPage type (the default return type is `any`)
 * const typedPage = extendPage<EnhancedPage>(page);
 * ```
 */
export function extendPage<P = any>(page: Page, config: LocatorDecoratorConfig = {}): P {
  const enhancedPage = Object.create(page);

  // Add enhanced locator creation methods
  enhancedPage.locator = (selector: string, options?: any) => {
    return createEnhancedLocator(page.locator(selector, options), config);
  };

  enhancedPage.getByRole = (role: string, options?: any) => {
    return createEnhancedLocator(page.getByRole(role as any, options), config);
  };

  enhancedPage.getByText = (text: string | RegExp, options?: any) => {
    return createEnhancedLocator(page.getByText(text, options), config);
  };

  enhancedPage.getByLabel = (text: string | RegExp, options?: any) => {
    return createEnhancedLocator(page.getByLabel(text, options), config);
  };

  enhancedPage.getByTestId = (testId: string) => {
    return createEnhancedLocator(page.getByTestId(testId), config);
  };

  enhancedPage.getByPlaceholder = (text: string | RegExp, options?: any) => {
    return createEnhancedLocator(page.getByPlaceholder(text, options), config);
  };

  enhancedPage.getByTitle = (text: string | RegExp, options?: any) => {
    return createEnhancedLocator(page.getByTitle(text, options), config);
  };

  return enhancedPage;
}

/**
 * Utility function to check if a locator is enhanced
 *
 * @param locator - The locator to check
 * @returns True if the locator is enhanced
 */
export function isEnhancedLocator(locator: any): locator is EnhancedLocator {
  if (locator == null) return false;
  // Any locator made by createEnhancedLocator, including with enableEnhancedMethods: false.
  if (typeof locator === "object" && originals().has(locator)) return true;
  // Fallback for objects not made here (e.g. by another copy of the library).
  return typeof locator.safeClick === "function";
}

/**
 * Utility function to get the original locator from an enhanced locator
 *
 * @param enhancedLocator - The enhanced locator
 * @returns The original Playwright locator
 */
export function getOriginalLocator(enhancedLocator: EnhancedLocator): Locator {
  // Safety check: maximum iterations to prevent infinite loops
  const MAX_ITERATIONS = 100;
  let iterationCount = 0;

  // Locators made by createEnhancedLocator are recorded with the locator they wrap;
  // unwrap repeatedly so an enhanced locator of an enhanced locator gives the plain one.
  const recorded = originals();
  if (enhancedLocator !== null && typeof enhancedLocator === "object" && recorded.has(enhancedLocator)) {
    let unwrapped: Locator = enhancedLocator;
    while (recorded.has(unwrapped) && iterationCount < MAX_ITERATIONS) {
      iterationCount++;
      unwrapped = recorded.get(unwrapped) as Locator;
    }
    return unwrapped;
  }
  iterationCount = 0;

  // Find the original locator in the prototype chain
  let current = enhancedLocator;
  while (current && current !== Object.prototype && iterationCount < MAX_ITERATIONS) {
    iterationCount++;

    // Check if this object has the original locator methods
    if (
      typeof current.click === "function" &&
      typeof current.fill === "function" &&
      typeof current.waitFor === "function"
    ) {
      // If this object doesn't have enhanced methods, it's likely the original
      if (!current.safeClick) {
        return current as Locator;
      }
    }

    try {
      current = Object.getPrototypeOf(current);
    } catch (error) {
      // If we can't get the prototype, break to prevent infinite loops
      console.warn("Unable to traverse prototype chain in getOriginalLocator:", error);
      break;
    }
  }

  // Reset for fallback search
  iterationCount = 0;

  // Fallback: return the first object in the prototype chain that has click method
  current = enhancedLocator;
  while (current && current !== Object.prototype && iterationCount < MAX_ITERATIONS) {
    iterationCount++;

    if (typeof current.click === "function") {
      return current as Locator;
    }

    try {
      current = Object.getPrototypeOf(current);
    } catch (error) {
      // If we can't get the prototype, break to prevent infinite loops
      console.warn("Unable to traverse prototype chain in getOriginalLocator fallback:", error);
      break;
    }
  }

  // If we can't find the original locator, return the enhanced locator as fallback
  console.warn("Could not find original locator in prototype chain, returning enhanced locator");
  return enhancedLocator as Locator;
}
