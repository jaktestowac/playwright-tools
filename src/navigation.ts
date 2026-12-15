import type { BrowserContext, Page } from "@playwright/test";
import { getDefaultTimeout } from "./config";
import type { PageIdleOptions } from "./types";
import { testRegExp, urlMatchesExpected } from "./url-match";

export type SafeNavigateOptions = {
  timeout?: number;
  /**
   * When to consider navigation complete. Default: `'networkidle'` (kept for backwards compatibility).
   *
   * Playwright discourages `networkidle`: pages with polling, analytics or websockets may never reach
   * it. Prefer `waitUntil: 'load'` plus `waitForSelector`, or wait for the specific response you need.
   */
  waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
  /**
   * Validates the final URL against this pattern. Uses `expect(url).toMatch()` when `expect` is passed,
   * otherwise throws an `Error` on mismatch. A string must be contained in the URL (what `toMatch`
   * does with a string).
   */
  expectedUrlPattern?: RegExp | string;
  /** Docs option: wait for this selector after navigation. */
  waitForSelector?: string;
  /**
   * Docs option: wait for network idle after navigation (default is already networkidle).
   * Playwright discourages `networkidle`; prefer `waitForSelector` or waiting for a specific response.
   */
  waitForNetworkIdle?: boolean;
  /** Docs option: wait for a function to evaluate to true after navigation. */
  waitForFunction?: Parameters<Page["waitForFunction"]>[0];
  /** Docs option: expected page title after navigation. */
  expectedTitle?: string | RegExp;
};

export type WaitForPageLoadOptions = {
  timeout?: number;
  /**
   * Wait for `networkidle` state. Default: true (backwards compatible).
   *
   * Playwright discourages `networkidle`: pages with polling, analytics or websockets may never reach
   * it. Prefer `waitUntil: 'load'` with `requiredElements`, or wait for the specific response you need.
   */
  networkIdle?: boolean;
  /**
   * Load state to wait for instead of `networkidle`. When set, `networkIdle` is ignored.
   * `domContentLoaded` still adds its own wait. Default: unset (wait for `networkidle`).
   */
  waitUntil?: "load" | "domcontentloaded" | "networkidle";
  /** Also wait for DOMContentLoaded state. Default: false. */
  domContentLoaded?: boolean;
  /** Docs option: required elements to be visible before returning. */
  requiredElements?: string[];
};

/**
 * Safely navigate to a URL and wait for the page to be ready for interaction.
 * Combines navigation with loading state checks and optional URL validation.
 *
 * @param page - The Playwright page instance
 * @param url - The URL to navigate to
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for navigation (in milliseconds)
 * @param options.waitUntil - When to consider navigation complete (default: 'networkidle').
 *   Playwright discourages `networkidle`; prefer `'load'` plus `waitForSelector`, or wait for a specific response.
 * @param options.expectedUrlPattern - Pattern to match the final URL against
 * @param expect - The Playwright expect function (optional, for URL validation)
 * @returns Promise that resolves when navigation is complete
 *
 * @example
 * ```typescript
 * await safeNavigate(page, '/dashboard', {
 *   expectedUrlPattern: /\/dashboard/,
 *   timeout: 10000
 * }, expect);
 * ```
 */
