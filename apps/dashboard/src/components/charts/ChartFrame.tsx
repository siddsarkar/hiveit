"use client";

import { type ReactNode, useId, useState } from "react";
import { cx, EmptyState, ErrorState, Segmented } from "../ui/primitives.tsx";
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
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-5 pt-1 pb-4">
      {entries.map((entry) => (
        <li key={entry.label} className="flex items-center gap-2 text-[12px] text-ink-secondary">
          {mark === "line" ? (
            <span
              aria-hidden
              className="h-1 w-3.5 rounded-full"
              style={{ background: seriesColor(entry.colorIndex) }}
            />
          ) : (
            <span
              aria-hidden
              className="size-2.5 rounded-[3px]"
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

type View = "chart" | "table";

const VIEWS: ReadonlyArray<{ value: View; label: string }> = [
  { value: "chart", label: "Chart" },
  { value: "table", label: "Table" },
];

/**
 * Every chart on the dashboard sits in one of these: it owns the title,
 * legend, the loading/error/empty states, and the chart/table switch that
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
  const [view, setView] = useState<View>("chart");
  const tableId = useId();

  return (
    <section className="rounded-lg bg-surface">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h2 className="text-[14px] font-medium text-ink">{title}</h2>
          {subtitle !== undefined && (
            <p className="mt-0.5 text-[12px] text-ink-muted">{subtitle}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
          <Segmented options={VIEWS} value={view} onChange={setView} label="View as" />
        </div>
      </header>

      {error !== null ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : isLoading ? (
        <div className="px-5 py-16 text-center text-[12px] text-ink-muted">Loading…</div>
      ) : isEmpty ? (
        <EmptyState title={empty?.title ?? "No data in this range"} hint={empty?.hint} />
      ) : view === "table" ? (
        <div id={tableId} className="overflow-x-auto px-5 pb-4">
          {table}
        </div>
      ) : (
        <>
          <div className={cx("px-3 pt-2 transition-opacity", isRefetching && "opacity-60")}>
            {children}
          </div>
          <Legend entries={legend} mark={legendMark} />
          {legend.length < 2 && <div className="pb-3" />}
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
    <table className="w-full border-collapse text-[12.5px]">
      <thead>
        <tr className="text-left">
          {head.map((cell, index) => (
            <th
              // biome-ignore lint/suspicious/noArrayIndexKey: header cells are a fixed, ordered list
              key={index}
              scope="col"
              className={cx(
                "eyebrow bg-raised py-2 pr-4 pl-3 first:rounded-l-md last:rounded-r-md",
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

/** A body row for DataTable: quiet until hovered, no rules. */
export const DATA_ROW = "transition-colors hover:bg-raised";
export const DATA_CELL = "py-2 pr-4 pl-3";
