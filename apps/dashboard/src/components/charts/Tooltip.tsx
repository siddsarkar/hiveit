"use client";

import type { ReactNode } from "react";
import { clampToWidth } from "./scale.ts";
import { seriesColor } from "./theme.ts";

export interface TooltipRow {
  readonly label: string;
  readonly value: string;
  readonly colorIndex?: number;
}

/**
 * Floats above the chart, following the pointer but never leaving the frame.
 * Values lead and labels follow: the reader already knows the series and
 * wants the number. A raised surface and a hairline, no shadow.
 */
export function ChartTooltip({
  x,
  y,
  containerWidth,
  title,
  rows,
  footer,
}: {
  readonly x: number;
  readonly y: number;
  readonly containerWidth: number;
  readonly title: string;
  readonly rows: readonly TooltipRow[];
  readonly footer?: ReactNode;
}) {
  const width = 208;
  const left = clampToWidth(x - width / 2, width, containerWidth);
  return (
    <div
      role="tooltip"
      aria-hidden
      className="pointer-events-none absolute z-10 rounded-md border border-hairline bg-raised px-3 py-2"
      style={{ left, top: Math.max(0, y - 8), width, transform: "translateY(-100%)" }}
    >
      <p className="eyebrow">{title}</p>
      <ul className="mt-1.5 flex flex-col gap-1">
        {rows.map((row) => (
          <li key={row.label} className="flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-center gap-1.5">
              {row.colorIndex !== undefined && (
                <span
                  aria-hidden
                  className="h-1 w-3 shrink-0 rounded-full"
                  style={{ background: seriesColor(row.colorIndex) }}
                />
              )}
              <span className="truncate text-[12px] text-ink-secondary">{row.label}</span>
            </span>
            <span className="tabular shrink-0 text-[12.5px] font-medium text-ink">{row.value}</span>
          </li>
        ))}
      </ul>
      {footer !== undefined && (
        <p className="mt-1.5 border-t border-hairline pt-1.5 text-[11px] text-ink-muted">
          {footer}
        </p>
      )}
    </div>
  );
}
