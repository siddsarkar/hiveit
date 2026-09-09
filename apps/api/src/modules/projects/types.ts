export const API_KEY_KINDS = ["write", "read"] as const;

/**
 * `write` keys are embedded in SDKs and may only ingest events.
 * `read` keys are private and may only query.
 */
export type ApiKeyKind = (typeof API_KEY_KINDS)[number];

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
}

export interface ApiKey {
  readonly id: string;
  readonly projectId: string;
  readonly kind: ApiKeyKind;
  readonly name: string;
  /** First characters of the secret, for display; never enough to authenticate. */
  readonly keyPrefix: string;
  readonly createdAt: Date;
  readonly revokedAt: Date | null;
}

export interface NewApiKey {
  readonly id: string;
  readonly kind: ApiKeyKind;
  readonly name: string;
  readonly keyHash: string;
  readonly keyPrefix: string;
}

export interface NewProject {
  readonly id: string;
  readonly name: string;
  readonly apiKeys: readonly NewApiKey[];
}
