"use client";

import { useState } from "react";
import type { RetentionCohort } from "../../api/types.ts";
import { formatBucket } from "../../lib/dates.ts";
import { formatNumber, formatPercent } from "../../lib/format.ts";
import { rampIndex } from "./scale.ts";
import { rampInk, SEQUENTIAL_RAMP } from "./theme.ts";

const CELL_WIDTH = 60;
const CELL_HEIGHT = 32;

interface HoverCell {
  readonly cohortIndex: number;
  readonly period: number;
}

/**
 * The cohort grid: one row per cohort, one column per period after it.
 * Cells are solid fills on a single-hue sequential ramp by retention rate,
 * dim to bright, and the number is printed in every cell, so the color is a
 * second channel rather than the only one.
 */
export function RetentionGrid({
  cohorts,
  periods,
  interval,
}: {
  readonly cohorts: readonly RetentionCohort[];
  readonly periods: number;
  readonly interval: "day" | "week" | "month";
}) {
  const [hover, setHover] = useState<HoverCell | null>(null);
  const periodIndexes = Array.from({ length: periods }, (_, index) => index);
  const unit = interval === "day" ? "Day" : interval === "week" ? "Week" : "Month";

  return (
    <div className="relative overflow-x-auto pb-2">
      <table className="border-separate border-spacing-0.5 text-[12px]">
        <caption className="sr-only">
          Retention by cohort: share of each cohort returning in later {interval}s
        </caption>
        <thead>
          <tr>
            <th scope="col" className="eyebrow px-2 py-1.5 text-left">
              Cohort
            </th>
            <th scope="col" className="eyebrow px-2 py-1.5 text-right">
              Users
            </th>
            {periodIndexes.map((period) => (
              <th
                key={period}
                scope="col"
                style={{ width: CELL_WIDTH }}
                className="eyebrow px-2 py-1.5 text-center"
              >
                {unit} {period}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cohorts.map((cohort, cohortIndex) => (
            <tr key={cohort.cohort}>
              <th
                scope="row"
                className="whitespace-nowrap px-2 py-1 text-left font-normal text-ink-secondary"
              >
                {formatBucket(cohort.cohort, interval)}
              </th>
              <td className="tabular px-2 py-1 text-right font-medium text-ink">
                {formatNumber(cohort.size)}
              </td>
              {periodIndexes.map((period) => {
                const value = cohort.values[period] ?? 0;
                const rate = cohort.size > 0 ? value / cohort.size : 0;
                // Rate drives the shade; period 0 is always the brightest by definition.
                const step = cohort.size === 0 ? 0 : rampIndex(rate, 1, SEQUENTIAL_RAMP.length);
                const isHovered = hover?.cohortIndex === cohortIndex && hover.period === period;
                return (
                  <td
                    key={period}
                    style={{
                      width: CELL_WIDTH,
                      height: CELL_HEIGHT,
                      background:
                        cohort.size === 0 ? "var(--surface-raised)" : SEQUENTIAL_RAMP[step],
                      color: cohort.size === 0 ? "var(--ink-muted)" : rampInk(step),
                      outline: isHovered ? "2px solid var(--ink)" : undefined,
                      outlineOffset: "-2px",
                    }}
                    className="tabular rounded-[5px] text-center font-medium"
                    onPointerEnter={() => setHover({ cohortIndex, period })}
                    onPointerLeave={() => setHover(null)}
                  >
                    {cohort.size === 0 ? "–" : formatPercent(rate, 0)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>

      {hover !== null && cohorts[hover.cohortIndex] !== undefined && (
        <p
          role="status"
          className="mt-2 border-t border-hairline pt-2 text-[12px] text-ink-secondary"
        >
          <span className="font-medium text-ink">
            {formatNumber(cohorts[hover.cohortIndex]?.values[hover.period] ?? 0)}
          </span>{" "}
          of {formatNumber(cohorts[hover.cohortIndex]?.size ?? 0)} users from{" "}
          {formatBucket(cohorts[hover.cohortIndex]?.cohort ?? "", interval)} returned in{" "}
          {unit.toLowerCase()} {hover.period}
        </p>
      )}
    </div>
  );
}
