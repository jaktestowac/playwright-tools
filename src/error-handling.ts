/**
 * Blocks type inference from a parameter (a `NoInfer` that also works before TypeScript 5.4),
 * so `C` comes from an explicit type argument or its default, never from the argument passed.
 */
type NoInferContext<C> = [C][C extends any ? 0 : never];

/**
 * Custom error class for playwright-tools specific errors.
 *
 * `C` types `context`. It defaults to `Record<string, any>` and is not inferred from the constructor
 * argument, so existing code keeps that type; pass it explicitly for a typed context:
 *
 * @example
 * ```typescript
 * const error = new PlaywrightToolsError<{ selector: string }>("Not found", "ELEMENT_NOT_FOUND", { selector: "#id" });
 * error.context.selector; // string
 * ```
 */
export class PlaywrightToolsError<C = Record<string, any>> extends Error {
  public code: string;
  public context: C;

  constructor(message: string, code: string, context?: NoInferContext<C>) {
    super(message);
    this.name = "PlaywrightToolsError";
    this.code = code;
    this.context = (context || {}) as C;
  }
}

/**
 * Error codes for different types of errors
 */
export const ERROR_CODES = {
  ELEMENT_NOT_FOUND: "ELEMENT_NOT_FOUND",
  ELEMENT_NOT_VISIBLE: "ELEMENT_NOT_VISIBLE",
  ELEMENT_NOT_ENABLED: "ELEMENT_NOT_ENABLED",
  NAVIGATION_FAILED: "NAVIGATION_FAILED",
  NETWORK_REQUEST_FAILED: "NETWORK_REQUEST_FAILED",
  SCREENSHOT_FAILED: "SCREENSHOT_FAILED",
  FILE_UPLOAD_FAILED: "FILE_UPLOAD_FAILED",
  DIALOG_HANDLING_FAILED: "DIALOG_HANDLING_FAILED",
  STORAGE_OPERATION_FAILED: "STORAGE_OPERATION_FAILED",
  RETRY_EXHAUSTED: "RETRY_EXHAUSTED",
  TIMEOUT_EXCEEDED: "TIMEOUT_EXCEEDED",
  INVALID_INPUT: "INVALID_INPUT",
  UNSUPPORTED_OPERATION: "UNSUPPORTED_OPERATION",
} as const;

/**
 * Creates a standardized error with context.
 * Pass a type argument for a typed `context`: `createError<{ url: string }>(msg, "NAVIGATION_FAILED", { url })`.
 * Without one the result is `PlaywrightToolsError<Record<string, any>>`, as before.
 */
export function createError<C = Record<string, any>>(
  message: string,
  code: keyof typeof ERROR_CODES,
  context?: NoInferContext<C>,
): PlaywrightToolsError<C> {
  return new PlaywrightToolsError<C>(message, ERROR_CODES[code], context);
}

/**
 * Wraps an operation with error handling and context.
 * The thrown `PlaywrightToolsError` carries the original error as `cause`.
 */
export async function withErrorHandling<T>(
  operation: () => Promise<T>,
  errorCode: keyof typeof ERROR_CODES,
  context?: Record<string, any>,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const isError = error instanceof Error;
    const message = isError ? error.message : String(error);
    const enhancedError = createError(message, errorCode, {
      ...context,
      originalError: {
        name: isError ? error.name : typeof error,
        message,
        stack: isError ? error.stack : undefined,
      },
    });
    // Set manually: the ES2020 target has no `new Error(message, { cause })`. Non-enumerable like the native property.
    Object.defineProperty(enhancedError, "cause", {
      value: error,
      writable: true,
      configurable: true,
      enumerable: false,
    });
    throw enhancedError;
  }
}

/**
 * Handles timeout errors with custom messages
 */
export function handleTimeoutError(
  operation: string,
  timeout: number,
  context?: Record<string, any>,
): PlaywrightToolsError {
  return createError(`Operation "${operation}" timed out after ${timeout}ms`, "TIMEOUT_EXCEEDED", {
    operation,
    timeout,
    ...context,
  });
}

