import { test, expect } from "@playwright/test";
import { createEnhancedLocator } from "../../src/locator-decorator";
import { findTableCell } from "../../src/tables";
import { handleDialog } from "../../src/dialogs";

test.describe("locator-decorator", () => {
  test("waitForEnabled waits until the element becomes enabled", async ({ page }) => {
    await page.setContent(`
      <button id="b" disabled>Save</button>
      <script>setTimeout(() => document.getElementById('b').disabled = false, 500)</script>`);
    const button = createEnhancedLocator(page.locator("#b"));

    await button.waitForEnabled(3000);

    await expect(page.locator("#b")).toBeEnabled({ timeout: 0 });
  });

  test("waitForDisabled times out when the element stays enabled", async ({ page }) => {
    await page.setContent(`<button id="b">Save</button>`);
    const button = createEnhancedLocator(page.locator("#b"));

    await expect(button.waitForDisabled(500)).rejects.toThrow(/disabled/);
  });
});

test.describe("tables", () => {
  test("findTableCell with throwIfNotFound:false returns an empty locator on a miss", async ({ page }) => {
    await page.setContent(`<table id="t"><tr><td>Alice</td><td>Bob</td></tr></table>`);

    const cell = await findTableCell(page.locator("#t"), "Carol", { throwIfNotFound: false });

    expect(await cell.count()).toBe(0);
  });
});

test.describe("dialogs", () => {
  test("a mismatched expectedMessage fails the call and still answers the dialog", async ({ page }) => {
    await page.setContent(`<button onclick="window.answer = confirm('Delete item?')">Delete</button>`);

    await expect(
      handleDialog(page, () => page.locator("button").click(), { expectedMessage: /Are you sure/ }, expect),
    ).rejects.toThrow();

    // The dialog was accepted, so the page is not blocked.
    expect(await page.evaluate(() => (window as unknown as { answer: boolean }).answer)).toBe(true);
  });

  test("a dialog opened after a delay is handled when timeout allows it", async ({ page }) => {
    await page.setContent(`<button onclick="setTimeout(() => window.answer = prompt('Name?'), 300)">Ask</button>`);

    const info = await handleDialog(page, () => page.locator("button").click(), {
      promptText: "Ada",
      timeout: 2000,
    });

    expect(info?.message).toBe("Name?");
    await expect.poll(() => page.evaluate(() => (window as unknown as { answer: string }).answer)).toBe("Ada");
  });

  test("an empty promptText is sent as the answer", async ({ page }) => {
    await page.setContent(`<button onclick="window.answer = prompt('Name?', 'default')">Ask</button>`);

    await handleDialog(page, () => page.locator("button").click(), { promptText: "" });

    expect(await page.evaluate(() => (window as unknown as { answer: string }).answer)).toBe("");
  });

  test("requireDialog throws when no dialog appears; the default returns null", async ({ page }) => {
    await page.setContent(`<button>Nothing</button>`);

    expect(await handleDialog(page, () => page.locator("button").click())).toBeNull();
    await expect(handleDialog(page, () => page.locator("button").click(), { requireDialog: true })).rejects.toThrow(
      /No dialog/,
    );
  });
});
