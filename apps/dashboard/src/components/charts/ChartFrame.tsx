"use client";

import { type ReactNode, useId, useState } from "react";
import { Button, cx, EmptyState, ErrorState } from "../ui/primitives.tsx";
import { seriesColor } from "./theme.ts";

export interface LegendEntry {
  readonly label: string;
  readonly colorIndex: number;
  readonly value?: string;
}

/**
 * Identity never rests on color alone: two or more series always get a
 * legend. A single series gets none, because the card title already names it.
 */
export function Legend({
  entries,
  mark,
}: {
  readonly entries: readonly LegendEntry[];
  readonly mark: "line" | "rect";
}) {
  if (entries.length < 2) {
    return null;
  }
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-3">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-1.5 text-[12px] text-ink-secondary">
          {mark === "line" ? (
            <span
              aria-hidden
              className="h-0.5 w-3 rounded-full"
              style={{ background: seriesColor(entry.colorIndex) }}
            />
          ) : (
            <span
              aria-hidden
              className="size-2.5 rounded-[2px]"
              style={{ background: seriesColor(entry.colorIndex) }}
            />
          )}
          <span className="text-ink">{entry.label}</span>
          {entry.value !== undefined && (
            <span className="tabular text-ink-muted">{entry.value}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export interface ChartFrameProps {
  readonly title: ReactNode;
  readonly subtitle?: ReactNode;
  readonly actions?: ReactNode;
  readonly legend?: readonly LegendEntry[];
  readonly legendMark?: "line" | "rect";
  /** Rendered when there is nothing to plot. */
  readonly empty?: { readonly title: string; readonly hint?: ReactNode };
  readonly isEmpty?: boolean;
  readonly error?: Error | null;
  readonly onRetry?: () => void;
  /** True while a refetch is in flight: the chart dims but keeps its frame. */
  readonly isRefetching?: boolean;
  readonly isLoading?: boolean;
  /** The accessible alternative to the chart; always available, never a fallback. */
  readonly table: ReactNode;
  readonly children: ReactNode;
}

/**
 * Every chart on the dashboard sits in one of these: it owns the title,
 * legend, the loading/error/empty states, and the table view toggle that
 * keeps every plotted number reachable without a pointer.
 */
export function ChartFrame({
  title,
  subtitle,
  actions,
  legend = [],
  legendMark = "line",
  empty,
  isEmpty = false,
  error = null,
  onRetry,
  isRefetching = false,
  isLoading = false,
  table,
  children,
}: ChartFrameProps) {
  const [showTable, setShowTable] = useState(false);
  const tableId = useId();

  return (
    <section className="rounded-md border border-hairline bg-surface">
      <header className="flex items-start justify-between gap-3 border-b border-hairline px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-[13px] font-semibold text-ink">{title}</h2>
          {subtitle !== undefined && (
            <p className="mt-0.5 text-[12px] text-ink-secondary">{subtitle}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          <Button
            variant="ghost"
            aria-expanded={showTable}
            aria-controls={tableId}
            onClick={() => setShowTable((previous) => !previous)}
          >
            {showTable ? "Chart" : "Table"}
          </Button>
        </div>
      </header>

      {error !== null ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : isLoading ? (
        <div className="px-4 py-12 text-center text-[12px] text-ink-muted">Loading…</div>
      ) : isEmpty ? (
        <EmptyState title={empty?.title ?? "No data in this range"} hint={empty?.hint} />
      ) : showTable ? (
        <div id={tableId} className="overflow-x-auto px-4 py-3">
          {table}
        </div>
      ) : (
        <>
          <div className={cx("px-2 pt-3 transition-opacity", isRefetching && "opacity-60")}>
            {children}
          </div>
          <Legend entries={legend} mark={legendMark} />
        </>
      )}
    </section>
  );
}

/** The table view's own styling, shared by every chart. */
export function DataTable({
  head,
  children,
}: {
  readonly head: readonly ReactNode[];
  readonly children: ReactNode;
}) {
  return (
    <table className="w-full border-collapse text-[12px]">
      <thead>
        <tr className="border-b border-hairline text-left">
          {head.map((cell, index) => (
            <th
              // biome-ignore lint/suspicious/noArrayIndexKey: header cells are a fixed, ordered list
              key={index}
              scope="col"
              className={cx(
                "py-1.5 pr-4 font-medium text-ink-muted",
                index > 0 && "text-right tabular",
              )}
            >
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}
