"use client";

import {
  type UseMutationResult,
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import type { FunnelSpec, InsightsSpec, ReportKind, RetentionSpec } from "../lib/specs.ts";
import { apiRequest, type Scope, toQueryString } from "./client.ts";
import type {
  ApiKeyKind,
  ApiKeyListResponse,
  CreatedProjectResponse,
  EventListResponse,
  EventNamesResponse,
  FunnelResponse,
  InsightsResponse,
  IssuedApiKey,
  PersonResponse,
  ProjectListResponse,
  Report,
  ReportListResponse,
  RetentionResponse,
} from "./types.ts";

/**
 * Query keys start with the project id so switching projects never shows the
 * previous project's cached numbers. The token is not part of any key: signing
 * out clears the whole cache instead.
 */
export const keys = {
  projects: () => ["projects"] as const,
  projectKeys: (projectId: string) => ["project-keys", projectId] as const,
  eventNames: (projectId: string, days: number) => ["event-names", projectId, days] as const,
  events: (projectId: string, params: unknown) => ["events", projectId, params] as const,
  insights: (projectId: string, spec: InsightsSpec) => ["insights", projectId, spec] as const,
  funnel: (projectId: string, spec: FunnelSpec) => ["funnel", projectId, spec] as const,
  retention: (projectId: string, spec: RetentionSpec) => ["retention", projectId, spec] as const,
  reports: (projectId: string) => ["reports", projectId] as const,
  person: (projectId: string, distinctId: string) => ["person", projectId, distinctId] as const,
};

const NO_SCOPE: Scope = { token: "", projectId: "" };

export function useProjects(token: string | null): UseQueryResult<ProjectListResponse> {
  return useQuery({
    queryKey: keys.projects(),
    enabled: token !== null,
    queryFn: ({ signal }) =>
      apiRequest<ProjectListResponse>({ token: token ?? "" }, "/api/v1/admin/projects", {
        signal,
      }),
  });
}

/**
 * The created project is not added to the list here: the caller shows the
 * issued keys first (they are revealed once) and adopts the project when the
 * user is done reading them.
 */
export function useCreateProject(
  token: string | null,
): UseMutationResult<CreatedProjectResponse, Error, { readonly name: string }> {
  return useMutation({
    mutationFn: (input) =>
      apiRequest<CreatedProjectResponse>({ token: token ?? "" }, "/api/v1/admin/projects", {
        method: "POST",
        body: { name: input.name },
      }),
  });
}

/** Every key a project has been issued, revoked ones included; admin token only. */
export function useProjectKeys(
  token: string | null,
  projectId: string | null,
): UseQueryResult<ApiKeyListResponse> {
  return useQuery({
    queryKey: keys.projectKeys(projectId ?? ""),
    enabled: token !== null && projectId !== null,
    queryFn: ({ signal }) =>
      apiRequest<ApiKeyListResponse>(
        { token: token ?? "" },
        `/api/v1/admin/projects/${projectId ?? ""}/keys`,
        { signal },
      ),
  });
}

export interface IssueKeyInput {
  readonly projectId: string;
  readonly kind: ApiKeyKind;
  readonly name: string;
}

/** Issues a key; the response carries the secret exactly once. */
export function useIssueKey(
  token: string | null,
): UseMutationResult<IssuedApiKey, Error, IssueKeyInput> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) =>
      apiRequest<IssuedApiKey>(
        { token: token ?? "" },
        `/api/v1/admin/projects/${input.projectId}/keys`,
        { method: "POST", body: { kind: input.kind, name: input.name } },
      ),
    onSuccess: (_, input) =>
      client.invalidateQueries({ queryKey: keys.projectKeys(input.projectId) }),
  });
}

export function useRevokeKey(
  token: string | null,
): UseMutationResult<void, Error, { readonly projectId: string; readonly keyId: string }> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input) =>
      apiRequest<void>({ token: token ?? "" }, `/api/v1/admin/keys/${input.keyId}`, {
        method: "DELETE",
      }),
    onSuccess: (_, input) =>
      client.invalidateQueries({ queryKey: keys.projectKeys(input.projectId) }),
  });
}

