import type { Page } from "@playwright/test";
import { getDefaultTimeout } from "./config";
import type { NetworkRequestOptions } from "./types";
import { createUrlMatcher } from "./url-match";

/**
 * Wait for a specific network request to complete.
 * Useful for testing API interactions and ensuring data is loaded.
 *
 * How a string `urlPattern` is matched depends on `options.match`:
 * - `"substring"`: the URL contains the string.
 * - `"regex"`: the string is compiled as a regular expression (an invalid one throws).
 * - `"glob"`: `page.waitForURL` rules (`*`, `**`; a relative pattern is resolved against the response's origin).
 * - omitted (legacy behaviour, kept for compatibility): the URL matches when it contains the string
 *   OR when the string is a valid regular expression that matches. So `"/api/users?id=1"` also matches
 *   `/api/usersid=1` (`?` is a regex quantifier). Passing `match` is recommended.
 *
 * A RegExp `urlPattern` is always tested as a regex; `match` is ignored.
 *
 * @param page - The Playwright page instance
 * @param urlPattern - Pattern to match the request URL
 * @param options - Optional configuration object
 * @param options.method - HTTP method to match (default: any)
 * @param options.timeout - Maximum time to wait in ms (default: `configureTools` `defaultTimeout`, 30000)
 * @param options.status - Expected response status code
 * @param options.match - How a string pattern is matched (see above)
 * @returns Promise that resolves to the matched response
 *
 * @example
 * ```typescript
 * const response = await waitForNetworkRequest(page, '**\/api/users', {
 *   match: 'glob',
 *   method: 'GET',
 *   status: 200,
 *   timeout: 10000
 * });
 * expect(response.ok()).toBe(true);
 * ```
 */
export async function waitForNetworkRequest(page: Page, urlPattern: string | RegExp, options?: NetworkRequestOptions) {
  const timeout = options?.timeout ?? getDefaultTimeout();
  const expectedMethod = options?.method?.toUpperCase();
  const expectedStatus = options?.status;

  const urlMatches = options?.match ? createUrlMatcher(urlPattern, options.match) : legacyMatcher(urlPattern);

  return await page.waitForResponse(
    (response) => {
      const url = response.url();
      const method = response.request().method();
      const status = response.status();

      // Check method if specified
      const methodMatches = !expectedMethod || method === expectedMethod;

      // Check status if specified
      const statusMatches = !expectedStatus || status === expectedStatus;

      return urlMatches(url) && methodMatches && statusMatches;
    },
    { timeout },
  );
}

/** Matching used when `match` is omitted: substring OR (valid) regex. */
function legacyMatcher(urlPattern: string | RegExp): (url: string) => boolean {
  // Compiled once, outside the predicate: an invalid pattern such as "**/api" or "?q=["
  // used to throw inside the predicate and make the whole wait reject.
  let urlRegex: RegExp | undefined;
  if (urlPattern instanceof RegExp) {
    urlRegex = new RegExp(urlPattern.source, urlPattern.flags.replace(/[gy]/g, ""));
  } else {
    try {
      urlRegex = new RegExp(urlPattern);
    } catch {
      urlRegex = undefined;
    }
  }
  return (url) => (typeof urlPattern === "string" && url.includes(urlPattern)) || !!urlRegex?.test(url);
}
