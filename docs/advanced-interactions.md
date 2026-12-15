# Advanced Interactions

The `advanced-interactions` module provides utilities for complex user interactions like file uploads, drag & drop, and keyboard shortcuts.

## Overview

Beyond basic clicks and form filling, modern web applications require complex interactions. This module provides reliable methods for handling file uploads, drag and drop operations, keyboard shortcuts, and other advanced user interactions.

## Key Features

- **File Upload Handling** - Upload single and multiple files
- **Drag & Drop Operations** - Drag elements between containers
- **Keyboard Shortcuts** - Execute complex key combinations
- **Mouse Interactions** - Advanced mouse operations
- **Touch Gestures** - Mobile touch interactions

## Basic Usage

```typescript
import { 
  uploadFile,
  dragAndDrop,
  executeKeyboardShortcut,
  doubleClick,
  rightClick 
} from "playwright-tools/advanced-interactions";

// Upload files
await uploadFile(page.locator('#file-input'), 'path/to/file.pdf');

// Drag and drop
await dragAndDrop(
  page.locator('.draggable-item'),
  page.locator('.drop-zone')
);

// Execute keyboard shortcuts
await executeKeyboardShortcut(page, 'Control+S'); // Save
await executeKeyboardShortcut(page, 'Control+Shift+I'); // DevTools
```

## File Upload Operations

```typescript
// Single file upload
await uploadFile(page.locator('#file-input'), './documents/report.pdf');

// Multiple file upload
await uploadMultipleFiles(page.locator('#multi-file-input'), [
  './images/photo1.jpg',
  './images/photo2.jpg',
  './documents/document.pdf'
]);

// Upload with validation
await uploadFile(page.locator('#avatar-upload'), './avatar.png', {
  validateFileType: true,
  expectedTypes: ['image/png', 'image/jpeg']
});
```

### `handleFileUpload`

```typescript
await handleFileUpload(page.getByLabel('Upload files'), ['./docs/report.pdf'], {
  validateFileTypes: true,
  allowedTypes: ['.pdf', '.png'],
  maxFileSize: 5 * 1024 * 1024, // 0.2.0: bytes per file; a larger file throws before anything is uploaded
  waitForUpload: true,
  uploadTimeout: 60_000,
});
```

| Option | Default | Description |
| --- | --- | --- |
| `waitForUpload` | `false` | Wait for a common progress indicator to appear and disappear. Never throws |
| `uploadTimeout` | default timeout (30000) | How long to wait for the indicators to disappear (ms). The default follows `configureTools({ defaultTimeout })` |
| `validateFileTypes` / `allowedTypes` | — | Check extensions (case-insensitive, the dot is optional) |
| `maxFileSize` | — | *(0.2.0)* Maximum size of each file in bytes |

The options type is exported as `FileUploadOptions`.

## Drag & Drop

Prefer Playwright's built-in `source.dragTo(target)` when the page reacts to a plain drag. `dragAndDrop` is for pages that need several intermediate mouse moves (`steps`, default 5) or pauses between them (`delay`, default 100 ms).
`sourcePosition` and `targetPosition` (0.2.0) are points relative to the top-left corner of each element; without them the centers are used. The options type is exported as `DragDropOptions`.

```typescript
// Basic drag and drop
await dragAndDrop(
  page.locator('.source-element'),
  page.locator('.target-container')
);

// Drag with custom options
await dragAndDrop(
  page.locator('.draggable'),
  page.locator('.dropzone'),
  {
    sourcePosition: { x: 10, y: 10 },
    targetPosition: { x: 50, y: 50 },
    steps: 5
  }
);
```

## Keyboard Shortcuts

`pressKeyCombo(page, 'Control+A', { element, delay })` focuses `element`, holds the modifiers, presses the key and always releases the modifiers. Prefer Playwright's built-in `locator.press('Control+A')` or `page.keyboard.press('Control+A')` when you need no `delay` between the modifiers. The options type is exported as `KeyboardComboOptions`.

```typescript
// Common shortcuts
await executeKeyboardShortcut(page, 'Control+C'); // Copy
await executeKeyboardShortcut(page, 'Control+V'); // Paste
await executeKeyboardShortcut(page, 'Control+Z'); // Undo

// Complex key combinations
await executeKeyboardShortcut(page, 'Control+Shift+Alt+T');

// Platform-specific shortcuts
await executeKeyboardShortcut(page, 'Meta+Space', { platform: 'mac' });
```

## Mouse Interactions

```typescript
// Double click
await doubleClick(page.locator('.editable-cell'));

// Right click for context menu
await rightClick(page.locator('.context-menu-trigger'));

// Click and hold
await clickAndHold(page.locator('.draggable'), { duration: 2000 });
```

## Best Practices

- Test file uploads with various file types and sizes
- Validate drag and drop operations complete successfully
- Use platform-specific keyboard shortcuts when necessary
- Test advanced interactions across different browsers
- Handle timing-sensitive operations with appropriate waits

## Related Modules

- [Element Interactions](./interactions.md) - For basic interactions
- [Waiting](./waiting.md) - For timing-sensitive operations
- [Accessibility](./accessibility.md) - For keyboard accessibility testing