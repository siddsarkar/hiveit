import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import type { IssuedApiKey, ProjectService } from "./service.ts";
import { API_KEY_KINDS, type ApiKey, type Project } from "./types.ts";

const nameSchema = z.string().trim().min(1).max(100);

const projectResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  created_at: z.iso.datetime(),
});

const apiKeyResponseSchema = z.object({
  id: z.uuid(),
  project_id: z.uuid(),
  kind: z.enum(API_KEY_KINDS),
  name: z.string(),
  key_prefix: z.string(),
  created_at: z.iso.datetime(),
  revoked_at: z.iso.datetime().nullable(),
});

const issuedApiKeyResponseSchema = apiKeyResponseSchema.extend({
  /** Shown once. Not retrievable later. */
  secret: z.string(),
});

const projectIdParams = z.object({ project_id: z.uuid() });
const keyIdParams = z.object({ key_id: z.uuid() });

function toProjectResponse(project: Project): z.output<typeof projectResponseSchema> {
  return { id: project.id, name: project.name, created_at: project.createdAt.toISOString() };
}

function toApiKeyResponse(key: ApiKey): z.output<typeof apiKeyResponseSchema> {
  return {
    id: key.id,
    project_id: key.projectId,
    kind: key.kind,
    name: key.name,
    key_prefix: key.keyPrefix,
    created_at: key.createdAt.toISOString(),
    revoked_at: key.revokedAt === null ? null : key.revokedAt.toISOString(),
  };
}

function toIssuedApiKeyResponse(key: IssuedApiKey): z.output<typeof issuedApiKeyResponseSchema> {
  return { ...toApiKeyResponse(key), secret: key.secret };
}

export interface AdminRouteDependencies {
  readonly projectService: ProjectService;
  readonly requireAdmin: onRequestAsyncHookHandler;
}

/** Operator endpoints, guarded by the admin token. There is no self-service signup. */
export function adminRoutes(deps: AdminRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    app.addHook("onRequest", deps.requireAdmin);

    app.post(
      "/api/v1/admin/projects",
      {
        schema: {
          body: z.strictObject({ name: nameSchema }),
          response: {
            201: z.object({
              project: projectResponseSchema,
              api_keys: z.array(issuedApiKeyResponseSchema),
            }),
          },
        },
      },
      async (request, reply) => {
        const created = await deps.projectService.createProject(request.body);
        return reply.code(201).send({
          project: toProjectResponse(created.project),
          api_keys: created.apiKeys.map(toIssuedApiKeyResponse),
        });
      },
    );

    app.get(
      "/api/v1/admin/projects",
      {
        schema: {
          response: { 200: z.object({ projects: z.array(projectResponseSchema) }) },
        },
      },
      async () => {
        const projects = await deps.projectService.listProjects();
        return { projects: projects.map(toProjectResponse) };
      },
    );

    app.get(
      "/api/v1/admin/projects/:project_id/keys",
      {
        schema: {
          params: projectIdParams,
          response: { 200: z.object({ api_keys: z.array(apiKeyResponseSchema) }) },
        },
      },
      async (request) => {
        const keys = await deps.projectService.listApiKeys(request.params.project_id);
        return { api_keys: keys.map(toApiKeyResponse) };
      },
    );

    app.post(
      "/api/v1/admin/projects/:project_id/keys",
      {
        schema: {
          params: projectIdParams,
          body: z.strictObject({ kind: z.enum(API_KEY_KINDS), name: nameSchema }),
          response: { 201: issuedApiKeyResponseSchema },
        },
      },
      async (request, reply) => {
        const issued = await deps.projectService.issueApiKey({
          projectId: request.params.project_id,
          kind: request.body.kind,
          name: request.body.name,
        });
        return reply.code(201).send(toIssuedApiKeyResponse(issued));
      },
    );

    app.delete(
      "/api/v1/admin/keys/:key_id",
      {
        schema: { params: keyIdParams },
      },
      async (request, reply) => {
        await deps.projectService.revokeApiKey(request.params.key_id);
        return reply.code(204).send();
      },
    );
  };
}
