import type { InsightsRow, ResolvedInsightsQuery } from "../query/insights/spec.ts";
import type { AnalyticsEvent } from "./event.ts";

/**
 * The storage boundary for events. ClickHouse is the only production
 * implementation; the interface exists so the HTTP layer is testable with an
 * in-memory double and so the engine can be swapped without touching routes.
 */
export interface EventStore {
  insertEvents(events: readonly AnalyticsEvent[]): Promise<void>;
  queryInsights(projectId: string, query: ResolvedInsightsQuery): Promise<InsightsRow[]>;
  /** Resolves when the store is reachable; rejects otherwise. Used by /ready. */
  ping(): Promise<void>;
}
