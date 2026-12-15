import { test, expect } from "@playwright/test";
import {
  createDropdown,
  createTabs,
  createTableComponent,
  createComboboxWithGrid,
  createRadioGroup,
  createTextInput,
  createModal,
} from "../../src/components";

const fruitPicker = `
  <div id="dd">
    <button onclick="document.getElementById('menu').hidden = false">Pick</button>
  </div>
  <ul id="menu" class="fruit-menu" hidden>
    <li onclick="window.picked = this.textContent.trim()">Pineapple</li>
    <li onclick="window.picked = this.textContent.trim()">  Apple  </li>
  </ul>`;

test.describe("0.2.0: exact text matching", () => {
  test("dropdown.selectByText: substring by default, whole text with exact", async ({ page }) => {
    await page.setContent(fruitPicker);
    const dd = createDropdown(page, page.locator("#dd"), { panelSelector: ".fruit-menu", optionSelector: "li" });

    await dd.open();
    await dd.selectByText("Apple");
    expect(await page.evaluate(() => (window as any).picked)).toBe("Pineapple");

    await dd.selectByText("Apple", { exact: true });
    expect(await page.evaluate(() => (window as any).picked)).toBe("Apple");
  });

  test("tabs.selectTabByText with exact skips a tab that only contains the text", async ({ page }) => {
    await page.setContent(`
      <div id="tabs">
        <button role="tab" aria-selected="true" onclick="select(this)">Pineapple</button>
        <button role="tab" aria-selected="false" onclick="select(this)">Apple</button>
      </div>
      <script>
        function select(el) {
          document.querySelectorAll('[role=tab]').forEach(t => t.setAttribute('aria-selected', 'false'));
          el.setAttribute('aria-selected', 'true');
        }
      </script>`);
    const tabs = createTabs(page, page.locator("#tabs"));

    await tabs.selectTabByText("Apple", { exact: true });
    await expect(tabs.getActiveTab()).toHaveText("Apple");
  });

  test("table.findRowByCellText with exact matches a whole cell", async ({ page }) => {
    await page.setContent(`
      <table id="t">
        <tbody>
          <tr><td>1</td><td>Pineapple</td></tr>
          <tr><td>2</td><td> Apple </td></tr>
        </tbody>
      </table>`);
    const table = createTableComponent(page, page.locator("#t"));

    await expect(table.findRowByCellText("Apple")).toHaveCount(2);
    await expect(table.findRowByCellText("Apple", { exact: true })).toHaveCount(1);
    await expect(table.findRowByCellText("Apple", { exact: true }).locator("td").first()).toHaveText("2");
  });

  test("combobox.selectRowByCellText with exact", async ({ page }) => {
    await page.setContent(`
      <div id="cb"><input role="combobox" onclick="document.getElementById('lb').hidden = false"></div>
      <div id="lb" role="listbox" hidden>
        <table>
          <tr onclick="window.picked = 'pine'"><td>Pineapple</td></tr>
          <tr onclick="window.picked = 'apple'"><td>Apple</td></tr>
        </table>
      </div>`);
    const combo = createComboboxWithGrid(page, page.locator("#cb"));

    await combo.open();
    await combo.selectRowByCellText("td", "Apple", { exact: true });
    expect(await page.evaluate(() => (window as any).picked)).toBe("apple");
  });

  test("radioGroup.selectByLabelText with exact", async ({ page }) => {
    await page.setContent(`
      <div id="g">
        <label><input type="radio" name="f" value="pine">Pineapple</label>
        <label><input type="radio" name="f" value="apple">Apple</label>
      </div>`);
    const group = createRadioGroup(page, page.locator("#g"));

    await group.selectByLabelText("Apple", { exact: true });
    await expect(page.locator('input[value="apple"]')).toBeChecked();
  });
});

