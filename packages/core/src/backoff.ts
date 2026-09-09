export interface BackoffOptions {
  readonly baseMs: number;
  readonly maxMs: number;
}

/**
 * Exponential back-off with jitter: attempt 0 waits `baseMs`; attempt n waits
 * a uniformly random duration in [baseMs, min(maxMs, baseMs * 2^n)]. The lower
 * bound keeps retries from hammering a server that just failed.
 */
export function backoffDelayMs(
  attempt: number,
  options: BackoffOptions,
  random: () => number = Math.random,
): number {
  const ceiling = Math.min(options.maxMs, options.baseMs * 2 ** Math.max(0, attempt));
  const floor = Math.min(options.baseMs, ceiling);
  return Math.floor(floor + random() * (ceiling - floor));
}
