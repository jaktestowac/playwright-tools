import { test, expect } from "@playwright/test";
import {
  createPagination,
  createDropdown,
  createComboboxWithGrid,
  createDatePicker,
  createModal,
  createAlert,
} from "../../src/components";
import { createEnhancedLocator } from "../../src/locator-decorator";

const picked = (page: import("@playwright/test").Page) =>
  page.evaluate(() => (window as unknown as { picked?: string }).picked);

test.describe("0.1.9: pagination", () => {
  test("goTo(1) clicks page 1 when pages 10-12 come first", async ({ page }) => {
    await page.setContent(`
      <nav id="p">
        <a class="page" href="#" onclick="window.picked = '10'">10</a>
        <a class="page" href="#" onclick="window.picked = '11'">11</a>
        <a class="page" href="#" onclick="window.picked = '1'"> 1 </a>
      </nav>`);
    const pagination = createPagination(page, page.locator("#p"));

    await pagination.goTo(1);
    expect(await picked(page)).toBe("1");
    await pagination.goTo(10);
    expect(await picked(page)).toBe("10");
  });

  test('getCurrentPage reads aria-current="page"', async ({ page }) => {
    await page.setContent(`
      <nav id="p">
        <a class="page" href="#">1</a>
        <a class="page" href="#" aria-current="page">2</a>
      </nav>`);
    const pagination = createPagination(page, page.locator("#p"));

    expect(await pagination.getCurrentPage()).toBe(2);
  });
});

test.describe("0.1.9: dropdown and combobox use their own panel", () => {
  test("two dropdowns with aria-controls each select from their own menu", async ({ page }) => {
    await page.setContent(`
      <nav><ul class="menu"><li>Profile</li></ul></nav>
      <div id="a"><button aria-controls="menu-a" onclick="document.getElementById('menu-a').hidden = false">A</button></div>
      <div id="b"><button aria-controls="menu-b" onclick="document.getElementById('menu-b').hidden = false">B</button></div>
      <ul role="menu" id="menu-a" hidden><li onclick="window.picked = 'a:Profile'">Profile</li></ul>
      <ul role="menu" id="menu-b" hidden><li onclick="window.picked = 'b:Profile'">Profile</li></ul>`);
    const a = createDropdown(page, page.locator("#a"), { defaultTimeout: 2000 });
    const b = createDropdown(page, page.locator("#b"), { defaultTimeout: 2000 });

    expect(await b.isOpen()).toBe(false);
    await b.open();
    expect(await b.isOpen()).toBe(true);
    expect(await a.isOpen()).toBe(false);
    await expect(b.getOptions()).toHaveText(["Profile"]);
    await b.selectByText("Profile");
    expect(await picked(page)).toBe("b:Profile");

    await a.open();
    await a.selectByIndex(0);
    expect(await picked(page)).toBe("a:Profile");
  });

  test("two dropdowns with panels inside their roots stay separate", async ({ page }) => {
    await page.setContent(`
      <div id="a"><button onclick="this.nextElementSibling.hidden = false">A</button>
        <ul class="menu" hidden><li onclick="window.picked = 'a'">Item</li></ul></div>
      <div id="b"><button onclick="this.nextElementSibling.hidden = false">B</button>
        <ul class="menu" hidden><li onclick="window.picked = 'b'">Item</li></ul></div>`);
    const b = createDropdown(page, page.locator("#b"), { defaultTimeout: 2000 });

    await b.open();
    await b.selectByText("Item");
    expect(await picked(page)).toBe("b");
  });

  test("a hidden menu earlier in the DOM is ignored and hidden options are not picked", async ({ page }) => {
    await page.setContent(`
      <ul role="menu" style="display:none"><li onclick="window.picked = 'hidden'">Sign out</li></ul>
      <div id="dd"><button onclick="document.getElementById('m').hidden = false">Menu</button></div>
      <ul role="menu" id="m" hidden>
        <li style="display:none" onclick="window.picked = 'hidden option'">Sign out (old)</li>
        <li onclick="window.picked = 'Sign out'">Sign out</li>
      </ul>`);
    const dropdown = createDropdown(page, page.locator("#dd"), { defaultTimeout: 2000 });

    await dropdown.open();
    await expect(dropdown.getOptions()).toHaveCount(2);
    await dropdown.selectByText("Sign out");
    expect(await picked(page)).toBe("Sign out");
  });

  test("combobox picks rows from the grid its trigger controls", async ({ page }) => {
    await page.setContent(`
      <div class="dropdown-panel"><table><tr><td onclick="window.picked = 'other'">Acme</td></tr></table></div>
      <div id="cb"><input role="combobox" aria-controls="g" onclick="document.getElementById('g').hidden = false"></div>
      <table role="grid" id="g" hidden><tr><td onclick="window.picked = 'mine'">Acme</td></tr></table>`);
    const combo = createComboboxWithGrid(page, page.locator("#cb"), { defaultTimeout: 2000 });

    await combo.open();
    expect(await combo.isOpen()).toBe(true);
    await combo.selectRowByCellText("td", "Acme");
    expect(await picked(page)).toBe("mine");
  });
});

