"use client";

import { type PointerEvent as ReactPointerEvent, useId, useMemo, useState } from "react";
import { formatBucket, type Interval } from "../../lib/dates.ts";
import { formatCompact, formatNumber } from "../../lib/format.ts";
import {
  areaPath,
  linePath,
  nearestIndex,
  niceTicks,
  plotArea,
  pointPositions,
  verticalScale,
} from "./scale.ts";
import { ChartTooltip, type TooltipRow } from "./Tooltip.tsx";
import { CHART_INK, CHART_MARKS, seriesColor } from "./theme.ts";
import { useChartSize } from "./useChartSize.ts";

export interface TimeSeries {
  readonly label: string;
  readonly values: readonly number[];
}

const MARGIN = { top: 12, right: 16, bottom: 26, left: 48 } as const;
const HEIGHT = 260;
/** Roughly one label per 80px keeps the axis readable at any width. */
const PIXELS_PER_TICK = 80;

export function TimeSeriesChart({
  buckets,
  series,
  interval,
  valueLabel,
}: {
  readonly buckets: readonly string[];
  readonly series: readonly TimeSeries[];
  readonly interval: Interval;
  readonly valueLabel: string;
}) {
  const { ref, width } = useChartSize();
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId();

  const plot = plotArea({ width, height: HEIGHT, ...MARGIN });
  const xs = useMemo(() => pointPositions(buckets.length, plot), [buckets.length, plot]);
  const maxValue = useMemo(
    () => series.reduce((max, one) => Math.max(max, ...one.values), 0),
    [series],
  );
  const ticks = useMemo(() => niceTicks(maxValue), [maxValue]);
  const domainMax = ticks.at(-1) ?? 1;
  const y = verticalScale(domainMax, plot);
  const baseline = y(0);

  const labelStride = Math.max(
    1,
    Math.ceil(buckets.length / Math.max(1, Math.floor(plot.width / PIXELS_PER_TICK))),
  );
  const singleSeries = series.length === 1;

  function handlePointer(event: ReactPointerEvent<SVGSVGElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    setHover(nearestIndex(xs, event.clientX - bounds.left));
  }

  const hoverRows: TooltipRow[] =
    hover === null
      ? []
      : series.map((one, index) => ({
          label: one.label,
          value: formatNumber(one.values[hover] ?? 0),
          colorIndex: index,
        }));

  return (
    <div ref={ref} className="relative">
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-label={`${valueLabel} over time`}
        onPointerMove={handlePointer}
        onPointerLeave={() => setHover(null)}
        className="touch-none select-none"
      >
        <title>{`${valueLabel} over time`}</title>
        {singleSeries && (
          <defs>
            {/* The one place a gradient is allowed: inside a data mark, fading to the baseline. */}
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor={seriesColor(0)} stopOpacity={CHART_MARKS.areaOpacity} />
              <stop offset="1" stopColor={seriesColor(0)} stopOpacity={0} />
            </linearGradient>
          </defs>
        )}

        {ticks.map((tick) => (
          <g key={tick}>
            <line
              x1={plot.x}
              x2={plot.x + plot.width}
              y1={y(tick)}
              y2={y(tick)}
              stroke={tick === 0 ? CHART_INK.axis : CHART_INK.grid}
              strokeWidth={1}
            />
            <text
              x={plot.x - 10}
              y={y(tick)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize={11}
              className="tabular"
              fill={CHART_INK.muted}
            >
              {formatCompact(tick)}
            </text>
          </g>
        ))}

        {buckets.map((bucket, index) =>
          index % labelStride === 0 ? (
            <text
              key={bucket}
              x={xs[index]}
              y={plot.y + plot.height + 17}
              textAnchor={index === 0 ? "start" : index === buckets.length - 1 ? "end" : "middle"}
              fontSize={11}
              fill={CHART_INK.muted}
            >
              {formatBucket(bucket, interval)}
            </text>
          ) : null,
        )}

        {hover !== null && (
          <line
            x1={xs[hover]}
            x2={xs[hover]}
            y1={plot.y}
            y2={plot.y + plot.height}
            stroke={CHART_INK.axis}
            strokeWidth={1}
          />
        )}

        {series.map((one, index) => {
          const ys = one.values.map((value) => y(value));
          const color = seriesColor(index);
          return (
            <g key={one.label}>
              {singleSeries && <path d={areaPath(xs, ys, baseline)} fill={`url(#${gradientId})`} />}
              <path
                d={linePath(xs, ys)}
                fill="none"
                stroke={color}
                strokeWidth={CHART_MARKS.lineWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* The end marker anchors the series; a ring keeps it legible over other lines. */}
              {xs.length > 0 && (
                <circle
                  cx={xs.at(-1)}
                  cy={ys.at(-1)}
                  r={CHART_MARKS.markerRadius}
                  fill={color}
                  stroke={CHART_INK.surface}
                  strokeWidth={CHART_MARKS.markerRing}
                />
              )}
              {hover !== null && (
                <circle
                  cx={xs[hover]}
                  cy={ys[hover]}
                  r={CHART_MARKS.markerRadius}
                  fill={color}
                  stroke={CHART_INK.surface}
                  strokeWidth={CHART_MARKS.markerRing}
                />
              )}
            </g>
          );
        })}
      </svg>

      {hover !== null && xs[hover] !== undefined && (
        <ChartTooltip
          x={xs[hover] ?? 0}
          y={plot.y + plot.height / 2}
          containerWidth={width}
          title={formatBucket(buckets[hover] ?? "", interval)}
          rows={hoverRows}
        />
      )}
    </div>
  );
}
