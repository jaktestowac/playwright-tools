import type { Locator } from "@playwright/test";
import { getDefaultTimeout } from "./config";
import type { ElementDataOptions, ScrollOptions } from "./types";

/**
 * Wait for multiple elements to be visible simultaneously using Promise.all.
 * This is more efficient than waiting for elements sequentially.
 *
 * @param locators - Array of Playwright locators to wait for
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for each element to be visible (in milliseconds)
 * @returns Promise that resolves when all elements are visible
 *
 * @example
 * ```typescript
 * const elements = [
 *   page.getByText('Header'),
 *   page.getByRole('button', { name: 'Login' }),
 *   page.locator('.footer')
 * ];
 * await waitForElements(elements, { timeout: 10000 });
 * ```
 */
export async function waitForElements(locators: Locator[], options?: { timeout?: number }) {
  const promises = locators.map((locator) => locator.waitFor({ state: "visible", timeout: options?.timeout }));
  await Promise.all(promises);
}

/**
 * Check if an element exists in the DOM without throwing an error.
 * Uses the 'attached' state to determine existence. A locator that matches several elements counts as
 * existing (the check is not strict).
 *
 * @param locator - The Playwright locator for the element to check
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait for the element (defaults to 5000ms)
 * @returns Promise that resolves to true if element exists, false otherwise
 *
 * @example
 * ```typescript
 * const exists = await elementExists(page.locator('.optional-banner'));
 * if (exists) {
 *   await page.locator('.optional-banner').click();
 * }
 * ```
 */
export async function elementExists(locator: Locator, options?: { timeout?: number }): Promise<boolean> {
  try {
    // timeout: 0 means "check right now" (it used to be silently replaced by 5000).
    if (options?.timeout === 0) {
      return (await locator.count()) > 0;
    }
    // first(): waitFor is strict and would throw (→ false) when the locator matches 2+ elements.
    await locator.first().waitFor({ state: "attached", timeout: options?.timeout ?? 5000 });
    return true;
  } catch {
    return false;
  }
}

/**
 * Extract text content from multiple elements concurrently using Promise.all.
 * Returns an array of strings with empty strings for elements that have no text content.
 *
 * @param locators - Array of Playwright locators to extract text from
 * @returns Promise that resolves to an array of text content strings
 *
 * @example
 * ```typescript
 * const menuItems = page.locator('.menu-item').all();
 * const texts = await getTextsFromElements(await menuItems);
 * console.log(texts); // ['Home', 'About', 'Contact']
 * ```
 */
export async function getTextsFromElements(locators: Locator[]): Promise<string[]> {
  const promises = locators.map(async (locator) => {
    const text = await locator.textContent();
    return text || "";
  });
  return Promise.all(promises);
}

/**
 * Extract attribute values from multiple elements concurrently using Promise.all.
 * Returns an array with the attribute value for each element, or null if the attribute doesn't exist.
 *
 * @param locators - Array of Playwright locators to extract attributes from
 * @param attributeName - Name of the attribute to extract
 * @returns Promise that resolves to an array of attribute values (string or null)
 *
 * @example
 * ```typescript
 * const links = page.locator('a').all();
 * const hrefs = await getAttributesFromElements(await links, 'href');
 * console.log(hrefs); // ['https://example.com', 'https://google.com', null]
 *
 * const buttons = page.getByRole('button').all();
 * const classes = await getAttributesFromElements(await buttons, 'class');
 * ```
 */
export async function getAttributesFromElements(
  locators: Locator[],
  attributeName: string,
): Promise<(string | null)[]> {
  const promises = locators.map((locator) => locator.getAttribute(attributeName));
  return Promise.all(promises);
}

/**
 * Check if an element is enabled and ready for interaction.
 * Waits for the element to be visible, then returns whether it is enabled.
 * If the locator matches several elements, the first one is checked (narrow the locator to check another).
 *
 * @param locator - The Playwright locator to check
 * @param options - Optional configuration object
 * @param options.timeout - Maximum time to wait (defaults to 5000ms)
 * @returns Promise that resolves to true if element is enabled, false otherwise
 *
 * @example
 * ```typescript
 * const canSubmit = await isElementEnabled(page.getByRole('button', { name: 'Submit' }));
 * if (canSubmit) {
 *   await page.getByRole('button', { name: 'Submit' }).click();
 * }
 * ```
 */
