import { describe, test, expect, vi, beforeEach } from "vitest";
import type { Page, Locator } from "@playwright/test";
import {
  createPagination,
  createDropdown,
  createComboboxWithGrid,
  createModal,
  createAlert,
  createDatePicker,
} from "../src/components";
import { createEnhancedLocator } from "../src/locator-decorator";
import { createPageObject } from "../src/page-objects";

vi.mock("../src/interactions", () => ({
  safeClick: vi.fn().mockResolvedValue(true),
  safeFill: vi.fn().mockResolvedValue(true),
  fillForm: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../src/navigation", () => ({
  safeNavigate: vi.fn().mockResolvedValue(undefined),
  waitForPageIdle: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../src/network", () => ({
  waitForNetworkRequest: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../src/advanced-interactions", () => ({
  pressKeyCombo: vi.fn().mockResolvedValue(undefined),
  dragAndDrop: vi.fn().mockResolvedValue(undefined),
  handleFileUpload: vi.fn().mockResolvedValue(undefined),
}));

function mockLocator(name = "locator", count = 1): any {
  const loc: any = {
    __name: name,
    locator: vi.fn(),
    first: vi.fn(),
    last: vi.fn(),
    nth: vi.fn(),
    click: vi.fn().mockResolvedValue(undefined),
    fill: vi.fn().mockResolvedValue(undefined),
    waitFor: vi.fn().mockResolvedValue(undefined),
    count: vi.fn().mockResolvedValue(count),
    isVisible: vi.fn().mockResolvedValue(true),
    textContent: vi.fn().mockResolvedValue(""),
    allTextContents: vi.fn().mockResolvedValue([]),
    getAttribute: vi.fn().mockResolvedValue(null),
  };
  loc.first.mockReturnValue(loc);
  loc.last.mockReturnValue(loc);
  loc.nth.mockImplementation(() => loc);
  loc.locator.mockImplementation((sel: string) => mockLocator(`${name} >> ${sel}`, 0));
  return loc;
}

function mockPage(): any {
  const page: any = {
    locator: vi.fn((sel: string) => mockLocator(`page(${sel})`, 0)),
    keyboard: { press: vi.fn().mockResolvedValue(undefined) },
    waitForTimeout: vi.fn().mockResolvedValue(undefined),
    on: vi.fn(),
    off: vi.fn(),
  };
  return page;
}

describe("0.1.9 regressions: pagination", () => {
  function setup(texts: string[]) {
    const page = mockPage();
    const root = mockLocator("root");
    const items = mockLocator("items", texts.length);
    items.allTextContents.mockResolvedValue(texts);
    const clicked: number[] = [];
    items.nth.mockImplementation((i: number) => ({ click: vi.fn(async () => clicked.push(i)) }));
    root.locator.mockImplementation((sel: string) => (sel === "a.page, button.page" ? items : mockLocator(sel, 0)));
    return { pagination: createPagination(page as Page, root as Locator), clicked, root };
  }

  test("goTo(1) clicks page 1, not page 10", async () => {
    const { pagination, clicked } = setup(["10", "11", "1", "12"]);
    await pagination.goTo(1);
    expect(clicked).toEqual([2]);
  });

  test("goTo(10) clicks page 10", async () => {
    const { pagination, clicked } = setup(["1", "2", "10"]);
    await pagination.goTo(10);
    expect(clicked).toEqual([2]);
  });

  test("goTo matches the number as a whole token when the label has extra text", async () => {
    const { pagination, clicked } = setup(["Page 10", "Page  1 ", "Page 2"]);
    await pagination.goTo(1);
    expect(clicked).toEqual([1]);
  });

  test("goTo throws when the page is missing", async () => {
    const { pagination } = setup(["10", "11"]);
    await expect(pagination.goTo(1)).rejects.toThrow("Page 1 not found");
  });

  test('default currentSelector includes aria-current="page"', async () => {
    const { pagination, root } = setup([]);
    await pagination.getCurrentPage();
    const selectors = root.locator.mock.calls.map((c: any[]) => c[0] as string);
    expect(selectors.some((s: string) => s.includes('[aria-current="page"]'))).toBe(true);
  });
});