export async function safeNavigate(page: Page, url: string, options?: SafeNavigateOptions, expect?: any) {
  const waitUntil = options?.waitUntil || "networkidle";
  await page.goto(url, { waitUntil, timeout: options?.timeout });

  // Post-navigation waiting helpers (docs-compatible)
  if (options?.waitForSelector) {
    await page.waitForSelector(options.waitForSelector, { timeout: options?.timeout });
  }
  if (options?.waitForNetworkIdle) {
    await page.waitForLoadState("networkidle", { timeout: options?.timeout });
  }
  if (options?.waitForFunction) {
    await page.waitForFunction(options.waitForFunction, undefined, { timeout: options?.timeout });
  }
  if (options?.expectedTitle) {
    const title = await page.title();
    if (typeof options.expectedTitle === "string") {
      if (title !== options.expectedTitle) {
        throw new Error(
          `Expected page title to be ${JSON.stringify(options.expectedTitle)}, but got ${JSON.stringify(title)}.`,
        );
      }
    } else if (!options.expectedTitle.test(title)) {
      throw new Error(`Expected page title to match ${options.expectedTitle}, but got ${JSON.stringify(title)}.`);
    }
  }

  if (options?.expectedUrlPattern) {
    if (expect) {
      expect(page.url()).toMatch(options.expectedUrlPattern);
    } else {
      const current = page.url();
      const pattern = options.expectedUrlPattern;
      const matches = typeof pattern === "string" ? current.includes(pattern) : testRegExp(pattern, current);
      if (!matches) {
        const shown = typeof pattern === "string" ? JSON.stringify(pattern) : String(pattern);
        throw new Error(
          `Expected URL after navigating to ${JSON.stringify(url)} to match ${shown}, but got ${JSON.stringify(current)}.`,
        );
      }
    }
  }
}

/**
 * Wait for a page to be fully loaded with no ongoing network activity.
 * By default waits for the `networkidle` load state.
 *
 * Playwright discourages `networkidle`: pages with polling, analytics or websockets may never
 * reach it, and pages that do can still be missing content. Prefer `waitUntil: 'load'` (or
 * `'domcontentloaded'`) together with `requiredElements`, or wait for the specific response
 * you need with `waitForNetworkRequest`.
 *
 * @param page - The Playwright page instance
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for each state (in milliseconds; Playwright's default when omitted)
 * @param options.waitUntil - Load state to wait for instead of `networkidle`. Overrides `networkIdle`.
 * @returns Promise that resolves when the page is fully loaded
 *
 * @example
 * ```typescript
 * await page.goto('https://example.com');
 * await waitForPageLoad(page, { waitUntil: 'load', requiredElements: ['#app'] });
 * ```
 */
export async function waitForPageLoad(page: Page, options?: WaitForPageLoadOptions) {
  const opts = options;
  const timeout = opts?.timeout;

  // Backwards compatible default: only wait for networkidle.
  const waitNetworkIdle = opts?.networkIdle !== false;
  const waitDomContentLoaded = opts?.domContentLoaded === true;
  const requiredElements = opts?.requiredElements || [];

  if (waitDomContentLoaded) {
    await page.waitForLoadState("domcontentloaded", { timeout });
  }
  if (opts?.waitUntil) {
    await page.waitForLoadState(opts.waitUntil, { timeout });
  } else if (waitNetworkIdle) {
    await page.waitForLoadState("networkidle", { timeout });
  }
  for (const selector of requiredElements) {
    await page.waitForSelector(selector, { state: "visible", timeout });
  }
}

/**
 * Wait for page to be completely idle (no network activity, animations, etc.).
 * More thorough than basic networkidle, includes checking for animations and timers.
 *
 * Playwright discourages `networkidle`, which this helper waits for by default: pages with polling,
 * analytics or websockets may never reach it. Pass `waitUntil: 'load'` (or `networkIdle: false`)
 * and wait for the content or response you actually need.
 *
 * @param page - The Playwright page instance
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait (in milliseconds; default: `configureTools` `defaultTimeout`, 30000)
 * @param options.networkIdle - Wait for network idle (default: true)
 * @param options.waitUntil - Load state to wait for instead of `networkidle`; overrides `networkIdle`
 * @param options.noAnimations - Wait for CSS animations to complete (default: true)
 * @param options.noTimers - Wait for loading indicators to disappear (default: false)
 * @param options.noMutations - Wait until the DOM has not changed for `settleTime` ms (default: false)
 * @param options.settleTime - Extra wait after everything else is idle, in ms (default: 100)
 * @returns Promise that resolves when page is completely idle
 *
 * @example
 * ```typescript
 * await page.goto('/complex-page');
 * await waitForPageIdle(page, {
 *   waitUntil: 'load',
 *   noAnimations: true,
 *   noMutations: true
 * });
 * ```
 */
