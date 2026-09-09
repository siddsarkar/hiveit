import { describe, expect, it } from "vitest";
import packageJson from "../package.json" with { type: "json" };
import { VERSION } from "./version.ts";

describe("VERSION", () => {
  it("matches package.json so the service sees the published version", () => {
    expect(VERSION).toBe(packageJson.version);
  });
});
