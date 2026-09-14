/**
 * The dashboard signs in with the operator's admin token, which is pasted
 * once and kept in localStorage on the viewer's own machine. It is sent as a
 * bearer token: it creates projects, and reads whichever project the
 * dashboard names in a header. The chosen project is remembered next to it.
 */

const TOKEN_STORAGE_KEY = "hiveit.admin_token";
const PROJECT_STORAGE_KEY = "hiveit.project_id";

/** Mirrors the server's HIVEIT_ADMIN_TOKEN rule; whitespace cannot travel in a bearer header. */
const TOKEN_PATTERN = /^\S{32,}$/;
const API_KEY_PATTERN = /^hv[wr]_[A-Za-z0-9_-]{32}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Project keys are the thing most likely to be pasted here by mistake; name that precisely. */
export function isApiKeySecret(value: string): boolean {
  return API_KEY_PATTERN.test(value.trim());
}

export function isPlausibleAdminToken(value: string): boolean {
  const token = value.trim();
  return TOKEN_PATTERN.test(token) && !isApiKeySecret(token);
}

export function describeTokenProblem(value: string): string | null {
  const token = value.trim();
  if (token.length === 0) {
    return "Paste the admin token to continue.";
  }
  if (isApiKeySecret(token)) {
    return "That is a project API key (hvw_/hvr_). The dashboard signs in with the admin token, HIVEIT_ADMIN_TOKEN.";
  }
  if (!TOKEN_PATTERN.test(token)) {
    return "The admin token is at least 32 characters with no spaces. Check that it was pasted whole.";
  }
  return null;
}

/** Masked form for the sidebar: never render the whole secret. */
export function maskToken(token: string): string {
  return `${token.slice(0, 6)}…${token.slice(-4)}`;
}

export function isProjectId(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function read(key: string, accept: (value: string) => boolean): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const stored = window.localStorage.getItem(key);
    return stored !== null && accept(stored) ? stored : null;
  } catch {
    // Private mode or blocked storage: the session simply does not persist.
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Not fatal: the value still works for this page load.
  }
}

function remove(key: string): void {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Nothing to do.
  }
}

export function loadAdminToken(): string | null {
  return read(TOKEN_STORAGE_KEY, isPlausibleAdminToken);
}

export function saveAdminToken(token: string): void {
  write(TOKEN_STORAGE_KEY, token.trim());
}

export function clearAdminToken(): void {
  remove(TOKEN_STORAGE_KEY);
}

export function loadProjectId(): string | null {
  return read(PROJECT_STORAGE_KEY, isProjectId);
}

export function saveProjectId(id: string): void {
  write(PROJECT_STORAGE_KEY, id);
}

export function clearProjectId(): void {
  remove(PROJECT_STORAGE_KEY);
}
