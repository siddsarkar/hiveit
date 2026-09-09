import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  displayPrefix,
  generateApiKey,
  hashApiKey,
  KEY_PREFIX_DISPLAY_LENGTH,
  parseApiKeySecret,
} from "./api-keys.ts";

describe("generateApiKey", () => {
  it("produces a prefixed 32-character secret with matching hash and display prefix", () => {
    const key = generateApiKey("write");
    expect(key.secret).toMatch(/^hvw_[A-Za-z0-9_-]{32}$/);
    expect(key.hash).toBe(createHash("sha256").update(key.secret).digest("hex"));
    expect(key.prefix).toBe(key.secret.slice(0, KEY_PREFIX_DISPLAY_LENGTH));
    expect(key.prefix.length).toBeLessThan(key.secret.length / 2);
  });

  it("uses a distinct prefix per kind", () => {
    expect(generateApiKey("read").secret.startsWith("hvr_")).toBe(true);
    expect(generateApiKey("write").secret.startsWith("hvw_")).toBe(true);
  });

  it("never repeats", () => {
    const secrets = new Set(Array.from({ length: 200 }, () => generateApiKey("read").secret));
    expect(secrets.size).toBe(200);
  });
});

describe("parseApiKeySecret", () => {
  it("recognises generated keys and their kind", () => {
    expect(parseApiKeySecret(generateApiKey("write").secret)).toEqual({ kind: "write" });
    expect(parseApiKeySecret(generateApiKey("read").secret)).toEqual({ kind: "read" });
  });

  it("rejects malformed secrets", () => {
    const valid = generateApiKey("write").secret;
    expect(parseApiKeySecret("")).toBeNull();
    expect(parseApiKeySecret("Bearer x")).toBeNull();
    expect(parseApiKeySecret(valid.slice(0, -1))).toBeNull();
    expect(parseApiKeySecret(`${valid}x`)).toBeNull();
    expect(parseApiKeySecret(valid.replace("hvw_", "hvx_"))).toBeNull();
    expect(parseApiKeySecret(valid.replace(/.$/, "$"))).toBeNull();
  });
});

describe("hashApiKey", () => {
  it("is deterministic and does not reveal the secret", () => {
    const secret = generateApiKey("read").secret;
    expect(hashApiKey(secret)).toBe(hashApiKey(secret));
    expect(hashApiKey(secret)).not.toContain(secret.slice(4, 12));
    expect(displayPrefix(secret)).toHaveLength(KEY_PREFIX_DISPLAY_LENGTH);
  });
});
