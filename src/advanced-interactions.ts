import type { Page, Locator } from "@playwright/test";

/**
 * Perform keyboard shortcuts and key combinations safely.
 * Handles common keyboard interactions with proper timing and error handling.
 *
 * @param page - The Playwright page instance
 * @param keys - Key combination (e.g., 'Control+C', 'Meta+V', 'Escape')
 * @param options - Optional configuration object
 * @param options.delay - Delay between key presses (in milliseconds)
 * @param options.element - Specific element to focus before key press
 * @returns Promise that resolves when key combination is complete
 *
 * @example
 * ```typescript
 * await pressKeyCombo(page, 'Control+A'); // Select all
 * await pressKeyCombo(page, 'Control+C'); // Copy
 * await pressKeyCombo(page, 'Control+V', {
 *   element: page.getByLabel('Description')
 * }); // Paste in specific field
 * ```
 */
export async function pressKeyCombo(
  page: Page,
  keys: string,
  options?: {
    delay?: number;
    element?: Locator;
  },
) {
  if (options?.element) {
    await options.element.focus();
  }

  const keyParts = keys.split("+");
  const modifiers = keyParts.slice(0, -1);
  const mainKey = keyParts[keyParts.length - 1];

  // Modifiers that are currently down; they are released even if a later step throws,
  // so a failed combo does not leave e.g. Control held for the rest of the test.
  const held: string[] = [];
  let failed = false;
  let failure: unknown;

  try {
    // Press modifier keys
    for (const modifier of modifiers) {
      await page.keyboard.down(modifier);
      held.push(modifier);
      if (options?.delay) await page.waitForTimeout(options.delay);
    }

    // Press main key
    await page.keyboard.press(mainKey);
  } catch (error) {
    failed = true;
    failure = error;
  }

  // Release modifier keys in reverse order
  let releaseFailure: unknown;
  let releaseFailed = false;
  for (const modifier of held.reverse()) {
    try {
      await page.keyboard.up(modifier);
    } catch (error) {
      if (!releaseFailed) {
        releaseFailed = true;
        releaseFailure = error;
      }
    }
  }

  // The original error wins over a release error.
  if (failed) throw failure;
  if (releaseFailed) throw releaseFailure;
}

/**
 * Perform drag and drop operation between two elements.
 * Handles the complete drag and drop sequence with proper timing.
 *
 * @param source - The source element to drag from
 * @param target - The target element to drop to
 * @param options - Optional configuration object
 * @param options.steps - Number of intermediate steps for smooth dragging
 * @param options.delay - Delay between drag steps (in milliseconds)
 * @returns Promise that resolves when drag and drop is complete
 *
 * @example
 * ```typescript
 * await dragAndDrop(
 *   page.getByText('Draggable Item'),
 *   page.getByTestId('drop-zone'),
 *   { steps: 10, delay: 50 }
 * );
 * ```
 */
export async function dragAndDrop(
  source: Locator,
  target: Locator,
  options?: {
    steps?: number;
    delay?: number;
  },
) {
  const steps = Math.max(1, options?.steps ?? 5);
  const delay = options?.delay ?? 100;

  // Hover first: it scrolls the source into view, which moves both elements.
  // Bounding boxes read before the scroll would point at stale coordinates.
  await source.hover();

  const sourceBox = await source.boundingBox();
  const targetBox = await target.boundingBox();

  if (!sourceBox || !targetBox) {
    throw new Error("Could not get bounding boxes for drag and drop elements");
  }

  const sourceCenterX = sourceBox.x + sourceBox.width / 2;
  const sourceCenterY = sourceBox.y + sourceBox.height / 2;
  const targetCenterX = targetBox.x + targetBox.width / 2;
  const targetCenterY = targetBox.y + targetBox.height / 2;

  // Start drag
  await source.page().mouse.down();

  // Perform intermediate steps
  for (let i = 1; i <= steps; i++) {
    const progress = i / steps;
    const currentX = sourceCenterX + (targetCenterX - sourceCenterX) * progress;
    const currentY = sourceCenterY + (targetCenterY - sourceCenterY) * progress;

    await source.page().mouse.move(currentX, currentY);
    if (delay > 0) await source.page().waitForTimeout(delay);
  }

  // Complete drop
  await target.hover();
  await source.page().mouse.up();
}

