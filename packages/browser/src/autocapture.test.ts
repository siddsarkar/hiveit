import { describe, expect, it } from "vitest";
import {
  type CapturedElement,
  classNameOf,
  describeClick,
  findInteractive,
  isOptedOut,
  MAX_TEXT_LENGTH,
} from "./autocapture.ts";

interface ElementSpec {
  readonly tagName?: string;
  readonly id?: string;
  readonly className?: unknown;
  readonly text?: string;
  readonly attributes?: Record<string, string>;
  readonly parent?: CapturedElement | null;
}

function element(spec: ElementSpec): CapturedElement {
  return {
    tagName: spec.tagName ?? "DIV",
    id: spec.id ?? "",
    className: spec.className ?? "",
    textContent: spec.text ?? null,
    getAttribute: (name: string) => spec.attributes?.[name] ?? null,
    parentElement: spec.parent ?? null,
  };
}

describe("findInteractive", () => {
  it("walks up to the nearest clickable ancestor", () => {
    const button = element({ tagName: "BUTTON", text: "Buy" });
    const icon = element({ tagName: "SVG", parent: button });
    const span = element({ tagName: "SPAN", parent: icon });
    expect(findInteractive(span)).toBe(button);
    expect(findInteractive(button)).toBe(button);
  });

  it("accepts role=button and rejects plain content", () => {
    expect(
      findInteractive(element({ tagName: "DIV", attributes: { role: "button" } })),
    ).not.toBeNull();
    expect(findInteractive(element({ tagName: "P", text: "just words" }))).toBeNull();
    expect(findInteractive(null)).toBeNull();
    expect(findInteractive(undefined)).toBeNull();
  });

  it("gives up rather than walking an unbounded tree", () => {
    let node = element({ tagName: "BUTTON" });
    for (let depth = 0; depth < 20; depth += 1) {
      node = element({ tagName: "DIV", parent: node });
    }
    expect(findInteractive(node)).toBeNull();
  });
});

describe("isOptedOut", () => {
  it("respects the attribute on the element or any ancestor", () => {
    const section = element({ attributes: { "data-hiveit-no-capture": "" } });
    const button = element({ tagName: "BUTTON", parent: section });
    expect(isOptedOut(button)).toBe(true);
    expect(isOptedOut(element({ tagName: "BUTTON" }))).toBe(false);
  });
});

describe("describeClick", () => {
  it("describes a link with everything worth knowing", () => {
    expect(
      describeClick(
        element({
          tagName: "A",
          id: "cta",
          className: "btn btn-primary",
          text: "  Start   free trial\n",
          attributes: {
            href: "/signup",
            "aria-label": "Start trial",
            "data-hiveit-name": "hero-cta",
          },
        }),
      ),
    ).toEqual({
      $element_tag: "a",
      $element_text: "Start free trial",
      $element_id: "cta",
      $element_classes: "btn btn-primary",
      $element_href: "/signup",
      $element_label: "Start trial",
      $element_name: "hero-cta",
    });
  });

  it("returns null when there is nothing to capture", () => {
    expect(describeClick(element({ tagName: "P", text: "words" }))).toBeNull();
    expect(
      describeClick(element({ tagName: "BUTTON", attributes: { "data-hiveit-no-capture": "" } })),
    ).toBeNull();
    expect(describeClick(null)).toBeNull();
  });

  it("never reads what a user typed", () => {
    for (const type of ["password", "email", "tel", "search", "number", "date", "file", "hidden"]) {
      const captured = describeClick(
        element({ tagName: "INPUT", text: "hunter2", attributes: { type, value: "hunter2" } }),
      );
      expect(captured).toEqual({ $element_tag: "input" });
    }
    // A text input's typed value is not a label either.
    expect(
      describeClick(element({ tagName: "INPUT", attributes: { type: "text", value: "typed" } })),
    ).toEqual({
      $element_tag: "input",
    });
    // A submit button's label is its value attribute, which the page authored.
    expect(
      describeClick(element({ tagName: "INPUT", attributes: { type: "submit", value: "Send" } })),
    ).toEqual({ $element_tag: "input", $element_text: "Send" });
  });

  it("truncates long text so one property cannot carry a page", () => {
    const captured = describeClick(element({ tagName: "BUTTON", text: "x".repeat(500) }));
    expect(String(captured?.$element_text)).toHaveLength(MAX_TEXT_LENGTH);
  });
});

describe("classNameOf", () => {
  it("handles SVG elements, whose className is an object", () => {
    expect(classNameOf(element({ className: " a b " }))).toBe("a b");
    expect(classNameOf({ className: { baseVal: "icon" } })).toBe("icon");
    expect(classNameOf({ className: { baseVal: 42 } })).toBe("");
    expect(classNameOf({})).toBe("");
  });
});