export async function waitForPageIdle(page: Page, options?: PageIdleOptions) {
  const timeout = options?.timeout ?? getDefaultTimeout();
  const networkIdle = options?.networkIdle !== false;
  const noAnimations = options?.noAnimations !== false;
  const noTimers = options?.noTimers || false;
  const noMutations = options?.noMutations === true;
  const settleTime = Math.max(0, options?.settleTime ?? 100);

  const promises: Promise<void>[] = [];

  // Wait for network idle (or the requested load state)
  if (options?.waitUntil) {
    promises.push(page.waitForLoadState(options.waitUntil, { timeout }));
  } else if (networkIdle) {
    promises.push(page.waitForLoadState("networkidle", { timeout }));
  }
  // Wait for the DOM to stop changing
  if (noMutations) {
    promises.push(waitForNoMutations(page, settleTime, timeout));
  }
  // Wait for animations to complete
  if (noAnimations) {
    promises.push(
      page
        .waitForFunction(
          () => {
            // Idle = no running finite CSS animation/transition or Web Animation.
            // (The previous computed-style check treated the default `transition-property: all`
            // as "animating", so it never succeeded.) Infinite animations such as spinners
            // never finish, so they are ignored here; use `noTimers` to wait for loaders.
            if (typeof document.getAnimations !== "function") return true;
            return document.getAnimations().every((animation) => {
              if (animation.playState !== "running") return true;
              const iterations = animation.effect?.getTiming().iterations;
              return iterations === Infinity;
            });
          },
          undefined,
          { timeout },
        )
        .then(() => undefined),
    );
  }

  // Wait for JavaScript timers to complete
  if (noTimers) {
    promises.push(
      page
        .waitForFunction(
          () => {
            // This is a simplified check - in reality, you might want to track specific timers
            return (
              !document.querySelector('[data-loading="true"]') &&
              !document.querySelector(".loading") &&
              !document.querySelector(".spinner")
            );
          },
          undefined,
          { timeout },
        )
        .then(() => undefined),
    );
  }

  await Promise.all(promises);

  // Additional wait to ensure everything has settled
  await page.waitForTimeout(settleTime);
}

/** Resolve once the document has had no DOM mutations for `quietMs` ms; reject after `timeout` ms. */
async function waitForNoMutations(page: Page, quietMs: number, timeout: number): Promise<void> {
  await page.evaluate(
    ({ quiet, limit }) =>
      new Promise<void>((resolve, reject) => {
        let quietTimer: ReturnType<typeof setTimeout>;
        const observer = new MutationObserver(() => {
          clearTimeout(quietTimer);
          quietTimer = setTimeout(done, quiet);
        });
        const limitTimer =
          limit > 0
            ? setTimeout(() => {
                observer.disconnect();
                clearTimeout(quietTimer);
                reject(new Error(`DOM kept changing for ${limit}ms`));
              }, limit)
            : undefined;
        function done() {
          observer.disconnect();
          clearTimeout(limitTimer);
          resolve();
        }
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        quietTimer = setTimeout(done, quiet);
      }),
    { quiet: quietMs, limit: timeout },
  );
}

/**
 * Assert that the current URL matches an expected value.
 * If you want to wait for navigation/redirect first, prefer `waitForUrlChange`.
 *
 * A string is matched the way `page.waitForURL` matches it: a relative URL is resolved against the
 * current page's origin, and `*` / `**` act as globs. An absolute URL without globs must match exactly.
 * With `timeout`, the check is delegated to `page.waitForURL`.
 */
