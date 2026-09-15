/**
 * Response shapes of the hiveit API, as its Zod serializers emit them. The
 * dashboard ships in the same container as the API, so the two versions
 * always match; the client still checks status codes and the error envelope.
 */

export interface ApiErrorBody {
  readonly error: { readonly code: string; readonly message: string; readonly details?: unknown };
  readonly request_id: string;
}

export interface EventNamesResponse {
  readonly since: string;
  readonly events: ReadonlyArray<{
    readonly name: string;
    readonly count: number;
    readonly last_seen: string;
  }>;
}

export interface EventListItem {
  readonly event_id: string;
  readonly event: string;
  readonly distinct_id: string;
  readonly timestamp: string;
  readonly properties: Readonly<Record<string, unknown>>;
}

export interface EventListResponse {
  readonly events: readonly EventListItem[];
  readonly next_before: string | null;
}

export interface InsightsPoint {
  readonly bucket: string;
  readonly value: number;
}

export interface InsightsSeries {
  readonly event: string;
  readonly breakdown_value: string | null;
  readonly total: number;
  readonly data: readonly InsightsPoint[];
}

export interface InsightsResponse {
  readonly interval: "hour" | "day" | "week" | "month";
  readonly measure: "total" | "unique_users";
  readonly from: string;
  readonly to: string;
  readonly buckets: readonly string[];
  readonly series: readonly InsightsSeries[];
}

export interface FunnelStepResult {
  readonly name: string;
  readonly count: number;
  readonly conversion_rate: number;
  readonly step_conversion_rate: number;
  readonly drop_off: number;
}

export interface FunnelResponse {
  readonly from: string;
  readonly to: string;
  readonly conversion_window_seconds: number;
  readonly steps: readonly FunnelStepResult[];
}

export interface RetentionCohort {
  readonly cohort: string;
  readonly size: number;
  readonly values: readonly number[];
}

export interface RetentionResponse {
  readonly interval: "day" | "week" | "month";
  readonly periods: number;
  readonly from: string;
  readonly to: string;
  readonly cohorts: readonly RetentionCohort[];
}

export interface PersonResponse {
  readonly person: {
    readonly id: string;
    readonly is_identified: boolean;
    readonly properties: Readonly<Record<string, unknown>>;
    readonly distinct_ids: readonly string[];
    readonly created_at: string;
    readonly updated_at: string;
  };
}

export interface Report {
  readonly id: string;
  readonly name: string;
  readonly kind: "insights" | "funnel" | "retention";
  readonly spec: Readonly<Record<string, unknown>>;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface ReportListResponse {
  readonly reports: readonly Report[];
}

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly created_at: string;
}

export interface ProjectListResponse {
  readonly projects: readonly Project[];
}

export type ApiKeyKind = "write" | "read";

/** A key as listed later: everything but the secret, which is shown once at issue time. */
export interface ApiKey {
  readonly id: string;
  readonly project_id: string;
  readonly kind: ApiKeyKind;
  readonly name: string;
  readonly key_prefix: string;
  readonly created_at: string;
  readonly revoked_at: string | null;
}

export interface ApiKeyListResponse {
  readonly api_keys: readonly ApiKey[];
}

export interface IssuedApiKey extends ApiKey {
  /** Shown once. Not retrievable later. */
  readonly secret: string;
}

export interface CreatedProjectResponse {
  readonly project: Project;
  readonly api_keys: readonly IssuedApiKey[];
}
