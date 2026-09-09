import type { FunnelResult, FunnelRow, FunnelStepResult, ResolvedFunnelQuery } from "./spec.ts";

const MS_PER_SECOND = 1000;

function ratio(numerator: number, denominator: number): number {
  return denominator === 0 ? 0 : numerator / denominator;
}

/**
 * Rows say how many users stopped at each level; a step's count is everyone
 * who reached it or went further. Rates are relative to the first step and
 * to the previous step; the first step converts at 100% by definition.
 */
export function assembleFunnelResult(
  query: ResolvedFunnelQuery,
  rows: readonly FunnelRow[],
): FunnelResult {
  const stoppedAt = new Map<number, number>();
  for (const row of rows) {
    if (!Number.isInteger(row.level) || row.level < 1 || row.level > query.steps.length) {
      throw new Error(`Funnel row level ${row.level} is outside the ${query.steps.length} steps`);
    }
    stoppedAt.set(row.level, (stoppedAt.get(row.level) ?? 0) + row.users);
  }

  const reached: number[] = [];
  let running = 0;
  for (let level = query.steps.length; level >= 1; level -= 1) {
    running += stoppedAt.get(level) ?? 0;
    reached[level - 1] = running;
  }

  const first = reached[0] ?? 0;
  const steps: FunnelStepResult[] = query.steps.map((step, index) => {
    const count = reached[index] ?? 0;
    const previous = index === 0 ? count : (reached[index - 1] ?? 0);
    return {
      name: step.name,
      count,
      conversion_rate: index === 0 ? (count > 0 ? 1 : 0) : ratio(count, first),
      step_conversion_rate: index === 0 ? (count > 0 ? 1 : 0) : ratio(count, previous),
      drop_off: index === 0 ? 0 : previous - count,
    };
  });

  return {
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    conversion_window_seconds: query.conversionWindowMs / MS_PER_SECOND,
    steps,
  };
}
