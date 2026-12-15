import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import type { Page, Locator } from "@playwright/test";
import {
  createComponent,
  createModal,
  createDropdown,
  createComboboxWithGrid,
  createTableComponent,
  createTabs,
  createRadioGroup,
  createTextInput,
} from "../src/components";
import { configureTools, resetToolsConfig } from "../src/config";

function createMockLocator(name = "locator") {
  const loc: any = {
    __name: name,
    locator: vi.fn(),
    filter: vi.fn(),
    first: vi.fn(),
    nth: vi.fn(),
    click: vi.fn().mockResolvedValue(undefined),
    fill: vi.fn().mockResolvedValue(undefined),
    waitFor: vi.fn().mockResolvedValue(undefined),
    count: vi.fn().mockResolvedValue(1),
    isVisible: vi.fn().mockResolvedValue(true),
    textContent: vi.fn().mockResolvedValue(""),
    inputValue: vi.fn().mockResolvedValue(""),
    evaluate: vi.fn().mockResolvedValue(false),
    getAttribute: vi.fn().mockResolvedValue(null),
  };
  loc.first.mockReturnValue(loc);
  loc.nth.mockReturnValue(loc);
  loc.locator.mockImplementation((sel: string) => createMockLocator(`${name} >> ${sel}`));
  loc.filter.mockImplementation(() => createMockLocator(`${name} >> filter`));
  return loc;
}

function createMockPage() {
  const page: any = {
    locator: vi.fn(),
    keyboard: { press: vi.fn().mockResolvedValue(undefined) },
    waitForTimeout: vi.fn().mockResolvedValue(undefined),
  };
  page.locator.mockImplementation((sel: string) => createMockLocator(`page.locator(${sel})`));
  return page;
}

/** A root whose trigger exists and which holds no panel, so dropdown panels are looked up page-wide. */
function rootWithTrigger(trigger: any) {
  const root = createMockLocator("root");
  root.locator.mockImplementation((sel: string) => {
    if (sel === "button") return trigger;
    const none = createMockLocator(`root.locator(${sel})`);
    none.count.mockResolvedValue(0);
    return none;
  });
  return root;
}

let page: any;
let root: any;

beforeEach(() => {
  page = createMockPage();
  root = createMockLocator("root");
});

afterEach(() => {
  resetToolsConfig();
});

describe("0.2.0 components: timeouts", () => {
  test("defaults to 30000 when nothing is set", async () => {
    const comp = createComponent(page as Page, root as Locator);
    await comp.waitForReady();
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "attached", timeout: 30000 });
  });

  test("defaultTimeout alone still applies", async () => {
    const comp = createComponent(page as Page, root as Locator, { defaultTimeout: 1234 });
    await comp.isVisible();
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 1234 });
  });

  test("timeout is used and wins over defaultTimeout", async () => {
    const comp = createComponent(page as Page, root as Locator, { timeout: 500, defaultTimeout: 1234 });
    await comp.waitForReady();
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "attached", timeout: 500 });
  });

  test("configureTools changes the default, read at call time", async () => {
    const comp = createComponent(page as Page, root as Locator);
    configureTools({ defaultTimeout: 7000 });
    await comp.waitForVisible();
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 7000 });
  });

  test("an explicit option beats configureTools", async () => {
    configureTools({ defaultTimeout: 7000 });
    const comp = createComponent(page as Page, root as Locator, { defaultTimeout: 50 });
    await comp.waitForReady();
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "attached", timeout: 50 });
  });

  test("dropdown.open waits for the panel with the component timeout", async () => {
    const trigger = createMockLocator("trigger");
    const r = rootWithTrigger(trigger);
    const visiblePanel = createMockLocator("panel");
    page.locator.mockImplementation((sel: string) =>
      sel.includes(":visible") ? visiblePanel : createMockLocator(sel),
    );

    configureTools({ defaultTimeout: 4000 });
    await createDropdown(page as Page, r as Locator, { triggerSelector: "button" }).open();
    expect(visiblePanel.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 4000 });

    await createDropdown(page as Page, r as Locator, { triggerSelector: "button", timeout: 900 }).open();
    expect(visiblePanel.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 900 });
  });

  test("combobox.open waits with timeout over defaultTimeout", async () => {
    const panel = createMockLocator("panel");
    const combo = createComboboxWithGrid(page as Page, root as Locator, {
      panel: panel as Locator,
      timeout: 321,
      defaultTimeout: 999,
    });
    await combo.open();
    expect(panel.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 321 });
  });
});

describe("0.2.0 components: waitForVisible", () => {
  test("waitForVisible and isVisible both wait and return a boolean", async () => {
    const modal = createModal(page as Page, root as Locator, { defaultTimeout: 100 });
    await expect(modal.waitForVisible()).resolves.toBe(true);
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 100 });

    root.waitFor.mockRejectedValue(new Error("timeout"));
    await expect(modal.waitForVisible(5)).resolves.toBe(false);
    await expect(modal.isVisible(5)).resolves.toBe(false);
    expect(root.waitFor).toHaveBeenLastCalledWith({ state: "visible", timeout: 5 });
  });
});

