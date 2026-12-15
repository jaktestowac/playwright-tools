import { test, expect } from "@playwright/test";
import { handleDialog } from "../../src/dialogs";
import { fillForm } from "../../src/interactions";
import { dragAndDrop, pressKeyCombo } from "../../src/advanced-interactions";
import { elementExists, isElementEnabled, scrollToElement } from "../../src/element-queries";

test.describe("dialogs (0.1.9)", () => {
  test("expectedMessage is checked without the expect argument and the dialog is still answered", async ({ page }) => {
    await page.setContent(`<button onclick="window.answer = confirm('Delete item?')">Delete</button>`);

    await expect(
      handleDialog(page, () => page.locator("button").click(), { expectedMessage: /Are you sure/ }),
    ).rejects.toThrow(/does not match/);
    expect(await page.evaluate(() => (window as any).answer)).toBe(true);

    const info = await handleDialog(page, () => page.locator("button").click(), { expectedMessage: "Delete item?" });
    expect(info?.message).toBe("Delete item?");
  });
});

test.describe("fillForm (0.1.9)", () => {
  test("fills fields that move focus on input without losing characters", async ({ page }) => {
    // Typing a full code into one box jumps focus to the next one, as OTP inputs do.
    await page.setContent(`
      <input id="a" oninput="if (this.value.length >= 3) document.getElementById('b').focus()">
      <input id="b" oninput="if (this.value.length >= 3) document.getElementById('c').focus()">
      <input id="c">`);

    await fillForm([
      { locator: page.locator("#a"), value: "abc" },
      { locator: page.locator("#b"), value: "def" },
      { locator: page.locator("#c"), value: "ghi" },
    ]);

    await expect(page.locator("#a")).toHaveValue("abc");
    await expect(page.locator("#b")).toHaveValue("def");
    await expect(page.locator("#c")).toHaveValue("ghi");
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("c");
  });
});

test.describe("pressKeyCombo (0.1.9)", () => {
  test("releases the modifier when the main key is invalid", async ({ page }) => {
    await page.setContent(`<input id="i">`);
    await page.locator("#i").focus();

    await expect(pressKeyCombo(page, "Shift+NotAKey")).rejects.toThrow();

    await page.keyboard.press("a");
    await expect(page.locator("#i")).toHaveValue("a");
  });
});

test.describe("dragAndDrop (0.1.9)", () => {
  test("drops on the target when the source starts below the fold", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 400 });
    await page.setContent(`
      <div style="height: 1500px"></div>
      <div id="src" style="width: 80px; height: 40px; background: #aaa">drag</div>
      <div id="dst" style="width: 200px; height: 100px; background: #ddd; margin-top: 40px">drop</div>
      <script>
        let dragging = false;
        src.addEventListener('mousedown', () => dragging = true);
        document.addEventListener('mouseup', (e) => {
          if (dragging) window.droppedOn = document.elementFromPoint(e.clientX, e.clientY)?.id;
          dragging = false;
        });
      </script>`);

    await dragAndDrop(page.locator("#src"), page.locator("#dst"), { steps: 3, delay: 0 });

    expect(await page.evaluate(() => (window as any).droppedOn)).toBe("dst");
  });
});

test.describe("element queries (0.1.9)", () => {
  test("elementExists and isElementEnabled work for locators matching several elements", async ({ page }) => {
    await page.setContent(`<button>One</button><button>Two</button>`);
    const buttons = page.locator("button");

    expect(await elementExists(buttons, { timeout: 1000 })).toBe(true);
    expect(await elementExists(buttons, { timeout: 0 })).toBe(true);
    expect(await isElementEnabled(buttons, { timeout: 1000 })).toBe(true);
    expect(await isElementEnabled(buttons, { timeout: 0 })).toBe(true);
  });

  test("scrollToElement with smooth behaviour applies the offset after scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 400 });
    await page.setContent(`
      <div style="height: 3000px"></div>
      <div id="target" style="height: 50px">target</div>
      <div style="height: 3000px"></div>`);

    await scrollToElement(page.locator("#target"), { behavior: "smooth", block: "start", offset: { y: -100 } });

    const top = await page.locator("#target").evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.round(top)).toBe(100);
  });
});
