export type PersonProperties = Readonly<Record<string, unknown>>;

/** What the planner needs to know about a person to decide a merge. */
export interface PersonSnapshot {
  readonly id: string;
  readonly isIdentified: boolean;
  readonly properties: PersonProperties;
  readonly distinctIds: readonly string[];
}

export interface Person extends PersonSnapshot {
  readonly projectId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface IdentifyCommand {
  readonly projectId: string;
  readonly distinctId: string;
  /** The id the user had before logging in; its history is merged into `distinctId`. */
  readonly anonymousDistinctId: string | null;
  readonly setProperties: PersonProperties;
}

export interface AliasCommand {
  readonly projectId: string;
  readonly distinctId: string;
  /** Another id that should resolve to the same person. */
  readonly alias: string;
}

export type IdentityOutcome =
  /** A new identified person was created. */
  | "created"
  /** An existing anonymous person became identified. */
  | "identified"
  /** An already identified person had its properties updated. */
  | "updated"
  /** An anonymous history was folded into the person. */
  | "merged"
  /** An unowned id was attached to the person. */
  | "linked"
  /** Both ids belong to identified persons; they were deliberately left apart. */
  | "refused_both_identified"
  | "noop";

export interface IdentityResult {
  readonly outcome: IdentityOutcome;
  /** The person `distinctId` resolves to after the command; null only for a no-op on unknown ids. */
  readonly personId: string | null;
}

/** One row of the distinct id -> person mapping, as mirrored into ClickHouse. */
export interface DistinctIdMapping {
  readonly projectId: string;
  readonly distinctId: string;
  readonly personId: string;
  readonly version: number;
  /** Millisecond precision on both sides so a cursor round-trips exactly. */
  readonly updatedAt: Date;
}

/** Keyset cursor over (updated_at, version). */
export interface MappingCursor {
  readonly updatedAt: Date;
  readonly version: number;
}
