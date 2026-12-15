# Components: Factory Pattern

This library includes a small component factory pattern to create composable, test-friendly component objects similar to `createPageObject`.

## Goals

- Keep things composable and functional (factory-based) — avoid deep OOP inheritance.
- Provide a minimal base (`createComponent`) with helpers and let concrete factories compose/extend it.
- Make it easy to encapsulate complex widgets (e.g., combobox whose dropdown contains a grid).

## Example

This pattern is designed to be:

- **Composable**: factories return plain objects; no inheritance hierarchy.
- **Destructurable-safe**: methods avoid relying on `this`.
- **Extensible**: every component has `.extend()` and most factories also accept an optional `extensions` object.

### Base factory

```ts
import { createComponent } from "playwright-tools";

const comp = createComponent(page, page.locator("#root"));

await comp.waitForReady();
const appeared = await comp.waitForVisible(); // waits, then true/false

// Extend ad-hoc
const withHelpers = comp.extend({
  async screenshot(name: string) {
    await comp.root.screenshot({ path: `${name}.png` });
  },
});
```

`waitForVisible(timeout?)` waits up to the timeout for the root to become visible and resolves `true`, or `false` when it does not; it never throws on timeout. `isVisible(timeout?)` does exactly the same (it waits too, unlike Playwright's `locator.isVisible()`). For the current state without waiting, use `comp.root.isVisible()`.

### Timeouts

Every component's waits (`waitForReady`, `waitForVisible`/`isVisible`, a dropdown or combobox waiting for its panel in `open()`) use, in this order:

1. `options.timeout`;
2. `options.defaultTimeout` (older name, still supported);
3. the library-wide default: 30000 ms, or whatever you set with `configureTools`.

```ts
import { configureTools, createModal } from "playwright-tools";

configureTools({ defaultTimeout: 10_000 }); // all components (and other helpers) now wait 10 s by default

const modal = createModal(page, page.locator(".modal"), { timeout: 2_000 }); // this one waits 2 s
```

The library-wide default is read when a method runs, not when the component is created. A timeout passed to a method (`waitForReady(500)`) always wins.

## Included component factories

All factories follow the same signature:

```ts
createX(page, rootLocator, options?, extensions?)
```

Where `extensions` is a plain object merged into the returned component. The return type includes the extensions' members (for example `Modal & T`).

### Exact text matching

Methods that find an element by its text match a case-insensitive substring by default, so `"Apple"` also matches `"Pineapple"`. Pass `{ exact: true }` to require the element's whole text, trimmed, to equal the given text (case-sensitive):

| Method                         | Exact call                                                                                                     |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `dropdown.selectByText`        | `selectByText("Apple", { exact: true })`                                                                       |
| `tabs.selectTabByText`         | `selectTabByText("Apple", { exact: true })`                                                                    |
| `table.findRowByCellText`      | `findRowByCellText("Apple", { exact: true })`: rows with a cell (`cellSelector`) whose text is exactly "Apple" |
| `combobox.selectRowByCellText` | `selectRowByCellText("td", "Apple", { exact: true })`                                                          |
| `radioGroup.selectByLabelText` | `selectByLabelText("Apple", { exact: true })`                                                                  |

### Deprecated options

These options were never used; they are kept so existing code still compiles, and setting them has no effect:

- `ComponentOptions.selector`: pass the root locator instead.
- `ComponentOptions.enableAccessibilityChecks`: use `checkAccessibility` or `createPageObject({ enableAccessibilityChecks })`.
- `DropdownOptions.searchable`, `ComboboxWithGridOptions.searchable`: `search()` is always available; set `searchInputSelector`.
- `TableComponentOptions.includeHeaders`: use `bodyRowSelector: "tbody tr"` to leave out the header row.

### Modal / dialog

```ts
import { createModal } from "playwright-tools";

const modal = createModal(page, page.locator(".modal"), {
  titleSelector: "h2",
  confirmSelector: "button:has-text('Save')",
});

await modal.waitForVisible(); // wait for it to appear
await modal.isOpen(); // current state, no waiting
await modal.confirm();
```

### Dropdown (simple)

```ts
import { createDropdown } from "playwright-tools";

const dd = createDropdown(page, page.locator(".user-menu"), {
  panelSelector: "[role=menu]",
  optionSelector: "[role=menuitem]",
});

await dd.open();
await dd.selectByText("Sign out");
await dd.selectByText("Apple", { exact: true }); // not "Pineapple"
```

The panel is found through the trigger's `aria-controls`/`aria-owns`, then a `panelSelector` match inside the root, then a visible `panelSelector` match on the page. When you already have the panel, pass it as `panel` and that lookup is skipped:

```ts
const dd = createDropdown(page, page.locator(".user-menu"), {
  panel: page.locator("#user-menu-popup"),
  searchInputSelector: "input.filter", // used by search(); default: input[type="search"], input[placeholder], input[aria-label*="search"]
});
```

### Table

```ts
import { createTableComponent } from "playwright-tools";

const table = createTableComponent(page, page.locator("table"));

const headers = await table.getHeaders();
const firstRow = await table.extractRowData(0);
await table.selectRow(1);
```

By default rows are every `tr` (or `rowSelector`), so in a table with a `<thead>` row index 0 is the header row. Set `bodyRowSelector: "tbody tr"` to skip it; `getRows`, `getRow`, `getCell`, `extractRowData`, `findRowByCellText` and `selectRow` then count data rows only. `bodyRowSelector` takes precedence over `rowSelector`.

```ts
const table = createTableComponent(page, page.locator("table"), { bodyRowSelector: "tbody tr" });
const firstDataRow = await table.extractRowData(0);
const apple = table.findRowByCellText("Apple", { exact: true });
```

### Date picker

```ts
import { createDatePicker } from "playwright-tools";

const date = createDatePicker(page, page.locator(".date-field"));
await date.openCalendar();
await date.selectDate("2026-01-17");
```

### Tabs

```ts
import { createTabs } from "playwright-tools";

const tabs = createTabs(page, page.locator(".tabs"));
await tabs.selectTabByText("Settings");
await tabs.selectTabByText("General", { exact: true });

const panel = await tabs.getActivePanel();
await expect(panel).toContainText("Notifications");
```

`getActivePanel()` returns the element named by the active tab's `aria-controls`, or else the first visible `panelSelector` match inside the root (default `[role="tabpanel"], .tab-panel`).

### Pagination

```ts
import { createPagination } from "playwright-tools";

const pager = createPagination(page, page.locator(".pagination"));
await pager.goTo(3);
const current = await pager.getCurrentPage();
```

### Text input

```ts
import { createTextInput } from "playwright-tools";

const email = createTextInput(page, page.locator("#email"), {
  inputSelector: "input",
});

await email.fill("user@example.com");
await email.press("Enter");
```

`getValue()` returns the value of an `<input>`, `<textarea>` or `<select>`, and the text of a contenteditable element.

### Checkbox

```ts
import { createCheckbox } from "playwright-tools";

const agree = createCheckbox(page, page.locator("#agree"));
await agree.check();
expect(await agree.isChecked()).toBe(true);
```

### Radio group

```ts
import { createRadioGroup } from "playwright-tools";

const shipping = createRadioGroup(page, page.locator(".shipping-method"));
await shipping.selectByLabelText("Express");
await shipping.selectByLabelText("Standard", { exact: true }); // not "Standard plus"
```

### Alert / toast

```ts
import { createAlert } from "playwright-tools";

const toast = createAlert(page, page.locator(".toast"), {
  closeSelector: "button[aria-label=close]",
});

expect(await toast.getText()).toContain("Saved");
await toast.close();
```

### Accordion

```ts
import { createAccordion } from "playwright-tools";

const acc = createAccordion(page, page.locator(".accordion"));
await acc.expand();
expect(await acc.isExpanded()).toBe(true);
```

## Advanced: combobox with grid

Some apps implement “comboboxes” whose dropdown contains a grid/table.
`createComboboxWithGrid` gives you helpers to open/close, search, and select rows.

```ts
import { createComboboxWithGrid } from "playwright-tools";

const combo = createComboboxWithGrid(page, page.locator(".customer-picker"), {
  triggerSelector: "[role=combobox]",
  dropdownSelector: ".dropdown-panel",
  gridSelector: "table",
  rowSelector: "tbody tr",
  cellSelector: "td",
  searchInputSelector: "input[type=search]",
});

await combo.open();
await combo.search("Acme");
await combo.selectRowByCellText("td:nth-child(1)", "Acme Corp");
await combo.selectRowByCellText("td:nth-child(1)", "Acme", { exact: true }); // not "Acme Corp"
```

Like the dropdown, the combobox accepts `panel: Locator` to use a known panel instead of `dropdownSelector` and the trigger's `aria-controls`.

## Using components inside page objects

Components pair nicely with `createPageObject`. A common pattern is to attach them under a `components` property:

```ts
import { createPageObject, withComponents, createDropdown } from "playwright-tools";

const p = withComponents(createPageObject(page, "/account"), (po) => ({
  userMenu: createDropdown(po.page, po.getByTestId("user-menu")),
}));

await p.components.userMenu.open();
await p.components.userMenu.selectByText("Sign out");
```

See also: `docs/page-objects.md`.

## Extending components safely

You can extend any component either by:

1. Calling `.extend()` on the returned object
2. Passing `extensions` as the last argument to the factory

```ts
const pager = createPagination(
  page,
  page.locator(".pagination"),
  {},
  {
    async goToLast() {
      const total = await pager.totalPages();
      if (total) await pager.goTo(total);
    },
  },
);

await pager.goToLast();
```