export async function assertCurrentUrl(
  page: Page,
  expected: string | RegExp,
  options?: {
    timeout?: number;
  },
) {
  // If timeout is provided, allow Playwright to wait for URL match first.
  // When waitForURL succeeds the URL matched by Playwright's own rules (globs, base URL), so accept it.
  if (options?.timeout) {
    await page.waitForURL(expected as any, { timeout: options.timeout });
    return;
  }

  const current = page.url();
  if (typeof expected === "string") {
    if (!urlMatchesExpected(current, expected)) {
      throw new Error(`Expected current URL to be ${JSON.stringify(expected)}, but got ${JSON.stringify(current)}.`);
    }
  } else if (!testRegExp(expected, current)) {
    throw new Error(`Expected current URL to match ${expected}, but got ${JSON.stringify(current)}.`);
  }
}

export async function goBack(
  page: Page,
  options?: {
    waitForLoad?: boolean;
    timeout?: number;
    waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
  },
) {
  await page.goBack({ timeout: options?.timeout, waitUntil: options?.waitUntil });
  if (options?.waitForLoad) {
    await waitForPageLoad(page, { timeout: options?.timeout });
  }
}

export async function goForward(
  page: Page,
  options?: {
    waitForLoad?: boolean;
    timeout?: number;
    waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
  },
) {
  await page.goForward({ timeout: options?.timeout, waitUntil: options?.waitUntil });
  if (options?.waitForLoad) {
    await waitForPageLoad(page, { timeout: options?.timeout });
  }
}

/**
 * Returns `true` when the page reaches the requested states within `timeout`, `false` otherwise.
 * Nothing is checked by default.
 *
 * @param options.checkElements - Selectors that must be visible
 * @param options.checkNetworkIdle - Wait for `networkidle` (discouraged by Playwright; prefer `waitUntil: 'load'` plus `checkElements`)
 * @param options.waitUntil - Load state to wait for (checked before `checkNetworkIdle`)
 * @param options.timeout - Per-check timeout in ms (Playwright's default when omitted)
 */
export async function isPageReady(
  page: Page,
  options?: {
    checkElements?: string[];
    checkNetworkIdle?: boolean;
    waitUntil?: "load" | "domcontentloaded" | "networkidle";
    timeout?: number;
  },
): Promise<boolean> {
  try {
    if (options?.waitUntil) {
      await page.waitForLoadState(options.waitUntil, { timeout: options?.timeout });
    }
    if (options?.checkNetworkIdle) {
      await page.waitForLoadState("networkidle", { timeout: options?.timeout });
    }
    for (const selector of options?.checkElements || []) {
      await page.waitForSelector(selector, { state: "visible", timeout: options?.timeout });
    }
    return true;
  } catch {
    return false;
  }
}

export async function waitForUrlChange(
  page: Page,
  options?: {
    expectedUrl?: string | RegExp;
    timeout?: number;
  },
) {
  if (options?.expectedUrl) {
    await page.waitForURL(options.expectedUrl as any, { timeout: options.timeout });
    return;
  }

  const startUrl = page.url();
  await page.waitForFunction((initial) => window.location.href !== initial, startUrl, {
    timeout: options?.timeout,
  });
}

export async function handleRedirect(
  page: Page,
  options: {
    fromUrl?: string | RegExp;
    toUrl: string | RegExp;
    timeout?: number;
  },
) {
  if (options.fromUrl) {
    await assertCurrentUrl(page, options.fromUrl, { timeout: options.timeout });
  }
  await page.waitForURL(options.toUrl as any, { timeout: options.timeout });
}

export async function navigateToHistoryPosition(
  page: Page,
  offset: number,
  options?: {
    waitForLoad?: boolean;
    timeout?: number;
  },
) {
  if (offset === 0) return;
  const steps = Math.abs(offset);
  for (let i = 0; i < steps; i++) {
    if (offset < 0) {
      await goBack(page, { waitForLoad: options?.waitForLoad, timeout: options?.timeout });
    } else {
      await goForward(page, { waitForLoad: options?.waitForLoad, timeout: options?.timeout });
    }
  }
}

