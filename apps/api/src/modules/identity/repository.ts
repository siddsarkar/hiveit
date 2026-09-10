import type {
  AliasCommand,
  DistinctIdMapping,
  IdentifyCommand,
  IdentityResult,
  MappingCursor,
  Person,
} from "./types.ts";

export interface IdentityRepository {
  /** Applies `$identify` atomically for the project. Idempotent. */
  identify(command: IdentifyCommand): Promise<IdentityResult>;
  /** Applies `$create_alias` atomically for the project. Idempotent. */
  alias(command: AliasCommand): Promise<IdentityResult>;
  findPersonByDistinctId(projectId: string, distinctId: string): Promise<Person | null>;
  /**
   * Mapping rows changed after the cursor, ordered by (updated_at, version),
   * for mirroring into ClickHouse. Returns at most `limit` rows.
   */
  listDistinctIdMappings(after: MappingCursor, limit: number): Promise<DistinctIdMapping[]>;
}
