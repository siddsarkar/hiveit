export const REPORT_KINDS = ["insights", "funnel", "retention"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];

/** A saved query the dashboard can reopen. `spec` is the normalised query body for `kind`. */
export interface Report {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly kind: ReportKind;
  readonly spec: Readonly<Record<string, unknown>>;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewReport {
  readonly id: string;
  readonly projectId: string;
  readonly name: string;
  readonly kind: ReportKind;
  readonly spec: Readonly<Record<string, unknown>>;
}

export interface ReportUpdate {
  readonly name: string;
  readonly spec: Readonly<Record<string, unknown>>;
}
