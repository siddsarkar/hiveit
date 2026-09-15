"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useEventNames, useInsights } from "../api/queries.ts";
import { ChartFrame, DATA_CELL, DATA_ROW, DataTable } from "../components/charts/ChartFrame.tsx";
import { StatTile } from "../components/charts/StatTile.tsx";
import { TimeSeriesChart } from "../components/charts/TimeSeriesChart.tsx";
import { DateRangePicker } from "../components/query/DateRangePicker.tsx";
import { PageBody, PageHeader } from "../components/shell/AppShell.tsx";
import { ActivityIcon, EventsIcon, UsersIcon } from "../components/shell/icons.tsx";
import { Card, EmptyState } from "../components/ui/primitives.tsx";
import type { DateRange } from "../lib/dates.ts";
import { defaultInterval, formatBucket, INTERVAL_LABELS, presetRange } from "../lib/dates.ts";
import { formatNumber, formatPercent } from "../lib/format.ts";
import type { InsightsSpec } from "../lib/specs.ts";
import { useScope } from "../projects/ProjectProvider.tsx";

/** The overview leads with the busiest events, so a fresh install shows something real. */
const TOP_EVENTS = 3;
const LISTED_EVENTS = 10;

/** The same length of time immediately before `range`, for period-over-period deltas. */
function previousRange(range: DateRange): DateRange {
  const from = Date.parse(range.from);
  const to = Date.parse(range.to);
  return { from: new Date(from - (to - from)).toISOString(), to: range.from };
}

