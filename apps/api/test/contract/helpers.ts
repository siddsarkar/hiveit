import { buildTestApp, type TestContext } from "../api/helpers.ts";

export interface RunningService {
  readonly context: TestContext;
  readonly baseUrl: string;
  close(): Promise<void>;
}

/** The real HTTP service on an ephemeral port, over the in-memory storage doubles. */
export async function startService(
  options: { readonly env?: Readonly<Record<string, string>>; readonly now?: () => Date } = {},
): Promise<RunningService> {
  const context = await buildTestApp({ env: options.env, now: options.now });
  const baseUrl = await context.app.listen({ port: 0, host: "127.0.0.1" });
  return { context, baseUrl, close: () => context.close() };
}

export function sequentialIds(): () => string {
  let n = 0;
  return () => {
    n += 1;
    return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  };
}

export interface RecordedRequest {
  readonly url: string;
  readonly method: string;
  readonly headers: Record<string, string>;
  readonly body: string;
  /** Set once the response arrived. */
  status: number | null;
}

/** Wraps fetch to keep a copy of every request an SDK sends. */
export function recordingFetch(): {
  readonly fetch: typeof fetch;
  readonly requests: RecordedRequest[];
} {
  const requests: RecordedRequest[] = [];
  const wrapped: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    const record: RecordedRequest = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(headers.entries()),
      body: typeof init?.body === "string" ? init.body : "",
      status: null,
    };
    requests.push(record);
    const response = await fetch(input, init);
    record.status = response.status;
    return response;
  };
  return { fetch: wrapped, requests };
}

/** The sdk version varies with every release; the shape is what the fixture pins. */
export function withVersionPlaceholder(batch: unknown): unknown {
  if (typeof batch !== "object" || batch === null || !("sdk" in batch)) {
    return batch;
  }
  const { sdk, ...rest } = batch as { sdk: { name: string } };
  return { ...rest, sdk: { ...sdk, version: "<version>" } };
}

/** Polls until the predicate holds; fails loudly instead of hanging. */
export async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) {
      throw new Error(`waitFor: condition not met within ${timeoutMs}ms`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
