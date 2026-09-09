import { type HiveitClient, HiveitError, type Properties } from "@hiveit/core";

export interface TrackOptions {
  /** Overrides the id resolved for this request. */
  readonly distinctId?: string | undefined;
  readonly timestamp?: Date | undefined;
}

export interface AliasOptions {
  readonly distinctId?: string | undefined;
}

/** What `req.hiveit` exposes: the client bound to the id resolved for this request. */
export interface RequestAnalytics {
  /** The id events are attributed to: the resolved id, or the user id after identify(). */
  readonly distinctId: string | undefined;
  track(event: string, properties?: Properties, options?: TrackOptions): void;
  /**
   * Declares who the request user is. When the request carried an anonymous
   * id that differs from `distinctId`, the service merges that history into
   * the user. Later calls in the same request are attributed to the user.
   */
  identify(distinctId: string, properties?: Properties): void;
  alias(alias: string, options?: AliasOptions): void;
}

export function createRequestAnalytics(
  client: HiveitClient,
  resolvedDistinctId: string | undefined,
): RequestAnalytics {
  let currentDistinctId = resolvedDistinctId;

  const resolve = (override: string | undefined, action: string): string | null => {
    const id = override ?? currentDistinctId;
    if (id === undefined) {
      client.reportError(
        new HiveitError(
          "missing_distinct_id",
          `${action} dropped: no distinct id for this request. Configure the distinctId resolver on hiveit() or pass options.distinctId.`,
        ),
      );
      return null;
    }
    return id;
  };

  return {
    get distinctId() {
      return currentDistinctId;
    },
    track(event, properties, options = {}) {
      const id = resolve(options.distinctId, `track("${event}")`);
      if (id !== null) {
        client.capture({ event, distinctId: id, properties, timestamp: options.timestamp });
      }
    },
    identify(userId, properties) {
      const anonymousId =
        currentDistinctId !== undefined && currentDistinctId !== userId
          ? currentDistinctId
          : undefined;
      client.identify({ distinctId: userId, anonymousId, properties });
      currentDistinctId = userId;
    },
    alias(alias, options = {}) {
      const id = resolve(options.distinctId, "alias");
      if (id !== null) {
        client.alias({ distinctId: id, alias });
      }
    },
  };
}
