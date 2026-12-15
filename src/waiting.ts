import type { Locator } from "@playwright/test";
import { getDefaultTimeout } from "./config";

/**
 * Wait for specific text to appear in any of the provided locators.
 * Polls all locators continuously until the text is found or timeout is reached.
 *
 * @param locators - Array of Playwright locators to search for the text
 * @param text - The text to search for (partial match)
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for the text to appear (default: `configureTools` `defaultTimeout`, 30000ms; capped at 300000ms)
 * @returns Promise that resolves to the locator that contains the text. When a locator matches several
 *   elements, the matching element is returned as `locator.nth(index)`.
 * @throws Error if text is not found within the timeout period
 *
 * @example
 * ```typescript
 * const statusElements = [
 *   page.locator('.status-bar'),
 *   page.locator('.notification'),
 *   page.locator('.alert')
 * ];
 * const elementWithSuccess = await waitForTextInAnyElement(statusElements, 'Success');
 * await elementWithSuccess.click(); // Click the element that contains "Success"
 * ```
 */
export async function waitForTextInAnyElement(
  locators: Locator[],
  text: string,
  options?: { timeout?: number },
): Promise<Locator> {
  // Validate and sanitize timeout to prevent infinite loops
  const maxTimeout = Math.max(10, Math.min(options?.timeout ?? getDefaultTimeout(), 300000)); // Cap at 5 minutes
  const startTime = Date.now();
  const pollInterval = 100; // Fixed polling interval

  while (Date.now() - startTime < maxTimeout) {
    for (const locator of locators) {
      try {
        if (typeof locator.allTextContents === "function") {
          // Non-waiting, non-strict read: returns [] when nothing matches (instead of waiting for
          // the element) and does not throw a strict-mode error when the locator matches several elements.
          const contents = await locator.allTextContents();
          const index = contents.findIndex((content) => content.includes(text));
          if (index !== -1) {
            return contents.length > 1 && typeof locator.nth === "function" ? locator.nth(index) : locator;
          }
          continue;
        }
        // Fallback for locator-like objects without allTextContents(): bound the read by the remaining time.
        const remaining = Math.max(1, maxTimeout - (Date.now() - startTime));
        const content = await locator.textContent({ timeout: remaining });
        if (content && content.includes(text)) {
          return locator;
        }
      } catch {
        // Continue checking other locators
      }
    }
    await new Promise((resolve) => setTimeout(resolve, pollInterval));
  }

  throw new Error(`Text "${text}" not found in any of the provided elements within ${maxTimeout}ms`);
}

/**
 * Wait for any of the provided conditions to be met.
 * Similar to Promise.race but for Playwright wait conditions.
 *
 * @param conditions - Array of async functions that represent wait conditions
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for any condition in ms (default: `configureTools` `defaultTimeout`, 30000)
 * @returns Promise that resolves with the index of the first condition that was met
 * @throws An `AggregateError` (a plain `Error` with an `errors` array where `AggregateError` is missing)
 *   when the timeout passes, or as soon as every condition has rejected. `errors` holds the rejection
 *   reasons and the message lists them.
 *
 * @example
 * ```typescript
 * const resultIndex = await waitForAnyCondition([
 *   () => page.getByText('Success').waitFor({ state: 'visible' }),
 *   () => page.getByText('Error').waitFor({ state: 'visible' }),
 *   () => page.getByText('Loading').waitFor({ state: 'hidden' })
 * ], { timeout: 10000 });
 *
 * if (resultIndex === 0) console.log('Success message appeared');
 * ```
 */
export async function waitForAnyCondition(
  conditions: (() => Promise<void>)[],
  options?: { timeout?: number },
): Promise<number> {
  const timeout = options?.timeout ?? getDefaultTimeout();

  return new Promise<number>((resolve, reject) => {
    const failures: { index: number; error: unknown }[] = [];
    let settled = false;

    const fail = (message: string) => {
      settled = true;
      clearTimeout(timeoutId);
      const sorted = [...failures].sort((a, b) => a.index - b.index);
      const details = sorted.map(({ index, error }) => `[${index}] ${describeError(error)}`).join("; ");
      reject(createAggregateError(message + (details ? `. Failed conditions: ${details}` : ""), sorted));
    };

    const timeoutId = setTimeout(() => {
      if (!settled) fail(`None of the conditions were met within ${timeout}ms`);
    }, timeout);

    conditions.forEach((condition, index) => {
      let promise: Promise<void>;
      try {
        promise = Promise.resolve(condition());
      } catch (error) {
        promise = Promise.reject(error);
      }
      promise.then(
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timeoutId);
          resolve(index);
        },
        (error: unknown) => {
          if (settled) return;
          failures.push({ index, error });
          if (failures.length === conditions.length) {
            // Every condition failed, so none can be met any more: reject now instead of waiting for the timeout.
            fail(`None of the conditions were met within ${timeout}ms: all ${conditions.length} conditions failed`);
          }
        },
      );
    });
  });
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * An `AggregateError` (when the runtime has it) whose `errors` are the condition failures, ordered by
 * condition index. Each failure is also available with its index on `failures`.
 */
function createAggregateError(message: string, failures: { index: number; error: unknown }[]): Error {
  const errors = failures.map((f) => f.error);
  const AggregateErrorCtor = (globalThis as any).AggregateError as
    | (new (errors: unknown[], message: string) => Error)
    | undefined;
  const error: Error & { errors?: unknown[]; failures?: { index: number; error: unknown }[] } =
    typeof AggregateErrorCtor === "function" ? new AggregateErrorCtor(errors, message) : new Error(message);
  if (!Array.isArray(error.errors)) error.errors = errors;
  error.failures = failures;
  return error;
}

/**
 * Measure the execution time of an async operation.
 * Useful for performance testing and debugging slow operations.
 *
 * @param operation - The async operation to measure
 * @param name - Name for the operation (used in logging)
 * @returns Promise that resolves to an object with the result and timing info
 *
 * @example
 * ```typescript
 * const { result, duration, name } = await measureTime(
 *   () => page.goto('/slow-page'),
 *   'page-navigation'
 * );
 * console.log(`${name} took ${duration}ms`);
 * ```
 */
export async function measureTime<T>(
  operation: () => Promise<T>,
  name: string,
): Promise<{ result: T; duration: number; name: string }> {
  const startTime = Date.now();
  const result = await operation();
  const duration = Date.now() - startTime;

  return { result, duration, name };
}
