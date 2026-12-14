import { test, expect } from "@playwright/test";
import {
  createTabs,
  createRadioGroup,
  createPagination,
  createDropdown,
  createDatePicker,
  createTextInput,
  createAccordion,
  createTableComponent,
} from "../../src/components";

test.describe("components: selector lists are qualified as a whole", () => {
  test("tabs.selectTabByText clicks the matching tab, not the first one", async ({ page }) => {
    await page.setContent(`
      <div id="tabs">
        <button role="tab" aria-selected="true" onclick="select(this)">General</button>
        <button role="tab" aria-selected="false" onclick="select(this)">Settings</button>
      </div>
      <script>
        function select(el) {
          document.querySelectorAll('[role=tab]').forEach(t => t.setAttribute('aria-selected', 'false'));
          el.setAttribute('aria-selected', 'true');
        }
      </script>`);
    const tabs = createTabs(page, page.locator("#tabs"));

    await tabs.selectTabByText("Settings");

    await expect(tabs.getActiveTab()).toHaveText("Settings");
  });

  test("radioGroup.selectByValue selects the radio with that value", async ({ page }) => {
    await page.setContent(`
      <div id="g">
        <input type="radio" name="x" value="a">
        <input type="radio" name="x" value="b">
      </div>`);
    const group = createRadioGroup(page, page.locator("#g"));

    await group.selectByValue("b");

    await expect(page.locator('input[value="b"]')).toBeChecked();
    await expect(page.locator('input[value="a"]')).not.toBeChecked();
  });

  test("pagination.goTo and getCurrentPage use the page link itself", async ({ page }) => {
    await page.setContent(`
      <nav id="p">
        <a class="page active" href="#">1</a>
        <a class="page" href="#" onclick="this.parentNode.querySelector('.active').classList.remove('active'); this.classList.add('active')">2</a>
      </nav>`);
    const pagination = createPagination(page, page.locator("#p"));

    expect(await pagination.getCurrentPage()).toBe(1);
    await pagination.goTo(2);
    expect(await pagination.getCurrentPage()).toBe(2);
  });

  test("dropdown.selectByText clicks the option, not the panel", async ({ page }) => {
    await page.setContent(`
      <div id="dd">
        <button onclick="document.querySelector('[role=menu]').hidden = false">Menu</button>
      </div>
      <ul role="menu" hidden>
        <li onclick="window.picked = 'Profile'">Profile</li>
        <li onclick="window.picked = 'Sign out'">Sign out</li>
      </ul>`);
    const dropdown = createDropdown(page, page.locator("#dd"), { defaultTimeout: 2000 });

    await dropdown.open();
    await dropdown.selectByText("Sign out");

    expect(await page.evaluate(() => (window as unknown as { picked: string }).picked)).toBe("Sign out");
  });

  test("table.findRowByCellText matches only rows containing the text", async ({ page }) => {
    await page.setContent(`
      <table id="t">
        <tr><td>Alice</td></tr>
        <tr><td>Bob</td></tr>
      </table>`);
    const table = createTableComponent(page, page.locator("#t"), { rowSelector: "tr, .row" });

    await expect(table.findRowByCellText("Bob")).toHaveCount(1);
    await expect(table.findRowByCellText("Bob")).toHaveText("Bob");
  });
});

test.describe("components: other bugs", () => {
  test("datePicker.selectDate(Date) uses the local calendar date", async ({ page }) => {
    await page.setContent(`<div id="dp"><input type="text" class="date-input"></div>`);
    const picker = createDatePicker(page, page.locator("#dp"), { dayCellSelector: ".no-such-day" });

    // Local midnight: in any UTC+ timezone toISOString() gives the previous day.
    await picker.selectDate(new Date(2024, 0, 15));

    expect(await picker.getValue()).toBe("2024-01-15");
  });

  test("textInput.getValue reads contenteditable elements", async ({ page }) => {
    await page.setContent(`<div id="ti"><div contenteditable="true">hello</div></div>`);
    const input = createTextInput(page, page.locator("#ti"));

    expect(await input.getValue()).toBe("hello");
  });

  test("accordion.expand without aria-expanded does not wait for the full timeout", async ({ page }) => {
    await page.setContent(`
      <div id="acc">
        <button onclick="document.querySelector('.accordion-panel').hidden = false">Header</button>
        <div class="accordion-panel" hidden>Body</div>
      </div>`);
    const accordion = createAccordion(page, page.locator("#acc"), { defaultTimeout: 10_000 });

    const started = Date.now();
    await accordion.expand();

    expect(Date.now() - started).toBeLessThan(3000);
    await expect(page.locator(".accordion-panel")).toBeVisible();
  });
});
