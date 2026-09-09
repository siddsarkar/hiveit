import type { onRequestAsyncHookHandler } from "fastify";
import type { FastifyPluginAsyncZod } from "fastify-type-provider-zod";
import { z } from "zod";
import { NotFoundError } from "../../errors.ts";
import { getAuth } from "../../plugins/auth.ts";
import type { RateLimitRouteConfig } from "../../plugins/rate-limit.ts";
import type { IdentityService } from "./service.ts";
import type { Person } from "./types.ts";

const personResponseSchema = z.object({
  id: z.uuid(),
  is_identified: z.boolean(),
  properties: z.record(z.string(), z.unknown()),
  distinct_ids: z.array(z.string()),
  created_at: z.iso.datetime(),
  updated_at: z.iso.datetime(),
});

function toPersonResponse(person: Person): z.output<typeof personResponseSchema> {
  return {
    id: person.id,
    is_identified: person.isIdentified,
    properties: { ...person.properties },
    distinct_ids: [...person.distinctIds],
    created_at: person.createdAt.toISOString(),
    updated_at: person.updatedAt.toISOString(),
  };
}

export interface PersonRouteDependencies {
  readonly identityService: IdentityService;
  readonly requireReadKey: onRequestAsyncHookHandler;
  readonly rateLimit: RateLimitRouteConfig;
}

export function personRoutes(deps: PersonRouteDependencies): FastifyPluginAsyncZod {
  return async (app) => {
    /** Looks a person up by any of their distinct ids. */
    app.get(
      "/api/v1/persons",
      {
        schema: {
          querystring: z.object({ distinct_id: z.string().min(1).max(200) }),
          response: { 200: z.object({ person: personResponseSchema }) },
        },
        config: { rateLimit: deps.rateLimit },
        onRequest: [deps.requireReadKey],
      },
      async (request) => {
        const auth = getAuth(request);
        const person = await deps.identityService.findPerson(
          auth.projectId,
          request.query.distinct_id,
        );
        if (person === null) {
          throw new NotFoundError("No person has this distinct id");
        }
        return { person: toPersonResponse(person) };
      },
    );
  };
}
