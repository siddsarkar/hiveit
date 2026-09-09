import { type ClientOptions, HiveitClient } from "@hiveit/core";
import { VERSION } from "./version.ts";

const SDK = { name: "@hiveit/next", version: VERSION } as const;

/**
 * A client for server components, route handlers and server actions: the
 * places where you already know who the user is and the write key is safe.
 *
 * Call `flush()` before the request ends, or the events may never leave a
 * serverless function: it can be frozen the moment the response is returned.
 */
export function createClient(options: Omit<ClientOptions, "sdk">): HiveitClient {
  return new HiveitClient({ ...options, sdk: SDK });
}

/**
 * A module-level client for a long-running server. Created once and reused,
 * so batching actually batches. Not for serverless: there, create a client
 * per request and flush it before responding.
 */
let shared: HiveitClient | null = null;

export function getSharedClient(options: Omit<ClientOptions, "sdk">): HiveitClient {
  shared ??= createClient(options);
  return shared;
}

/** Drops the shared client, for tests and for a graceful shutdown. */
export async function resetSharedClient(): Promise<void> {
  const client = shared;
  shared = null;
  await client?.shutdown();
}

export { VERSION } from "./version.ts";
export { type ClientOptions, HiveitClient };
