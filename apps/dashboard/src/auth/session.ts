/**
 * The dashboard authenticates with a project read key, which the operator
 * pastes once. It is kept in localStorage on the viewer's own machine and
 * sent as a bearer token; it can only run queries, never ingest.
 */

const STORAGE_KEY = "hiveit.read_key";
const READ_KEY_PATTERN = /^hvr_[A-Za-z0-9_-]{32}$/;

export function isReadKey(value: string): boolean {
  return READ_KEY_PATTERN.test(value.trim());
}

/** Write keys are public and easy to paste by mistake; name that error precisely. */
export function isWriteKey(value: string): boolean {
  return /^hvw_[A-Za-z0-9_-]{32}$/.test(value.trim());
}

export function describeKeyProblem(value: string): string | null {
  const key = value.trim();
  if (key.length === 0) {
    return "Paste a read key to continue.";
  }
  if (isWriteKey(key)) {
    return "That is a write key (hvw_). The dashboard needs a read key (hvr_).";
  }
  if (!isReadKey(key)) {
    return "That does not look like a hiveit read key. It starts with hvr_.";
  }
  return null;
}

/** Masked form for the header: never render the whole secret. */
export function maskKey(key: string): string {
  return `${key.slice(0, 12)}…${key.slice(-4)}`;
}

export function loadReadKey(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored !== null && isReadKey(stored) ? stored : null;
  } catch {
    // Private mode or blocked storage: the session simply does not persist.
    return null;
  }
}

export function saveReadKey(key: string): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, key.trim());
  } catch {
    // Not fatal: the key still works for this page load.
  }
}

export function clearReadKey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to do.
  }
}
