/**
 * Retry an asynchronous action until it succeeds with exponential backoff strategy.
 * Similar to retryAction but with higher default retry count for persistent operations.
 * Useful for operations that are expected to eventually succeed but may fail multiple times.
 *
 * @template T - The return type of the action function
 * @param action - The async function to retry until success
 * @param options - Optional configuration object for retry behavior
 * @param options.maxRetries - Maximum number of retry attempts (default: 5)
 * @param options.baseDelay - Initial delay between retries in milliseconds (default: 1000)
 * @param options.maxDelay - Maximum delay between retries in milliseconds (default: 10000)
 * @param options.backoffMultiplier - Factor the delay grows by after each failure (default: 2)
 * @param options.onRetry - Called with (retryNumber, error) before each retry; awaited if it returns a promise
 * @param options.timeout - Overall deadline in ms across all attempts and delays (default: none)
 * @param options.shouldRetry - Called with (error, attemptNumber) after a failed attempt; return `false`
 *   to stop and throw that error (default: retry every error)
 * @returns Promise that resolves to the action's return value on success
 * @throws The last error encountered if all retry attempts fail, the error `shouldRetry` declined,
 *   or, when `timeout` passes first, an `Error` whose `cause` is the last error (if any)
 *
 * @example
 * ```typescript
 * // Retry API call until server responds
 * const data = await retryAction(
 *   async () => {
 *     const response = await fetch('/api/health');
 *     if (!response.ok) throw new Error('Server not ready');
 *     return response.json();
 *   },
 *   { maxRetries: 10, baseDelay: 500 }
 * );
 *
 * // Retry element interaction until successful
 * await retryAction(
 *   async () => {
 *     await page.getByText('Dynamic Content').click();
 *     await expect(page.getByText('Success')).toBeVisible();
 *   },
 *   { maxRetries: 8, baseDelay: 200 }
 * );
 *
 * // Retry form submission until validation passes
 * await retryAction(
 *   async () => {
 *     await page.getByRole('button', { name: 'Submit' }).click();
 *     await expect(page.getByText('Form submitted successfully')).toBeVisible();
 *     await expect(page.locator('.error-message')).not.toBeVisible();
 *   },
 *   { maxRetries: 5, baseDelay: 1000 }
 * );
 * ```
 */
export async function retryAction<T>(
  action: () => Promise<T>,
  options?: {
    maxRetries?: number;
    baseDelay?: number;
    maxDelay?: number;
    /** Factor the delay grows by after each failed attempt (default: 2). Values below 1 fall back to 2. */
    backoffMultiplier?: number;
    /**
     * Called before each retry with the retry number (1 for the first retry) and the error that caused it.
     * A returned promise is awaited; if the callback throws, retrying stops and that error is thrown.
     */
    onRetry?: (attempt: number, error: Error) => void | Promise<void>;
    /**
     * Overall deadline in ms, covering every attempt and delay. When it passes (or the next delay would
     * end after it), retryAction rejects with a timeout `Error` whose `cause` is the last attempt's error,
     * and stops retrying. An attempt still running is not cancelled; its result is ignored.
     * Default: no deadline (`0` also means none).
     */
    timeout?: number;
    /**
     * Called after a failed attempt with the error and the attempt's number (1 for the first).
     * Return `false` to stop and throw that error without calling `onRetry`. Default: retry every error.
     */
    shouldRetry?: (error: any, attempt: number) => boolean;
  },
): Promise<T> {
  // Validate and sanitize options to prevent infinite loops.
  // `??` (not `||`) so that an explicit 0 is honoured: maxRetries: 0 means a single attempt.
  const maxRetries = Math.max(0, Math.min(options?.maxRetries ?? 5, 100)); // Cap at 100 to prevent excessive retries
  const baseDelay = Math.max(0, Math.min(options?.baseDelay ?? 1000, 60000)); // Cap at 60 seconds
  const maxDelay = Math.max(baseDelay, Math.min(options?.maxDelay ?? 10000, 300000)); // Cap at 5 minutes
  const requestedMultiplier = options?.backoffMultiplier ?? 2;
  const backoffMultiplier =
    Number.isFinite(requestedMultiplier) && requestedMultiplier >= 1 ? Math.min(requestedMultiplier, 100) : 2;

  // Overall deadline. 0 or Infinity means none, as with Playwright timeouts.
  const timeout = options?.timeout;
  if (timeout !== undefined && (typeof timeout !== "number" || Number.isNaN(timeout) || timeout < 0)) {
    throw new Error(`retryAction: timeout must be a number >= 0, got ${String(timeout)}`);
  }
  const deadline = timeout !== undefined && timeout > 0 && Number.isFinite(timeout) ? Date.now() + timeout : undefined;
  let lastError: unknown;
  let failures = 0;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return deadline === undefined ? await action() : await raceDeadline(action, deadline);
    } catch (error) {
      if (error === DEADLINE_PASSED) {
        throw deadlineError(timeout as number, failures, lastError);
      }
      lastError = error;
      failures++;
      if (attempt === maxRetries) {
        throw error;
      }
      if (options?.shouldRetry && !options.shouldRetry(error, attempt + 1)) {
        throw error;
      }

      // Calculate delay with exponential backoff, capped at maxDelay
      const delay = Math.min(baseDelay * Math.pow(backoffMultiplier, attempt), maxDelay);

      // Add a small random jitter to prevent thundering herd problems (none when baseDelay is 0)
      const jitter = baseDelay > 0 ? Math.random() * 100 : 0;
      const totalDelay = delay + jitter;

      // No point waiting when the next attempt could not start before the deadline.
      if (deadline !== undefined && Date.now() + totalDelay >= deadline) {
        throw deadlineError(timeout as number, failures, lastError);
      }

      if (options?.onRetry) {
        await options.onRetry(attempt + 1, error instanceof Error ? error : new Error(String(error)));
      }

      if (totalDelay > 0) {
        await new Promise((resolve) => setTimeout(resolve, totalDelay));
      }
    }
  }

  // This should never be reached due to the throw in the loop, but added for safety
  throw new Error("Retry action failed unexpectedly");
}

const DEADLINE_PASSED = Symbol("retryAction deadline passed");

/** Run `action`, rejecting with {@link DEADLINE_PASSED} if it has not settled by `deadline`. */
function raceDeadline<T>(action: () => Promise<T>, deadline: number): Promise<T> {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return Promise.reject(DEADLINE_PASSED);
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(DEADLINE_PASSED), remaining);
    let promise: Promise<T>;
    try {
      promise = Promise.resolve(action());
    } catch (error) {
      promise = Promise.reject(error);
    }
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function deadlineError(timeout: number, failures: number, lastError: unknown): Error {
  const last =
    failures > 0 ? `. Last error: ${lastError instanceof Error ? lastError.message : String(lastError)}` : "";
  const error = new Error(`retryAction timed out after ${timeout}ms (${failures} failed attempt(s))${last}`);
  if (failures > 0) {
    // Set manually: the ES2020 target has no `new Error(message, { cause })`. Non-enumerable like the native property.
    Object.defineProperty(error, "cause", { value: lastError, writable: true, configurable: true, enumerable: false });
  }
  return error;
}
