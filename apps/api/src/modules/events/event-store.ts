import type { FunnelRow, ResolvedFunnelQuery } from "../query/funnels/spec.ts";
import type { InsightsRow, ResolvedInsightsQuery } from "../query/insights/spec.ts";
import type { ResolvedRetentionQuery, RetentionRow } from "../query/retention/spec.ts";
import type { AnalyticsEvent } from "./event.ts";

/**
 * The storage boundary for events. ClickHouse is the only production
 * implementation; the interface exists so the HTTP layer is testable with an
 * in-memory double and so the engine can be swapped without touching routes.
 */
export interface EventStore {
  insertEvents(events: readonly AnalyticsEvent[]): Promise<void>;
  queryInsights(projectId: string, query: ResolvedInsightsQuery): Promise<InsightsRow[]>;
  queryFunnel(projectId: string, query: ResolvedFunnelQuery): Promise<FunnelRow[]>;
  queryRetention(projectId: string, query: ResolvedRetentionQuery): Promise<RetentionRow[]>;
  /** Resolves when the store is reachable; rejects otherwise. Used by /ready. */
  ping(): Promise<void>;
}
