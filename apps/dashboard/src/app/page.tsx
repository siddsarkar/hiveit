"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useEventNames, useInsights } from "../api/queries.ts";
import { useReadKey } from "../auth/SessionProvider.tsx";
import { ChartFrame, DataTable } from "../components/charts/ChartFrame.tsx";
import { StatTile } from "../components/charts/StatTile.tsx";
import { TimeSeriesChart } from "../components/charts/TimeSeriesChart.tsx";
import { DateRangePicker } from "../components/query/DateRangePicker.tsx";
import { PageHeader } from "../components/shell/AppShell.tsx";
import { Card, EmptyState } from "../components/ui/primitives.tsx";
import { defaultInterval, formatBucket, INTERVAL_LABELS, presetRange } from "../lib/dates.ts";
import { formatNumber } from "../lib/format.ts";
import type { InsightsSpec } from "../lib/specs.ts";

/** The overview leads with the busiest events, so a fresh install shows something real. */
const TOP_EVENTS = 3;

export default function OverviewPage() {
  const readKey = useReadKey();
  const [range, setRange] = useState(() => presetRange("30d"));
  const names = useEventNames(readKey);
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

  const insights = useInsights(readKey, spec);
  const uniqueSpec = useMemo<InsightsSpec | null>(
    () => (spec === null ? null : { ...spec, measure: "unique_users" }),
    [spec],
  );
  const unique = useInsights(readKey, uniqueSpec);

  const totalEvents = (insights.data?.series ?? []).reduce((sum, series) => sum + series.total, 0);
  const uniqueUsers = Math.max(0, ...(unique.data?.series ?? []).map((series) => series.total));
  const busiest = insights.data?.series[0];

  return (
    <>
      <PageHeader
        title="Overview"
        description="The busiest events in this project"
        actions={<DateRangePicker value={range} onChange={setRange} />}
      />

      {names.isSuccess && (names.data?.events.length ?? 0) === 0 ? (
        <div className="p-6">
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
        </div>
      ) : (
        <div className="flex flex-col gap-4 p-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatTile
              label="Events"
              value={totalEvents}
              hint={`Top ${topEvents.length} events in range`}
              trend={busiest?.data.map((point) => point.value)}
            />
            <StatTile label="Unique users" value={uniqueUsers} hint="Busiest event, persons" />
            <StatTile
              label="Event types"
              value={names.data?.events.length ?? 0}
              hint="Seen in 30 days"
            />
          </div>

          <ChartFrame
            title="Event volume"
            subtitle={`${INTERVAL_LABELS[interval]} totals`}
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
                  <tr key={bucket} className="border-b border-hairline last:border-0">
                    <th
                      scope="row"
                      className="py-1.5 pr-4 text-left font-normal text-ink-secondary"
                    >
                      {formatBucket(bucket, interval)}
                    </th>
                    {(insights.data?.series ?? []).map((series) => (
                      <td key={series.event} className="tabular py-1.5 pr-4 text-right text-ink">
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

          <Card title="Recent event types" subtitle="Counted over the last 30 days">
            <ul className="divide-y divide-hairline">
              {(names.data?.events ?? []).slice(0, 8).map((event) => (
                <li key={event.name} className="flex items-center justify-between px-4 py-2">
                  <Link
                    href={`/explorer/?event=${encodeURIComponent(event.name)}`}
                    className="truncate text-[13px] text-ink hover:text-accent"
                  >
                    {event.name}
                  </Link>
                  <span className="tabular shrink-0 text-[12px] text-ink-secondary">
                    {formatNumber(event.count)}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
    </>
  );
}