describe("0.1.9 regressions: dropdown / combobox panel scoping", () => {
  test("dropdown uses the panel named by the trigger's aria-controls", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const trigger = mockLocator("trigger");
    trigger.getAttribute.mockImplementation(async (name: string) => (name === "aria-controls" ? "menu-2" : null));
    root.locator.mockImplementation((sel: string) => (sel.startsWith("button") ? trigger : mockLocator(sel, 0)));

    const ownPanel = mockLocator("own-panel");
    const option = mockLocator("option");
    ownPanel.locator.mockImplementation((sel: string) => (sel.includes(":has-text") ? option : mockLocator(sel, 0)));
    page.locator.mockImplementation((sel: string) =>
      sel.startsWith('[id="menu-2"]') ? ownPanel : mockLocator(`page(${sel})`, 1),
    );

    const dd = createDropdown(page as Page, root as Locator);
    await dd.open();
    expect(ownPanel.waitFor).toHaveBeenCalled();

    await dd.selectByText("Sign out");
    expect(option.click).toHaveBeenCalled();
    const optionSelector = ownPanel.locator.mock.calls
      .map((c: any[]) => c[0])
      .find((s: string) => s.includes("has-text"));
    // Hidden options are not candidates.
    expect(optionSelector).toContain(":visible");
    expect(await dd.isOpen()).toBe(true);
  });

  test("dropdown without aria-controls prefers a panel inside the root and only visible ones", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const trigger = mockLocator("trigger");
    const visibleInRoot = mockLocator("visible-in-root", 0);
    root.locator.mockImplementation((sel: string) => {
      if (sel.startsWith("button")) return trigger;
      if (sel.endsWith(":visible")) return visibleInRoot;
      return mockLocator(sel, 1); // a (closed) panel exists inside the root
    });

    const dd = createDropdown(page as Page, root as Locator);
    expect(await dd.isOpen()).toBe(false);
    expect(page.locator).not.toHaveBeenCalled();
  });

  test("combobox treats an aria-controls target that is itself the grid as the grid", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const trigger = mockLocator("trigger");
    trigger.getAttribute.mockImplementation(async (name: string) => (name === "aria-controls" ? "g1" : null));
    root.locator.mockImplementation((sel: string) => (sel.includes("combobox") ? trigger : mockLocator(sel, 0)));

    const gridPanel = mockLocator("grid-panel");
    gridPanel.getAttribute.mockResolvedValue("g1");
    const row = mockLocator("row");
    gridPanel.locator.mockImplementation((sel: string) => (sel.includes(":has(") ? row : mockLocator(sel, 0)));
    // `[id="g1"]:is(grid selector)` matches: the controlled element is the grid.
    page.locator.mockImplementation((sel: string) => {
      if (sel.startsWith('[id="g1"]:is(')) return mockLocator("is-grid", 1);
      if (sel.startsWith('[id="g1"]')) return gridPanel;
      return mockLocator(`page(${sel})`, 0);
    });

    const combo = createComboboxWithGrid(page as Page, root as Locator, { triggerSelector: '[role="combobox"]' });
    await combo.selectRowByCellText("td", "Acme");
    expect(row.click).toHaveBeenCalled();
  });
});

describe("0.1.9 regressions: modal and alert", () => {
  test("modal.getTitle / getContent return '' at once when the element is missing", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const missing = mockLocator("missing", 0);
    missing.textContent.mockImplementation(() => new Promise(() => {})); // would hang
    root.locator.mockReturnValue(missing);

    const modal = createModal(page as Page, root as Locator);
    await expect(modal.getTitle()).resolves.toBe("");
    await expect(modal.getContent()).resolves.toBe("");
    expect(missing.textContent).not.toHaveBeenCalled();
  });

  test("modal.isOpen checks visibility immediately instead of waiting", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    root.isVisible.mockResolvedValue(false);

    const modal = createModal(page as Page, root as Locator);
    await expect(modal.isOpen()).resolves.toBe(false);
    expect(root.isVisible).toHaveBeenCalled();
    expect(root.waitFor).not.toHaveBeenCalled();
  });

  test("alert.getText returns the root's text when the root is the alert", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    root.textContent.mockResolvedValue("Saved!");
    root.locator.mockReturnValue(mockLocator("none", 0));

    const alert = createAlert(page as Page, root as Locator);
    await expect(alert.getText()).resolves.toBe("Saved!");
  });
});

