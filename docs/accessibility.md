# Accessibility

The `accessibility` module provides utilities for testing and validating accessibility features in your Playwright tests.

## Overview

Accessibility testing ensures your web applications are usable by everyone, including users with disabilities. This module helps automate accessibility checks and provides utilities for testing ARIA attributes, keyboard navigation, and screen reader compatibility.

## Key Features

- **ARIA Testing** - Validate ARIA attributes and roles
- **Keyboard Navigation** - Test keyboard accessibility
- **Screen Reader Support** - Check screen reader compatibility
- **Color Contrast** - Validate color contrast ratios
- **Focus Management** - Test focus behavior and order

## Basic Usage

```typescript
import { 
  checkAriaAttributes,
  testKeyboardNavigation,
  validateColorContrast,
  getFocusOrder 
} from "playwright-tools/accessibility";

// Check ARIA attributes
const ariaIssues = await checkAriaAttributes(page);
expect(ariaIssues).toHaveLength(0);

// Test keyboard navigation
await testKeyboardNavigation(page, {
  startElement: '.first-focusable',
  expectedOrder: ['.nav-item-1', '.nav-item-2', '.nav-item-3']
});

// Validate color contrast
const contrastIssues = await validateColorContrast(page);
expect(contrastIssues).toHaveLength(0);
```

## `checkAccessibility`

```typescript
import { checkAccessibility } from "playwright-tools";

const a11y = await checkAccessibility(page.getByRole('button', { name: 'Menu' }), {
  checkRole: true,        // adds `role`
  checkLabel: true,       // adds `accessibleName`
  checkDescription: true, // adds `accessibleDescription`
  checkExpanded: true,    // 0.2.0: adds `expanded`
});
// { role: 'button', accessibleName: 'Menu', accessibleDescription: null, focusable: true, expanded: false }
```

`focusable` is always returned. Since 0.2.0, `checkExpanded`, `checkPressed`, `checkChecked` and `checkSelected` add `expanded`, `pressed`, `checked` and `selected`:

- Native state wins: a checkbox or radio's `checked`, an `<option>`'s `selected`, a `<details>` element's `open`. Otherwise the matching `aria-*` attribute is read.
- `"mixed"` (and an indeterminate checkbox) reads as `false`. To check for it, use `expect(locator).toHaveAttribute('aria-checked', 'mixed')`.
- The key is left out when the element has no such state.

Without these options the result is the same as in 0.1.x. `checkFocusable` is deprecated: it never had an effect, because `focusable` is always returned.

The result type is `AccessibilityData`. Its `label` and `description` keys were never returned and are deprecated; use `accessibleName` and `accessibleDescription`.

## ARIA Testing

```typescript
// Check specific ARIA attributes
await checkAriaAttributes(page.locator('[role="button"]'), {
  requiredAttributes: ['aria-label', 'aria-describedby'],
  allowedRoles: ['button', 'link']
});

// Validate ARIA landmarks
const landmarks = await getAriaLandmarks(page);
expect(landmarks).toContain('main');
expect(landmarks).toContain('navigation');
```

## Keyboard Navigation

```typescript
// Test full keyboard navigation flow
await testKeyboardNavigation(page, {
  keys: ['Tab', 'Tab', 'Enter'],
  expectedFocus: '#submit-button'
});

// Get focus order for validation
const focusOrder = await getFocusOrder(page);
console.log('Focus order:', focusOrder);
```

## Best Practices

- Include accessibility tests in your regular test suite
- Test with both keyboard and screen reader navigation
- Validate ARIA attributes for dynamic content
- Check color contrast for all text elements
- Test focus management in single-page applications

## Related Modules

- [Element Queries](./element-queries.md) - For element state checking
- [Advanced Interactions](./advanced-interactions.md) - For keyboard interactions
- [Assertions](./assertions.md) - For accessibility assertions