/**
 * Handle file upload operations with validation.
 * Supports single or multiple file uploads with file type and size validation.
 *
 * @param fileInput - The file input element locator
 * @param filePaths - Array of file paths to upload
 * @param options - Optional configuration object
 * @param options.waitForUpload - Wait for a common upload progress indicator (`.upload-progress`,
 *   `.progress-bar`, `[data-testid="upload-progress"]`, `.uploading`, `.file-upload-progress`) to appear
 *   (up to 5 s) and then disappear (up to `uploadTimeout`). Never throws: if no indicator appears, or one is
 *   still visible after `uploadTimeout`, the call simply returns.
 * @param options.uploadTimeout - Maximum time to wait for the indicators to disappear (in milliseconds, default 30000)
 * @param options.validateFileTypes - Whether to validate file extensions (needs `allowedTypes` too)
 * @param options.allowedTypes - Allowed file extensions, e.g. `['.pdf', '.jpg']`. Compared case-insensitively;
 *   the leading dot is optional. Only checked when `validateFileTypes` is true.
 * @returns Promise that resolves when upload is complete
 *
 * @example
 * ```typescript
 * await handleFileUpload(
 *   page.getByLabel('Upload files'),
 *   ['./test-files/document.pdf', './test-files/image.jpg'],
 *   {
 *     waitForUpload: true,
 *     validateFileTypes: true,
 *     allowedTypes: ['.pdf', '.jpg', '.png'],
 *     uploadTimeout: 30000
 *   }
 * );
 * ```
 */
export async function handleFileUpload(
  fileInput: Locator,
  filePaths: string[],
  options?: {
    waitForUpload?: boolean;
    uploadTimeout?: number;
    validateFileTypes?: boolean;
    allowedTypes?: string[];
  },
) {
  // Validate file types if requested
  if (options?.validateFileTypes && options?.allowedTypes) {
    const allowed = options.allowedTypes.map(normalizeExtension);
    for (const filePath of filePaths) {
      const extension = fileExtension(filePath);
      if (!allowed.includes(extension)) {
        throw new Error(
          `File type ${extension || "(none)"} is not allowed for ${filePath}. ` +
            `Allowed types: ${options.allowedTypes.join(", ")}`,
        );
      }
    }
  }

  // Upload files
  await fileInput.setInputFiles(filePaths);

  // Wait for upload completion if requested
  if (options?.waitForUpload) {
    const timeout = options?.uploadTimeout ?? 30000;
    const page = fileInput.page();

    // Common selectors for upload progress indicators
    const progressSelectors = [
      ".upload-progress",
      ".progress-bar",
      '[data-testid="upload-progress"]',
      ".uploading",
      ".file-upload-progress",
    ];

    // Resolves true as soon as any indicator becomes visible, false once all of them failed to appear.
    const indicatorAppeared = await new Promise<boolean>((resolve) => {
      let pending = progressSelectors.length;
      for (const selector of progressSelectors) {
        page
          .locator(selector)
          .first()
          .waitFor({ state: "visible", timeout: 5000 })
          .then(
            () => resolve(true),
            () => {
              if (--pending === 0) resolve(false);
            },
          );
      }
    });

    // Wait for the upload to complete (all indicators gone). Not reaching that within the timeout
    // is not an error here: the caller asserts on the result of the upload.
    if (indicatorAppeared) {
      await Promise.all(
        progressSelectors.map((selector) =>
          page
            .locator(selector)
            .first()
            .waitFor({ state: "hidden", timeout })
            .catch(() => {}),
        ),
      );
    }
  }
}

/** Lower-case extension with a leading dot (`".pdf"`), or `""` when the file name has none. */
function fileExtension(filePath: string): string {
  const baseName = filePath.split(/[\\/]/).pop() ?? "";
  const dot = baseName.lastIndexOf(".");
  // dot === 0 is a dotfile such as ".gitignore", which has no extension
  return dot > 0 ? baseName.slice(dot).toLowerCase() : "";
}

function normalizeExtension(type: string): string {
  const lower = type.trim().toLowerCase();
  return lower.startsWith(".") ? lower : `.${lower}`;
}