describe("0.2.0 components: exact text matching", () => {
  test("dropdown.selectByText: default keeps :has-text, exact uses a whole-text filter", async () => {
    const trigger = createMockLocator("trigger");
    const r = rootWithTrigger(trigger);
    const panel = createMockLocator("panel");
    page.locator.mockImplementation((sel: string) => (sel.includes(":visible") ? panel : createMockLocator(sel)));
    const dd = createDropdown(page as Page, r as Locator, { triggerSelector: "button", optionSelector: "li" });

    await dd.selectByText("Apple");
    expect(panel.locator).toHaveBeenLastCalledWith(':is(li):visible:has-text("Apple")');
    expect(panel.filter).not.toHaveBeenCalled();

    const options = createMockLocator("options");
    const exactHit = createMockLocator("exact-hit");
    options.filter.mockReturnValue(exactHit);
    panel.locator.mockReturnValue(options);
    await dd.selectByText("Apple (x)", { exact: true });
    expect(panel.locator).toHaveBeenLastCalledWith(":is(li):visible");
    const re: RegExp = options.filter.mock.calls[0][0].hasText;
    expect(re.test("  Apple (x) ")).toBe(true);
    expect(re.test("Pineapple (x)")).toBe(false);
    expect(re.test("apple (x)")).toBe(false);
    expect(exactHit.click).toHaveBeenCalled();
  });

  test("tabs.selectTabByText: exact filters the tabs", async () => {
    const tabsLoc = createMockLocator("tabs");
    const hit = createMockLocator("hit");
    tabsLoc.filter.mockReturnValue(hit);
    root.locator.mockImplementation((sel: string) => (sel === ".tab" ? tabsLoc : createMockLocator(sel)));
    const tabs = createTabs(page as Page, root as Locator, { tabSelector: ".tab" });

    await tabs.selectTabByText("Apple", { exact: true });
    expect(tabsLoc.filter.mock.calls[0][0].hasText.test("Apple")).toBe(true);
    expect(hit.click).toHaveBeenCalled();

    await tabs.selectTabByText("Apple");
    expect(root.locator).toHaveBeenLastCalledWith(':is(.tab):has-text("Apple")');
  });

  test("table.findRowByCellText: exact keeps rows with an exactly matching cell", async () => {
    const rowsLoc = createMockLocator("rows");
    const filtered = createMockLocator("filtered");
    rowsLoc.filter.mockReturnValue(filtered);
    root.locator.mockImplementation((sel: string) => (sel === "tr" ? rowsLoc : createMockLocator(sel)));
    const table = createTableComponent(page as Page, root as Locator);

    expect(table.findRowByCellText("Apple", { exact: true })).toBe(filtered);
    expect(page.locator).toHaveBeenCalledWith("td");
    expect(rowsLoc.filter.mock.calls[0][0]).toHaveProperty("has");

    table.findRowByCellText("Apple");
    expect(root.locator).toHaveBeenLastCalledWith(':is(tr):has-text("Apple")');
  });

  test("combobox.selectRowByCellText: exact", async () => {
    const panel = createMockLocator("panel");
    const grid = createMockLocator("grid");
    const rowsLoc = createMockLocator("rows");
    const hit = createMockLocator("hit");
    panel.locator.mockReturnValue(grid);
    grid.locator.mockReturnValue(rowsLoc);
    rowsLoc.filter.mockReturnValue(hit);
    const combo = createComboboxWithGrid(page as Page, root as Locator, { panel: panel as Locator, rowSelector: "tr" });

    await combo.selectRowByCellText("td", "Acme", { exact: true });
    expect(grid.locator).toHaveBeenLastCalledWith("tr");
    expect(hit.click).toHaveBeenCalled();

    grid.locator.mockReturnValue(hit);
    await combo.selectRowByCellText("td", "Acme");
    expect(grid.locator).toHaveBeenLastCalledWith(':is(tr):has(:is(td):has-text("Acme"))');
  });

  test("radioGroup.selectByLabelText: exact", async () => {
    const labels = createMockLocator("labels");
    const hit = createMockLocator("hit");
    labels.filter.mockReturnValue(hit);
    root.locator.mockImplementation((sel: string) => (sel === "label" ? labels : createMockLocator(sel)));
    const group = createRadioGroup(page as Page, root as Locator);

    await group.selectByLabelText("Yes", { exact: true });
    expect(hit.click).toHaveBeenCalled();

    await group.selectByLabelText("Yes");
    expect(root.locator).toHaveBeenLastCalledWith('label:has-text("Yes")');
  });
});

