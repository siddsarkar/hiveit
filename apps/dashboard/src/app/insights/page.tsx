"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useInsights } from "../../api/queries.ts";
import { ChartFrame, DATA_CELL, DATA_ROW, DataTable } from "../../components/charts/ChartFrame.tsx";
import { TimeSeriesChart } from "../../components/charts/TimeSeriesChart.tsx";
import { DateRangePicker } from "../../components/query/DateRangePicker.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { FilterEditor } from "../../components/query/FilterEditor.tsx";
import { SaveReportButton } from "../../components/query/SaveReportButton.tsx";
import { useProperties } from "../../components/query/useProperties.ts";
import { useReportSeed } from "../../components/query/useReportSpec.ts";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import { CloseIcon, PlusIcon } from "../../components/shell/icons.tsx";
import { Combobox, Select } from "../../components/ui/Dropdown.tsx";
import { Button, Card, Field, IconButton } from "../../components/ui/primitives.tsx";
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
import { useScope } from "../../projects/ProjectProvider.tsx";

const INTERVALS: readonly Interval[] = ["hour", "day", "week", "month"];
const MAX_EVENTS = 10;
const MEASURES = [
  { value: "total" as const, label: "Total events", hint: "Every matching event" },
  { value: "unique_users" as const, label: "Unique users", hint: "Distinct persons" },
];

function seriesLabel(series: { event: string; breakdown_value: string | null }): string {
  return series.breakdown_value === null
    ? series.event
    : `${series.event} · ${series.breakdown_value === "" ? "(not set)" : series.breakdown_value}`;
}

function InsightsBuilder() {
  const scope = useScope();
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
  const insights = useInsights(scope, wireSpec);
  const properties = useProperties(scope, spec.events[0]?.name);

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

      <PageBody>
        <Card title="Query">
          <div className="flex flex-col gap-5 px-5 pb-5">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="eyebrow">Events</span>
                <Button
                  variant="ghost"
                  disabled={spec.events.length >= MAX_EVENTS}
                  onClick={() => patch({ events: [...spec.events, { name: "" }] })}
                >
                  <PlusIcon size={15} />
                  Event
                </Button>
              </div>
              {spec.events.map((event, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: series are an ordered list with no stable id
                <div key={index} className="flex items-center gap-2">
                  <EventPicker
                    className="flex-1"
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
                  <IconButton
                    label={`Remove event ${index + 1}`}
                    disabled={spec.events.length === 1}
                    onClick={() =>
                      patch({ events: spec.events.filter((_, position) => position !== index) })
                    }
                  >
                    <CloseIcon size={16} />
                  </IconButton>
                </div>
              ))}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Measure">
                <Select
                  label="Measure"
                  options={MEASURES}
                  value={spec.measure}
                  onChange={(measure) => patch({ measure })}
                />
              </Field>
              <Field label="Interval">
                <Select
                  label="Interval"
                  options={INTERVALS.map((interval) => ({
                    value: interval,
                    label: INTERVAL_LABELS[interval],
                  }))}
                  value={spec.interval}
                  onChange={(interval) => patch({ interval })}
                />
              </Field>
              <Field label="Break down by property">
                <Combobox
                  label="Break down by property"
                  placeholder="none"
                  value={spec.breakdown?.property ?? ""}
                  onChange={(property) =>
                    patch({
                      breakdown: property.length === 0 ? undefined : { property, limit: 8 },
                    })
                  }
                  suggestions={properties.keys}
                  emptyHint="No properties seen yet"
                />
              </Field>
            </div>

            <FilterEditor
              filters={spec.filters}
              onChange={(filters) => patch({ filters })}
              eventName={spec.events[0]?.name}
            />
          </div>
        </Card>

        <ChartFrame
          title={spec.measure === "total" ? "Events" : "Unique users"}
          subtitle={`${INTERVAL_LABELS[spec.interval]}, UTC`}
          legend={(insights.data?.series ?? []).map((series, index) => ({
            label: seriesLabel(series),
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
              head={[
                "Bucket",
                ...(insights.data?.series ?? []).map((series) => seriesLabel(series)),
              ]}
            >
              {(insights.data?.buckets ?? []).map((bucket, index) => (
                <tr key={bucket} className={DATA_ROW}>
                  <th
                    scope="row"
                    className={`${DATA_CELL} text-left font-normal text-ink-secondary`}
                  >
                    {formatBucket(bucket, spec.interval)}
                  </th>
                  {(insights.data?.series ?? []).map((series, seriesIndex) => (
                    <td
                      // biome-ignore lint/suspicious/noArrayIndexKey: one column per series, in order
                      key={seriesIndex}
                      className={`tabular ${DATA_CELL} text-right text-ink`}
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
              label: seriesLabel(series),
              values: series.data.map((point) => point.value),
            }))}
            interval={spec.interval}
            valueLabel={spec.measure === "total" ? "Events" : "Unique users"}
          />
        </ChartFrame>
      </PageBody>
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