export async function isElementEnabled(locator: Locator, options?: { timeout?: number }): Promise<boolean> {
  try {
    // isVisible/waitFor/isEnabled are strict: on a multi-match they throw, which used to read as "disabled".
    const element = locator.first();
    // timeout: 0 means "check right now" (it used to be silently replaced by 5000).
    if (options?.timeout === 0) {
      return (await element.isVisible()) && (await element.isEnabled());
    }
    await element.waitFor({ state: "visible", timeout: options?.timeout ?? 5000 });
    return await element.isEnabled();
  } catch {
    return false;
  }
}

/**
 * Wait for an element to be visible with retry logic.
 * More robust than basic waitFor, with exponential backoff between attempts.
 *
 * @param locator - The Playwright locator to wait for
 * @param options - Optional configuration object
 * @param options.timeout - Maximum total time to wait, including the pauses between attempts
 *   (in milliseconds, capped at 300000). `0` checks once, immediately. Default: the library default
 *   timeout, 30000 unless changed with `configureTools({ defaultTimeout })`.
 * @param options.retries - Number of retry attempts (default: 3)
 * @returns Promise that resolves when element is visible
 *
 * @deprecated Playwright's web-first assertion already retries until the timeout, without the
 *   backoff pauses. Use `await expect(locator).toBeVisible({ timeout })` instead.
 *
 * @example
 * ```typescript
 * await waitForVisibleWithRetry(page.getByText('Dynamic content'), {
 *   timeout: 30000,
 *   retries: 5
 * });
 * ```
 */
export async function waitForVisibleWithRetry(locator: Locator, options?: { timeout?: number; retries?: number }) {
  // Validate and sanitize options to prevent infinite loops
  const maxRetries = Math.max(0, Math.min(options?.retries ?? 3, 20)); // Cap at 20 retries
  const totalTimeout = Math.max(0, Math.min(options?.timeout ?? getDefaultTimeout(), 300000)); // Cap at 5 minutes

  // timeout: 0 means "check right now". (Passing 0 to waitFor would mean "wait forever".)
  if (totalTimeout === 0) {
    if (await locator.isVisible()) return;
    throw new Error("waitForVisibleWithRetry: element is not visible (timeout: 0)");
  }

  // Everything, attempts and backoff pauses alike, has to fit before this deadline.
  const deadline = Date.now() + totalTimeout;
  const attemptTimeout = Math.max(1, Math.floor(totalTimeout / (maxRetries + 1)));
  let lastError: unknown = new Error(`waitForVisibleWithRetry: element not visible after ${totalTimeout}ms`);

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) break;

    try {
      // The last attempt gets whatever time is left.
      const timeout = attempt === maxRetries ? remaining : Math.min(attemptTimeout, remaining);
      await locator.waitFor({ state: "visible", timeout });
      return;
    } catch (error) {
      lastError = error;
    }

    if (attempt === maxRetries) break;

    // Exponential backoff with jitter, but never more than half the remaining time,
    // so the remaining attempts still get a chance to run.
    const backoff = Math.min(1000 * Math.pow(2, attempt), 5000) + Math.random() * 100;
    const pause = Math.min(backoff, Math.max(0, (deadline - Date.now()) / 2));
    await new Promise((resolve) => setTimeout(resolve, pause));
  }

  throw lastError;
}

/**
 * Extract multiple types of data from an element efficiently.
 * Gets text content, attribute values, and computed styles in a single operation.
 *
 * @param locator - The Playwright locator to extract data from
 * @param options - Optional configuration object
 * @param options.attributes - Array of attribute names to extract
 * @param options.includeText - Whether to include text content (default: true)
 * @param options.includeStyles - Array of CSS properties to extract; each one becomes a `style_<property>` key
 * @param options.includeComputedStyles - Add `computedStyles`, an object with every computed CSS property
 *   of the element (default: false)
 * @returns Promise that resolves to an object containing the extracted data (see `ElementData`)
 *
 * @example
 * ```typescript
 * const data = await extractElementData(page.getByRole('button'), {
 *   attributes: ['id', 'class', 'disabled'],
 *   includeStyles: ['color', 'background-color']
 * });
 * // Returns: { text: 'Click me', id: 'btn-1', class: 'primary', disabled: null,
 * //            style_color: 'rgb(0, 0, 0)', 'style_background-color': 'rgb(255, 255, 255)' }
 * ```
 */
