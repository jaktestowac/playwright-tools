import type { Dialog, Page } from "@playwright/test";

/**
 * Handle modal dialogs and popups safely.
 * Provides a unified interface for dealing with various types of dialogs.
 *
 * @param page - The Playwright page instance
 * @param action - Function that triggers the dialog
 * @param options - Optional configuration object
 * @param options.accept - Whether to accept the dialog (default: true)
 * @param options.promptText - Text to enter in prompt dialogs (an empty string is a valid answer)
 * @param options.expectedMessage - Pattern to match dialog message
 * @param options.timeout - How long to wait for the dialog after `action` resolves, in ms (default: 100).
 *   Raise it when the dialog opens asynchronously, e.g. after a fetch or a `setTimeout`.
 * @param options.requireDialog - Throw if no dialog appeared within `timeout` (default: false, returns null)
 * @param expect - The Playwright expect function (optional, for message validation)
 * @returns Promise that resolves to dialog information, or null if no dialog appeared
 *
 * @example
 * ```typescript
 * const dialogInfo = await handleDialog(
 *   page,
 *   () => page.getByRole('button', { name: 'Delete' }).click(),
 *   {
 *     accept: true,
 *     expectedMessage: /Are you sure/
 *   },
 *   expect
 * );
 * ```
 */
export async function handleDialog(
  page: Page,
  action: () => Promise<void>,
  options?: {
    accept?: boolean;
    promptText?: string;
    expectedMessage?: RegExp;
    timeout?: number;
    requireDialog?: boolean;
  },
  expect?: any,
) {
  const accept = options?.accept !== false;
  const timeout = options?.timeout ?? 100;
  let dialogInfo: { type: string; message: string; defaultValue?: string } | null = null;
  let handlingError: unknown;

  let markHandled: () => void = () => {};
  const handled = new Promise<void>((resolve) => {
    markHandled = resolve;
  });

  // The dialog must always be answered here: throwing inside an event listener
  // would not reach the test and would leave the page blocked by the dialog.
  // The message assertion therefore runs after the action, in the caller's flow.
  const dialogHandler = async (dialog: Dialog) => {
    dialogInfo = {
      type: dialog.type(),
      message: dialog.message(),
      defaultValue: dialog.defaultValue(),
    };

    try {
      if (!accept) {
        await dialog.dismiss();
      } else if (dialog.type() === "prompt" && options?.promptText !== undefined) {
        await dialog.accept(options.promptText);
      } else {
        await dialog.accept();
      }
    } catch (error) {
      handlingError = error;
    } finally {
      markHandled();
    }
  };

  page.on("dialog", dialogHandler);

  try {
    await action();
    if (!dialogInfo) {
      // Wait for a dialog that opens shortly after the action, but return as soon as it is handled.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([handled, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeout)))]);
      clearTimeout(timer);
    } else {
      await handled;
    }
  } finally {
    page.off("dialog", dialogHandler);
  }

  if (handlingError) {
    throw handlingError;
  }

  if (!dialogInfo && options?.requireDialog) {
    throw new Error(`No dialog appeared within ${timeout}ms after the action`);
  }

  const info = dialogInfo as { type: string; message: string; defaultValue?: string } | null;
  if (info && options?.expectedMessage && expect) {
    expect(info.message).toMatch(options.expectedMessage);
  }

  return info;
}