/**
 * Open `url` in a new page of `context` and return the page.
 *
 * @param options.waitUntil - When to consider navigation complete (default: `'networkidle'`, kept for
 *   backwards compatibility). Playwright discourages `networkidle`; prefer `'load'` and then wait for
 *   the element or response you need.
 */
export async function openNewTab(
  context: BrowserContext,
  url: string,
  options?: {
    timeout?: number;
    waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
  },
) {
  const page = await context.newPage();
  await page.goto(url, { timeout: options?.timeout, waitUntil: options?.waitUntil || "networkidle" });
  return page;
}

export async function switchToTab(page: Page) {
  // `bringToFront` exists in Playwright; keep this helper tiny and safe.
  if (typeof (page as any).bringToFront === "function") {
    await (page as any).bringToFront();
  }
  return page;
}

export async function closeTab(page: Page) {
  await page.close();
}

/**
 * `safeNavigate` with retries. A failed `expectedUrlPattern` check counts as a failed attempt.
 * Pass Playwright's `expect` as the last argument to validate the URL with `expect().toMatch()`.
 *
 * `waitUntil` defaults to `'networkidle'` as in `safeNavigate`; Playwright discourages it, so prefer
 * `waitUntil: 'load'` with `waitForSelector`.
 *
 * @param options.maxRetries - Retries after the first attempt (default: 3)
 * @param options.retryDelay - Delay between attempts in ms (default: 1000)
 * @param options.shouldRetry - Called with the error and the number of the attempt that failed
 *   (1 for the first). Return `false` to stop and throw that error. Default: retry every error.
 */
export async function navigateWithRetry(
  page: Page,
  url: string,
  options?: SafeNavigateOptions & {
    maxRetries?: number;
    retryDelay?: number;
    shouldRetry?: (error: any, attempt: number) => boolean;
  },
  expect?: any,
) {
  const maxRetries = options?.maxRetries ?? 3;
  const retryDelay = options?.retryDelay ?? 1000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await safeNavigate(page, url, options, expect);
      return;
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) break;
      if (options?.shouldRetry && !options.shouldRetry(err, attempt + 1)) break;
      await page.waitForTimeout(retryDelay);
    }
  }

  throw lastError;
}

/**
 * Go to a route of a single-page app.
 *
 * By default this is a full `page.goto(route)`. With `clientSide: true` the page is not reloaded:
 * the route is pushed with `history.pushState` (resolved against the current URL), a `popstate`
 * event is dispatched so routers that listen for it (React Router, Vue Router, ...) render the new
 * route, and the helper waits until `location.href` is the new URL.
 *
 * @param options.waitUntil - Load state for `page.goto` (default: `'domcontentloaded'`; ignored with `clientSide`)
 * @param options.waitForPushState - After `page.goto`, also wait for the URL to match `route`
 * @param options.waitForSelector - Wait for this selector at the end
 * @param options.clientSide - Navigate with the History API instead of `page.goto` (default: false)
 */
export async function navigateSPA(
  page: Page,
  route: string,
  options?: {
    waitForPushState?: boolean;
    waitForSelector?: string;
    timeout?: number;
    waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit";
    clientSide?: boolean;
  },
) {
  if (options?.clientSide) {
    const target = await page.evaluate((path) => {
      const href = new URL(path, window.location.href).href;
      window.history.pushState({}, "", href);
      window.dispatchEvent(new PopStateEvent("popstate", { state: {} }));
      return href;
    }, route);
    await page.waitForFunction((expected) => window.location.href === expected, target, {
      timeout: options?.timeout,
    });
  } else {
    await page.goto(route, { waitUntil: options?.waitUntil ?? "domcontentloaded", timeout: options?.timeout });
    if (options?.waitForPushState) {
      await page.waitForURL(route as any, { timeout: options?.timeout });
    }
  }
  if (options?.waitForSelector) {
    await page.waitForSelector(options.waitForSelector, { timeout: options?.timeout });
  }
}
