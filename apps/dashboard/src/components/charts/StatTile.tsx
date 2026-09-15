"use client";

import type { ComponentType } from "react";
import { formatCompact, formatPercent } from "../../lib/format.ts";
import { TrendDownIcon, TrendUpIcon } from "../shell/icons.tsx";
import { cx } from "../ui/primitives.tsx";
import { areaPath, linePath, plotArea, pointPositions, verticalScale } from "./scale.ts";
import { CHART_INK, CHART_MARKS, seriesColor } from "./theme.ts";

const SPARK_WIDTH = 112;
const SPARK_HEIGHT = 36;

type IconComponent = ComponentType<{
  readonly size?: number | string;
  readonly className?: string;
}>;

/**
 * icon · label · value · change against the previous period · optional
 * sparkline. The change is a plain number in the success or danger ink; the
 * icon sits in a tinted tile like the stat cards in the reference.
 */
export function StatTile({
  label,
  value,
  previous,
  hint,
  trend,
  Icon,
}: {
  readonly label: string;
  readonly value: number;
  /** The same measure over the period before this one, for the delta. */
  readonly previous?: number;
  readonly hint?: string;
  readonly trend?: readonly number[];
  readonly Icon?: IconComponent;
}) {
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
  const delta = previous === undefined || previous === 0 ? null : (value - previous) / previous;

  return (
    <div className="flex items-start gap-4 rounded-lg bg-surface p-5">
      {Icon !== undefined && (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
          <Icon size={20} />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] text-ink-secondary">{label}</p>
        <p className="tabular mt-1 text-[28px] font-medium leading-none tracking-tight text-ink">
          {formatCompact(value)}
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-x-1.5 text-[11.5px] text-ink-muted">
          {delta !== null && (
            <span
              className={cx(
                "inline-flex items-center gap-0.5 font-medium",
                delta >= 0 ? "text-success" : "text-danger",
              )}
            >
              {delta >= 0 ? <TrendUpIcon size={13} /> : <TrendDownIcon size={13} />}
              {delta >= 0 ? "+" : ""}
              {formatPercent(delta, 1)}
            </span>
          )}
          {hint !== undefined && <span>{hint}</span>}
        </p>
      </div>
      {trend !== undefined && trend.length > 1 && (
        <svg width={SPARK_WIDTH} height={SPARK_HEIGHT} aria-hidden className="mt-1 shrink-0">
          <path
            d={areaPath(xs, ys, y(0))}
            fill={seriesColor(0)}
            opacity={CHART_MARKS.areaOpacity}
          />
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
