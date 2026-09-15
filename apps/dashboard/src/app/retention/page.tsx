"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useRetention } from "../../api/queries.ts";
import { ChartFrame, DataTable } from "../../components/charts/ChartFrame.tsx";
import { RetentionGrid } from "../../components/charts/RetentionGrid.tsx";
import { DateRangePicker } from "../../components/query/DateRangePicker.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { SaveReportButton } from "../../components/query/SaveReportButton.tsx";
import { useReportSeed } from "../../components/query/useReportSpec.ts";
import { PageHeader } from "../../components/shell/AppShell.tsx";
import { Card, Field, Segmented, TextInput } from "../../components/ui/primitives.tsx";
import { formatBucket, presetRange } from "../../lib/dates.ts";
import { formatNumber, formatPercent } from "../../lib/format.ts";
import {
  defaultRetentionSpec,
  isRetentionSpecReady,
  normalizeRetentionSpec,
  type RetentionSpec,
} from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

const INTERVALS: ReadonlyArray<RetentionSpec["interval"]> = ["day", "week", "month"];
const PERIOD_LABELS: Readonly<Record<RetentionSpec["interval"], string>> = {
  day: "Day",
  week: "Week",
  month: "Month",
};

function RetentionBuilder() {
  const scope = useScope();
  const [spec, setSpec] = useState<RetentionSpec>(() => defaultRetentionSpec(presetRange("30d")));
  const [separateReturn, setSeparateReturn] = useState(false);
  const seed = useReportSeed<"retention">(
    "retention",
    useCallback((saved: RetentionSpec) => {
      setSpec(saved);
      setSeparateReturn(saved.return_event !== undefined);
    }, []),
  );

  const ready = isRetentionSpecReady(spec);
  const wireSpec = useMemo(() => (ready ? normalizeRetentionSpec(spec) : null), [ready, spec]);
  const retention = useRetention(scope, wireSpec);

  function patch(next: Partial<RetentionSpec>): void {
    setSpec((previous) => ({ ...previous, ...next }));
  }

  const cohorts = retention.data?.cohorts ?? [];
  const periods = retention.data?.periods ?? spec.periods;
  const periodIndexes = Array.from({ length: periods }, (_, index) => index);
  const unit = spec.interval;

  return (
    <>
      <PageHeader
        title="Retention"
        description={seed.reportName ?? "Cohorts by the period they started in, and who came back"}
        actions={
          <>
            <DateRangePicker
              value={spec.date_range}
              onChange={(date_range) => patch({ date_range })}
            />
            <SaveReportButton
              kind="retention"
              spec={wireSpec as unknown as Record<string, unknown>}
              disabled={!ready}
              reportId={seed.reportId ?? undefined}
              defaultName={seed.reportName ?? ""}
            />
          </>
        }
      />

      <div className="flex flex-col gap-3 p-4">
        <Card title="Cohorts">
          <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Start event" className="sm:col-span-2 lg:col-span-1">
              <EventPicker
                ariaLabel="Start event"
                value={spec.start_event.name}
                onChange={(name) => patch({ start_event: { ...spec.start_event, name } })}
              />
            </Field>
            <Field label="Return event" className="sm:col-span-2 lg:col-span-1">
              {separateReturn ? (
                <EventPicker
                  ariaLabel="Return event"
                  value={spec.return_event?.name ?? ""}
                  onChange={(name) => patch({ return_event: { name, filters: [] } })}
                />
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSeparateReturn(true);
                    patch({ return_event: { name: spec.start_event.name, filters: [] } });
                  }}
                  className="control text-left text-ink-muted hover:text-ink"
                >
                  Same as start event
                </button>
              )}
            </Field>
            <Field label="Period">
              <Segmented
                label="Period"
                options={INTERVALS.map((interval) => ({
                  value: interval,
                  label: PERIOD_LABELS[interval],
                }))}
                value={spec.interval}
                onChange={(interval) => patch({ interval })}
                className="self-start"
              />
            </Field>
            <Field label="Periods" htmlFor="retention-periods">
              <TextInput
                id="retention-periods"
                type="number"
                min={1}
                max={30}
                value={spec.periods}
                onChange={(event) =>
                  patch({ periods: Math.min(30, Math.max(1, Number(event.target.value) || 1)) })
                }
              />
            </Field>
          </div>
          {separateReturn && (
            <div className="border-t border-hairline px-4 py-2">
              <button
                type="button"
                onClick={() => {
                  setSeparateReturn(false);
                  patch({ return_event: undefined });
                }}
                className="text-[12px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
              >
                Use the start event for returns
              </button>
            </div>
          )}
        </Card>

        <ChartFrame
          title="Retention"
          subtitle={`Share of each cohort returning in later ${unit}s`}
          isLoading={retention.isPending && wireSpec !== null}
          isRefetching={retention.isFetching && !retention.isPending}
          error={retention.error ?? seed.error}
          onRetry={() => void retention.refetch()}
          isEmpty={!ready || cohorts.length === 0}
          empty={{
            title: ready ? "No cohorts in this range" : "Name a start event to build cohorts",
          }}
          table={
            <DataTable
              head={["Cohort", "Users", ...periodIndexes.map((index) => `${unit} ${index}`)]}
            >
              {cohorts.map((cohort) => (
                <tr key={cohort.cohort} className="border-b border-hairline last:border-0">
                  <th scope="row" className="py-1.5 pr-4 text-left font-normal text-ink-secondary">
                    {formatBucket(cohort.cohort, unit)}
                  </th>
                  <td className="tabular py-1.5 pr-4 text-right text-ink">
                    {formatNumber(cohort.size)}
                  </td>
                  {periodIndexes.map((index) => (
                    <td key={index} className="tabular py-1.5 pr-4 text-right text-ink">
                      {cohort.size === 0
                        ? "–"
                        : `${formatNumber(cohort.values[index] ?? 0)} (${formatPercent(
                            (cohort.values[index] ?? 0) / cohort.size,
                            0,
                          )})`}
                    </td>
                  ))}
                </tr>
              ))}
            </DataTable>
          }
        >
          <div className="px-2 pb-3">
            <RetentionGrid cohorts={cohorts} periods={periods} interval={unit} />
          </div>
        </ChartFrame>
      </div>
    </>
  );
}

export default function RetentionPage() {
  return (
    <Suspense fallback={<div className="p-4 text-[12px] text-ink-muted">Loading…</div>}>
      <RetentionBuilder />
    </Suspense>
  );
}
