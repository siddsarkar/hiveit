import type { ApiErrorBody } from "./types.ts";

/** Same origin by default: the API container serves this app. Override for a dev server. */
export const API_BASE = process.env.NEXT_PUBLIC_HIVEIT_API_BASE ?? "";

/** The admin token names the project it reads through this header (see the API's auth plugin). */
export const PROJECT_HEADER = "x-hiveit-project";

/** What a request is sent as: the admin token, plus the project for query routes. */
export interface Credentials {
  readonly token: string;
  readonly projectId?: string;
}

/** Credentials with a project chosen: what every data hook takes. */
export interface Scope {
  readonly token: string;
  readonly projectId: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(status: number, body: ApiErrorBody | null, fallback: string) {
    super(body?.error.message ?? fallback);
    this.name = "ApiError";
    this.status = status;
    this.code = body?.error.code ?? "http_error";
    this.details = body?.error.details;
    this.requestId = body?.request_id ?? null;
  }

  /** The API refused the token: the user has to sign in again. */
  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

function isApiErrorBody(value: unknown): value is ApiErrorBody {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as { error: unknown }).error === "object" &&
    (value as { error: unknown }).error !== null
  );
}

export interface RequestOptions {
  readonly method?: "GET" | "POST" | "PUT" | "DELETE";
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

/**
 * One fetch wrapper for the whole dashboard: bearer token, project header,
 * JSON in and out, and every non-2xx turned into an ApiError carrying the
 * API's error code.
 */
export async function apiRequest<T>(
  credentials: Credentials,
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const headers: Record<string, string> = {
    accept: "application/json",
    authorization: `Bearer ${credentials.token}`,
  };
  if (credentials.projectId !== undefined) {
    headers[PROJECT_HEADER] = credentials.projectId;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch (cause) {
    throw new ApiError(0, null, `Could not reach the hiveit API (${(cause as Error).message})`);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  if (!response.ok) {
    throw new ApiError(
      response.status,
      isApiErrorBody(parsed) ? parsed : null,
      `${response.status} ${response.statusText}`,
    );
  }
  return parsed as T;
}

export function toQueryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}
