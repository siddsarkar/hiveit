"use client";

import { Suspense, useCallback, useMemo, useState } from "react";
import { useFunnel } from "../../api/queries.ts";
import { ChartFrame, DATA_CELL, DATA_ROW, DataTable } from "../../components/charts/ChartFrame.tsx";
import { FunnelChart } from "../../components/charts/FunnelChart.tsx";
import { DateRangePicker } from "../../components/query/DateRangePicker.tsx";
import { EventPicker } from "../../components/query/EventPicker.tsx";
import { FilterEditor } from "../../components/query/FilterEditor.tsx";
import { SaveReportButton } from "../../components/query/SaveReportButton.tsx";
import { useReportSeed } from "../../components/query/useReportSpec.ts";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import { CloseIcon, PlusIcon } from "../../components/shell/icons.tsx";
import { Select } from "../../components/ui/Dropdown.tsx";
import { Button, Card, Field, IconButton, TextInput } from "../../components/ui/primitives.tsx";
import { presetRange } from "../../lib/dates.ts";
import { formatDuration, formatNumber, formatPercent } from "../../lib/format.ts";
import { defaultFunnelSpec, type FunnelSpec, isFunnelSpecReady } from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

type WindowUnit = FunnelSpec["conversion_window"]["unit"];

const UNITS: ReadonlyArray<{ value: WindowUnit; label: string }> = [
  { value: "minute", label: "minutes" },
  { value: "hour", label: "hours" },
  { value: "day", label: "days" },
  { value: "week", label: "weeks" },
];
const MAX_STEPS = 10;

function FunnelBuilder() {
  const scope = useScope();
  const [spec, setSpec] = useState<FunnelSpec>(() => defaultFunnelSpec(presetRange("30d")));
  const seed = useReportSeed<"funnel">(
    "funnel",
    useCallback((saved: FunnelSpec) => setSpec(saved), []),
  );

  const ready = isFunnelSpecReady(spec);
  const wireSpec = useMemo(() => (ready ? spec : null), [ready, spec]);
  const funnel = useFunnel(scope, wireSpec);

  function patch(next: Partial<FunnelSpec>): void {
    setSpec((previous) => ({ ...previous, ...next }));
  }

  function patchStep(index: number, next: Partial<FunnelSpec["steps"][number]>): void {
    patch({
      steps: spec.steps.map((step, position) => (position === index ? { ...step, ...next } : step)),
    });
  }

  const steps = funnel.data?.steps ?? [];
  const overall = steps.at(-1)?.conversion_rate ?? 0;

  return (
    <>
      <PageHeader
        title="Funnels"
        description={
          seed.reportName ?? "Users completing steps in order, within a conversion window"
        }
        actions={
          <>
            <DateRangePicker
              value={spec.date_range}
              onChange={(date_range) => patch({ date_range })}
            />
            <SaveReportButton
              kind="funnel"
              spec={wireSpec as unknown as Record<string, unknown>}
              disabled={!ready}
              reportId={seed.reportId ?? undefined}
              defaultName={seed.reportName ?? ""}
            />
          </>
        }
      />

      <PageBody>
        <Card title="Steps" subtitle="In order. Other events in between are allowed.">
          <div className="flex flex-col gap-3 px-5 pb-5">
            {spec.steps.map((step, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: steps are an ordered list with no stable id
              <div key={index} className="rounded-md bg-raised p-4">
                <div className="flex items-center gap-3">
                  <span className="tabular flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-[12px] font-medium text-accent">
                    {index + 1}
                  </span>
                  <EventPicker
                    className="flex-1"
                    ariaLabel={`Step ${index + 1} event`}
                    value={step.name}
                    onChange={(name) => patchStep(index, { name })}
                  />
                  <IconButton
                    label={`Remove step ${index + 1}`}
                    disabled={spec.steps.length <= 2}
                    onClick={() =>
                      patch({ steps: spec.steps.filter((_, position) => position !== index) })
                    }
                  >
                    <CloseIcon size={16} />
                  </IconButton>
                </div>
                <div className="mt-3 sm:pl-10">
                  <FilterEditor
                    label="Step filters"
                    filters={step.filters}
                    eventName={step.name}
                    onChange={(filters) => patchStep(index, { filters })}
                  />
                </div>
              </div>
            ))}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <Button
                disabled={spec.steps.length >= MAX_STEPS}
                onClick={() => patch({ steps: [...spec.steps, { name: "", filters: [] }] })}
              >
                <PlusIcon size={15} />
                Step
              </Button>
              <Field label="Conversion window">
                <div className="flex items-center gap-2">
                  <TextInput
                    aria-label="Conversion window"
                    type="number"
                    min={1}
                    className="w-20"
                    value={spec.conversion_window.value}
                    onChange={(event) =>
                      patch({
                        conversion_window: {
                          ...spec.conversion_window,
                          value: Math.max(1, Number(event.target.value) || 1),
                        },
                      })
                    }
                  />
                  <Select
                    label="Conversion window unit"
                    className="w-32"
                    options={UNITS}
                    value={spec.conversion_window.unit}
                    onChange={(unit) =>
                      patch({ conversion_window: { ...spec.conversion_window, unit } })
                    }
                  />
                </div>
              </Field>
            </div>
          </div>
        </Card>

        <ChartFrame
          title="Conversion"
          subtitle={
            funnel.data === undefined
              ? undefined
              : `${formatPercent(overall)} end to end within ${formatDuration(funnel.data.conversion_window_seconds)}`
          }
          isLoading={funnel.isPending && wireSpec !== null}
          isRefetching={funnel.isFetching && !funnel.isPending}
          error={funnel.error ?? seed.error}
          onRetry={() => void funnel.refetch()}
          isEmpty={!ready || steps.length === 0}
          empty={{
            title: ready ? "No users entered this funnel" : "Name every step to run the funnel",
          }}
          table={
            <DataTable head={["Step", "Users", "From first", "From previous", "Dropped off"]}>
              {steps.map((step, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: one row per step, in order
                <tr key={index} className={DATA_ROW}>
                  <th
                    scope="row"
                    className={`${DATA_CELL} text-left font-normal text-ink-secondary`}
                  >
                    {step.name}
                  </th>
                  <td className={`tabular ${DATA_CELL} text-right text-ink`}>
                    {formatNumber(step.count)}
                  </td>
                  <td className={`tabular ${DATA_CELL} text-right text-ink`}>
                    {formatPercent(step.conversion_rate)}
                  </td>
                  <td className={`tabular ${DATA_CELL} text-right text-ink`}>
                    {index === 0 ? "–" : formatPercent(step.step_conversion_rate)}
                  </td>
                  <td className={`tabular ${DATA_CELL} text-right text-ink`}>
                    {index === 0 ? "–" : formatNumber(step.drop_off)}
                  </td>
                </tr>
              ))}
            </DataTable>
          }
        >
          <FunnelChart steps={steps} />
        </ChartFrame>
      </PageBody>
    </>
  );
}

export default function FunnelsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[12px] text-ink-muted">Loading…</div>}>
      <FunnelBuilder />
    </Suspense>
  );
}
