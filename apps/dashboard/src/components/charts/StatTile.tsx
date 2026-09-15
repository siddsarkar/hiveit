"use client";

import { useId } from "react";
import { formatCompact } from "../../lib/format.ts";
import { areaPath, linePath, plotArea, pointPositions, verticalScale } from "./scale.ts";
import { CHART_INK, CHART_MARKS, seriesColor } from "./theme.ts";

const SPARK_WIDTH = 112;
const SPARK_HEIGHT = 32;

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
  const gradientId = useId();
  const plot = plotArea({
    width: SPARK_WIDTH,
    height: SPARK_HEIGHT,
    top: 3,
    right: 3,
    bottom: 1,
    left: 3,
  });
  const max = trend === undefined ? 0 : Math.max(...trend, 0);
  const y = verticalScale(max, plot);
  const xs = pointPositions(trend?.length ?? 0, plot);
  const ys = (trend ?? []).map((point) => y(point));

  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-hairline bg-surface px-4 py-3.5">
      <div className="min-w-0">
        <p className="eyebrow">{label}</p>
        <p className="tabular mt-1.5 text-[28px] font-medium leading-none tracking-tight text-ink">
          {formatCompact(value)}
        </p>
        {hint !== undefined && <p className="mt-1.5 text-[11.5px] text-ink-muted">{hint}</p>}
      </div>
      {trend !== undefined && trend.length > 1 && (
        <svg width={SPARK_WIDTH} height={SPARK_HEIGHT} aria-hidden className="shrink-0">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={seriesColor(0)} stopOpacity={CHART_MARKS.areaOpacity} />
              <stop offset="1" stopColor={seriesColor(0)} stopOpacity={0} />
            </linearGradient>
          </defs>
          <path d={areaPath(xs, ys, y(0))} fill={`url(#${gradientId})`} />
          <path
            d={linePath(xs, ys)}
            fill="none"
            stroke={seriesColor(0)}
            strokeWidth={CHART_MARKS.lineWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={xs.at(-1)}
            cy={ys.at(-1)}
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
