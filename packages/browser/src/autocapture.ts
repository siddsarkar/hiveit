import type { Properties } from "@hiveit/core";

/** The element shape autocapture reads. A plain object satisfies it, which makes it testable. */
export interface CapturedElement {
  readonly tagName?: string;
  readonly id?: string;
  readonly className?: unknown;
  readonly textContent?: string | null;
  getAttribute?(name: string): string | null;
  readonly parentElement?: CapturedElement | null;
}

/** Only these are captured: a click on a paragraph is noise, a click on a button is a signal. */
const INTERACTIVE_TAGS = new Set(["a", "button", "input", "select", "textarea", "summary"]);

/** Never captured, even as text: these carry what the user typed. */
const SENSITIVE_INPUT_TYPES = new Set([
  "password",
  "email",
  "tel",
  "hidden",
  "search",
  "number",
  "date",
  "file",
]);

export const NO_CAPTURE_ATTRIBUTE = "data-hiveit-no-capture";
export const MAX_TEXT_LENGTH = 128;
/** How far up the tree to look for a clickable ancestor of the clicked node. */
export const MAX_ANCESTOR_DEPTH = 8;

function tagOf(element: CapturedElement): string {
  return (element.tagName ?? "").toLowerCase();
}

function attribute(element: CapturedElement, name: string): string | null {
  return element.getAttribute?.(name) ?? null;
}

/** Class list as a string, tolerating SVG elements whose className is an object. */
export function classNameOf(element: CapturedElement): string {
  const value = element.className;
  if (typeof value === "string") {
    return value.trim();
  }
  if (typeof value === "object" && value !== null && "baseVal" in value) {
    const baseVal = (value as { baseVal: unknown }).baseVal;
    return typeof baseVal === "string" ? baseVal.trim() : "";
  }
  return "";
}

/** True when this element, or anything above it, opted out of capture. */
export function isOptedOut(element: CapturedElement): boolean {
  let current: CapturedElement | null | undefined = element;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && current != null; depth += 1) {
    if (attribute(current, NO_CAPTURE_ATTRIBUTE) !== null) {
      return true;
    }
    current = current.parentElement;
  }
  return false;
}

/** The nearest interactive element at or above `target`, or null when there is none. */
export function findInteractive(
  target: CapturedElement | null | undefined,
): CapturedElement | null {
  let current: CapturedElement | null | undefined = target;
  for (let depth = 0; depth < MAX_ANCESTOR_DEPTH && current != null; depth += 1) {
    if (INTERACTIVE_TAGS.has(tagOf(current)) || attribute(current, "role") === "button") {
      return current;
    }
    current = current.parentElement;
  }
  return null;
}

/**
 * Visible label for the element. Values the user typed are never read: only
 * `textContent`, and not at all for sensitive input types. Text is collapsed
 * and truncated so one property cannot carry a page of content.
 */
export function elementText(element: CapturedElement): string {
  if (tagOf(element) === "input") {
    const type = (attribute(element, "type") ?? "text").toLowerCase();
    if (SENSITIVE_INPUT_TYPES.has(type)) {
      return "";
    }
    // A button-like input's label is its value attribute, not user input.
    return type === "submit" || type === "button" ? (attribute(element, "value") ?? "") : "";
  }
  const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
  return text.length > MAX_TEXT_LENGTH ? `${text.slice(0, MAX_TEXT_LENGTH - 1)}…` : text;
}

/**
 * Describes a clicked element as event properties. Returns null when the
 * click is not worth an event: nothing interactive, or an opted-out subtree.
 */
export function describeClick(target: CapturedElement | null | undefined): Properties | null {
  const element = findInteractive(target);
  if (element === null || isOptedOut(element)) {
    return null;
  }
  const properties: Properties = { $element_tag: tagOf(element) };
  const text = elementText(element);
  if (text.length > 0) {
    properties.$element_text = text;
  }
  if (element.id !== undefined && element.id.length > 0) {
    properties.$element_id = element.id;
  }
  const className = classNameOf(element);
  if (className.length > 0) {
    properties.$element_classes = className;
  }
  const href = attribute(element, "href");
  if (href !== null && href.length > 0) {
    properties.$element_href = href;
  }
  const label = attribute(element, "aria-label");
  if (label !== null && label.length > 0) {
    properties.$element_label = label;
  }
  const testId = attribute(element, "data-hiveit-name");
  if (testId !== null && testId.length > 0) {
    properties.$element_name = testId;
  }
  return properties;
}
