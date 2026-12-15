# Page Objects

The `page-objects` module provides utilities and patterns for creating maintainable page object models in Playwright tests.

## Overview

Page objects help organize your test code by encapsulating page-specific functionality and selectors. This module provides base classes and utilities to make page object creation more efficient and consistent.

## Key Features

- **Factory-based page objects** - Plain objects (no inheritance required)
- **Navigation + waiting helpers** - `navigate()`, `waitForReady()`, `reload()`, etc.
- **Safe interactions** - `safeClick()`, `safeFill()`, `fillForm()`
- **Utilities** - screenshots, network waits, accessibility checks, retries
- **Composable extensions** - add your own methods/fields via `.extend()`

## Basic Usage

```typescript
import { createPageObject } from "playwright-tools";

export function createLoginPage(page: import("@playwright/test").Page) {
  const p = createPageObject(page, "/login", {
    defaultTimeout: 10_000,
  });

  return p.extend({
    async login(username: string, password: string) {
      await p.navigate();
      await p.waitForReady();

      await p.safeFill(p.getByTestId("username"), username);
      await p.safeFill(p.getByTestId("password"), password);
      await p.safeClick(p.getByTestId("login-button"));
    },

    errorMessage() {
      return p.locator(".error-message");
    },
  });
}
```

## Composing components into a page object

If you use the `components` factories (e.g. `createTextInput`, `createDropdown`, etc.) you can attach them to a page object in a consistent way.

### Option A: add a `components` property (recommended)

```ts
import { createPageObject, withComponents, createTextInput, createCheckbox } from "playwright-tools";

export function createSettingsPage(page: import("@playwright/test").Page) {
  const p = createPageObject(page, "/settings");

  return withComponents(p, (po) => ({
    email: createTextInput(po.page, po.getByTestId("email")),
    marketingOptIn: createCheckbox(po.page, po.getByTestId("marketing")),
  }));
}

// usage
// const settings = createSettingsPage(page)
// await settings.components.email.fill("user@example.com")
// await settings.components.marketingOptIn.check()
```

### Option B: one-shot factory

```ts
import { createPageObjectWithComponents, createTextInput } from "playwright-tools";

const p = createPageObjectWithComponents(page, "/login", {}, (po) => ({
  username: createTextInput(po.page, po.getByLabel("Username")),
  password: createTextInput(po.page, po.getByLabel("Password")),
}));

await p.components.username.fill("john.doe");
```

### Lazy components

If you want components created only when first used:

```ts
import { withComponents } from "playwright-tools";

const p = withComponents(
  createPageObject(page, "/whatever"),
  (po) => ({
    // ...create components here
  }),
  { lazy: true },
);
```

## Typing page objects: `PageObject`

`PageObject` is the type `createPageObject` returns. Use it for variables, parameters and fixtures; `withComponents` and `ComponentsFactory` accept it.

```ts
import { createPageObject, type PageObject } from "playwright-tools";

function loginAs(po: PageObject, user: string) {
  return po.safeFill(po.getByLabel("Username"), user);
}
```

The `getBy*` methods (`getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`, `getByAltText`, `getByTitle`) now have a first signature typed like Playwright's own `Page` methods, so your editor completes roles and options. The old loose signature is still there, so code that compiled before still compiles.

## Timeouts

Methods that wait use, in this order: the `timeout` you pass to the call, the page object's `defaultTimeout` option, then the library default. The library default is 30000 ms; change it once with `configureTools`:

```ts
import { configureTools } from "playwright-tools";

configureTools({ defaultTimeout: 10_000 });
```

The default is read on every call, so `configureTools` also applies to page objects created before it ran.

## Navigation and measuring

`navigate()` returns nothing, unless the page object was created with `enablePerformanceMonitoring: true`; then it returns `{ result, duration, name }`. When you always want the measurement, call `measureNavigate()`. It takes the same options and always returns `{ result, duration, name }`.

```ts
const { duration } = await p.measureNavigate({ waitUntil: "load" });
```

## Destructuring and replacing methods

Methods can be destructured or passed as callbacks:

```ts
const { reload, cleanup, getByRole } = createPageObject(page, "/settings");
await reload();
```

Methods that call other methods go through the page object, so a method you replace is used everywhere. For example, after `p.extend({ waitForReady: myWait })` (or `p.waitForReady = myWait`), `reload()`, `goBack()`, `goForward()` and `refresh()` all call `myWait`. `measurePageLoad()` likewise measures a replaced `navigate()`.

## Wrapper options

The page-object wrappers accept the same options as the helpers they call:

| Method                                                             | Options                                                                                                                                                                                                 |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `safeClick(locator, options)` / `safeFill(locator, text, options)` | Everything `safeClick` / `safeFill` take (`timeout`, `force`, `noWaitAfter`, `trial`, `catchErrors`, `onError`), plus `retries`. With `catchErrors: true` a failure returns `false` and is not retried. |
| `handleDialog(action, options)`                                    | `accept`, `promptText`, `expectedMessage` (string for an exact match, or RegExp), `timeout` (default 100 ms after the action), `requireDialog`.                                                         |
| `waitForNetworkRequest(urlPattern, options)`                       | `urlPattern` can be a string or a RegExp; `method`, `status`, `timeout`.                                                                                                                                |

## Cleanup

`cleanup()` waits for the `networkidle` load state, then clears `localStorage` if you passed `baseUrl` in the page object's options. Pass options to choose either step:

```ts
await p.cleanup({ clearStorage: true, waitForNetworkIdle: false });
```

| Option               | Default                                             |
| -------------------- | --------------------------------------------------- |
| `clearStorage`       | `true` when `options.baseUrl` was set, else `false` |
| `waitForNetworkIdle` | `true`                                              |

## Deprecated methods

These still work as before and will be removed in 1.0.

| Deprecated                           | Why                                                                                                                                            | Use instead                                           |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `first()`, `last()`, `nth(i)`        | They match every `:first-child` / `:last-child` / `:nth-child()` element in the whole document, not the first, last or nth match of a locator. | `locator.first()`, `locator.last()`, `locator.nth(i)` |
| `waitForSelector(selector, timeout)` | Returns an `ElementHandle`, which Playwright discourages.                                                                                      | `p.locator(selector).waitFor({ timeout })`            |

## Best Practices

- Keep page objects focused on a single page or component
- Use descriptive method names that reflect user actions
- Centralize all selectors at the top of the class
- Include validation methods for page state verification
- Avoid assertions in page objects - return data for test assertions

## Related Modules

- [Element Interactions](./interactions.md) - For safe element interactions
- [Element Queries](./element-queries.md) - For element existence checks
- [Waiting](./waiting.md) - For smart waiting strategies
