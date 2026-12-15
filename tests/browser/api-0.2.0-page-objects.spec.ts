import { test, expect } from "@playwright/test";
import { createPageObject } from "../../src/page-objects";
import { createEnhancedLocator, extendPage, getOriginalLocator, isEnhancedLocator } from "../../src/locator-decorator";
import type { EnhancedPage } from "../../src/locator-decorator";

const PAGE_URL = "data:text/html,<title>po</title><h1>Hello</h1><input placeholder='Name'>";

test.describe("page object 0.2.0", () => {
  test("measureNavigate returns the measured shape and destructured reload works", async ({ page }) => {
    const po = createPageObject(page, PAGE_URL);
    const { measureNavigate, reload, getByRole } = po;

    const measured = await measureNavigate({ waitUntil: "load" });
    expect(measured.name).toBe(`navigate-${PAGE_URL}`);
    expect(measured.duration).toBeGreaterThanOrEqual(0);

    await page.evaluate(() => ((window as unknown as { marker: number }).marker = 1));
    await reload({ waitUntil: "load" });
    expect(await page.evaluate(() => (window as unknown as { marker?: number }).marker)).toBeUndefined();
    await expect(getByRole("heading", { name: "Hello" })).toBeVisible();
  });

  test("handleDialog forwards promptText and a string expectedMessage", async ({ page }) => {
    await page.setContent(`<button onclick="window.answer = prompt('Your name?')">Ask</button>`);
    const po = createPageObject(page, "about:blank");

    const info = await po.handleDialog(() => page.click("button"), {
      promptText: "Ada",
      expectedMessage: "Your name?",
      requireDialog: true,
      timeout: 2000,
    });

    expect(info?.type).toBe("prompt");
    expect(await page.evaluate(() => (window as unknown as { answer: string }).answer)).toBe("Ada");
  });

  test("safeClick forwards catchErrors and onError", async ({ page }) => {
    await page.setContent(`<button hidden>Hidden</button>`);
    const po = createPageObject(page, "about:blank");
    const errors: string[] = [];

    const clicked = await po.safeClick(page.locator("button"), {
      timeout: 200,
      catchErrors: true,
      onError: (_error, context) => errors.push(context),
    });

    expect(clicked).toBe(false);
    expect(errors).toHaveLength(1);
  });
});

test.describe("locator-decorator 0.2.0", () => {
  test("isEnabledAndVisible and isEnabled honour the timeout", async ({ page }) => {
    await page.setContent(`<button id="late" hidden>Late</button>`);
    const button = createEnhancedLocator(page.locator("#late"));

    expect(await button.isEnabledAndVisible({ timeout: 0 })).toBe(false);
    // Start the reveal only after the immediate check, so a slow setContent cannot race it.
    await page.evaluate(() => {
      setTimeout(() => ((document.getElementById("late") as HTMLButtonElement).hidden = false), 300);
    });
    expect(await button.isEnabled({ timeout: 3000 })).toBe(true);
    expect(await button.isEnabledAndVisible()).toBe(true);
  });

  test("a locator made with enableEnhancedMethods: false is recognised and unwrapped", async ({ page }) => {
    await page.setContent(`<button>Go</button>`);
    const original = page.locator("button");
    const bare = createEnhancedLocator(original, { enableEnhancedMethods: false });

    expect(isEnhancedLocator(bare)).toBe(true);
    expect(getOriginalLocator(bare)).toBe(original);
    // Native isEnabled is untouched when enhanced methods are off.
    expect(await bare.isEnabled()).toBe(true);
  });

  test("extendPage<EnhancedPage> gives enhanced locators on a real page", async ({ page }) => {
    await page.setContent(`<input placeholder="Name">`);
    const enhancedPage = extendPage<EnhancedPage>(page);

    const input = enhancedPage.getByPlaceholder("Name");
    expect(await input.safeFill("Ada")).toBe(true);
    await expect(page.getByPlaceholder("Name")).toHaveValue("Ada");
  });
});
