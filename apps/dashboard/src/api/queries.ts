"use client";

import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { FunnelSpec, InsightsSpec, ReportKind, RetentionSpec } from "../lib/specs.ts";
import { apiRequest, toQueryString } from "./client.ts";
import type {
  EventListResponse,
  EventNamesResponse,
  FunnelResponse,
  InsightsResponse,
  PersonResponse,
  Report,
  ReportListResponse,
  RetentionResponse,
} from "./types.ts";

/**
 * Query keys start with the read key so switching projects never shows the
 * previous project's cached numbers.
 */
const keys = {
  eventNames: (readKey: string, days: number) => ["event-names", readKey, days] as const,
  events: (readKey: string, params: unknown) => ["events", readKey, params] as const,
  insights: (readKey: string, spec: InsightsSpec) => ["insights", readKey, spec] as const,
  funnel: (readKey: string, spec: FunnelSpec) => ["funnel", readKey, spec] as const,
  retention: (readKey: string, spec: RetentionSpec) => ["retention", readKey, spec] as const,
  reports: (readKey: string) => ["reports", readKey] as const,
  person: (readKey: string, distinctId: string) => ["person", readKey, distinctId] as const,
};

export function useEventNames(
  readKey: string | null,
  days = 30,
): UseQueryResult<EventNamesResponse> {
  return useQuery({
    queryKey: keys.eventNames(readKey ?? "", days),
    enabled: readKey !== null,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<EventNamesResponse>(readKey ?? "", `/api/v1/events/names?days=${days}`, {
        signal,
      }),
  });
}

export interface EventListParams {
  readonly event?: string;
  readonly distinct_id?: string;
  readonly before?: string;
  readonly limit?: number;
}

export function useEvents(
  readKey: string | null,
  params: EventListParams,
): UseQueryResult<EventListResponse> {
  return useQuery({
    queryKey: keys.events(readKey ?? "", params),
    enabled: readKey !== null,
    // The explorer is a live tail; a short stale time keeps paging snappy.
    staleTime: 5_000,
    queryFn: ({ signal }) =>
      apiRequest<EventListResponse>(
        readKey ?? "",
        `/api/v1/events${toQueryString({ ...params })}`,
        {
          signal,
        },
      ),
  });
}

export function usePerson(
  readKey: string | null,
  distinctId: string | null,
): UseQueryResult<PersonResponse> {
  return useQuery({
    queryKey: keys.person(readKey ?? "", distinctId ?? ""),
    enabled: readKey !== null && distinctId !== null,
    retry: false,
    queryFn: ({ signal }) =>
      apiRequest<PersonResponse>(
        readKey ?? "",
        `/api/v1/persons${toQueryString({ distinct_id: distinctId ?? "" })}`,
        { signal },
      ),
  });
}

export function useInsights(
  readKey: string | null,
  spec: InsightsSpec | null,
): UseQueryResult<InsightsResponse> {
  return useQuery({
    queryKey: keys.insights(readKey ?? "", spec ?? ({} as InsightsSpec)),
    enabled: readKey !== null && spec !== null,
    // Keeps the previous render on screen while a new range loads.
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<InsightsResponse>(readKey ?? "", "/api/v1/query/insights", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useFunnel(
  readKey: string | null,
  spec: FunnelSpec | null,
): UseQueryResult<FunnelResponse> {
  return useQuery({
    queryKey: keys.funnel(readKey ?? "", spec ?? ({} as FunnelSpec)),
    enabled: readKey !== null && spec !== null,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<FunnelResponse>(readKey ?? "", "/api/v1/query/funnels", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useRetention(
  readKey: string | null,
  spec: RetentionSpec | null,
): UseQueryResult<RetentionResponse> {
  return useQuery({
    queryKey: keys.retention(readKey ?? "", spec ?? ({} as RetentionSpec)),
    enabled: readKey !== null && spec !== null,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<RetentionResponse>(readKey ?? "", "/api/v1/query/retention", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useReports(readKey: string | null): UseQueryResult<ReportListResponse> {
  return useQuery({
    queryKey: keys.reports(readKey ?? ""),
    enabled: readKey !== null,
    queryFn: ({ signal }) =>
      apiRequest<ReportListResponse>(readKey ?? "", "/api/v1/reports", { signal }),
  });
}

export interface SaveReportInput {
  readonly id?: string;
  readonly kind: ReportKind;
  readonly name: string;
  readonly spec: Record<string, unknown>;
}

export function useSaveReport(
  readKey: string | null,
): UseMutationResult<Report, Error, SaveReportInput> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveReportInput) =>
      apiRequest<Report>(
        readKey ?? "",
        input.id === undefined ? "/api/v1/reports" : `/api/v1/reports/${input.id}`,
        {
          method: input.id === undefined ? "POST" : "PUT",
          body: { kind: input.kind, name: input.name, spec: input.spec },
        },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reports(readKey ?? "") }),
  });
}

export function useDeleteReport(readKey: string | null): UseMutationResult<void, Error, string> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(readKey ?? "", `/api/v1/reports/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reports(readKey ?? "") }),
  });
}
