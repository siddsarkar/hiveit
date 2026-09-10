import type { IdentityOutcome, PersonProperties, PersonSnapshot } from "./types.ts";

/**
 * The primitive steps an identity command decomposes into. Executors (the
 * in-memory model, Postgres) apply them verbatim; all decisions live here.
 */
export type IdentityAction =
  | {
      readonly type: "create_person";
      readonly personId: string;
      readonly isIdentified: boolean;
      readonly properties: PersonProperties;
      readonly distinctIds: readonly string[];
    }
  | { readonly type: "attach_distinct_id"; readonly personId: string; readonly distinctId: string }
  | { readonly type: "mark_identified"; readonly personId: string }
  /** Shallow merge; incoming keys win. */
  | {
      readonly type: "set_properties";
      readonly personId: string;
      readonly properties: PersonProperties;
    }
  /** Moves every distinct id of `source` to `target`, fills in properties `target` lacks, deletes `source`. */
  | {
      readonly type: "merge_persons";
      readonly sourcePersonId: string;
      readonly targetPersonId: string;
    };

export interface IdentityPlan {
  readonly actions: readonly IdentityAction[];
  readonly outcome: IdentityOutcome;
}

export interface IdentifyLookup {
  /** Person currently owning `distinctId`, if any. */
  readonly target: PersonSnapshot | null;
  /** Person currently owning `anonymousDistinctId`, if any. */
  readonly anonymous: PersonSnapshot | null;
}

export interface IdentifyPlanInput {
  readonly distinctId: string;
  readonly anonymousDistinctId: string | null;
  readonly setProperties: PersonProperties;
  /** Used only if a person has to be created; supplied so the planner stays pure. */
  readonly newPersonId: string;
}

const NOOP: IdentityPlan = { actions: [], outcome: "noop" };

/**
 * `$identify`: `distinctId` is a known user. The rule that shapes everything:
 * an anonymous history may be folded into an identified person, but two
 * identified persons are never merged, because that is how two real people
 * end up as one and there is no undo.
 */
export function planIdentify(lookup: IdentifyLookup, input: IdentifyPlanInput): IdentityPlan {
  const anonymousDistinctId =
    input.anonymousDistinctId === input.distinctId ? null : input.anonymousDistinctId;
  const anonymous = anonymousDistinctId === null ? null : lookup.anonymous;
  const hasProperties = Object.keys(input.setProperties).length > 0;
  const { target } = lookup;

  if (target === null) {
    if (anonymous !== null && !anonymous.isIdentified) {
      // Promote the anonymous person instead of creating a second one.
      const actions: IdentityAction[] = [
        { type: "attach_distinct_id", personId: anonymous.id, distinctId: input.distinctId },
        { type: "mark_identified", personId: anonymous.id },
      ];
      if (hasProperties) {
        actions.push({
          type: "set_properties",
          personId: anonymous.id,
          properties: input.setProperties,
        });
      }
      return { actions, outcome: "merged" };
    }
    const claimsAnonymousId = anonymousDistinctId !== null && anonymous === null;
    return {
      actions: [
        {
          type: "create_person",
          personId: input.newPersonId,
          isIdentified: true,
          properties: input.setProperties,
          distinctIds: claimsAnonymousId
            ? [input.distinctId, anonymousDistinctId]
            : [input.distinctId],
        },
      ],
      outcome: anonymous === null ? "created" : "refused_both_identified",
    };
  }

  const actions: IdentityAction[] = [];
  let outcome: IdentityOutcome = target.isIdentified ? "updated" : "identified";
  if (anonymousDistinctId !== null) {
    if (anonymous === null) {
      actions.push({
        type: "attach_distinct_id",
        personId: target.id,
        distinctId: anonymousDistinctId,
      });
      outcome = "merged";
    } else if (anonymous.id !== target.id) {
      if (anonymous.isIdentified) {
        outcome = "refused_both_identified";
      } else {
        actions.push({
          type: "merge_persons",
          sourcePersonId: anonymous.id,
          targetPersonId: target.id,
        });
        outcome = "merged";
      }
    }
  }
  if (!target.isIdentified) {
    actions.push({ type: "mark_identified", personId: target.id });
  }
  if (hasProperties) {
    actions.push({ type: "set_properties", personId: target.id, properties: input.setProperties });
  }
  return { actions, outcome };
}

export interface AliasLookup {
  /** Person currently owning `distinctId`, if any. */
  readonly primary: PersonSnapshot | null;
  /** Person currently owning `alias`, if any. */
  readonly secondary: PersonSnapshot | null;
}

export interface AliasPlanInput {
  readonly distinctId: string;
  readonly alias: string;
  readonly newPersonId: string;
}

/**
 * `$create_alias`: `alias` should resolve to the same person as `distinctId`.
 * When both ids already have persons, the anonymous one is folded into the
 * identified one; two identified persons are left apart.
 */
export function planAlias(lookup: AliasLookup, input: AliasPlanInput): IdentityPlan {
  if (input.alias === input.distinctId) {
    return NOOP;
  }
  const { primary, secondary } = lookup;
  if (primary === null && secondary === null) {
    return {
      actions: [
        {
          type: "create_person",
          personId: input.newPersonId,
          isIdentified: false,
          properties: {},
          distinctIds: [input.distinctId, input.alias],
        },
      ],
      outcome: "linked",
    };
  }
  if (primary === null && secondary !== null) {
    return {
      actions: [
        { type: "attach_distinct_id", personId: secondary.id, distinctId: input.distinctId },
      ],
      outcome: "linked",
    };
  }
  if (primary !== null && secondary === null) {
    return {
      actions: [{ type: "attach_distinct_id", personId: primary.id, distinctId: input.alias }],
      outcome: "linked",
    };
  }
  if (primary === null || secondary === null || primary.id === secondary.id) {
    return NOOP;
  }
  if (primary.isIdentified && secondary.isIdentified) {
    return { actions: [], outcome: "refused_both_identified" };
  }
  const [source, target] = secondary.isIdentified ? [primary, secondary] : [secondary, primary];
  return {
    actions: [{ type: "merge_persons", sourcePersonId: source.id, targetPersonId: target.id }],
    outcome: "merged",
  };
}

/** Property merge used when folding `source` into `target`: target wins, source fills gaps. */
export function mergeProperties(
  target: PersonProperties,
  source: PersonProperties,
): PersonProperties {
  return { ...source, ...target };
}
