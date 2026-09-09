import { randomUUID } from "node:crypto";
import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError } from "../../errors.ts";
import { getAuth } from "../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../plugins/rate-limit.ts";
import { funnelQuerySchema } from "../query/funnels/spec.ts";
import { insightsQuerySchema } from "../query/insights/spec.ts";
import { retentionQuerySchema } from "../query/retention/spec.ts";
import type { ReportRepository } from "./repository.ts";
import { REPORT_KINDS, type Report } from "./types.ts";

const nameSchema = z.string().trim().min(1).max(120);

/** The spec is validated with the query schema of its kind, so a saved report always runs. */
const createReportSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("insights"), name: nameSchema, spec: insightsQuerySchema }),
  z.strictObject({ kind: z.literal("funnel"), name: nameSchema, spec: funnelQuerySchema }),
  z.strictObject({ kind: z.literal("retention"), name: nameSchema, spec: retentionQuerySchema }),
]);

const updateReportSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("insights"), name: nameSchema, spec: insightsQuerySchema }),
  z.strictObject({ kind: z.literal("funnel"), name: nameSchema, spec: funnelQuerySchema }),
  z.strictObject({ kind: z.literal("retention"), name: nameSchema, spec: retentionQuerySchema }),
]);

const reportResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: z.enum(REPORT_KINDS),
  spec: z.record(z.string(), z.unknown()),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

const idParams = z.object({ id: z.uuid() });

function toResponse(report: Report): z.output<typeof reportResponseSchema> {
  return {
    id: report.id,
    name: report.name,
    kind: report.kind,
    spec: { ...report.spec },
    created_at: report.createdAt.toISOString(),
    updated_at: report.updatedAt.toISOString(),
  };
}

function requireReport(report: Report | null): Report {
  if (report === null) {
    throw new NotFoundError("Report not found");
  }
  return report;
}

export interface ReportRouteDependencies {
  readonly reports: ReportRepository;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
}

/** Saved reports, scoped to the read key's project. */
export function reportRoutes(deps: ReportRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.addHook("onRequest", deps.requireReadKey);

    app.get(
      "/api/v1/reports",
      {
        schema: { response: { 200: z.object({ reports: z.array(reportResponseSchema) }) } },
        config: { rateLimit: deps.rateLimit },
      },
      async (request) => {
        const reports = await deps.reports.list(getAuth(request).projectId);
        return { reports: reports.map(toResponse) };
      },
    );

    app.post(
      "/api/v1/reports",
      {
        schema: { body: createReportSchema, response: { 201: reportResponseSchema } },
        config: { rateLimit: deps.rateLimit },
      },
      async (request, reply) => {
        const report = await deps.reports.create({
          id: randomUUID(),
          projectId: getAuth(request).projectId,
          name: request.body.name,
          kind: request.body.kind,
          spec: request.body.spec,
        });
        return reply.code(201).send(toResponse(report));
      },
    );

    app.get(
      "/api/v1/reports/:id",
      {
        schema: { params: idParams, response: { 200: reportResponseSchema } },
        config: { rateLimit: deps.rateLimit },
      },
      async (request) => {
        const report = await deps.reports.find(getAuth(request).projectId, request.params.id);
        return toResponse(requireReport(report));
      },
    );

    app.put(
      "/api/v1/reports/:id",
      {
        schema: {
          params: idParams,
          body: updateReportSchema,
          response: { 200: reportResponseSchema },
        },
        config: { rateLimit: deps.rateLimit },
      },
      async (request) => {
        const projectId = getAuth(request).projectId;
        const existing = requireReport(await deps.reports.find(projectId, request.params.id));
        if (existing.kind !== request.body.kind) {
          throw new NotFoundError(`Report not found for kind ${request.body.kind}`);
        }
        const updated = await deps.reports.update(projectId, request.params.id, {
          name: request.body.name,
          spec: request.body.spec,
        });
        return toResponse(requireReport(updated));
      },
    );

    app.delete(
      "/api/v1/reports/:id",
      {
        schema: { params: idParams },
        config: { rateLimit: deps.rateLimit },
      },
      async (request, reply) => {
        const deleted = await deps.reports.delete(getAuth(request).projectId, request.params.id);
        if (!deleted) {
          throw new NotFoundError("Report not found");
        }
        return reply.code(204).send();
      },
    );
  };
}
