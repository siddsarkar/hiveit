"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { apiRequest } from "../../api/client.ts";
import type { Report } from "../../api/types.ts";
import type { ReportKind, ReportSpecByKind } from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";

/**
 * Query builders can be opened on a saved report (`?report=<id>`). The spec
 * is loaded once and seeded into the builder's own state; from then on the
 * builder owns it, so editing never fights the fetch.
 */
export function useReportSeed<K extends ReportKind>(
  kind: K,
  apply: (spec: ReportSpecByKind[K], report: Report) => void,
): {
  readonly reportId: string | null;
  readonly reportName: string | null;
  readonly error: Error | null;
} {
  const scope = useScope();
  const reportId = useSearchParams().get("report");
  const [reportName, setReportName] = useState<string | null>(null);
  const [error, setError] = useState<Error | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: the seed runs once per report; `apply` is a fresh closure every render
  useEffect(() => {
    if (scope === null || reportId === null) {
      return;
    }
    let cancelled = false;
    apiRequest<Report>(scope, `/api/v1/reports/${reportId}`)
      .then((report) => {
        if (cancelled || report.kind !== kind) {
          return;
        }
        setReportName(report.name);
        apply(report.spec as unknown as ReportSpecByKind[K], report);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setError(cause instanceof Error ? cause : new Error("Could not load the report"));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [scope, reportId, kind]);

  return { reportId, reportName, error };
}