describe("0.2.0 components: panel and searchInputSelector", () => {
  test("dropdown panel option wins over panelSelector and aria-controls", async () => {
    const trigger = createMockLocator("trigger");
    trigger.getAttribute.mockResolvedValue("other-id");
    const r = rootWithTrigger(trigger);
    const panel = createMockLocator("my-panel");
    const dd = createDropdown(page as Page, r as Locator, {
      triggerSelector: "button",
      panelSelector: ".menu",
      panel: panel as Locator,
    });

    await dd.open();
    expect(panel.waitFor).toHaveBeenCalled();
    expect(page.locator).not.toHaveBeenCalled();
    expect(trigger.getAttribute).not.toHaveBeenCalled();

    panel.isVisible.mockResolvedValue(false);
    await expect(dd.isOpen()).resolves.toBe(false);
    panel.isVisible.mockResolvedValue(true);
    await expect(dd.isOpen()).resolves.toBe(true);

    dd.getOptions();
    expect(panel.locator).toHaveBeenLastCalledWith('li, .option, [role="option"]');
  });

  test("dropdown search uses searchInputSelector, default unchanged", async () => {
    const custom = createDropdown(page as Page, root as Locator, { searchInputSelector: "input.q" });
    await custom.search("x");
    expect(root.locator).toHaveBeenLastCalledWith("input.q");

    const byDefault = createDropdown(page as Page, root as Locator);
    await byDefault.search("x");
    expect(root.locator).toHaveBeenLastCalledWith(
      'input[type="search"], input[placeholder], input[aria-label*="search"]',
    );
  });

  test("combobox panel option is used for rows", async () => {
    const panel = createMockLocator("panel");
    const combo = createComboboxWithGrid(page as Page, root as Locator, { panel: panel as Locator });
    combo.getRows();
    expect(panel.locator).toHaveBeenCalledWith('[role="grid"], table, .grid');
  });
});

describe("0.2.0 components: table bodyRowSelector", () => {
  test('default rows are "tr"', () => {
    createTableComponent(page as Page, root as Locator).getRows();
    expect(root.locator).toHaveBeenLastCalledWith("tr");
  });

  test("bodyRowSelector is used by getRows, getRow, extractRowData and findRowByCellText", async () => {
    const table = createTableComponent(page as Page, root as Locator, {
      rowSelector: "tr.x",
      bodyRowSelector: "tbody tr",
    });
    table.getRows();
    expect(root.locator).toHaveBeenLastCalledWith("tbody tr");
    table.getRow(0);
    expect(root.locator).toHaveBeenLastCalledWith("tbody tr");
    await table.extractRowData(0);
    expect(root.locator).toHaveBeenCalledWith("tbody tr");
    table.findRowByCellText("A");
    expect(root.locator).toHaveBeenLastCalledWith(':is(tbody tr):has-text("A")');
  });
});

describe("0.2.0 components: tabs.getActivePanel", () => {
  test("uses the active tab's aria-controls", async () => {
    const active = createMockLocator("active");
    active.getAttribute.mockImplementation(async (name: string) => (name === "aria-controls" ? "p2" : null));
    root.locator.mockImplementation((sel: string) => (sel.includes("aria-selected") ? active : createMockLocator(sel)));
    const byId = createMockLocator("by-id");
    page.locator.mockReturnValue(byId);

    const tabs = createTabs(page as Page, root as Locator);
    await expect(tabs.getActivePanel()).resolves.toBe(byId);
    expect(page.locator).toHaveBeenCalledWith('[id="p2"]');
  });

  test("falls back to the visible panelSelector match in the root", async () => {
    const tabs = createTabs(page as Page, root as Locator, { panelSelector: ".pane" });
    await tabs.getActivePanel();
    expect(root.locator).toHaveBeenLastCalledWith(":is(.pane):visible");
  });
});

describe("0.2.0 components: textInput.getValue", () => {
  test("contenteditable falls back to textContent via isContentEditable", async () => {
    const input = createMockLocator("input");
    input.inputValue.mockRejectedValue(new Error("Error: Node is not an <input>, <textarea> or <select> element"));
    input.evaluate.mockResolvedValue(true);
    input.textContent.mockResolvedValue("rich text");
    root.locator.mockReturnValue(input);

    const ti = createTextInput(page as Page, root as Locator);
    await expect(ti.getValue()).resolves.toBe("rich text");

    const check = input.evaluate.mock.calls[0][0] as (el: any) => boolean;
    expect(check({ isContentEditable: true, matches: () => false })).toBe(true);
    expect(check({ isContentEditable: false, matches: () => true })).toBe(false);
  });

  test("other errors are rethrown", async () => {
    const input = createMockLocator("input");
    input.inputValue.mockRejectedValue(new Error("Timeout 30000ms exceeded"));
    input.count.mockResolvedValue(0);
    root.locator.mockReturnValue(input);

    const ti = createTextInput(page as Page, root as Locator);
    await expect(ti.getValue()).rejects.toThrow("Timeout");
    expect(input.evaluate).not.toHaveBeenCalled();
  });
});
