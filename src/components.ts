import type { Page, Locator } from "@playwright/test";
import {
  ComponentOptions,
  ComboboxWithGridOptions,
  ComboboxWithGrid,
  ComponentBase,
  ModalOptions,
  DropdownOptions,
  TableComponentOptions,
  DatePickerOptions,
  TabsOptions,
  PaginationOptions,
  TextInputOptions,
  TextInput,
  CheckboxOptions,
  Checkbox,
  RadioGroupOptions,
  RadioGroup,
  AlertOptions,
  Alert,
  AccordionOptions,
  Accordion,
  Modal,
  Dropdown,
  TableComponent,
  DatePicker,
  Tabs,
  Pagination,
  ComponentTextMatchOptions,
} from "./types";
import { getDefaultTimeout } from "./config";

function escapeForHasText(value: unknown) {
  return String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * The timeout a component waits for, read at call time:
 * `timeout`, then `defaultTimeout`, then the library-wide default from `configureTools`.
 */
function componentTimeout(options: ComponentOptions) {
  return options.timeout ?? options.defaultTimeout ?? getDefaultTimeout();
}

/** For `filter({ hasText })`: the element's whole text, trimmed, equals `text` (case-sensitive). */
function exactTextPattern(text: string) {
  const escaped = String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^\\s*${escaped}\\s*$`);
}

function isExact(options?: ComponentTextMatchOptions) {
  return options?.exact === true;
}

/**
 * Groups a (possibly comma-separated) CSS selector so that anything appended
 * to it applies to every alternative: `:is(a, b):has-text("x")` instead of
 * `a, b:has-text("x")`, which only qualifies `b`.
 */
function anyOf(selector: string) {
  return `:is(${selector})`;
}

/**
 * Text of the first match, or "" when nothing matches. `textContent()` on a missing
 * element waits for it (without limit when actionTimeout is 0), so check count() first.
 */
async function textOrEmpty(el: Locator) {
  if ((await el.count()) === 0) return "";
  return (await el.textContent()) || "";
}

/** Reads the first id from the trigger's aria-controls / aria-owns, if the trigger exists. */
async function controlledId(trigger: Locator) {
  if ((await trigger.count()) === 0) return null;
  const raw = (await trigger.getAttribute("aria-controls")) || (await trigger.getAttribute("aria-owns"));
  return raw?.trim().split(/\s+/)[0] || null;
}

function idSelector(id: string) {
  return `[id="${escapeForHasText(id)}"]`;
}

/**
 * Finds the popup panel (dropdown menu, combobox listbox) that belongs to one widget,
 * instead of the first panel anywhere on the page. In order of preference:
 * 1. the element named by the trigger's aria-controls / aria-owns;
 * 2. a visible panel inside the widget root, when the root contains panels;
 * 3. a visible panel anywhere on the page (portalled popups).
 * The strategy found by the last `resolve()` is reused by the synchronous getters.
 * A `fixedPanel` (the `panel` option) skips all of that and is used as is.
 */
function createPanelResolver(
  page: Page,
  root: Locator,
  trigger: () => Locator,
  panelSelector: string,
  fixedPanel?: Locator,
) {
  const visibleSel = `${anyOf(panelSelector)}:visible`;
  // `fixed`: `visible` is the panel itself, which exists while hidden, so check isVisible() not count().
  type Resolved = { panel: Locator; visible: Locator; fixed?: boolean };
  let last: Resolved | null = null;

  function visibleOnPage(): Resolved {
    const p = page.locator(visibleSel).first();
    return { panel: p, visible: p };
  }

  async function resolve(): Promise<Resolved> {
    if (fixedPanel) {
      const p = fixedPanel.first();
      last = { panel: p, visible: p, fixed: true };
      return last;
    }
    const id = await controlledId(trigger());
    if (id && (await page.locator(idSelector(id)).count()) > 0) {
      last = {
        panel: page.locator(idSelector(id)).first(),
        visible: page.locator(`${idSelector(id)}:visible`).first(),
      };
    } else if ((await root.locator(anyOf(panelSelector)).count()) > 0) {
      const p = root.locator(visibleSel).first();
      last = { panel: p, visible: p };
    } else {
      last = visibleOnPage();
    }
    return last;
  }

  function current(): Resolved {
    if (fixedPanel) return { panel: fixedPanel.first(), visible: fixedPanel.first(), fixed: true };
    return last ?? visibleOnPage();
  }

  /** True when the resolved panel is shown right now (no waiting). */
  async function isShown(resolved: Resolved) {
    if (resolved.fixed) return resolved.visible.isVisible();
    return (await resolved.visible.count()) > 0;
  }

  return { resolve, current, isShown };
}

/** Formats a Date as YYYY-MM-DD in local time (toISOString() would use UTC). */
function toLocalDateString(date: Date) {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Generic component factory.
 * Provides a minimal, composable API for component-specific factories to build on.
 */
export function createComponent<T extends object = {}>(
  page: Page,
  root: Locator,
  options: ComponentOptions = {},
  extensions?: T,
): ComponentBase & T {
  async function waitForVisible(timeout: number = componentTimeout(options)) {
    try {
      await root.waitFor({ state: "visible", timeout });
      return true;
    } catch {
      return false;
    }
  }

  // NOTE: avoid relying on `this` inside methods so users can safely destructure/compose.
  const base: ComponentBase = {
    page,
    root,
    options,

    locator(selector: string) {
      return root.locator(selector);
    },

    async waitForReady(timeout: number = componentTimeout(options)) {
      await root.waitFor({ state: "attached", timeout });
    },

    /**
     * Waits up to `timeout` for the root to become visible; `false` when it does not.
     * Same as `waitForVisible`. For the current state without waiting, use `root.isVisible()`.
     */
    async isVisible(timeout?: number) {
      return waitForVisible(timeout);
    },

    async waitForVisible(timeout?: number) {
      return waitForVisible(timeout);
    },

    extend<T>(extensions: T) {
      return Object.assign(base, extensions) as typeof base & T;
    },
  };

  return (extensions ? base.extend(extensions) : base) as ComponentBase & T;
}

// Modal / Dialog component
export function createModal<T extends object = {}>(
  page: Page,
  root: Locator,
  options: ModalOptions = {},
  extensions?: T,
): Modal & T {
  const base = createComponent(page, root, options);
  const titleSelector = options.titleSelector || "h1, h2, .modal-title";
  const contentSelector = options.contentSelector || ".modal-body, .content";
  const confirmSelector = options.confirmSelector || 'button[data-action="confirm"], button.confirm';
  const cancelSelector = options.cancelSelector || 'button[data-action="cancel"], button.cancel';
  const closeSelector = options.closeSelector || 'button[aria-label="close"], .close';

  async function isOpen() {
    // Checks the current state; base.isVisible() would wait up to the default timeout.
    return root.isVisible();
  }

  async function getTitle() {
    return textOrEmpty(root.locator(titleSelector).first());
  }

  async function getContent() {
    return textOrEmpty(root.locator(contentSelector).first());
  }

  async function confirm() {
    await root.locator(confirmSelector).first().click();
  }

  async function cancel() {
    await root.locator(cancelSelector).first().click();
  }

  async function close() {
    // try close button, then ESC
    const btn = root.locator(closeSelector).first();
    if ((await btn.count()) > 0) {
      await btn.click();
    } else {
      await page.keyboard.press("Escape");
    }
  }

  const modal = base.extend({
    async open() {
      // Typically modals are opened by interacting elsewhere; here we assume root click triggers it.
      await root.click();
    },
    async close() {
      await close();
    },
    async isOpen() {
      return isOpen();
    },
    async getTitle() {
      return getTitle();
    },
    async getContent() {
      return getContent();
    },
    async confirm() {
      return confirm();
    },
    async cancel() {
      return cancel();
    },
  });

  return (extensions ? modal.extend(extensions) : modal) as Modal & T;
}

// Dropdown component (simple)
export function createDropdown<T extends object = {}>(
  page: Page,
  root: Locator,
  options: DropdownOptions = {},
  extensions?: T,
): Dropdown & { search(query: string): Promise<void> } & T {
  const base = createComponent(page, root, options);
  const triggerSelector = options.triggerSelector || 'button, [role="button"], .trigger';
  const panelSelector = options.panelSelector || '.dropdown-panel, [role="menu"], .menu';
  const optionSelector = options.optionSelector || 'li, .option, [role="option"]';
  const searchInputSelector =
    options.searchInputSelector || 'input[type="search"], input[placeholder], input[aria-label*="search"]';

  const trigger = () => root.locator(triggerSelector).first();
  const panels = createPanelResolver(page, root, trigger, panelSelector, options.panel);

  async function open() {
    const t = trigger();
    if ((await t.count()) > 0) {
      await t.click();
    } else {
      await root.click();
    }
    const { visible } = await panels.resolve();
    await visible.waitFor({ state: "visible", timeout: componentTimeout(options) });
  }

  async function close() {
    await page.keyboard.press("Escape");
  }

  async function isOpen() {
    return panels.isShown(await panels.resolve());
  }

  function optionsLocator() {
    return panels.current().panel.locator(optionSelector);
  }

  async function selectByText(text: string, matchOptions?: ComponentTextMatchOptions) {
    const { panel } = await panels.resolve();
    const candidate = isExact(matchOptions)
      ? panel.locator(`${anyOf(optionSelector)}:visible`).filter({ hasText: exactTextPattern(text) })
      : panel.locator(`${anyOf(optionSelector)}:visible:has-text("${escapeForHasText(text)}")`);
    const count = await candidate.count();
    if (!count) throw new Error(`No option found with text: ${text}`);
    await candidate.first().click();
  }

  async function selectByIndex(index: number) {
    const { panel } = await panels.resolve();
    await panel.locator(optionSelector).nth(index).click();
  }

  async function search(query: string) {
    const input = root.locator(searchInputSelector);
    if ((await input.count()) > 0) {
      await input.first().fill(query);
      await page.waitForTimeout(100);
    } else {
      throw new Error("Search input not found in dropdown root");
    }
  }

  const dropdown = base.extend({
    async open() {
      return open();
    },
    async close() {
      return close();
    },
    async isOpen() {
      return isOpen();
    },
    getOptions() {
      return optionsLocator();
    },
    async selectByText(text: string, matchOptions?: ComponentTextMatchOptions) {
      return selectByText(text, matchOptions);
    },
    async selectByIndex(i: number) {
      return selectByIndex(i);
    },
    async search(q: string) {
      return search(q);
    },
  });

  return (extensions ? dropdown.extend(extensions) : dropdown) as Dropdown & {
    search(query: string): Promise<void>;
  } & T;
}

// Table component
export function createTableComponent<T extends object = {}>(
  page: Page,
  root: Locator,
  options: TableComponentOptions = {},
  extensions?: T,
): TableComponent & T {
  const base = createComponent(page, root, options);
  const headerSelector = options.headerSelector || "th";
  const rowSelector = options.bodyRowSelector || options.rowSelector || "tr";
  const cellSelector = options.cellSelector || "td";

  function headers() {
    return root.locator(headerSelector);
  }

  function rows() {
    return root.locator(rowSelector);
  }

  function row(index: number) {
    return rows().nth(index);
  }

  function cell(rowIndex: number, colIndex: number) {
    return row(rowIndex).locator(`${cellSelector}`).nth(colIndex);
  }

  async function getHeaders() {
    const count = await headers().count();
    const out: string[] = [];
    for (let i = 0; i < count; i++) {
      out.push((await headers().nth(i).textContent()) || "");
    }
    return out;
  }

  async function extractRowData(index: number) {
    const r = row(index);
    const cells = r.locator(cellSelector);
    const count = await cells.count();
    const result: string[] = [];
    for (let i = 0; i < count; i++) {
      result.push((await cells.nth(i).textContent()) || "");
    }
    return result;
  }

  function findRowByCellText(text: string, matchOptions?: ComponentTextMatchOptions) {
    if (isExact(matchOptions)) {
      // A row with a cell whose whole text equals `text`, not merely a row containing it.
      const exactCell = page.locator(cellSelector).filter({ hasText: exactTextPattern(text) });
      return rows().filter({ has: exactCell });
    }
    const sel = `${anyOf(rowSelector)}:has-text("${escapeForHasText(text)}")`;
    return root.locator(sel);
  }

  async function selectRow(index: number) {
    await row(index).click();
  }

  const table = base.extend({
    async getHeaders() {
      return getHeaders();
    },
    getRows() {
      return rows();
    },
    getRow(i: number) {
      return row(i);
    },
    getCell(r: number, c: number) {
      return cell(r, c);
    },
    async extractRowData(i: number) {
      return extractRowData(i);
    },
    findRowByCellText(text: string, matchOptions?: ComponentTextMatchOptions) {
      return findRowByCellText(text, matchOptions);
    },
    async selectRow(i: number) {
      return selectRow(i);
    },
  });

  return (extensions ? table.extend(extensions) : table) as TableComponent & T;
}

// DatePicker component
export function createDatePicker<T extends object = {}>(
  page: Page,
  root: Locator,
  options: DatePickerOptions = {},
  extensions?: T,
): DatePicker & T {
  const base = createComponent(page, root, options);
  const inputSelector = options.inputSelector || 'input[type="date"], input.date-input';
  const calendarButtonSelector = options.calendarButtonSelector || 'button[aria-haspopup="dialog"], .calendar-button';
  const dayCellSelector = options.dayCellSelector || "td, .day";
  const calendarSelector =
    options.calendarSelector ||
    '[role="dialog"], [role="grid"], .calendar, .datepicker, .ui-datepicker, .flatpickr-calendar, .react-datepicker';
  // Day cells that belong to the previous/next month or cannot be picked.
  const outsideDayFilter =
    ':not(.outside):not(.other-month):not(.prev-month):not(.next-month):not(.old):not(.new):not([aria-disabled="true"])';

  function input() {
    return root.locator(inputSelector).first();
  }

  async function openCalendar() {
    const btn = root.locator(calendarButtonSelector);
    if ((await btn.count()) > 0) {
      await btn.first().click();
    } else {
      await input().click();
    }
  }

  /**
   * The visible calendar that belongs to this picker, or null when none is open.
   * `owned` is false when it was only found page-wide (a portalled popup), which is a guess.
   */
  async function calendar(): Promise<{ cal: Locator; owned: boolean } | null> {
    const visibleSel = `${anyOf(calendarSelector)}:visible`;
    const inRoot = root.locator(visibleSel);
    if ((await inRoot.count()) > 0) return { cal: inRoot.first(), owned: true };
    const id = (await controlledId(root.locator(calendarButtonSelector).first())) ?? (await controlledId(input()));
    if (id) {
      const controlled = page.locator(`${idSelector(id)}:visible`);
      if ((await controlled.count()) > 0) return { cal: controlled.first(), owned: true };
    }
    // Popups are usually appended to the end of <body>, after any data grid on the page.
    const onPage = page.locator(visibleSel);
    if ((await onPage.count()) > 0) return { cal: onPage.last(), owned: false };
    return null;
  }

  /** True when the calendar's text names the target month and year (English or the default locale). */
  async function showsMonth(cal: Locator, year: number, month: number) {
    const text = ((await cal.textContent()) || "").toLowerCase();
    if (!text.includes(String(year))) return false;
    const day = new Date(year, month - 1, 1);
    const names = new Set<string>();
    for (const locale of ["en-US", undefined]) {
      for (const style of ["long", "short"] as const) {
        names.add(day.toLocaleString(locale, { month: style }).toLowerCase());
      }
    }
    return Array.from(names).some((name) => name && text.includes(name));
  }

  async function findDayCell(cal: Locator, owned: boolean, d: string): Promise<Locator | null> {
    const v = escapeForHasText(d);
    // 1. A full-date match: data-date, aria-label containing the date, or (only in a calendar
    //    known to belong to this picker) the date as cell text, which a data table could also hold.
    const selectors = [`[data-date="${v}"]:visible`, `[aria-label*="${v}"]:visible`];
    if (owned) selectors.push(`${anyOf(dayCellSelector)}:visible:has-text("${v}")`);
    for (const sel of selectors) {
      const hit = cal.locator(sel);
      if ((await hit.count()) > 0) return hit.first();
    }
    // 2. The day number, but only when the calendar shows the requested month,
    //    so day 15 of another month is never clicked.
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
    if (!m || !(await showsMonth(cal, Number(m[1]), Number(m[2])))) return null;
    const dayText = String(Number(m[3]));
    const cells = cal.locator(`${anyOf(dayCellSelector)}${outsideDayFilter}:visible`);
    const texts = (await cells.allTextContents()).map((t) => t.trim());
    const index = texts.indexOf(dayText);
    return index === -1 ? null : cells.nth(index);
  }

  async function selectDate(date: string | Date) {
    const d = date instanceof Date ? toLocalDateString(date) : String(date);
    const found = await calendar();
    const cell = found ? await findDayCell(found.cal, found.owned, d) : null;
    if (cell) {
      await cell.click();
    } else {
      // No open calendar or no matching day: set the value directly.
      await input().fill(d);
    }
  }

  async function setDate(value: string) {
    await input().fill(value);
  }

  async function getValue() {
    return (await input().inputValue()) || "";
  }

  async function clear() {
    await input().fill("");
  }

  const datePicker = base.extend({
    async openCalendar() {
      return openCalendar();
    },
    async selectDate(v: string | Date) {
      return selectDate(v);
    },
    async setDate(v: string) {
      return setDate(v);
    },
    async getValue() {
      return getValue();
    },
    async clear() {
      return clear();
    },
  });

  return (extensions ? datePicker.extend(extensions) : datePicker) as DatePicker & T;
}

// Tabs component
export function createTabs<T extends object = {}>(
  page: Page,
  root: Locator,
  options: TabsOptions = {},
  extensions?: T,
): Tabs & T {
  const base = createComponent(page, root, options);
  const tabSelector = options.tabSelector || 'button[role="tab"], .tab';
  const panelSelector = options.panelSelector || '[role="tabpanel"], .tab-panel';

  function tabs() {
    return root.locator(tabSelector);
  }

  function tabByText(text: string, matchOptions?: ComponentTextMatchOptions) {
    if (isExact(matchOptions)) return tabs().filter({ hasText: exactTextPattern(text) });
    return root.locator(`${anyOf(tabSelector)}:has-text("${escapeForHasText(text)}")`);
  }

  async function selectTab(index: number) {
    await tabs().nth(index).click();
  }

  async function selectTabByText(text: string, matchOptions?: ComponentTextMatchOptions) {
    const t = tabByText(text, matchOptions);
    if ((await t.count()) === 0) throw new Error(`Tab not found: ${text}`);
    await t.first().click();
  }

  function activeTab() {
    const tab = anyOf(tabSelector);
    return root.locator(`${tab}[aria-selected="true"], ${tab}.active`).first();
  }

  async function activePanel() {
    // The panel named by the active tab's aria-controls, else the visible panel in the root.
    const id = await controlledId(activeTab());
    if (id) {
      const byId = page.locator(idSelector(id));
      if ((await byId.count()) > 0) return byId.first();
    }
    return root.locator(`${anyOf(panelSelector)}:visible`).first();
  }

  const tabsComp = base.extend({
    async selectTab(i: number) {
      return selectTab(i);
    },
    async selectTabByText(text: string, matchOptions?: ComponentTextMatchOptions) {
      return selectTabByText(text, matchOptions);
    },
    getActiveTab() {
      return activeTab();
    },
    getTabs() {
      return tabs();
    },
    async getActivePanel() {
      return activePanel();
    },
  });

  return (extensions ? tabsComp.extend(extensions) : tabsComp) as Tabs & T;
}

// Pagination component
export function createPagination<T extends object = {}>(
  page: Page,
  root: Locator,
  options: PaginationOptions = {},
  extensions?: T,
): Pagination & T {
  const base = createComponent(page, root, options);
  const nextSelector = options.nextSelector || '.next, [aria-label="next"]';
  const prevSelector = options.prevSelector || '.prev, [aria-label="previous"]';
  const pageSelector = options.pageSelector || "a.page, button.page";
  const currentSelector = options.currentSelector || '.active, [aria-current="page"], [aria-current="true"]';

  async function next() {
    await root.locator(nextSelector).first().click();
  }

  async function prev() {
    await root.locator(prevSelector).first().click();
  }

  async function goTo(pageNumber: number) {
    // Match the number exactly: a substring match would let 1 pick 10-19.
    // Exact text first, then the number as a whole token (e.g. "Page 1" with screen-reader text).
    const items = root.locator(pageSelector);
    const texts = (await items.allTextContents()).map((t) => t.replace(/\s+/g, " ").trim());
    const wanted = String(pageNumber);
    let index = texts.indexOf(wanted);
    if (index === -1) {
      const token = new RegExp(`(^|[^0-9])${wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^0-9]|$)`);
      index = texts.findIndex((t) => token.test(t));
    }
    if (index === -1) throw new Error(`Page ${pageNumber} not found`);
    await items.nth(index).click();
  }

  async function getCurrentPage() {
    // The current marker usually sits on the page element itself (`a.page.active`);
    // markup that nests it inside the page element is still supported.
    const pageSel = anyOf(pageSelector);
    const currentSel = anyOf(currentSelector);
    const t = root.locator(`${pageSel}${currentSel}, ${pageSel}:has(${currentSel})`);
    if ((await t.count()) === 0) return null;
    const text = ((await t.first().textContent()) || "").trim();
    if (!text) return null;
    const num = Number(text);
    return Number.isFinite(num) ? num : null;
  }

  async function totalPages() {
    const items = root.locator(pageSelector);
    const count = await items.count();
    return count || null;
  }

  const pagination = base.extend({
    async next() {
      return next();
    },
    async prev() {
      return prev();
    },
    async goTo(n: number) {
      return goTo(n);
    },
    async getCurrentPage() {
      return getCurrentPage();
    },
    async totalPages() {
      return totalPages();
    },
  });

  return (extensions ? pagination.extend(extensions) : pagination) as Pagination & T;
}

// Combobox whose dropdown items are a grid
export function createComboboxWithGrid<T extends object = {}>(
  page: Page,
  root: Locator,
  options: ComboboxWithGridOptions = {},
  extensions?: T,
): ComboboxWithGrid & T {
  const base = createComponent(page, root, options);
  const triggerSelector = options.triggerSelector || '[role="combobox"], input, button';
  const dropdownSelector = options.dropdownSelector || '[role="listbox"], .dropdown-panel, .menu';
  const gridSelector = options.gridSelector || '[role="grid"], table, .grid';
  const rowSelector = options.rowSelector || '[role="row"], tr, .row';
  const defaultCellSelector = options.cellSelector || '[role="gridcell"], td, .cell';
  const searchInputSelector =
    options.searchInputSelector ||
    'input[type="search"], input[aria-label*="search" i], input[placeholder*="search" i]';

  function trigger() {
    return root.locator(triggerSelector).first();
  }

  const panels = createPanelResolver(page, root, trigger, dropdownSelector, options.panel);
  // Set when the controlled element (aria-controls) is itself the grid.
  let panelIsGrid = false;

  async function resolvePanel() {
    const resolved = await panels.resolve();
    panelIsGrid = (await resolved.panel.count()) > 0 && (await isGridItself(resolved.panel));
    return resolved;
  }

  async function isGridItself(panel: Locator) {
    const id = await panel.getAttribute("id");
    if (!id) return false;
    return (await page.locator(`${idSelector(id)}${anyOf(gridSelector)}`).count()) > 0;
  }

  function grid() {
    const { panel } = panels.current();
    return panelIsGrid ? panel : panel.locator(gridSelector).first();
  }

  async function open() {
    if (options.openOnFocus) {
      const t = trigger();
      if (typeof (t as any).focus === "function") {
        await (t as any).focus();
      } else {
        await root.focus();
      }
    } else {
      await trigger().click();
    }
    const { visible } = await resolvePanel();
    await visible.waitFor({
      state: "visible",
      timeout: componentTimeout(options),
    });
  }

  async function close() {
    await page.keyboard.press("Escape");
  }

  async function isOpen() {
    return panels.isShown(await resolvePanel());
  }

  async function toggle() {
    if (await isOpen()) {
      await close();
    } else {
      await open();
    }
  }

  async function search(query: string) {
    const input = root.locator(searchInputSelector).first();
    if ((await input.count()) === 0) {
      throw new Error("Search input not found in combobox root");
    }
    await input.fill(query);
    await page.waitForTimeout(100);
  }

  function getRows() {
    return grid().locator(rowSelector);
  }

  function getRow(index: number) {
    return getRows().nth(index);
  }

  function getCell(rowIndex: number, cellSelector?: string) {
    return getRow(rowIndex)
      .locator(cellSelector || defaultCellSelector)
      .first();
  }

  async function selectRow(index: number) {
    await resolvePanel();
    await getRow(index).click();
  }

  async function selectRowByCellText(cellSelector: string, text: string, matchOptions?: ComponentTextMatchOptions) {
    await resolvePanel();
    let row: Locator;
    if (isExact(matchOptions)) {
      const exactCell = page.locator(cellSelector).filter({ hasText: exactTextPattern(text) });
      row = grid().locator(rowSelector).filter({ has: exactCell }).first();
    } else {
      const escaped = escapeForHasText(text);
      row = grid()
        .locator(`${anyOf(rowSelector)}:has(${anyOf(cellSelector)}:has-text("${escaped}"))`)
        .first();
    }
    if ((await row.count()) === 0) {
      throw new Error(`No grid row found with cell text: ${text}`);
    }
    await row.click();
  }

  const combo = base.extend({
    async open() {
      return open();
    },
    async close() {
      return close();
    },
    async isOpen() {
      return isOpen();
    },
    async toggle() {
      return toggle();
    },
    async search(q: string) {
      return search(q);
    },
    getRows() {
      return getRows();
    },
    getRow(i: number) {
      return getRow(i);
    },
    getCell(rowIndex: number, cellSelector?: string) {
      return getCell(rowIndex, cellSelector);
    },
    async selectRow(i: number) {
      return selectRow(i);
    },
    async selectRowByCellText(cellSelector: string, text: string, matchOptions?: ComponentTextMatchOptions) {
      return selectRowByCellText(cellSelector, text, matchOptions);
    },
  });

  return (extensions ? combo.extend(extensions) : combo) as ComboboxWithGrid & T;
}

// Text input component
export function createTextInput<T extends object = {}>(
  page: Page,
  root: Locator,
  options: TextInputOptions = {},
  extensions?: T,
): TextInput & T {
  const base = createComponent(page, root, options);
  const inputSelector = options.inputSelector || 'input, textarea, [contenteditable="true"]';

  function input() {
    return root.locator(inputSelector).first();
  }

  async function fill(value: string) {
    await input().fill(value);
  }

  async function clear() {
    await input().fill("");
  }

  async function getValue() {
    // inputValue() only works on <input>/<textarea>/<select>; contenteditable
    // elements (matched by the default selector) fall back to textContent.
    const el = input();
    try {
      return (await el.inputValue()) || "";
    } catch (error) {
      // Other failures (timeout, missing element) are rethrown; count() first so a missing
      // element does not wait a second time in evaluate().
      if ((await el.count()) === 0) throw error;
      const usesText = await el.evaluate(
        (node) => (node as HTMLElement).isContentEditable || !node.matches("input, textarea, select"),
      );
      if (!usesText) throw error;
      return (await el.textContent()) || "";
    }
  }

  async function focus() {
    const el: any = input();
    if (typeof el.focus === "function") {
      await el.focus();
    } else {
      await root.focus();
    }
  }

  async function press(key: string) {
    await input().press(key);
  }

  const textInput = base.extend({
    getInput() {
      return input();
    },
    async fill(value: string) {
      return fill(value);
    },
    async clear() {
      return clear();
    },
    async getValue() {
      return getValue();
    },
    async focus() {
      return focus();
    },
    async press(key: string) {
      return press(key);
    },
  });

  return (extensions ? textInput.extend(extensions) : textInput) as TextInput & T;
}

// Checkbox component
export function createCheckbox<T extends object = {}>(
  page: Page,
  root: Locator,
  options: CheckboxOptions = {},
  extensions?: T,
): Checkbox & T {
  const base = createComponent(page, root, options);
  const checkboxSelector = options.checkboxSelector || 'input[type="checkbox"], [role="checkbox"]';

  function checkbox() {
    return root.locator(checkboxSelector).first();
  }

  async function setChecked(value: boolean) {
    const el: any = checkbox();
    if (typeof el.setChecked === "function") {
      await el.setChecked(value);
      return;
    }
    const current = await isChecked();
    if (current !== value) {
      await checkbox().click();
    }
  }

  async function isChecked() {
    const el: any = checkbox();
    if (typeof el.isChecked === "function") {
      return await el.isChecked();
    }
    // role=checkbox fallback
    const aria = (await checkbox().getAttribute?.("aria-checked")) || "";
    return aria === "true";
  }

  async function toggle() {
    await checkbox().click();
  }

  const cb = base.extend({
    getCheckbox() {
      return checkbox();
    },
    async check() {
      return setChecked(true);
    },
    async uncheck() {
      return setChecked(false);
    },
    async toggle() {
      return toggle();
    },
    async isChecked() {
      return isChecked();
    },
  });

  return (extensions ? cb.extend(extensions) : cb) as Checkbox & T;
}

// Radio group component
export function createRadioGroup<T extends object = {}>(
  page: Page,
  root: Locator,
  options: RadioGroupOptions = {},
  extensions?: T,
): RadioGroup & T {
  const base = createComponent(page, root, options);
  const radioSelector = options.radioSelector || 'input[type="radio"], [role="radio"]';

  function radios() {
    return root.locator(radioSelector);
  }

  async function selectByValue(value: string) {
    const r = root.locator(`${anyOf(radioSelector)}[value="${escapeForHasText(value)}"]`).first();
    if ((await r.count()) === 0) throw new Error(`Radio not found with value: ${value}`);
    await r.click();
  }

  async function selectByLabelText(text: string, matchOptions?: ComponentTextMatchOptions) {
    const label = (
      isExact(matchOptions)
        ? root.locator("label").filter({ hasText: exactTextPattern(text) })
        : root.locator(`label:has-text("${escapeForHasText(text)}")`)
    ).first();
    if ((await label.count()) === 0) throw new Error(`Radio label not found: ${text}`);
    await label.click();
  }

  const rg = base.extend({
    getRadios() {
      return radios();
    },
    async selectByValue(value: string) {
      return selectByValue(value);
    },
    async selectByLabelText(text: string, matchOptions?: ComponentTextMatchOptions) {
      return selectByLabelText(text, matchOptions);
    },
  });

  return (extensions ? rg.extend(extensions) : rg) as RadioGroup & T;
}

// Alert / Toast component
export function createAlert<T extends object = {}>(
  page: Page,
  root: Locator,
  options: AlertOptions = {},
  extensions?: T,
): Alert & T {
  const base = createComponent(page, root, options);
  const messageSelector = options.messageSelector || '.message, [role="alert"], [role="status"]';
  const closeSelector = options.closeSelector || 'button[aria-label="close"], .close, .dismiss';

  async function getText() {
    const el = root.locator(messageSelector).first();
    // When nothing inside matches, the root is usually the alert itself (`<div role="alert">`).
    if ((await el.count()) === 0) return textOrEmpty(root);
    return (await el.textContent()) || "";
  }

  async function close() {
    const btn = root.locator(closeSelector).first();
    if ((await btn.count()) > 0) {
      await btn.click();
    } else {
      await page.keyboard.press("Escape");
    }
  }

  const alert = base.extend({
    async getText() {
      return getText();
    },
    async close() {
      return close();
    },
  });

  return (extensions ? alert.extend(extensions) : alert) as Alert & T;
}

// Accordion component
export function createAccordion<T extends object = {}>(
  page: Page,
  root: Locator,
  options: AccordionOptions = {},
  extensions?: T,
): Accordion & T {
  const base = createComponent(page, root, options);
  const headerSelector = options.headerSelector || '[role="button"], button, .accordion-header';
  const panelSelector = options.panelSelector || '.accordion-panel, [role="region"], .panel';

  function header() {
    return root.locator(headerSelector).first();
  }

  function panel() {
    return root.locator(panelSelector).first();
  }

  async function isExpanded() {
    const h: any = header();
    if (typeof h.getAttribute === "function") {
      const aria = (await h.getAttribute("aria-expanded")) || "";
      if (aria) return aria === "true";
    }
    // fallback: is the panel visible right now? Waiting here would make expand()
    // on a collapsed accordion stall for the whole timeout before clicking.
    return panel().isVisible();
  }

  async function expand() {
    if (!(await isExpanded())) await header().click();
  }

  async function collapse() {
    if (await isExpanded()) await header().click();
  }

  async function toggle() {
    await header().click();
  }

  const acc = base.extend({
    getHeader() {
      return header();
    },
    getPanel() {
      return panel();
    },
    async isExpanded() {
      return isExpanded();
    },
    async expand() {
      return expand();
    },
    async collapse() {
      return collapse();
    },
    async toggle() {
      return toggle();
    },
  });

  return (extensions ? acc.extend(extensions) : acc) as Accordion & T;
}