export default function OverviewPage() {
  const scope = useScope();
  const [range, setRange] = useState(() => presetRange("30d"));
  const names = useEventNames(scope);
  const interval = defaultInterval(range);

  const topEvents = useMemo(
    () => (names.data?.events ?? []).slice(0, TOP_EVENTS).map((event) => event.name),
    [names.data],
  );

  const spec = useMemo<InsightsSpec | null>(
    () =>
      topEvents.length === 0
        ? null
        : {
            events: topEvents.map((name) => ({ name })),
            date_range: range,
            interval,
            measure: "total",
            filters: [],
          },
    [topEvents, range, interval],
  );
  const insights = useInsights(scope, spec);

  const uniqueSpec = useMemo<InsightsSpec | null>(
    () => (spec === null ? null : { ...spec, measure: "unique_users" }),
    [spec],
  );
  const unique = useInsights(scope, uniqueSpec);

  // The period before, at the same interval, so every tile can show a change.
  const before = useMemo(() => previousRange(range), [range]);
  const previousSpec = useMemo<InsightsSpec | null>(
    () => (spec === null ? null : { ...spec, date_range: before }),
    [spec, before],
  );
  const previous = useInsights(scope, previousSpec);
  const previousUniqueSpec = useMemo<InsightsSpec | null>(
    () => (uniqueSpec === null ? null : { ...uniqueSpec, date_range: before }),
    [uniqueSpec, before],
  );
  const previousUnique = useInsights(scope, previousUniqueSpec);

  const sum = (series: ReadonlyArray<{ total: number }> | undefined) =>
    (series ?? []).reduce((total, one) => total + one.total, 0);
  const peak = (series: ReadonlyArray<{ total: number }> | undefined) =>
    Math.max(0, ...(series ?? []).map((one) => one.total));

  const totalEvents = sum(insights.data?.series);
  const uniqueUsers = peak(unique.data?.series);
  const busiest = insights.data?.series[0];
  const allEvents = names.data?.events ?? [];
  const grandTotal = allEvents.reduce((total, event) => total + event.count, 0);

  return (
    <>
      <PageHeader
        title="Overview"
        description="The busiest events in this project"
        actions={<DateRangePicker value={range} onChange={setRange} />}
      />

      {names.isSuccess && allEvents.length === 0 ? (
        <PageBody>
          <Card>
            <EmptyState
              title="No events yet"
              hint={
                <>
                  Send your first event with a write key, then reload. The{" "}
                  <Link
                    href="/explorer/"
                    className="text-accent underline-offset-2 hover:underline"
                  >
                    event explorer
                  </Link>{" "}
                  shows them as they arrive.
                </>
              }
            />
          </Card>
        </PageBody>
      ) : (
        <PageBody>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <StatTile
              label="Events"
              value={totalEvents}
              previous={previous.data === undefined ? undefined : sum(previous.data.series)}
              hint={
                previous.data !== undefined && sum(previous.data.series) === 0
                  ? "nothing in the period before"
                  : "vs the period before"
              }
              trend={busiest?.data.map((point) => point.value)}
              Icon={EventsIcon}
            />
            <StatTile
              label="Unique users"
              value={uniqueUsers}
              previous={
                previousUnique.data === undefined ? undefined : peak(previousUnique.data.series)
              }
              hint={
                previousUnique.data !== undefined && peak(previousUnique.data.series) === 0
                  ? "busiest event, persons"
                  : "vs the period before, busiest event"
              }
              Icon={UsersIcon}
            />
            <StatTile
              label="Event types"
              value={allEvents.length}
              hint="seen in the last 30 days"
              Icon={ActivityIcon}
            />
          </div>

          <ChartFrame
            title="Event volume"
            subtitle={`${INTERVAL_LABELS[interval]} totals for the top ${topEvents.length} events`}
            legend={(insights.data?.series ?? []).map((series, index) => ({
              label: series.event,
              colorIndex: index,
              value: formatNumber(series.total),
            }))}
            legendMark="line"
            isLoading={insights.isPending && spec !== null}
            isRefetching={insights.isFetching && !insights.isPending}
            error={insights.error}
            onRetry={() => void insights.refetch()}
            isEmpty={spec === null || (insights.data?.buckets.length ?? 0) === 0}
            empty={{ title: "Nothing to plot in this range" }}
            table={
              <DataTable head={["Bucket", ...(insights.data?.series ?? []).map((s) => s.event)]}>
                {(insights.data?.buckets ?? []).map((bucket, index) => (
                  <tr key={bucket} className={DATA_ROW}>
                    <th
                      scope="row"
                      className={`${DATA_CELL} text-left font-normal text-ink-secondary`}
                    >
                      {formatBucket(bucket, interval)}
                    </th>
                    {(insights.data?.series ?? []).map((series) => (
                      <td key={series.event} className={`tabular ${DATA_CELL} text-right text-ink`}>
                        {formatNumber(series.data[index]?.value ?? 0)}
                      </td>
                    ))}
                  </tr>
                ))}
              </DataTable>
            }
          >
            <TimeSeriesChart
              buckets={insights.data?.buckets ?? []}
              series={(insights.data?.series ?? []).map((series) => ({
                label: series.event,
                values: series.data.map((point) => point.value),
              }))}
              interval={interval}
              valueLabel="Events"
            />
          </ChartFrame>

          <Card title="Event types" subtitle="Counted over the last 30 days, with each one's share">
            <ul className="px-2 pb-3">
              {allEvents.slice(0, LISTED_EVENTS).map((event) => {
                const share = grandTotal === 0 ? 0 : event.count / grandTotal;
                return (
                  <li key={event.name}>
                    <Link
                      href={`/explorer/?event=${encodeURIComponent(event.name)}`}
                      className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-md px-3 py-2 transition-colors hover:bg-raised sm:grid-cols-[minmax(0,1fr)_minmax(120px,240px)_5rem_4.5rem]"
                    >
                      <span className="truncate text-[13px] text-ink">{event.name}</span>
                      <span
                        aria-hidden
                        className="col-span-2 h-1.5 overflow-hidden rounded-full bg-raised sm:col-span-1"
                      >
                        <span
                          className="block h-full rounded-full bg-accent"
                          style={{ width: `${Math.max(2, share * 100)}%` }}
                        />
                      </span>
                      <span className="tabular text-right text-[12.5px] text-ink">
                        {formatNumber(event.count)}
                      </span>
                      <span className="tabular hidden text-right text-[12px] text-ink-muted sm:block">
                        {formatPercent(share, 1)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </Card>
        </PageBody>
      )}
    </>
  );
}
