# Dialogs

The `dialogs` module provides utilities for handling browser dialogs, modals, and popup windows in Playwright tests.

## Overview

Modern web applications use various types of dialogs and modals for user interaction. This module provides reliable methods for handling browser alerts, confirms, prompts, custom modals, and popup windows.

## Key Features

- **Browser Dialog Handling** - Handle alert, confirm, and prompt dialogs
- **Modal Management** - Interact with custom modal dialogs
- **Popup Window Control** - Manage popup windows and tabs
- **Dialog State Validation** - Check dialog visibility and content
- **Automatic Dialog Handling** - Set up automatic responses

## Basic Usage

`handleDialog` runs an action that opens a browser dialog (alert, confirm, prompt), answers the dialog, and returns what it showed.

```typescript
import { expect } from "@playwright/test";
import { handleDialog } from "playwright-tools/dialogs";

// Confirm: accept it and check the message
const info = await handleDialog(
  page,
  () => page.getByRole("button", { name: "Delete" }).click(),
  { accept: true, expectedMessage: /Are you sure/ },
  expect,
);
// info: { type: "confirm", message: "Are you sure?", defaultValue: "" }

// Prompt: answer with text ("" is a valid answer)
await handleDialog(page, () => page.getByRole("button", { name: "Rename" }).click(), {
  promptText: "John Doe",
});

// Dismiss instead of accepting
await handleDialog(page, () => page.getByRole("button", { name: "Leave" }).click(), { accept: false });
```

### Options

| Option | Default | Description |
| --- | --- | --- |
| `accept` | `true` | Accept the dialog; `false` dismisses it |
| `promptText` | — | Text entered into a prompt before accepting it |
| `expectedMessage` | — | RegExp the message must match; checked with the `expect` you pass as the 4th argument |
| `timeout` | `100` | How long to wait for the dialog after the action resolves (ms). Raise it when the dialog opens asynchronously, e.g. after a fetch or `setTimeout` |
| `requireDialog` | `false` | Throw if no dialog appeared within `timeout`. With `false`, the call returns `null` |

The options type is exported as `DialogOptions`. `timeout` here is a short wait after the action, so it does not follow `configureTools({ defaultTimeout })`.

Since 0.2.0 the action may resolve to any value, so `() => page.evaluate(() => confirm("Sure?"))` works without wrapping.

The dialog is always answered, even when `expectedMessage` does not match, so the page is never left blocked. The failed match is thrown from `handleDialog` itself.

## Modal Dialog Management

```typescript
// Wait for modal to appear and interact
await waitForModal(page, '.confirmation-modal', {
  timeout: 5000
});

await page.locator('.modal .confirm-button').click();

// Close modal by clicking overlay or button
await closeModal(page, '.modal', {
  method: 'overlay' // or 'button', 'escape'
});
```

## Popup Window Handling

```typescript
// Handle popup windows
const [popup] = await Promise.all([
  page.waitForEvent('popup'),
  page.click('#open-popup')
]);

await popup.waitForLoadState();
console.log(`Popup URL: ${popup.url()}`);
await popup.close();
```

## Advanced Dialog Scenarios

```typescript
// Handle multiple dialogs in sequence
const dialogSequence = [
  { type: 'alert', action: 'accept' },
  { type: 'confirm', action: 'accept' },
  { type: 'prompt', action: 'accept', text: 'response' }
];

await handleDialogSequence(page, dialogSequence);

// Validate dialog content before handling
await validateAndHandleDialog(page, {
  expectedType: 'confirm',
  expectedMessage: /delete.*permanently/i,
  action: 'accept'
});
```

## Modal State Validation

```typescript
// Check if modal is open
const isModalOpen = await isModalVisible(page, '.modal');
console.log(`Modal is open: ${isModalOpen}`);

// Get modal content
const modalText = await getModalContent(page, '.modal');
expect(modalText).toContain('Important information');
```

## Best Practices

- Set up dialog event listeners early in your tests
- Validate dialog messages before accepting/dismissing
- Use specific selectors for custom modals
- Test both accepting and dismissing dialogs
- Handle unexpected dialogs gracefully
- Test modal accessibility (keyboard navigation, focus management)

## Related Modules

- [Element Interactions](./interactions.md) - For modal button interactions
- [Waiting](./waiting.md) - For waiting for dialogs to appear
- [Accessibility](./accessibility.md) - For modal accessibility testing