test.describe("0.1.9: datePicker", () => {
  test("selectDate clicks the day in the open calendar, not a cell in an unrelated table", async ({ page }) => {
    await page.setContent(`
      <table><tr><td onclick="window.picked = 'unrelated'">15</td><td>2024-01-15</td></tr></table>
      <div id="dp">
        <input type="text" class="date-input">
        <div class="calendar">
          <div>January 2024</div>
          <table>
            <tr><td class="outside" onclick="window.picked = 'dec-31'">31</td><td onclick="window.picked = 'jan-1'">1</td></tr>
            <tr><td onclick="window.picked = 'jan-15'">15</td><td onclick="window.picked = 'jan-16'">16</td></tr>
          </table>
        </div>
      </div>`);
    const picker = createDatePicker(page, page.locator("#dp"));

    await picker.selectDate(new Date(2024, 0, 15));
    expect(await picked(page)).toBe("jan-15");
  });

  test("selectDate fills the input when no calendar is open", async ({ page }) => {
    await page.setContent(`
      <table><tr><td onclick="window.picked = 'unrelated'">2024-01-15</td></tr></table>
      <div id="dp"><input type="text" class="date-input"></div>`);
    const picker = createDatePicker(page, page.locator("#dp"));

    await picker.selectDate("2024-01-15");
    expect(await picked(page)).toBeUndefined();
    expect(await picker.getValue()).toBe("2024-01-15");
  });

  test("selectDate uses data-date in a portalled calendar", async ({ page }) => {
    await page.setContent(`
      <div id="dp"><input type="text" class="date-input"></div>
      <div role="dialog">
        <button data-date="2024-01-14" onclick="window.picked = '14'">14</button>
        <button data-date="2024-01-15" onclick="window.picked = '15'">15</button>
      </div>`);
    const picker = createDatePicker(page, page.locator("#dp"));

    await picker.selectDate("2024-01-15");
    expect(await picked(page)).toBe("15");
  });
});

test.describe("0.1.9: modal and alert", () => {
  test("modal.getTitle returns '' quickly when the modal has no title", async ({ page }) => {
    await page.setContent(`<div id="m"><p>No heading here</p></div>`);
    const modal = createModal(page, page.locator("#m"));

    const started = Date.now();
    expect(await modal.getTitle()).toBe("");
    expect(await modal.getContent()).toBe("");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("modal.isOpen on a closed modal answers immediately", async ({ page }) => {
    await page.setContent(`<div id="m" hidden><h2>Title</h2></div>`);
    const modal = createModal(page, page.locator("#m"), { defaultTimeout: 10_000 });

    const started = Date.now();
    expect(await modal.isOpen()).toBe(false);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  test("alert.getText reads the root when the root is the alert", async ({ page }) => {
    await page.setContent(`<div id="a" role="alert">Saved!</div>`);
    const alert = createAlert(page, page.locator("#a"));

    expect(await alert.getText()).toBe("Saved!");
  });
});

test.describe("0.1.9: locator decorator", () => {
  test("pressKeys types into the locator it is called on", async ({ page }) => {
    await page.setContent(`<input id="first" autofocus><input id="second">`);
    await page.locator("#first").focus();
    const second = createEnhancedLocator(page.locator("#second"));

    await second.pressKeys("Shift+KeyA");

    await expect(page.locator("#second")).toHaveValue("A");
    await expect(page.locator("#first")).toHaveValue("");
  });

  test("waitForDisabled / waitForEnabled follow aria-disabled", async ({ page }) => {
    await page.setContent(`
      <div id="w"><span id="b" role="button">Save</span></div>
      <script>
        setTimeout(() => document.getElementById('w').setAttribute('aria-disabled', 'true'), 300);
        setTimeout(() => document.getElementById('w').removeAttribute('aria-disabled'), 900);
      </script>`);
    const button = createEnhancedLocator(page.locator("#b"));

    await button.waitForDisabled(3000);
    await button.waitForEnabled(3000);
  });

  test("waitForDisabled follows a disabled fieldset", async ({ page }) => {
    await page.setContent(`
      <fieldset id="f"><input id="i"></fieldset>
      <script>setTimeout(() => document.getElementById('f').disabled = true, 300)</script>`);
    const input = createEnhancedLocator(page.locator("#i"));

    await input.waitForDisabled(3000);
  });

  test("waitForDisabled times out with the library message", async ({ page }) => {
    await page.setContent(`<button id="b">Save</button>`);
    const button = createEnhancedLocator(page.locator("#b"));

    await expect(button.waitForDisabled(500)).rejects.toThrow(
      "Timed out after 500ms waiting for element to be disabled",
    );
  });
});
