"use client";

import Link from "next/link";
import { useState } from "react";
import { useDeleteReport, useReports } from "../../api/queries.ts";
import { PageBody, PageHeader } from "../../components/shell/AppShell.tsx";
import { FunnelIcon, RetentionIcon, TrashIcon, TrendsIcon } from "../../components/shell/icons.tsx";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
} from "../../components/ui/primitives.tsx";
import { formatRelative } from "../../lib/dates.ts";
import { REPORT_KIND_LABELS, REPORT_KIND_PATHS } from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

const KIND_ICONS = { insights: TrendsIcon, funnel: FunnelIcon, retention: RetentionIcon } as const;

/** One line of what a saved query does, read off its spec. */
function describe(kind: keyof typeof KIND_ICONS, spec: Readonly<Record<string, unknown>>): string {
  if (kind === "insights") {
    const events = (spec.events as ReadonlyArray<{ name: string }> | undefined) ?? [];
    const measure = spec.measure === "unique_users" ? "unique users" : "events";
    const breakdown = spec.breakdown as { property: string } | undefined;
    return `${events.map((event) => event.name).join(", ")} · ${measure}, ${String(spec.interval)}${
      breakdown === undefined ? "" : ` by ${breakdown.property}`
    }`;
  }
  if (kind === "funnel") {
    const steps = (spec.steps as ReadonlyArray<{ name: string }> | undefined) ?? [];
    return steps.map((step) => step.name).join(" → ");
  }
  const start = spec.start_event as { name: string } | undefined;
  const back = spec.return_event as { name: string } | undefined;
  return `${start?.name ?? ""} → ${back?.name ?? start?.name ?? ""}, ${String(spec.periods)} ${String(spec.interval)}s`;
}

export default function ReportsPage() {
  const scope = useScope();
  const reports = useReports(scope);
  const remove = useDeleteReport(scope);
  const [confirming, setConfirming] = useState<string | null>(null);

  return (
    <>
      <PageHeader title="Saved reports" description="Queries kept for this project" />

      <PageBody>
        <Card>
          {reports.isError ? (
            <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
          ) : reports.isPending ? (
            <div className="px-5 py-16 text-center text-[12px] text-ink-muted">Loading…</div>
          ) : reports.data.reports.length === 0 ? (
            <EmptyState
              title="No saved reports"
              hint="Build a query on Trends, Funnels or Retention and save it; it will show up here."
              action={
                <Link href="/insights/">
                  <Button variant="primary">Build a trend</Button>
                </Link>
              }
            />
          ) : (
            <ul className="p-2">
              {reports.data.reports.map((report) => {
                const Icon = KIND_ICONS[report.kind];
                const isConfirming = confirming === report.id;
                return (
                  <li
                    key={report.id}
                    className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-md px-3 py-2.5 transition-colors hover:bg-raised"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
                      <Icon size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`${REPORT_KIND_PATHS[report.kind]}?report=${report.id}`}
                        className="block truncate text-[13px] font-medium text-ink hover:text-accent"
                      >
                        {report.name}
                      </Link>
                      <p className="truncate text-[11.5px] text-ink-muted">
                        {describe(report.kind, report.spec)}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge>{REPORT_KIND_LABELS[report.kind]}</Badge>
                      <span className="hidden text-[11.5px] text-ink-muted sm:block">
                        Updated {formatRelative(report.updated_at)}
                      </span>
                      {isConfirming ? (
                        <div className="flex items-center gap-1.5">
                          <Button
                            variant="danger"
                            disabled={remove.isPending}
                            onClick={() => {
                              remove.mutate(report.id);
                              setConfirming(null);
                            }}
                          >
                            Delete
                          </Button>
                          <Button variant="ghost" onClick={() => setConfirming(null)}>
                            Keep
                          </Button>
                        </div>
                      ) : (
                        <IconButton
                          label={`Delete ${report.name}`}
                          onClick={() => setConfirming(report.id)}
                        >
                          <TrashIcon size={17} />
                        </IconButton>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
        {remove.error !== null && (
          <p role="alert" className="text-[12px] text-danger">
            {remove.error.message}
          </p>
        )}
      </PageBody>
    </>
  );
}
