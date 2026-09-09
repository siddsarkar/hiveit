import { createHash, randomBytes } from "node:crypto";
import type { ApiKeyKind } from "./types.ts";

const PREFIX_BY_KIND: Readonly<Record<ApiKeyKind, string>> = {
  write: "hvw_",
  read: "hvr_",
};

/** 24 random bytes encode to exactly 32 base64url characters. */
const SECRET_RANDOM_BYTES = 24;
const SECRET_PATTERN = /^hv([wr])_[A-Za-z0-9_-]{32}$/;

/** Prefix plus the first 8 random characters: identifies a key without revealing it. */
export const KEY_PREFIX_DISPLAY_LENGTH = 12;

export interface GeneratedApiKey {
  readonly secret: string;
  readonly hash: string;
  readonly prefix: string;
}

export function hashApiKey(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export function displayPrefix(secret: string): string {
  return secret.slice(0, KEY_PREFIX_DISPLAY_LENGTH);
}

export function generateApiKey(kind: ApiKeyKind): GeneratedApiKey {
  const secret = `${PREFIX_BY_KIND[kind]}${randomBytes(SECRET_RANDOM_BYTES).toString("base64url")}`;
  return { secret, hash: hashApiKey(secret), prefix: displayPrefix(secret) };
}

/** Cheap structural check so obviously malformed tokens never reach the database. */
export function parseApiKeySecret(secret: string): { readonly kind: ApiKeyKind } | null {
  const match = SECRET_PATTERN.exec(secret);
  if (match === null) {
    return null;
  }
  return { kind: match[1] === "w" ? "write" : "read" };
}
