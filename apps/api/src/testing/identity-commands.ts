import fc from "fast-check";
import type { IdentityRepository } from "../modules/identity/repository.ts";
import type { IdentityResult } from "../modules/identity/types.ts";

/** A small id alphabet so random sequences collide often and exercise every merge branch. */
export const DISTINCT_IDS = ["a", "b", "c", "d", "e", "f"] as const;

export type IdentityCommandInput =
  | {
      readonly kind: "identify";
      readonly distinctId: string;
      readonly anonymousDistinctId: string | null;
      readonly setProperties: Record<string, unknown>;
    }
  | { readonly kind: "alias"; readonly distinctId: string; readonly alias: string };

const distinctIdArb = fc.constantFrom(...DISTINCT_IDS);

const propertiesArb = fc.dictionary(
  fc.constantFrom("plan", "seats", "country"),
  fc.constantFrom("pro", "free", 1, 2, true),
  { maxKeys: 2 },
);

export const identityCommandArb: fc.Arbitrary<IdentityCommandInput> = fc.oneof(
  fc.record({
    kind: fc.constant("identify" as const),
    distinctId: distinctIdArb,
    anonymousDistinctId: fc.option(distinctIdArb, { nil: null }),
    setProperties: propertiesArb,
  }),
  fc.record({
    kind: fc.constant("alias" as const),
    distinctId: distinctIdArb,
    alias: distinctIdArb,
  }),
);

export function runIdentityCommand(
  repository: IdentityRepository,
  projectId: string,
  command: IdentityCommandInput,
): Promise<IdentityResult> {
  return command.kind === "identify"
    ? repository.identify({
        projectId,
        distinctId: command.distinctId,
        anonymousDistinctId: command.anonymousDistinctId,
        setProperties: command.setProperties,
      })
    : repository.alias({ projectId, distinctId: command.distinctId, alias: command.alias });
}
