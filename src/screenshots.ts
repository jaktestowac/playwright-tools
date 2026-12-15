import type { Page, Locator } from "@playwright/test";
import type { ScreenshotOptions } from "./types";

/**
 * Take a full-page screenshot with an ISO timestamp in the filename.
 * Automatically generates a unique filename using the current date and time.
 *
 * @param page - The Playwright page instance
 * @param name - Base name for the screenshot file
 * @param options - Optional configuration object
 * @param options.path - Directory path where the screenshot should be saved
 * @param options.fullPage - Capture the full scrollable page (default: true)
 * @param options.clip - Capture only this area of the page
 * @param options.omitBackground - Hide the default white background (PNG only)
 * @param options.type - "png" (default) or "jpeg"; also sets the file extension
 * @param options.quality - JPEG quality, 0-100 (only with `type: "jpeg"`)
 * @returns Promise that resolves to the full path of the saved screenshot
 *
 * @example
 * ```typescript
 * const screenshotPath = await takeTimestampedScreenshot(page, 'login-page');
 * // Returns: 'login-page-2025-06-22T10-30-45-123Z.png'
 *
 * await takeTimestampedScreenshot(page, 'error', { path: './screenshots' });
 * // Saves to: './screenshots/error-2025-06-22T10-30-45-123Z.png'
 *
 * await takeTimestampedScreenshot(page, 'hero', { type: 'jpeg', quality: 80, fullPage: false });
 * // Saves to: 'hero-2025-06-22T10-30-45-123Z.jpeg'
 * ```
 */
export async function takeTimestampedScreenshot(page: Page, name: string, options?: ScreenshotOptions) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const type = options?.type ?? "png";
  const filename = `${name}-${timestamp}.${type}`;
  const fullPath = options?.path ? `${options.path}/${filename}` : filename;

  // Only the screenshot options the caller set are passed on (debugScreenshot passes its own
  // options object here too); without any, the call is exactly as before.
  const extra: Omit<ScreenshotOptions, "path" | "fullPage"> = {};
  if (options?.clip !== undefined) extra.clip = options.clip;
  if (options?.omitBackground !== undefined) extra.omitBackground = options.omitBackground;
  if (options?.type !== undefined) extra.type = options.type;
  if (options?.quality !== undefined) extra.quality = options.quality;
  await page.screenshot({ path: fullPath, fullPage: options?.fullPage ?? true, ...extra });
  return fullPath;
}

/**
 * Take a screenshot with debug information overlay.
 * Includes timestamp, test context, and optionally highlights specific elements.
 *
 * @param page - The Playwright page instance
 * @param name - Base name for the screenshot
 * @param options - Optional configuration object
 * @param options.path - Directory path for the screenshot
 * @param options.highlightElements - Elements to highlight with a red border
 * @param options.annotations - Text annotations to add to the screenshot
 * @param options.fullPage - Also accepts the other `takeTimestampedScreenshot` options
 *   (`fullPage`, `clip`, `omitBackground`, `type`, `quality`)
 * @returns Promise that resolves to the screenshot path
 *
 * @example
 * ```typescript
 * await debugScreenshot(page, 'form-validation-error', {
 *   highlightElements: [page.getByLabel('Username'), page.getByText('Error message')],
 *   annotations: ['Username field should be highlighted', 'Error message visible']
 * });
 * ```
 */
export async function debugScreenshot(
  page: Page,
  name: string,
  options?: ScreenshotOptions & {
    path?: string;
    highlightElements?: Locator[];
    annotations?: string[];
  },
) {
  const highlighted = options?.highlightElements ?? [];
  const timestamp = new Date().toISOString();
  const annotations = options?.annotations || [];
  const overlayLines = [`Time: ${timestamp}`, `Test: ${name}`, ...annotations];
  // Marks the overlay injected by this call, so cleanup never removes the page's own elements
  const overlayId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  try {
    // Add red border to highlighted elements, remembering their own inline styles.
    // evaluateAll does not wait: a locator that matches nothing is skipped, and every
    // element of a locator that matches several is highlighted.
    for (const element of highlighted) {
      await element.evaluateAll((els) => {
        for (const el of els as HTMLElement[]) {
          if (el.dataset.debugPrevBorder !== undefined) continue; // already highlighted by another locator
          el.dataset.debugPrevBorder = el.style.border;
          el.dataset.debugPrevBoxShadow = el.style.boxShadow;
          el.style.border = "3px solid red";
          el.style.boxShadow = "0 0 10px red";
        }
      });
    }

    // Add timestamp overlay. Text is set with textContent (no HTML injection from
    // annotations) and `white-space: pre-line` renders the line breaks.
    await page.evaluate(
      ({ lines, id }) => {
        const overlay = document.createElement("div");
        overlay.className = "debug-overlay";
        overlay.setAttribute("data-playwright-tools-debug-overlay", id);
        overlay.setAttribute(
          "style",
          "position: fixed; top: 10px; right: 10px; background: rgba(0, 0, 0, 0.8); color: white;" +
            "padding: 10px; font-family: monospace; z-index: 999999; border-radius: 5px; white-space: pre-line;",
        );
        overlay.textContent = lines.join("\n");
        document.body.appendChild(overlay);
      },
      { lines: overlayLines, id: overlayId },
    );

    return await takeTimestampedScreenshot(page, name, options);
  } finally {
    // Clean up even if the screenshot failed, so the overlay and borders do not leak into later steps.
    // Only the overlay injected above is removed; page elements that happen to use the
    // `debug-overlay` class are left alone.
    await page
      .evaluate((id) => {
        document.querySelectorAll("[data-playwright-tools-debug-overlay]").forEach((overlay) => {
          if (overlay.getAttribute("data-playwright-tools-debug-overlay") === id) overlay.remove();
        });
      }, overlayId)
      .catch(() => {});

    for (const element of highlighted) {
      await element
        .evaluateAll((els) => {
          for (const el of els as HTMLElement[]) {
            if (el.dataset.debugPrevBorder === undefined) continue; // not highlighted, or already restored
            el.style.border = el.dataset.debugPrevBorder;
            el.style.boxShadow = el.dataset.debugPrevBoxShadow ?? "";
            delete el.dataset.debugPrevBorder;
            delete el.dataset.debugPrevBoxShadow;
          }
        })
        .catch(() => {});
    }
  }
}
