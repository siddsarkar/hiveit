import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  DISTINCT_IDS,
  type IdentityCommandInput,
  identityCommandArb,
  runIdentityCommand,
} from "../../testing/identity-commands.ts";
import { InMemoryIdentityStore } from "./model.ts";
import { mergeProperties, planAlias, planIdentify } from "./plan.ts";
import type { PersonSnapshot } from "./types.ts";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const NEW_ID = "new-person";

function person(
  id: string,
  isIdentified: boolean,
  distinctIds: string[],
  properties: Record<string, unknown> = {},
): PersonSnapshot {
  return { id, isIdentified, distinctIds, properties };
}

describe("planIdentify", () => {
  it("creates an identified person when nothing is known", () => {
    expect(
      planIdentify(
        { target: null, anonymous: null },
        {
          distinctId: "u",
          anonymousDistinctId: "a",
          setProperties: { plan: "pro" },
          newPersonId: NEW_ID,
        },
      ),
    ).toEqual({
      actions: [
        {
          type: "create_person",
          personId: NEW_ID,
          isIdentified: true,
          properties: { plan: "pro" },
          distinctIds: ["u", "a"],
        },
      ],
      outcome: "created",
    });
  });

  it("ignores an anonymous id equal to the distinct id", () => {
    const plan = planIdentify(
      { target: null, anonymous: null },
      { distinctId: "u", anonymousDistinctId: "u", setProperties: {}, newPersonId: NEW_ID },
    );
    expect(plan.actions[0]).toMatchObject({ type: "create_person", distinctIds: ["u"] });
  });

  it("promotes an anonymous person instead of creating a second one", () => {
    expect(
      planIdentify(
        { target: null, anonymous: person("A", false, ["a"]) },
        {
          distinctId: "u",
          anonymousDistinctId: "a",
          setProperties: { plan: "pro" },
          newPersonId: NEW_ID,
        },
      ),
    ).toEqual({
      actions: [
        { type: "attach_distinct_id", personId: "A", distinctId: "u" },
        { type: "mark_identified", personId: "A" },
        { type: "set_properties", personId: "A", properties: { plan: "pro" } },
      ],
      outcome: "merged",
    });
  });

  it("refuses to take an anonymous id that belongs to an identified person", () => {
    expect(
      planIdentify(
        { target: null, anonymous: person("B", true, ["a"]) },
        { distinctId: "u", anonymousDistinctId: "a", setProperties: {}, newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [
        {
          type: "create_person",
          personId: NEW_ID,
          isIdentified: true,
          properties: {},
          distinctIds: ["u"],
        },
      ],
      outcome: "refused_both_identified",
    });
  });

  it("merges an anonymous person into the existing target", () => {
    expect(
      planIdentify(
        { target: person("U", true, ["u"]), anonymous: person("A", false, ["a"]) },
        {
          distinctId: "u",
          anonymousDistinctId: "a",
          setProperties: { seats: 3 },
          newPersonId: NEW_ID,
        },
      ),
    ).toEqual({
      actions: [
        { type: "merge_persons", sourcePersonId: "A", targetPersonId: "U" },
        { type: "set_properties", personId: "U", properties: { seats: 3 } },
      ],
      outcome: "merged",
    });
  });

  it("marks a previously anonymous target as identified", () => {
    expect(
      planIdentify(
        { target: person("U", false, ["u"]), anonymous: null },
        { distinctId: "u", anonymousDistinctId: null, setProperties: {}, newPersonId: NEW_ID },
      ),
    ).toEqual({ actions: [{ type: "mark_identified", personId: "U" }], outcome: "identified" });
  });

  it("only updates properties for a known identified target", () => {
    expect(
      planIdentify(
        { target: person("U", true, ["u"]), anonymous: null },
        {
          distinctId: "u",
          anonymousDistinctId: null,
          setProperties: { plan: "team" },
          newPersonId: NEW_ID,
        },
      ),
    ).toEqual({
      actions: [{ type: "set_properties", personId: "U", properties: { plan: "team" } }],
      outcome: "updated",
    });
  });

  it("attaches an unowned anonymous id to the target", () => {
    expect(
      planIdentify(
        { target: person("U", true, ["u"]), anonymous: null },
        { distinctId: "u", anonymousDistinctId: "a", setProperties: {}, newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [{ type: "attach_distinct_id", personId: "U", distinctId: "a" }],
      outcome: "merged",
    });
  });

  it("never merges two identified persons, but still applies properties", () => {
    expect(
      planIdentify(
        { target: person("U", true, ["u"]), anonymous: person("V", true, ["a"]) },
        {
          distinctId: "u",
          anonymousDistinctId: "a",
          setProperties: { plan: "x" },
          newPersonId: NEW_ID,
        },
      ),
    ).toEqual({
      actions: [{ type: "set_properties", personId: "U", properties: { plan: "x" } }],
      outcome: "refused_both_identified",
    });
  });

  it("is a no-op when the anonymous id already belongs to the target", () => {
    expect(
      planIdentify(
        { target: person("U", true, ["u", "a"]), anonymous: person("U", true, ["u", "a"]) },
        { distinctId: "u", anonymousDistinctId: "a", setProperties: {}, newPersonId: NEW_ID },
      ),
    ).toEqual({ actions: [], outcome: "updated" });
  });
});

describe("planAlias", () => {
  it("creates an anonymous person owning both ids when neither is known", () => {
    expect(
      planAlias(
        { primary: null, secondary: null },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [
        {
          type: "create_person",
          personId: NEW_ID,
          isIdentified: false,
          properties: {},
          distinctIds: ["u", "x"],
        },
      ],
      outcome: "linked",
    });
  });

  it("attaches the unknown id to whichever side is known", () => {
    expect(
      planAlias(
        { primary: person("U", true, ["u"]), secondary: null },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [{ type: "attach_distinct_id", personId: "U", distinctId: "x" }],
      outcome: "linked",
    });
    expect(
      planAlias(
        { primary: null, secondary: person("X", false, ["x"]) },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [{ type: "attach_distinct_id", personId: "X", distinctId: "u" }],
      outcome: "linked",
    });
  });

  it("folds the anonymous person into the identified one, whichever side it is", () => {
    expect(
      planAlias(
        { primary: person("U", true, ["u"]), secondary: person("X", false, ["x"]) },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ).actions,
    ).toEqual([{ type: "merge_persons", sourcePersonId: "X", targetPersonId: "U" }]);
    expect(
      planAlias(
        { primary: person("U", false, ["u"]), secondary: person("X", true, ["x"]) },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ).actions,
    ).toEqual([{ type: "merge_persons", sourcePersonId: "U", targetPersonId: "X" }]);
  });

  it("merges two anonymous persons into the primary", () => {
    expect(
      planAlias(
        { primary: person("U", false, ["u"]), secondary: person("X", false, ["x"]) },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ),
    ).toEqual({
      actions: [{ type: "merge_persons", sourcePersonId: "X", targetPersonId: "U" }],
      outcome: "merged",
    });
  });

  it("refuses to merge two identified persons", () => {
    expect(
      planAlias(
        { primary: person("U", true, ["u"]), secondary: person("X", true, ["x"]) },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ),
    ).toEqual({ actions: [], outcome: "refused_both_identified" });
  });

  it("does nothing for self-aliases and already-linked ids", () => {
    expect(
      planAlias(
        { primary: null, secondary: null },
        { distinctId: "u", alias: "u", newPersonId: NEW_ID },
      ).outcome,
    ).toBe("noop");
    const same = person("U", true, ["u", "x"]);
    expect(
      planAlias(
        { primary: same, secondary: same },
        { distinctId: "u", alias: "x", newPersonId: NEW_ID },
      ).outcome,
    ).toBe("noop");
  });
});

describe("mergeProperties", () => {
  it("lets the target win and fills gaps from the source", () => {
    expect(mergeProperties({ plan: "pro", seats: 1 }, { plan: "free", country: "DE" })).toEqual({
      plan: "pro",
      seats: 1,
      country: "DE",
    });
  });
});

// Property-based tests: random command sequences against the in-memory model.

const distinctIdArb = fc.constantFrom(...DISTINCT_IDS);
const commandArb = identityCommandArb;

function run(store: InMemoryIdentityStore, command: IdentityCommandInput) {
  return runIdentityCommand(store, PROJECT, command);
}

function identifiedCount(store: InMemoryIdentityStore): number {
  return store.canonicalState(PROJECT).filter((person) => person.isIdentified).length;
}

/** Every distinct id maps to exactly one person and every person owns the ids that map to it. */
function assertConsistent(store: InMemoryIdentityStore): void {
  const persons = store.canonicalState(PROJECT);
  const seen = new Set<string>();
  for (const person of persons) {
    expect(person.distinctIds.length).toBeGreaterThan(0);
    for (const id of person.distinctIds) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
  }
  for (const id of DISTINCT_IDS) {
    const personId = store.personIdOf(PROJECT, id);
    const owner = persons.find((person) => person.distinctIds.includes(id));
    expect(personId === null).toBe(owner === undefined);
  }
}

describe("identity model properties", () => {
  it("keeps the mapping consistent and never merges two identified persons", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(commandArb, { maxLength: 12 }), async (commands) => {
        const store = new InMemoryIdentityStore();
        let identifiedBefore = 0;
        for (const command of commands) {
          const before = store.canonicalState(PROJECT);
          const result = await run(store, command);
          assertConsistent(store);

          // Identified persons are only ever created, never absorbed.
          const identifiedAfter = identifiedCount(store);
          expect(identifiedAfter).toBeGreaterThanOrEqual(identifiedBefore);
          identifiedBefore = identifiedAfter;

          if (command.kind === "identify") {
            const target = store
              .canonicalState(PROJECT)
              .find((person) => person.distinctIds.includes(command.distinctId));
            expect(target?.isIdentified).toBe(true);
            for (const [key, value] of Object.entries(command.setProperties)) {
              expect(target?.properties[key]).toEqual(value);
            }
            if (
              command.anonymousDistinctId !== null &&
              command.anonymousDistinctId !== command.distinctId
            ) {
              const anonymousOwnerBefore = before.find((person) =>
                person.distinctIds.includes(command.anonymousDistinctId ?? ""),
              );
              const targetOwnerBefore = before.find((person) =>
                person.distinctIds.includes(command.distinctId),
              );
              const anonymousAlreadyElsewhere =
                anonymousOwnerBefore?.isIdentified === true &&
                anonymousOwnerBefore !== targetOwnerBefore;
              const samePerson =
                store.personIdOf(PROJECT, command.anonymousDistinctId) ===
                store.personIdOf(PROJECT, command.distinctId);
              expect(samePerson).toBe(!anonymousAlreadyElsewhere);
              expect(result.outcome === "refused_both_identified").toBe(anonymousAlreadyElsewhere);
            }
          } else if (command.alias !== command.distinctId) {
            const primaryBefore = before.find((person) =>
              person.distinctIds.includes(command.distinctId),
            );
            const secondaryBefore = before.find((person) =>
              person.distinctIds.includes(command.alias),
            );
            const bothIdentified =
              primaryBefore !== undefined &&
              secondaryBefore !== undefined &&
              primaryBefore !== secondaryBefore &&
              primaryBefore.isIdentified &&
              secondaryBefore.isIdentified;
            const samePerson =
              store.personIdOf(PROJECT, command.alias) ===
              store.personIdOf(PROJECT, command.distinctId);
            expect(samePerson).toBe(!bothIdentified);
          }
        }
      }),
      { numRuns: 400 },
    );
  });

  it("is idempotent: repeating a command changes nothing", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(commandArb, { maxLength: 8 }),
        commandArb,
        async (history, command) => {
          const store = new InMemoryIdentityStore();
          for (const previous of history) {
            await run(store, previous);
          }
          await run(store, command);
          const once = store.canonicalState(PROJECT);
          await run(store, command);
          expect(store.canonicalState(PROJECT)).toEqual(once);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("only ever combines persons: ids that shared a person keep sharing it", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(commandArb, { maxLength: 10 }), async (commands) => {
        const store = new InMemoryIdentityStore();
        for (const command of commands) {
          const before = store.canonicalState(PROJECT);
          await run(store, command);
          for (const person of before) {
            const owners = new Set(person.distinctIds.map((id) => store.personIdOf(PROJECT, id)));
            expect(owners.size).toBe(1);
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("history sent under the anonymous id resolves to the user after identify", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(commandArb, { maxLength: 6 }),
        distinctIdArb,
        distinctIdArb,
        async (history, user, anonymous) => {
          fc.pre(user !== anonymous);
          const store = new InMemoryIdentityStore();
          for (const previous of history) {
            await run(store, previous);
          }
          const before = store.canonicalState(PROJECT);
          const anonymousOwner = before.find((person) => person.distinctIds.includes(anonymous));
          const userOwner = before.find((person) => person.distinctIds.includes(user));
          fc.pre(
            anonymousOwner === undefined ||
              !anonymousOwner.isIdentified ||
              anonymousOwner === userOwner,
          );

          await store.identify({
            projectId: PROJECT,
            distinctId: user,
            anonymousDistinctId: anonymous,
            setProperties: {},
          });
          expect(store.personIdOf(PROJECT, anonymous)).toBe(store.personIdOf(PROJECT, user));
        },
      ),
      { numRuns: 300 },
    );
  });
});
