import type { Dialog, Page } from "@playwright/test";
import type { DialogOptions } from "./types";

/**
 * Handle modal dialogs and popups safely.
 * Provides a unified interface for dealing with various types of dialogs.
 *
 * @param page - The Playwright page instance
 * @param action - Function that triggers the dialog. Its resolved value is ignored, so
 *   `() => page.evaluate(...)` or `() => locator.click()` both work.
 * @param options - Optional configuration object
 * @param options.accept - Whether to accept the dialog (default: true)
 * @param options.promptText - Text to enter in prompt dialogs (an empty string is a valid answer)
 * @param options.expectedMessage - Expected dialog message: a RegExp to match, or a string for an exact match.
 *   Checked whether or not `expect` is passed; a mismatch makes the call throw (the dialog is still answered).
 * @param options.timeout - How long to wait for the dialog after `action` resolves, in ms (default: 100).
 *   Raise it when the dialog opens asynchronously, e.g. after a fetch or a `setTimeout`.
 * @param options.requireDialog - Throw if no dialog appeared within `timeout` (default: false, returns null)
 * @param expect - The Playwright expect function (optional). When given, `expectedMessage` is checked with it,
 *   so a mismatch is reported as an expect failure; without it, a plain Error is thrown.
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
export async function handleDialog(page: Page, action: () => Promise<unknown>, options?: DialogOptions, expect?: any) {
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

  // A function, so TypeScript does not narrow `dialogInfo` to `null` across the awaits below.
  const sawDialog = () => dialogInfo !== null;

  try {
    await action();
    if (!sawDialog()) {
      // Wait for a dialog that opens shortly after the action, but return as soon as it is handled.
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([handled, new Promise<void>((resolve) => (timer = setTimeout(resolve, timeout)))]);
      clearTimeout(timer);
    }
    // A dialog that appeared (even just as the timeout fired) is always answered before returning,
    // so an accept()/dismiss() failure is not lost.
    if (sawDialog()) {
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
  const expected = options?.expectedMessage;
  if (info && expected !== undefined) {
    if (expect) {
      if (typeof expected === "string") {
        expect(info.message).toBe(expected);
      } else {
        expect(info.message).toMatch(expected);
      }
    } else if (!messageMatches(info.message, expected)) {
      throw new Error(`Dialog message ${JSON.stringify(info.message)} does not match expected ${String(expected)}`);
    }
  }

  return info;
}

function messageMatches(message: string, expected: string | RegExp): boolean {
  if (typeof expected === "string") return message === expected;
  // A /g or /y RegExp keeps state between test() calls; test a stateless copy instead of the caller's object.
  return new RegExp(expected.source, expected.flags.replace(/[gy]/g, "")).test(message);
}
