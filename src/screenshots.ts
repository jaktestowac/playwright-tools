import type { Page, Locator } from "@playwright/test";

/**
 * Take a full-page screenshot with an ISO timestamp in the filename.
 * Automatically generates a unique filename using the current date and time.
 *
 * @param page - The Playwright page instance
 * @param name - Base name for the screenshot file
 * @param options - Optional configuration object
 * @param options.path - Directory path where the screenshot should be saved
 * @returns Promise that resolves to the full path of the saved screenshot
 *
 * @example
 * ```typescript
 * const screenshotPath = await takeTimestampedScreenshot(page, 'login-page');
 * // Returns: 'login-page-2025-06-22T10-30-45-123Z.png'
 *
 * await takeTimestampedScreenshot(page, 'error', { path: './screenshots' });
 * // Saves to: './screenshots/error-2025-06-22T10-30-45-123Z.png'
 * ```
 */
export async function takeTimestampedScreenshot(page: Page, name: string, options?: { path?: string }) {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `${name}-${timestamp}.png`;
  const fullPath = options?.path ? `${options.path}/${filename}` : filename;

  await page.screenshot({ path: fullPath, fullPage: true });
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
  options?: {
    path?: string;
    highlightElements?: Locator[];
    annotations?: string[];
  },
) {
  const highlighted = options?.highlightElements ?? [];
  const timestamp = new Date().toISOString();
  const annotations = options?.annotations || [];
  const overlayLines = [`Time: ${timestamp}`, `Test: ${name}`, ...annotations];

  try {
    // Add red border to highlighted elements, remembering their own inline styles
    for (const element of highlighted) {
      await element.evaluate((el) => {
        el.dataset.debugPrevBorder = el.style.border;
        el.dataset.debugPrevBoxShadow = el.style.boxShadow;
        el.style.border = "3px solid red";
        el.style.boxShadow = "0 0 10px red";
      });
    }

    // Add timestamp overlay. Text is set with textContent (no HTML injection from
    // annotations) and `white-space: pre-line` renders the line breaks.
    await page.evaluate((lines) => {
      const overlay = document.createElement("div");
      overlay.className = "debug-overlay";
      overlay.setAttribute(
        "style",
        "position: fixed; top: 10px; right: 10px; background: rgba(0, 0, 0, 0.8); color: white;" +
          "padding: 10px; font-family: monospace; z-index: 999999; border-radius: 5px; white-space: pre-line;",
      );
      overlay.textContent = lines.join("\n");
      document.body.appendChild(overlay);
    }, overlayLines);

    return await takeTimestampedScreenshot(page, name, options);
  } finally {
    // Clean up even if the screenshot failed, so the overlay and borders do not leak into later steps
    await page
      .evaluate(() => {
        document.querySelectorAll(".debug-overlay").forEach((overlay) => overlay.remove());
      })
      .catch(() => {});

    for (const element of highlighted) {
      await element
        .evaluate((el) => {
          el.style.border = el.dataset.debugPrevBorder ?? "";
          el.style.boxShadow = el.dataset.debugPrevBoxShadow ?? "";
          delete el.dataset.debugPrevBorder;
          delete el.dataset.debugPrevBoxShadow;
        })
        .catch(() => {});
    }
  }
}