test.describe("0.2.0: panel option", () => {
  test("dropdown uses the given panel instead of the first menu on the page", async ({ page }) => {
    await page.setContent(`
      <ul class="menu"><li>Decoy</li></ul>
      <div id="dd"><button onclick="document.getElementById('mine').hidden = false">Open</button></div>
      <ul id="mine" class="menu" hidden>
        <li onclick="window.picked = 'mine'">Target</li>
      </ul>`);
    const dd = createDropdown(page, page.locator("#dd"), { panel: page.locator("#mine") });

    expect(await dd.isOpen()).toBe(false);
    await dd.open();
    expect(await dd.isOpen()).toBe(true);
    await expect(dd.getOptions()).toHaveCount(1);
    await dd.selectByText("Target");
    expect(await page.evaluate(() => (window as any).picked)).toBe("mine");
  });

  test("combobox uses the given panel", async ({ page }) => {
    await page.setContent(`
      <div role="listbox"><table><tr><td>Decoy</td></tr></table></div>
      <div id="cb"><input role="combobox" onclick="document.getElementById('mine').hidden = false"></div>
      <div id="mine" hidden>
        <table><tr onclick="window.picked = 'mine'"><td>Acme</td></tr></table>
      </div>`);
    const combo = createComboboxWithGrid(page, page.locator("#cb"), { panel: page.locator("#mine") });

    expect(await combo.isOpen()).toBe(false);
    await combo.open();
    await combo.selectRowByCellText("td", "Acme");
    expect(await page.evaluate(() => (window as any).picked)).toBe("mine");
  });
});

test.describe("0.2.0: table bodyRowSelector", () => {
  test('"tbody tr" skips the header row', async ({ page }) => {
    await page.setContent(`
      <table id="t">
        <thead><tr><th>Name</th><th>Qty</th></tr></thead>
        <tbody>
          <tr><td>Apple</td><td>3</td></tr>
          <tr><td>Pear</td><td>5</td></tr>
        </tbody>
      </table>`);
    const byDefault = createTableComponent(page, page.locator("#t"));
    const body = createTableComponent(page, page.locator("#t"), { bodyRowSelector: "tbody tr" });

    await expect(byDefault.getRows()).toHaveCount(3);
    expect(await byDefault.extractRowData(0)).toEqual([]);

    await expect(body.getRows()).toHaveCount(2);
    expect(await body.extractRowData(0)).toEqual(["Apple", "3"]);
    await expect(body.getRow(1)).toContainText("Pear");
    await expect(body.findRowByCellText("Pear")).toHaveCount(1);
  });
});

test.describe("0.2.0: textInput.getValue and waitForVisible", () => {
  test("getValue reads a contenteditable element's text", async ({ page }) => {
    await page.setContent(`<div id="w"><div contenteditable="true">Hello <b>world</b></div></div>`);
    const ti = createTextInput(page, page.locator("#w"));
    expect(await ti.getValue()).toBe("Hello world");
  });

  test("getValue still reads an input's value", async ({ page }) => {
    await page.setContent(`<div id="w"><input value="typed"></div>`);
    const ti = createTextInput(page, page.locator("#w"));
    expect(await ti.getValue()).toBe("typed");
  });

  test("modal.waitForVisible waits for the modal and returns false on timeout", async ({ page }) => {
    await page.setContent(`
      <div id="m" hidden><h2>Title</h2></div>
      <script>setTimeout(() => document.getElementById('m').hidden = false, 200)</script>`);
    const modal = createModal(page, page.locator("#m"));
    expect(await modal.waitForVisible(5000)).toBe(true);

    const missing = createModal(page, page.locator("#nope"));
    expect(await missing.waitForVisible(100)).toBe(false);
  });

  test("tabs.getActivePanel follows aria-controls", async ({ page }) => {
    await page.setContent(`
      <div id="tabs">
        <button role="tab" aria-selected="false" aria-controls="p1">One</button>
        <button role="tab" aria-selected="true" aria-controls="p2">Two</button>
      </div>
      <div role="tabpanel" id="p1" hidden>First</div>
      <div role="tabpanel" id="p2">Second</div>`);
    const tabs = createTabs(page, page.locator("#tabs"));
    await expect(await tabs.getActivePanel()).toHaveText("Second");
  });
});
