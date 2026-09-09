export type Properties = Record<string, unknown>;

export interface SdkInfo {
  readonly name: string;
  readonly version: string;
}

/** One event exactly as `POST /e` expects it. The field names are the wire contract. */
export interface WireEvent {
  readonly event_id: string;
  readonly event: string;
  readonly distinct_id: string;
  readonly timestamp: string;
  readonly properties: Properties;
}

export interface WireBatch {
  readonly events: readonly WireEvent[];
  readonly sdk: SdkInfo;
}

/** Reserved event names and property keys the service gives meaning to. */
export const IDENTIFY_EVENT = "$identify";
export const CREATE_ALIAS_EVENT = "$create_alias";
export const ANONYMOUS_DISTINCT_ID_PROPERTY = "$anon_distinct_id";
export const SET_PROPERTIES_PROPERTY = "$set";
export const ALIAS_PROPERTY = "$alias";
