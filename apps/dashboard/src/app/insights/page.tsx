"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useInsights } from "../../api/queries.ts";
import { useReadKey } from "../../auth/SessionProvider.tsx";
import { ChartFrame, DataTable } from "../../components/charts/ChartFrame.tsx";
import { TimeSeriesChart } from "../../components/charts/TimeSeriesChart.tsx";
import { DateRangePicker } from "../../components/query/DateRangePicker.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { FilterEditor } from "../../components/query/FilterEditor.tsx";
import { SaveReportButton } from "../../components/query/SaveReportButton.tsx";
import { useReportSeed } from "../../components/query/useReportSpec.ts";
import { PageHeader } from "../../components/shell/AppShell.tsx";
import { Button, Card, Field, Select, TextInput } from "../../components/ui/primitives.tsx";
import {
  defaultInterval,
  formatBucket,
  INTERVAL_LABELS,
  type Interval,
  presetRange,
} from "../../lib/dates.ts";
import { formatNumber } from "../../lib/format.ts";
import {
  defaultInsightsSpec,
  type InsightsSpec,
  isInsightsSpecReady,
  normalizeInsightsSpec,
} from "../../lib/specs.ts";

const INTERVALS: readonly Interval[] = ["hour", "day", "week", "month"];
const MAX_EVENTS = 10;

function InsightsBuilder() {
  const readKey = useReadKey();
  const [spec, setSpec] = useState<InsightsSpec>(() => {
    const range = presetRange("30d");
    return { ...defaultInsightsSpec(range, defaultInterval(range)), events: [{ name: "" }] };
  });

  const seed = useReportSeed<"insights">(
    "insights",
    useCallback((saved: InsightsSpec) => setSpec(saved), []),
  );

  const ready = isInsightsSpecReady(spec);
  const wireSpec = useMemo(() => (ready ? normalizeInsightsSpec(spec) : null), [ready, spec]);
  const insights = useInsights(readKey, wireSpec);

  function patch(next: Partial<InsightsSpec>): void {
    setSpec((previous) => ({ ...previous, ...next }));
  }

  return (
    <>
      <PageHeader
        title="Trends"
        description={seed.reportName ?? "Event counts and unique users over time"}
        actions={
          <>
            <DateRangePicker
              value={spec.date_range}
              onChange={(date_range) =>
                patch({ date_range, interval: defaultInterval(date_range) })
              }
            />
            <SaveReportButton
              kind="insights"
              spec={wireSpec as unknown as Record<string, unknown>}
              disabled={!ready}
              reportId={seed.reportId ?? undefined}
              defaultName={seed.reportName ?? ""}
            />
          </>
        }
      />

      <div className="flex flex-col gap-4 p-6">
        <Card title="Query">
          <div className="flex flex-col gap-4 p-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
                  Events
                </span>
                <Button
                  variant="ghost"
                  disabled={spec.events.length >= MAX_EVENTS}
                  onClick={() => patch({ events: [...spec.events, { name: "" }] })}
                >
                  + Event
                </Button>
              </div>
              {spec.events.map((event, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: series are an ordered list with no stable id
                <div key={index} className="flex items-center gap-1.5">
                  <div className="flex-1">
                    <EventPicker
                      ariaLabel={`Event ${index + 1}`}
                      value={event.name}
                      onChange={(name) =>
                        patch({
                          events: spec.events.map((current, position) =>
                            position === index ? { name } : current,
                          ),
                        })
                      }
                    />
                  </div>
                  <Button
                    variant="ghost"
                    aria-label={`Remove event ${index + 1}`}
                    disabled={spec.events.length === 1}
                    onClick={() =>
                      patch({ events: spec.events.filter((_, position) => position !== index) })
                    }
                  >
                    ✕
                  </Button>
                </div>
              ))}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Measure" htmlFor="measure">
                <Select
                  id="measure"
                  value={spec.measure}
                  onChange={(event) =>
                    patch({ measure: event.target.value as InsightsSpec["measure"] })
                  }
                >
                  <option value="total">Total events</option>
                  <option value="unique_users">Unique users</option>
                </Select>
              </Field>
              <Field label="Interval" htmlFor="interval">
                <Select
                  id="interval"
                  value={spec.interval}
                  onChange={(event) => patch({ interval: event.target.value as Interval })}
                >
                  {INTERVALS.map((interval) => (
                    <option key={interval} value={interval}>
                      {interval}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Break down by property" htmlFor="breakdown">
                <TextInput
                  id="breakdown"
                  placeholder="none"
                  value={spec.breakdown?.property ?? ""}
                  onChange={(event) =>
                    patch({
                      breakdown:
                        event.target.value.length === 0
                          ? undefined
                          : { property: event.target.value, limit: 8 },
                    })
                  }
                />
              </Field>
            </div>

            <FilterEditor filters={spec.filters} onChange={(filters) => patch({ filters })} />
          </div>
        </Card>

        <ChartFrame
          title={spec.measure === "total" ? "Events" : "Unique users"}
          subtitle={`${INTERVAL_LABELS[spec.interval]}, UTC`}
          legend={(insights.data?.series ?? []).map((series, index) => ({
            label:
              series.breakdown_value === null
                ? series.event
                : `${series.event} · ${series.breakdown_value === "" ? "(not set)" : series.breakdown_value}`,
            colorIndex: index,
            value: formatNumber(series.total),
          }))}
          isLoading={insights.isPending && wireSpec !== null}
          isRefetching={insights.isFetching && !insights.isPending}
          error={insights.error ?? seed.error}
          onRetry={() => void insights.refetch()}
          isEmpty={!ready || (insights.data?.buckets.length ?? 0) === 0}
          empty={{
            title: ready ? "Nothing in this range" : "Name an event to plot",
            hint: ready
              ? undefined
              : "Pick an event above; suggestions come from the last 30 days.",
          }}
          table={
            <DataTable
              head={["Bucket", ...(insights.data?.series ?? []).map((series) => series.event)]}
            >
              {(insights.data?.buckets ?? []).map((bucket, index) => (
                <tr key={bucket} className="border-b border-hairline last:border-0">
                  <th scope="row" className="py-1.5 pr-4 text-left font-normal text-ink-secondary">
                    {formatBucket(bucket, spec.interval)}
                  </th>
                  {(insights.data?.series ?? []).map((series, seriesIndex) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: one column per series, in order
                      key={seriesIndex}
                      className="tabular py-1.5 pr-4 text-right text-ink"
                    >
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
              label:
                series.breakdown_value === null
                  ? series.event
                  : `${series.event} · ${series.breakdown_value === "" ? "(not set)" : series.breakdown_value}`,
              values: series.data.map((point) => point.value),
            }))}
            interval={spec.interval}
            valueLabel={spec.measure === "total" ? "Events" : "Unique users"}
          />
        </ChartFrame>
      </div>
    </>
  );
}

export default function InsightsPage() {
  // useSearchParams needs a Suspense boundary in a static export.
  return (
    <Suspense fallback={<div className="p-6 text-[12px] text-ink-muted">Loading…</div>}>
      <InsightsBuilder />
    </Suspense>
  );
}
