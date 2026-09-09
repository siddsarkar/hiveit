import { z } from "zod";
import type { AnalyticsEvent } from "../events/event.ts";
import type { AliasCommand, IdentifyCommand } from "./types.ts";

/** Reserved event names and property keys; the SDKs emit exactly these. */
export const IDENTIFY_EVENT = "$identify";
export const CREATE_ALIAS_EVENT = "$create_alias";
export const ANONYMOUS_DISTINCT_ID_PROPERTY = "$anon_distinct_id";
export const SET_PROPERTIES_PROPERTY = "$set";
export const ALIAS_PROPERTY = "$alias";

const distinctId = z.string().min(1).max(200);

/** Other keys are allowed and ignored, so SDKs can add context without breaking older servers. */
export const identifyPropertiesSchema = z.looseObject({
  [ANONYMOUS_DISTINCT_ID_PROPERTY]: distinctId.optional(),
  [SET_PROPERTIES_PROPERTY]: z.record(z.string().min(1).max(200), z.unknown()).optional(),
});

export const aliasPropertiesSchema = z.looseObject({
  [ALIAS_PROPERTY]: distinctId,
});

export function isIdentityEvent(name: string): boolean {
  return name === IDENTIFY_EVENT || name === CREATE_ALIAS_EVENT;
}

export type IdentityCommand =
  | { readonly kind: "identify"; readonly command: IdentifyCommand }
  | { readonly kind: "alias"; readonly command: AliasCommand };

/**
 * Turns a validated `$identify`/`$create_alias` event into a command. Returns
 * null for any other event. Throws if the properties do not validate, which
 * cannot happen for events that passed the ingest schema.
 */
export function toIdentityCommand(event: AnalyticsEvent): IdentityCommand | null {
  if (event.name === IDENTIFY_EVENT) {
    const properties = identifyPropertiesSchema.parse(event.properties);
    return {
      kind: "identify",
      command: {
        projectId: event.projectId,
        distinctId: event.distinctId,
        anonymousDistinctId: properties[ANONYMOUS_DISTINCT_ID_PROPERTY] ?? null,
        setProperties: properties[SET_PROPERTIES_PROPERTY] ?? {},
      },
    };
  }
  if (event.name === CREATE_ALIAS_EVENT) {
    const properties = aliasPropertiesSchema.parse(event.properties);
    return {
      kind: "alias",
      command: {
        projectId: event.projectId,
        distinctId: event.distinctId,
        alias: properties[ALIAS_PROPERTY],
      },
    };
  }
  return null;
}
