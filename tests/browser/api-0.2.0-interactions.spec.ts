import { test, expect } from "@playwright/test";
import { checkAccessibility } from "../../src/accessibility";
import { extractElementData, scrollToElement } from "../../src/element-queries";
import { handleDialog } from "../../src/dialogs";
import { dragAndDrop } from "../../src/advanced-interactions";

test.describe("checkAccessibility state options (0.2.0)", () => {
  test("reads native and ARIA states, and leaves out states the element does not have", async ({ page }) => {
    await page.setContent(`
      <button id="menu" aria-expanded="true">Menu</button>
      <button id="bold" aria-pressed="mixed">Bold</button>
      <input id="agree" type="checkbox" checked aria-checked="false">
      <div id="custom" role="checkbox" aria-checked="true" tabindex="0">Custom</div>
      <select><option id="o1">One</option><option id="o2" selected>Two</option></select>
      <details id="more"><summary>More</summary>Text</details>
      <span id="plain">plain</span>`);

    const all = { checkExpanded: true, checkPressed: true, checkChecked: true, checkSelected: true };
    expect(await checkAccessibility(page.locator("#menu"), all)).toEqual({ focusable: true, expanded: true });
    expect(await checkAccessibility(page.locator("#bold"), all)).toEqual({ focusable: true, pressed: false });
    expect(await checkAccessibility(page.locator("#agree"), all)).toEqual({ focusable: true, checked: true });
    expect(await checkAccessibility(page.locator("#custom"), all)).toEqual({ focusable: true, checked: true });
    expect(await checkAccessibility(page.locator("#o2"), all)).toMatchObject({ selected: true });
    expect(await checkAccessibility(page.locator("#o1"), all)).toMatchObject({ selected: false });
    expect(await checkAccessibility(page.locator("#more"), all)).toMatchObject({ expanded: false });
    expect(await checkAccessibility(page.locator("#plain"), all)).toEqual({ focusable: false });

    // Without the options the result is what 0.1.9 returned.
    expect(await checkAccessibility(page.locator("#menu"))).toEqual({ focusable: true });
  });
});

test.describe("extractElementData includeComputedStyles (0.2.0)", () => {
  test("returns every computed property next to the requested ones", async ({ page }) => {
    await page.setContent(`<p id="p" style="color: rgb(255, 0, 0)">Hi</p>`);
    const data = await extractElementData(page.locator("#p"), {
      includeStyles: ["color"],
      includeComputedStyles: true,
    });
    expect(data.text).toBe("Hi");
    expect(data.style_color).toBe("rgb(255, 0, 0)");
    expect(data.computedStyles.color).toBe("rgb(255, 0, 0)");
    expect(Object.keys(data.computedStyles).length).toBeGreaterThan(100);
  });
});

test.describe("scrollToElement behavior: auto (0.2.0)", () => {
  test("scrolls the element into view and waits for a CSS smooth scroll to settle", async ({ page }) => {
    await page.setViewportSize({ width: 600, height: 400 });
    await page.setContent(`
      <style>html { scroll-behavior: smooth; }</style>
      <div style="height: 3000px"></div>
      <div id="target" style="height: 50px">target</div>
      <div style="height: 3000px"></div>`);

    await scrollToElement(page.locator("#target"), { behavior: "auto", block: "start" });
    const top = await page.locator("#target").evaluate((el) => el.getBoundingClientRect().top);
    expect(Math.abs(top)).toBeLessThan(2);
  });
});

test.describe("handleDialog action returning a value (0.2.0)", () => {
  test("accepts page.evaluate as the action", async ({ page }) => {
    await page.setContent(`<p>x</p>`);
    const info = await handleDialog(page, () => page.evaluate(() => confirm("Sure?")), { expectedMessage: "Sure?" });
    expect(info?.type).toBe("confirm");
  });
});

test.describe("dragAndDrop positions (0.2.0)", () => {
  test("drops at targetPosition inside the target", async ({ page }) => {
    await page.setContent(`
      <div id="src" style="position: absolute; left: 10px; top: 10px; width: 50px; height: 50px; background: #aaa"></div>
      <div id="dst" style="position: absolute; left: 200px; top: 10px; width: 200px; height: 200px; background: #ddd"></div>
      <script>
        document.addEventListener("mouseup", (e) => { window.drop = { x: e.clientX, y: e.clientY }; });
      </script>`);

    await dragAndDrop(page.locator("#src"), page.locator("#dst"), {
      steps: 2,
      delay: 0,
      sourcePosition: { x: 5, y: 5 },
      targetPosition: { x: 20, y: 150 },
    });
    expect(await page.evaluate(() => (window as any).drop)).toEqual({ x: 220, y: 160 });
  });
});
