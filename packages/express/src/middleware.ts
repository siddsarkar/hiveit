import { type ClientOptions, HiveitClient, HiveitError } from "@hiveit/core";
import type { Request, RequestHandler } from "express";
import { createRequestAnalytics, type RequestAnalytics } from "./request-analytics.ts";
import { VERSION } from "./version.ts";

declare global {
  namespace Express {
    interface Request {
      hiveit: RequestAnalytics;
    }
  }
}

export interface HiveitMiddlewareOptions {
  readonly client: HiveitClient;
  /**
   * Resolves the distinct id for a request: the logged-in user id, or the
   * anonymous id your browser SDK stores in a cookie. Return undefined when
   * there is none; tracking calls then report `missing_distinct_id`.
   */
  readonly distinctId?: ((req: Request) => string | undefined) | undefined;
}

/** A client that reports itself as this adapter. Same options as `@hiveit/core`. */
export function createClient(options: Omit<ClientOptions, "sdk">): HiveitClient {
  return new HiveitClient({ ...options, sdk: { name: "@hiveit/express", version: VERSION } });
}

/** Attaches `req.hiveit`, bound to the id resolved for the request. */
export function hiveit(options: HiveitMiddlewareOptions): RequestHandler {
  const { client, distinctId: resolveDistinctId } = options;
  return (req, _res, next) => {
    let distinctId: string | undefined;
    if (resolveDistinctId !== undefined) {
      try {
        distinctId = resolveDistinctId(req);
      } catch (cause) {
        client.reportError(
          new HiveitError("invalid_argument", "the distinctId resolver threw", { cause }),
        );
      }
    }
    req.hiveit = createRequestAnalytics(client, distinctId);
    next();
  };
}
