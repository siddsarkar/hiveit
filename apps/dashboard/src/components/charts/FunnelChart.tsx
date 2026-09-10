"use client";

import { type PointerEvent as ReactPointerEvent, useState } from "react";
import type { FunnelStepResult } from "../../api/types.ts";
import { formatNumber, formatPercent } from "../../lib/format.ts";
import { barPath, plotArea } from "./scale.ts";
import { ChartTooltip } from "./Tooltip.tsx";
import { CHART_INK, CHART_MARKS, seriesColor } from "./theme.ts";
import { useChartSize } from "./useChartSize.ts";

// The right margin holds the value and rate printed past every bar tip, so a
// full-width first bar never pushes its own label off the canvas.
const MARGIN = { top: 8, right: 88, bottom: 8, left: 160 } as const;
const ROW_HEIGHT = 44;
const BAR_HEIGHT = CHART_MARKS.barMaxThickness;
const MAX_LABEL_CHARS = 22;

/**
 * Horizontal bars, one per step, all measured against the first step, so the
 * shape of the drop-off is the message. Bars are one hue: the steps are an
 * ordered sequence, not distinct identities. Every value is printed beside
 * its bar, so the tooltip only ever adds context, never the number itself.
 */
export function FunnelChart({ steps }: { readonly steps: readonly FunnelStepResult[] }) {
  const { ref, width } = useChartSize();
  const [hover, setHover] = useState<number | null>(null);

  const height = Math.max(ROW_HEIGHT, steps.length * ROW_HEIGHT) + MARGIN.top + MARGIN.bottom;
  const plot = plotArea({ width, height, ...MARGIN });
  const first = steps[0]?.count ?? 0;
  const scale = (count: number) => (first > 0 ? (count / first) * plot.width : 0);
  const hovered = hover === null ? undefined : steps[hover];

  /** One handler on the frame: the row under the pointer is a division, not a hit test. */
  function handlePointer(event: ReactPointerEvent<SVGSVGElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    const row = Math.floor((event.clientY - bounds.top - plot.y) / ROW_HEIGHT);
    setHover(row >= 0 && row < steps.length ? row : null);
  }

  return (
    <div ref={ref} className="relative">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label="Funnel conversion by step"
        onPointerMove={handlePointer}
        onPointerLeave={() => setHover(null)}
        className="touch-none select-none"
      >
        <title>Funnel conversion by step</title>
        <line
          x1={plot.x}
          x2={plot.x}
          y1={plot.y}
          y2={plot.y + plot.height}
          stroke={CHART_INK.axis}
          strokeWidth={1}
        />
        {steps.map((step, index) => {
          const rowY = plot.y + index * ROW_HEIGHT;
          const barY = rowY + (ROW_HEIGHT - BAR_HEIGHT) / 2;
          const barWidth = Math.max(0, scale(step.count));
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: two steps may share a name; position is the identity
            <g key={`${step.name}-${index}`}>
              <text
                x={plot.x - 12}
                y={rowY + ROW_HEIGHT / 2}
                textAnchor="end"
                dominantBaseline="middle"
                fontSize={12}
                fill={CHART_INK.primary}
              >
                {step.name.length > MAX_LABEL_CHARS
                  ? `${step.name.slice(0, MAX_LABEL_CHARS - 1)}\u2026`
                  : step.name}
              </text>
              <path
                d={barPath(plot.x, barY, barWidth, BAR_HEIGHT, "horizontal", CHART_MARKS.barRadius)}
                fill={seriesColor(0)}
                opacity={hover === null || hover === index ? 1 : 0.75}
              />
              {/* Value at the tip, outside the bar, so it never has to fit inside a short one. */}
              <text
                x={plot.x + barWidth + 8}
                y={barY + BAR_HEIGHT / 2}
                dominantBaseline="middle"
                fontSize={12}
                className="tabular"
                fill={CHART_INK.primary}
              >
                {formatNumber(step.count)}
              </text>
              <text
                x={plot.x + barWidth + 8}
                y={barY + BAR_HEIGHT / 2 + 14}
                dominantBaseline="middle"
                fontSize={11}
                className="tabular"
                fill={CHART_INK.muted}
              >
                {formatPercent(step.conversion_rate)}
              </text>
            </g>
          );
        })}
      </svg>

      {hover !== null && hovered !== undefined && (
        <ChartTooltip
          x={plot.x + scale(hovered.count) / 2}
          y={plot.y + hover * ROW_HEIGHT + ROW_HEIGHT / 2}
          containerWidth={width}
          title={hovered.name}
          rows={[
            { label: "Users", value: formatNumber(hovered.count) },
            { label: "From first step", value: formatPercent(hovered.conversion_rate) },
            ...(hover > 0
              ? [
                  {
                    label: "From previous step",
                    value: formatPercent(hovered.step_conversion_rate),
                  },
                  { label: "Dropped off", value: formatNumber(hovered.drop_off) },
                ]
              : []),
          ]}
        />
      )}
    </div>
  );
}
