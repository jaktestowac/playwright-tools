import type { Locator } from "@playwright/test";

/**
 * Check accessibility properties of an element.
 * Validates ARIA attributes and accessibility-related properties.
 *
 * @param locator - The Playwright locator to check
 * @param options - Optional configuration object
 * @param options.checkRole - Whether to validate the ARIA role
 * @param options.checkLabel - Whether to validate accessible name/label
 * @param options.checkDescription - Whether to validate description
 * @returns Promise that resolves to accessibility information
 *
 * @example
 * ```typescript
 * const a11y = await checkAccessibility(page.getByRole('button'), {
 *   checkRole: true,
 *   checkLabel: true
 * });
 * expect(a11y.role).toBe('button');
 * expect(a11y.accessibleName).toBeTruthy();
 * ```
 */
export async function checkAccessibility(
  locator: Locator,
  options?: {
    checkRole?: boolean;
    checkLabel?: boolean;
    checkDescription?: boolean;
  },
) {
  const a11yInfo: Record<string, any> = {};

  if (options?.checkRole) {
    // An explicit role wins; otherwise the implicit role of the native element (<button> → "button")
    a11yInfo.role = (await locator.getAttribute("role")) || (await locator.evaluate(implicitRole));
  }

  if (options?.checkLabel) {
    a11yInfo.accessibleName = await locator.evaluate(computeAccessibleName);
  }

  if (options?.checkDescription) {
    a11yInfo.accessibleDescription = await locator.evaluate(computeAccessibleDescription);
  }

  // Check if element is focusable
  a11yInfo.focusable = await locator.evaluate(isFocusable);

  return a11yInfo;
}

// The functions below run in the browser via locator.evaluate, so each one must be
// self-contained (no references to other module-level code).

/** Implicit ARIA role of common native elements, or null. */
function implicitRole(el: Element): string | null {
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) return "heading";
  switch (tag) {
    case "button":
      return "button";
    case "a":
    case "area":
      return el.hasAttribute("href") ? "link" : null;
    case "input": {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (["button", "submit", "reset", "image"].includes(type)) return "button";
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "range") return "slider";
      if (type === "number") return "spinbutton";
      if (["text", "email", "tel", "url", "search", "password"].includes(type)) {
        if (el.hasAttribute("list")) return "combobox";
        return type === "search" ? "searchbox" : "textbox";
      }
      return null;
    }
    case "select": {
      const select = el as HTMLSelectElement;
      return select.multiple || select.size > 1 ? "listbox" : "combobox";
    }
    case "textarea":
      return "textbox";
    case "img":
      return el.getAttribute("alt") === "" ? "presentation" : "img";
    case "nav":
      return "navigation";
    case "main":
      return "main";
    case "aside":
      return "complementary";
    case "article":
      return "article";
    case "header":
    case "footer":
      // Only a page-level header/footer is a landmark
      if (el.closest("article, aside, main, nav, section")) return null;
      return tag === "header" ? "banner" : "contentinfo";
    case "ul":
    case "ol":
      return "list";
    case "li":
      return "listitem";
    case "table":
      return "table";
    case "tr":
      return "row";
    case "td":
      return "cell";
    case "th":
      return "columnheader";
    case "form":
      return "form";
    case "dialog":
      return "dialog";
    case "option":
      return "option";
    case "progress":
      return "progressbar";
    case "hr":
      return "separator";
    case "fieldset":
      return "group";
    default:
      return null;
  }
}

/**
 * Accessible name, following the main steps of the accname algorithm: aria-labelledby (resolved
 * to the referenced text), aria-label, <label for>/wrapping <label>, alt, button value,
 * content, title, placeholder.
 */
