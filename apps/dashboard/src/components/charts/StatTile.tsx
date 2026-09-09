"use client";

import { formatCompact } from "../../lib/format.ts";
import { linePath, plotArea, pointPositions, verticalScale } from "./scale.ts";
import { CHART_INK, CHART_MARKS, seriesColor } from "./theme.ts";

const SPARK_WIDTH = 96;
const SPARK_HEIGHT = 28;

/**
 * label · value · optional sparkline. No delta yet: a period-over-period
 * comparison needs a second query, which is its own piece of work.
 */
export function StatTile({
  label,
  value,
  hint,
  trend,
}: {
  readonly label: string;
  readonly value: number;
  readonly hint?: string;
  readonly trend?: readonly number[];
}) {
  const plot = plotArea({
    width: SPARK_WIDTH,
    height: SPARK_HEIGHT,
    top: 3,
    right: 3,
    bottom: 3,
    left: 3,
  });
  const max = trend === undefined ? 0 : Math.max(...trend, 0);
  const y = verticalScale(max, plot);
  const xs = pointPositions(trend?.length ?? 0, plot);

  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-hairline bg-surface px-4 py-3">
      <div className="min-w-0">
        <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">{label}</p>
        <p className="mt-1 text-[24px] font-semibold leading-none tracking-tight text-ink">
          {formatCompact(value)}
        </p>
        {hint !== undefined && <p className="mt-1 text-[11px] text-ink-muted">{hint}</p>}
      </div>
      {trend !== undefined && trend.length > 1 && (
        <svg width={SPARK_WIDTH} height={SPARK_HEIGHT} aria-hidden className="shrink-0">
          <path
            d={linePath(
              xs,
              trend.map((point) => y(point)),
            )}
            fill="none"
            stroke={seriesColor(0)}
            strokeWidth={CHART_MARKS.lineWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={xs.at(-1)}
            cy={y(trend.at(-1) ?? 0)}
            r={3}
            fill={seriesColor(0)}
            stroke={CHART_INK.surface}
            strokeWidth={CHART_MARKS.markerRing}
          />
        </svg>
      )}
    </div>
  );
}