export async function extractElementData(locator: Locator, options?: ElementDataOptions) {
  const data: Record<string, any> = {};
  const promises: Promise<void>[] = [];

  // Extract text content if requested
  if (options?.includeText !== false) {
    promises.push(
      locator.textContent().then((text) => {
        data.text = text || "";
      }),
    );
  }

  // Extract attributes if requested
  if (options?.attributes?.length) {
    options.attributes.forEach((attr) => {
      promises.push(
        locator.getAttribute(attr).then((value) => {
          data[attr] = value;
        }),
      );
    });
  }

  // Extract computed styles if requested
  if (options?.includeStyles?.length) {
    options.includeStyles.forEach((style) => {
      promises.push(
        locator
          .evaluate((el, styleProperty) => {
            return window.getComputedStyle(el).getPropertyValue(styleProperty);
          }, style)
          .then((value) => {
            data[`style_${style}`] = value;
          }),
      );
    });
  }

  if (options?.includeComputedStyles) {
    promises.push(
      locator
        .evaluate((el) => {
          const computed = window.getComputedStyle(el);
          const all: Record<string, string> = {};
          for (let i = 0; i < computed.length; i++) {
            const property = computed.item(i);
            all[property] = computed.getPropertyValue(property);
          }
          return all;
        })
        .then((value) => {
          data.computedStyles = value;
        }),
    );
  }

  await Promise.all(promises);
  return data;
}

/**
 * Scroll element into view with various scroll strategies.
 * Provides more control over scrolling behavior than basic scrollIntoView.
 *
 * @param locator - The element to scroll to
 * @param options - Optional configuration object
 * @param options.behavior - Scroll behavior: 'smooth' (default), 'instant', or 'auto' (follows the page's
 *   CSS `scroll-behavior`). For 'smooth' and 'auto' the call waits until scrolling has settled.
 * @param options.block - Vertical alignment ('start', 'center', 'end', 'nearest')
 * @param options.inline - Horizontal alignment ('start', 'center', 'end', 'nearest')
 * @param options.offset - Additional offset after scrolling (in pixels)
 * @returns Promise that resolves when scrolling is complete
 *
 * @example
 * ```typescript
 * await scrollToElement(page.getByText('Footer'), {
 *   behavior: 'smooth',
 *   block: 'center',
 *   offset: { x: 0, y: -100 } // Scroll 100px above the element
 * });
 * ```
 */
export async function scrollToElement(locator: Locator, options?: ScrollOptions) {
  const behavior = options?.behavior || "smooth";
  const block = options?.block || "start";
  const inline = options?.inline || "nearest";

  await locator.scrollIntoViewIfNeeded();

  await locator.evaluate(
    async (element, scrollOptions) => {
      element.scrollIntoView({
        behavior: scrollOptions.behavior,
        block: scrollOptions.block,
        inline: scrollOptions.inline,
      });

      // Wait for a smooth scroll to finish: the element has not moved for several frames
      // (this also covers scrolling inside nested containers). Capped so it cannot hang.
      // "auto" may animate too, when the page sets CSS `scroll-behavior: smooth`.
      if (scrollOptions.behavior === "smooth" || scrollOptions.behavior === "auto") {
        await new Promise<void>((resolve) => {
          const startedAt = performance.now();
          const cap = setTimeout(resolve, 3000);
          let last = element.getBoundingClientRect();
          let stableFrames = 0;
          const tick = () => {
            const rect = element.getBoundingClientRect();
            stableFrames = rect.top === last.top && rect.left === last.left ? stableFrames + 1 : 0;
            last = rect;
            // A few frames of slack at the start: the animation may not have begun yet.
            if (stableFrames >= 5 && performance.now() - startedAt > 50) {
              clearTimeout(cap);
              resolve();
            } else {
              requestAnimationFrame(tick);
            }
          };
          requestAnimationFrame(tick);
        });
      }
    },
    { behavior, block, inline },
  );

  // Apply the offset only after scrolling has settled, and instantly: calling scrollBy during a
  // smooth scroll (or with CSS `scroll-behavior: smooth`) would be cancelled or overridden.
  if (options?.offset) {
    const { x = 0, y = 0 } = options.offset;
    await locator.page().evaluate(
      ([offsetX, offsetY]) => {
        window.scrollBy({ left: offsetX, top: offsetY, behavior: "instant" as ScrollBehavior });
      },
      [x, y],
    );
  }
}