function computeAccessibleName(el: Element): string {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const isFormField = (node: Element) => ["INPUT", "SELECT", "TEXTAREA"].includes(node.tagName);

  // Text content, skipping hidden parts and using alt/aria-label of nested elements.
  // `skip` leaves out the element itself when reading the text of a label that wraps it.
  let skip: Node | null = null;
  const textOf = (node: Node): string => {
    if (node === skip) return "";
    if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? "";
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const child = node as HTMLElement;
    if (["SCRIPT", "STYLE", "TEMPLATE"].includes(child.tagName)) return "";
    if (child.hidden || child.getAttribute("aria-hidden") === "true") return "";
    const label = clean(child.getAttribute("aria-label"));
    if (label) return ` ${label} `;
    if (child.tagName === "IMG") return ` ${child.getAttribute("alt") ?? ""} `;
    if (isFormField(child)) return ` ${(child as HTMLInputElement).value ?? ""} `;
    return Array.from(child.childNodes).map(textOf).join("");
  };

  // aria-labelledby: the text of the referenced elements, in order
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const text = clean(
      labelledBy
        .split(/\s+/)
        .map((id) => {
          const ref = id ? el.ownerDocument.getElementById(id) : null;
          if (!ref) return "";
          return clean(ref.getAttribute("aria-label")) || textOf(ref);
        })
        .join(" "),
    );
    if (text) return text;
  }

  const ariaLabel = clean(el.getAttribute("aria-label"));
  if (ariaLabel) return ariaLabel;

  const tag = el.tagName;
  const type = (el.getAttribute("type") || "").toLowerCase();

  // <label for="id"> and wrapping <label>; the control's own text is not part of its name
  const labels = (el as HTMLInputElement).labels;
  if (labels && labels.length > 0) {
    skip = el;
    const text = clean(
      Array.from(labels)
        .map((label) => textOf(label))
        .join(" "),
    );
    skip = null;
    if (text) return text;
  }

  if (tag === "IMG" || tag === "AREA" || (tag === "INPUT" && type === "image")) {
    const alt = clean(el.getAttribute("alt"));
    if (alt) return alt;
  }

  if (tag === "INPUT" && ["button", "submit", "reset"].includes(type)) {
    const value = clean((el as HTMLInputElement).value);
    if (value) return value;
    if (type === "submit") return "Submit";
    if (type === "reset") return "Reset";
  }

  if (!isFormField(el) && tag !== "IMG") {
    const content = clean(textOf(el));
    if (content) return content;
  }

  const title = clean(el.getAttribute("title"));
  if (title) return title;

  return clean(el.getAttribute("placeholder"));
}

/** Accessible description: the text referenced by aria-describedby, else the title attribute, else null. */
function computeAccessibleDescription(el: Element): string | null {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const describedBy = el.getAttribute("aria-describedby");
  if (describedBy) {
    const text = clean(
      describedBy
        .split(/\s+/)
        .map((id) => (id ? (el.ownerDocument.getElementById(id)?.textContent ?? "") : ""))
        .join(" "),
    );
    if (text) return text;
  }
  return el.getAttribute("title");
}

/** Whether the element can receive keyboard focus. */
function isFocusable(el: Element): boolean {
  const tag = el.tagName;
  if (el.matches(":disabled")) return false;
  if (tag === "INPUT" && (el.getAttribute("type") || "").toLowerCase() === "hidden") return false;

  const native =
    ["INPUT", "BUTTON", "SELECT", "TEXTAREA"].includes(tag) ||
    ((tag === "A" || tag === "AREA") && el.hasAttribute("href"));
  if (native) return true;

  const tabindex = el.getAttribute("tabindex");
  if (tabindex !== null && /^\s*-?\d+\s*$/.test(tabindex)) return Number(tabindex) >= 0;

  // An <a> without href is not focusable, whatever its tabIndex property says
  if (tag === "A" || tag === "AREA") return false;

  const editable = el.getAttribute("contenteditable");
  if (editable !== null && editable.toLowerCase() !== "false") return true;

  return (el as HTMLElement).tabIndex >= 0;
}