/**
 * Validates input parameters and throws descriptive errors
 */
export function validateInput(value: any, name: string, type: string, required: boolean = true): void {
  if (required && (value === undefined || value === null)) {
    throw createError(`Parameter "${name}" is required but was ${value}`, "INVALID_INPUT", {
      parameter: name,
      type,
      value,
    });
  }

  if (value !== undefined && value !== null && typeof value !== type) {
    throw createError(`Parameter "${name}" must be of type "${type}" but got "${typeof value}"`, "INVALID_INPUT", {
      parameter: name,
      expectedType: type,
      actualType: typeof value,
      value,
    });
  }
}

/**
 * Validates locator objects
 */
export function validateLocator(locator: any, name: string = "locator"): void {
  validateInput(locator, name, "object", true);

  if (!locator || typeof locator.click !== "function") {
    throw createError(`Parameter "${name}" must be a valid Playwright locator`, "INVALID_INPUT", {
      parameter: name,
      type: typeof locator,
    });
  }
}

/**
 * Validates page objects
 */
export function validatePage(page: any, name: string = "page"): void {
  validateInput(page, name, "object", true);

  if (!page || typeof page.goto !== "function") {
    throw createError(`Parameter "${name}" must be a valid Playwright page`, "INVALID_INPUT", {
      parameter: name,
      type: typeof page,
    });
  }
}

/**
 * Creates a retryable error that can be caught and retried
 */
export function createRetryableError(message: string, context?: Record<string, any>): PlaywrightToolsError {
  return createError(message, "RETRY_EXHAUSTED", {
    retryable: true,
    ...context,
  });
}

/**
 * Checks if an error is retryable
 */
export function isRetryableError(error: Error): boolean {
  return (
    error instanceof PlaywrightToolsError && (error.code === "TIMEOUT_EXCEEDED" || error.context?.retryable === true)
  );
}

/**
 * Formats error messages for better debugging
 */
export function formatErrorMessage(error: PlaywrightToolsError<any>): string {
  const parts = [`[${error.code}] ${error.message}`];

  if (error.context && Object.keys(error.context).length > 0) {
    parts.push(`Context: ${JSON.stringify(error.context, null, 2)}`);
  }

  return parts.join("\n");
}

/**
 * Logs errors with structured information
 */
export function logError(error: PlaywrightToolsError<any>, operation?: string): void {
  const logData = {
    timestamp: new Date().toISOString(),
    operation,
    errorCode: error.code,
    message: error.message,
    context: error.context,
    stack: error.stack,
  };

  console.error("PlaywrightTools Error:", JSON.stringify(logData, null, 2));
}

/**
 * Error recovery strategies
 */
export const ERROR_RECOVERY = {
  /**
   * Attempts to recover from element not found errors
   */
  async elementNotFound<T>(operation: () => Promise<T>, fallback?: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof PlaywrightToolsError && error.code === "ELEMENT_NOT_FOUND") {
        if (fallback) {
          return await fallback();
        }
      }
      throw error;
    }
  },

  /**
   * Attempts to recover from timeout errors with reduced timeout.
   * The first attempt calls `operation()`; each retry calls `operation(reducedTimeout)`.
   * Prevents infinite loops by limiting retry attempts
   */
  async timeoutExceeded<T>(
    operation: (timeout?: number) => Promise<T>,
    originalTimeout: number,
    reducedTimeout?: number,
    maxRetries: number = 1,
  ): Promise<T> {
    let retryCount = 0;

    while (retryCount <= maxRetries) {
      try {
        return await (retryCount === 0 ? operation() : operation(reducedTimeout));
      } catch (error) {
        if (error instanceof PlaywrightToolsError && error.code === "TIMEOUT_EXCEEDED") {
          if (reducedTimeout && reducedTimeout < originalTimeout && retryCount < maxRetries) {
            retryCount++;
            // Use a simple retry without recursive withErrorHandling to prevent infinite loops
            continue;
          }
        }
        throw error;
      }
    }

    throw new Error(`Operation failed after ${maxRetries + 1} attempts`);
  },
};
