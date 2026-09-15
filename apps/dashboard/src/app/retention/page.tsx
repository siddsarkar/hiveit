"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useRetention } from "../../api/queries.ts";
import { ChartFrame, DATA_CELL, DATA_ROW, DataTable } from "../../components/charts/ChartFrame.tsx";
import { RetentionGrid } from "../../components/charts/RetentionGrid.tsx";
import { DateRangePicker } from "../../components/query/DateRangePicker.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { FilterEditor } from "../../components/query/FilterEditor.tsx";
import { SaveReportButton } from "../../components/query/SaveReportButton.tsx";
import { useReportSeed } from "../../components/query/useReportSpec.ts";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import { Select } from "../../components/ui/Dropdown.tsx";
import { Card, Field, TextInput } from "../../components/ui/primitives.tsx";
import { formatBucket, presetRange } from "../../lib/dates.ts";
import { formatNumber, formatPercent } from "../../lib/format.ts";
import {
  defaultRetentionSpec,
  isRetentionSpecReady,
  normalizeRetentionSpec,
  type RetentionSpec,
} from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

const INTERVALS: ReadonlyArray<{ value: RetentionSpec["interval"]; label: string }> = [
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
];

type ReturnMode = "same" | "other";
const RETURN_MODES: ReadonlyArray<{ value: ReturnMode; label: string; hint: string }> = [
  { value: "same", label: "Same as start event", hint: "Came back and did it again" },
  { value: "other", label: "A different event", hint: "Came back and did something else" },
];

function RetentionBuilder() {
  const scope = useScope();
  const [spec, setSpec] = useState<RetentionSpec>(() => defaultRetentionSpec(presetRange("30d")));
  const [returnMode, setReturnMode] = useState<ReturnMode>("same");
  const seed = useReportSeed<"retention">(
    "retention",
    useCallback((saved: RetentionSpec) => {
      setSpec(saved);
      setReturnMode(saved.return_event === undefined ? "same" : "other");
    }, []),
  );

  const ready = isRetentionSpecReady(spec);
  const wireSpec = useMemo(() => (ready ? normalizeRetentionSpec(spec) : null), [ready, spec]);
  const retention = useRetention(scope, wireSpec);

  function patch(next: Partial<RetentionSpec>): void {
    setSpec((previous) => ({ ...previous, ...next }));
  }

  function chooseReturnMode(mode: ReturnMode): void {
    setReturnMode(mode);
    patch({
      return_event: mode === "same" ? undefined : { name: spec.start_event.name, filters: [] },
    });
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

      <PageBody>
        <Card title="Cohorts">
          <div className="flex flex-col gap-5 px-5 pb-5">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <Field label="Start event">
                <EventPicker
                  ariaLabel="Start event"
                  value={spec.start_event.name}
                  onChange={(name) => patch({ start_event: { ...spec.start_event, name } })}
                />
              </Field>
              <Field label="Return event">
                <Select
                  label="Return event"
                  options={RETURN_MODES}
                  value={returnMode}
                  onChange={chooseReturnMode}
                />
              </Field>
              <Field label="Period">
                <Select
                  label="Period"
                  options={INTERVALS}
                  value={spec.interval}
                  onChange={(interval) => patch({ interval })}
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
            {returnMode === "other" && (
              <Field label="Returning with">
                <EventPicker
                  ariaLabel="Return event name"
                  className="sm:max-w-sm"
                  value={spec.return_event?.name ?? ""}
                  onChange={(name) => patch({ return_event: { name, filters: [] } })}
                />
              </Field>
            )}
            <FilterEditor
              label="Start event filters"
              filters={spec.start_event.filters}
              eventName={spec.start_event.name}
              onChange={(filters) => patch({ start_event: { ...spec.start_event, filters } })}
            />
          </div>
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
                <tr key={cohort.cohort} className={DATA_ROW}>
                  <th
                    scope="row"
                    className={`${DATA_CELL} text-left font-normal text-ink-secondary`}
                  >
                    {formatBucket(cohort.cohort, unit)}
                  </th>
                  <td className={`tabular ${DATA_CELL} text-right text-ink`}>
                    {formatNumber(cohort.size)}
                  </td>
                  {periodIndexes.map((index) => (
                    <td key={index} className={`tabular ${DATA_CELL} text-right text-ink`}>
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
          <div className="px-2 pb-2">
            <RetentionGrid cohorts={cohorts} periods={periods} interval={unit} />
          </div>
        </ChartFrame>
      </PageBody>
    </>
  );
}

export default function RetentionPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[12px] text-ink-muted">Loading…</div>}>
      <RetentionBuilder />
    </Suspense>
  );
}
