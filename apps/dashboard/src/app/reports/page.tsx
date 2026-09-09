"use client";

import Link from "next/link";
import { useDeleteReport, useReports } from "../../api/queries.ts";
import { useReadKey } from "../../auth/SessionProvider.tsx";
import { PageHeader } from "../../components/shell/AppShell.tsx";
import { Badge, Button, Card, EmptyState, ErrorState } from "../../components/ui/primitives.tsx";
import { formatRelative } from "../../lib/dates.ts";
import { REPORT_KIND_LABELS, REPORT_KIND_PATHS } from "../../lib/specs.ts";

export default function ReportsPage() {
  const readKey = useReadKey();
  const reports = useReports(readKey);
  const remove = useDeleteReport(readKey);

  return (
    <>
      <PageHeader title="Reports" description="Saved queries, shared by everyone with this key" />

      <div className="p-6">
        <Card>
          {reports.isError ? (
            <ErrorState error={reports.error} onRetry={() => void reports.refetch()} />
          ) : reports.isPending ? (
            <div className="px-4 py-12 text-center text-[12px] text-ink-muted">Loading…</div>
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
            <ul className="divide-y divide-hairline">
              {reports.data.reports.map((report) => (
                <li key={report.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <div className="min-w-0">
                    <Link
                      href={`${REPORT_KIND_PATHS[report.kind]}?report=${report.id}`}
                      className="truncate text-[13px] font-medium text-ink hover:text-accent"
                    >
                      {report.name}
                    </Link>
                    <p className="mt-0.5 flex items-center gap-2 text-[11px] text-ink-muted">
                      <Badge>{REPORT_KIND_LABELS[report.kind]}</Badge>
                      <span>Updated {formatRelative(report.updated_at)}</span>
                    </p>
                  </div>
                  <Button
                    variant="danger"
                    disabled={remove.isPending}
                    onClick={() => {
                      if (window.confirm(`Delete “${report.name}”?`)) {
                        remove.mutate(report.id);
                      }
                    }}
                  >
                    Delete
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {remove.error !== null && (
          <p role="alert" className="mt-2 text-[12px] text-danger">
            {remove.error.message}
          </p>
        )}
      </div>
    </>
  );
}