describe("0.1.9 regressions: datePicker", () => {
  test("selectDate fills the input when no calendar is open, ignoring cells elsewhere on the page", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const input = mockLocator("input");
    root.locator.mockImplementation((sel: string) => (sel.includes("input") ? input : mockLocator(sel, 0)));
    // Every page-level lookup "finds" something only for plain cells, never for a calendar.
    page.locator.mockImplementation((sel: string) => mockLocator(`page(${sel})`, sel.includes(":visible") ? 0 : 5));

    const picker = createDatePicker(page as Page, root as Locator);
    await picker.selectDate("2024-01-15");
    expect(input.fill).toHaveBeenCalledWith("2024-01-15");
  });

  test("selectDate clicks the cell with matching data-date inside the calendar", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const calendar = mockLocator("calendar");
    const cell = mockLocator("cell");
    calendar.locator.mockImplementation((sel: string) =>
      sel.startsWith('[data-date="2024-01-15"]') ? cell : mockLocator(sel, 0),
    );
    root.locator.mockImplementation((sel: string) => (sel.includes(".calendar") ? calendar : mockLocator(sel, 0)));

    const picker = createDatePicker(page as Page, root as Locator, { calendarSelector: ".calendar" });
    await picker.selectDate(new Date(2024, 0, 15));
    expect(cell.click).toHaveBeenCalled();
  });

  test("selectDate clicks the exact day number only when the calendar shows that month", async () => {
    const page = mockPage();
    const root = mockLocator("root");
    const input = mockLocator("input");
    const calendar = mockLocator("calendar");
    calendar.textContent.mockResolvedValue("February 2024 1 2 3");
    const cells = mockLocator("cells", 3);
    cells.allTextContents.mockResolvedValue(["1", "15", "16"]);
    const clicked: number[] = [];
    cells.nth.mockImplementation((i: number) => ({ click: vi.fn(async () => clicked.push(i)) }));
    calendar.locator.mockImplementation((sel: string) => (sel.includes(":not(") ? cells : mockLocator(sel, 0)));
    root.locator.mockImplementation((sel: string) => {
      if (sel.includes(".calendar")) return calendar;
      if (sel.includes("input")) return input;
      return mockLocator(sel, 0);
    });

    const picker = createDatePicker(page as Page, root as Locator, { calendarSelector: ".calendar" });
    // January is not shown: fall back to fill().
    await picker.selectDate("2024-01-15");
    expect(clicked).toEqual([]);
    expect(input.fill).toHaveBeenCalledWith("2024-01-15");

    await picker.selectDate("2024-02-15");
    expect(clicked).toEqual([1]);
  });
});