export function useEventNames(scope: Scope | null, days = 30): UseQueryResult<EventNamesResponse> {
  return useQuery({
    queryKey: keys.eventNames(scope?.projectId ?? "", days),
    enabled: scope !== null,
    staleTime: 60_000,
    queryFn: ({ signal }) =>
      apiRequest<EventNamesResponse>(scope ?? NO_SCOPE, `/api/v1/events/names?days=${days}`, {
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
  scope: Scope | null,
  params: EventListParams,
  options: { readonly staleTime?: number } = {},
): UseQueryResult<EventListResponse> {
  return useQuery({
    queryKey: keys.events(scope?.projectId ?? "", params),
    enabled: scope !== null,
    // The explorer is a live tail; a short stale time keeps paging snappy.
    staleTime: options.staleTime ?? 5_000,
    queryFn: ({ signal }) =>
      apiRequest<EventListResponse>(
        scope ?? NO_SCOPE,
        `/api/v1/events${toQueryString({ ...params })}`,
        {
          signal,
        },
      ),
  });
}

export function usePerson(
  scope: Scope | null,
  distinctId: string | null,
): UseQueryResult<PersonResponse> {
  return useQuery({
    queryKey: keys.person(scope?.projectId ?? "", distinctId ?? ""),
    enabled: scope !== null && distinctId !== null,
    retry: false,
    queryFn: ({ signal }) =>
      apiRequest<PersonResponse>(
        scope ?? NO_SCOPE,
        `/api/v1/persons${toQueryString({ distinct_id: distinctId ?? "" })}`,
        { signal },
      ),
  });
}

export function useInsights(
  scope: Scope | null,
  spec: InsightsSpec | null,
): UseQueryResult<InsightsResponse> {
  return useQuery({
    queryKey: keys.insights(scope?.projectId ?? "", spec ?? ({} as InsightsSpec)),
    enabled: scope !== null && spec !== null,
    // Keeps the previous render on screen while a new range loads.
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<InsightsResponse>(scope ?? NO_SCOPE, "/api/v1/query/insights", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useFunnel(
  scope: Scope | null,
  spec: FunnelSpec | null,
): UseQueryResult<FunnelResponse> {
  return useQuery({
    queryKey: keys.funnel(scope?.projectId ?? "", spec ?? ({} as FunnelSpec)),
    enabled: scope !== null && spec !== null,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<FunnelResponse>(scope ?? NO_SCOPE, "/api/v1/query/funnels", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useRetention(
  scope: Scope | null,
  spec: RetentionSpec | null,
): UseQueryResult<RetentionResponse> {
  return useQuery({
    queryKey: keys.retention(scope?.projectId ?? "", spec ?? ({} as RetentionSpec)),
    enabled: scope !== null && spec !== null,
    placeholderData: (previous) => previous,
    queryFn: ({ signal }) =>
      apiRequest<RetentionResponse>(scope ?? NO_SCOPE, "/api/v1/query/retention", {
        method: "POST",
        body: spec,
        signal,
      }),
  });
}

export function useReports(scope: Scope | null): UseQueryResult<ReportListResponse> {
  return useQuery({
    queryKey: keys.reports(scope?.projectId ?? ""),
    enabled: scope !== null,
    queryFn: ({ signal }) =>
      apiRequest<ReportListResponse>(scope ?? NO_SCOPE, "/api/v1/reports", { signal }),
  });
}

export interface SaveReportInput {
  readonly id?: string;
  readonly kind: ReportKind;
  readonly name: string;
  readonly spec: Record<string, unknown>;
}

export function useSaveReport(
  scope: Scope | null,
): UseMutationResult<Report, Error, SaveReportInput> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveReportInput) =>
      apiRequest<Report>(
        scope ?? NO_SCOPE,
        input.id === undefined ? "/api/v1/reports" : `/api/v1/reports/${input.id}`,
        {
          method: input.id === undefined ? "POST" : "PUT",
          body: { kind: input.kind, name: input.name, spec: input.spec },
        },
      ),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reports(scope?.projectId ?? "") }),
  });
}

export function useDeleteReport(scope: Scope | null): UseMutationResult<void, Error, string> {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiRequest<void>(scope ?? NO_SCOPE, `/api/v1/reports/${id}`, { method: "DELETE" }),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.reports(scope?.projectId ?? "") }),
  });
}
