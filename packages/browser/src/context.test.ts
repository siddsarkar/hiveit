import { describe, expect, it } from "vitest";
import {
  type BrowserScope,
  campaignProperties,
  collectContext,
  LIB_NAME,
  pageviewProperties,
  stripUrl,
} from "./context.ts";
import { VERSION } from "./version.ts";

const scope: BrowserScope = {
  location: {
    href: "https://shop.example/checkout?utm_source=news&token=secret#step2",
    pathname: "/checkout",
    search: "?utm_source=news&utm_medium=email&token=secret",
  },
  document: { referrer: "https://google.com/search?q=shoes", title: "Checkout" },
  screen: { width: 2560, height: 1440 },
  innerWidth: 1280,
  innerHeight: 720,
  navigator: { language: "en-GB" },
};

describe("stripUrl", () => {
  it("drops the query and hash, which routinely carry tokens", () => {
    expect(stripUrl("https://a.example/x?token=secret")).toBe("https://a.example/x");
    expect(stripUrl("https://a.example/x#frag")).toBe("https://a.example/x");
    expect(stripUrl("https://a.example/x")).toBe("https://a.example/x");
    expect(stripUrl("")).toBe("");
  });
});

describe("campaignProperties", () => {
  it("keeps only known campaign parameters, by name", () => {
    expect(campaignProperties("?utm_source=news&token=secret&gclid=abc")).toEqual({
      $utm_source: "news",
      $gclid: "abc",
    });
    expect(campaignProperties("")).toEqual({});
    expect(campaignProperties("?utm_source=")).toEqual({});
  });
});

describe("collectContext", () => {
  it("describes the page without leaking the query string", () => {
    const context = collectContext(scope);
    expect(context).toEqual({
      $lib: LIB_NAME,
      $lib_version: VERSION,
      $utm_source: "news",
      $utm_medium: "email",
      $current_url: "https://shop.example/checkout",
      $pathname: "/checkout",
      $referrer: "https://google.com/search",
      $referring_domain: "google.com",
      $screen_width: 2560,
      $screen_height: 1440,
      $viewport_width: 1280,
      $viewport_height: 720,
      $locale: "en-GB",
    });
    expect(JSON.stringify(context)).not.toContain("secret");
  });

  it("still identifies itself with no window at all", () => {
    expect(collectContext(undefined)).toEqual({ $lib: LIB_NAME, $lib_version: VERSION });
  });

  it("omits what the page does not provide", () => {
    expect(collectContext({ location: { href: "https://a.example/" } })).toEqual({
      $lib: LIB_NAME,
      $lib_version: VERSION,
      $current_url: "https://a.example/",
    });
  });
});

describe("pageviewProperties", () => {
  it("adds the title when there is one", () => {
    expect(pageviewProperties(scope)).toEqual({ $title: "Checkout" });
    expect(pageviewProperties({ document: { title: "" } })).toEqual({});
    expect(pageviewProperties(undefined)).toEqual({});
  });
});