describe("0.1.9 regressions: locator decorator", () => {
  let locator: any;
  let page: any;

  beforeEach(() => {
    page = mockPage();
    locator = mockLocator("button");
    locator.page = vi.fn().mockReturnValue(page);
    locator.evaluate = vi.fn();
  });

  test("pressKeys sends the keys to the locator itself", async () => {
    const { pressKeyCombo } = await import("../src/advanced-interactions");
    const enhanced = createEnhancedLocator(locator as Locator);
    await enhanced.pressKeys("Control+A", { delay: 5 });
    expect(pressKeyCombo).toHaveBeenLastCalledWith(page, "Control+A", { delay: 5, element: locator });
  });

  test("pressKeys still honours an explicit element", async () => {
    const { pressKeyCombo } = await import("../src/advanced-interactions");
    const other = mockLocator("other");
    const enhanced = createEnhancedLocator(locator as Locator);
    await enhanced.pressKeys("Enter", { element: other });
    expect(pressKeyCombo).toHaveBeenLastCalledWith(page, "Enter", { element: other });
  });

  test("waitForDisabled throws the library's message, not Playwright's, when the check times out", async () => {
    const timeoutError = Object.assign(new Error("locator.evaluate: Timeout 1000ms exceeded"), {
      name: "TimeoutError",
    });
    locator.evaluate.mockRejectedValue(timeoutError);
    const enhanced = createEnhancedLocator(locator as Locator);
    await expect(enhanced.waitForDisabled(250)).rejects.toThrow(
      "Timed out after 250ms waiting for element to be disabled",
    );
  });

  test("waitForEnabled times out with the library message while the element stays disabled", async () => {
    locator.evaluate.mockResolvedValue(true);
    const enhanced = createEnhancedLocator(locator as Locator);
    await expect(enhanced.waitForEnabled(250)).rejects.toThrow(/waiting for element to be enabled/);
    // Every check is bounded by the remaining time, never the whole timeout.
    for (const call of locator.evaluate.mock.calls) {
      expect(call[2].timeout).toBeLessThanOrEqual(250);
    }
  });

  test("waitForEnabled rethrows errors that are not timeouts", async () => {
    locator.evaluate.mockRejectedValue(new Error("strict mode violation"));
    const enhanced = createEnhancedLocator(locator as Locator);
    await expect(enhanced.waitForEnabled(250)).rejects.toThrow("strict mode violation");
  });

  test("the in-page check treats aria-disabled ancestors and :disabled as disabled", async () => {
    locator.evaluate.mockResolvedValue(true);
    const enhanced = createEnhancedLocator(locator as Locator);
    await enhanced.waitForDisabled(250);
    const fn = locator.evaluate.mock.calls[0][0] as (el: any) => boolean;
    const el = (matches: boolean, ariaAncestor: boolean) => ({
      matches: () => matches,
      closest: () => (ariaAncestor ? {} : null),
    });
    expect(fn(el(true, false))).toBe(true);
    expect(fn(el(false, true))).toBe(true);
    expect(fn(el(false, false))).toBe(false);
  });
});

describe("0.1.9 regressions: page objects", () => {
  test("an explicit timeout: 0 is passed through instead of the default", async () => {
    const { safeClick, safeFill, fillForm } = await import("../src/interactions");
    const { safeNavigate } = await import("../src/navigation");
    const { waitForNetworkRequest } = await import("../src/network");
    const page = mockPage();
    const po = createPageObject(page as Page, "https://example.test", { defaultTimeout: 1234 });
    const loc = mockLocator("el") as Locator;

    await po.navigate({ timeout: 0 });
    await po.safeClick(loc, { timeout: 0 });
    await po.safeFill(loc, "x", { timeout: 0 });
    await po.fillForm([], { timeout: 0 });
    await po.waitForNetworkRequest("/api", { timeout: 0 });

    expect(safeNavigate).toHaveBeenLastCalledWith(page, "https://example.test", { timeout: 0 });
    expect(safeClick).toHaveBeenLastCalledWith(loc, { timeout: 0 });
    expect(safeFill).toHaveBeenLastCalledWith(loc, "x", { timeout: 0 });
    expect(fillForm).toHaveBeenLastCalledWith([], { timeout: 0 });
    expect(waitForNetworkRequest).toHaveBeenLastCalledWith(page, "/api", { timeout: 0 });

    await po.safeClick(loc);
    expect(safeClick).toHaveBeenLastCalledWith(loc, { timeout: 1234 });
  });

  test("monitorNetworkRequests removes its listener when waiting throws", async () => {
    const page = mockPage();
    page.waitForTimeout.mockRejectedValue(new Error("page closed"));
    const po = createPageObject(page as Page, "https://example.test");

    await expect(po.monitorNetworkRequests(10)).rejects.toThrow("page closed");
    expect(page.on).toHaveBeenCalledWith("response", expect.any(Function));
    expect(page.off).toHaveBeenCalledWith("response", page.on.mock.calls[0][1]);
  });
});
