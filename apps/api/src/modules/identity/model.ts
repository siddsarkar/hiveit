import { randomUUID } from "node:crypto";
import { type IdentityAction, mergeProperties, planAlias, planIdentify } from "./plan.ts";
import type { IdentityRepository } from "./repository.ts";
import type {
  AliasCommand,
  DistinctIdMapping,
  IdentifyCommand,
  IdentityResult,
  MappingCursor,
  Person,
  PersonSnapshot,
} from "./types.ts";

interface StoredPerson {
  readonly id: string;
  readonly projectId: string;
  isIdentified: boolean;
  properties: Record<string, unknown>;
  readonly distinctIds: Set<string>;
  readonly createdAt: Date;
  updatedAt: Date;
}

/** Person as seen by tests: identity-agnostic, so states can be compared across implementations. */
export interface CanonicalPerson {
  readonly distinctIds: readonly string[];
  readonly isIdentified: boolean;
  readonly properties: Record<string, unknown>;
}

function mappingKey(projectId: string, distinctId: string): string {
  return JSON.stringify([projectId, distinctId]);
}

export function compareCursor(a: MappingCursor, b: MappingCursor): number {
  const byTime = a.updatedAt.getTime() - b.updatedAt.getTime();
  return byTime !== 0 ? byTime : a.version - b.version;
}

/**
 * The reference implementation of the identity model. It applies the
 * planner's actions to plain maps, which makes it the executable spec the
 * property tests run against and the model the Postgres executor is checked
 * against. Also serves the API tests as the in-memory repository.
 */
export class InMemoryIdentityStore implements IdentityRepository {
  private readonly persons = new Map<string, StoredPerson>();
  private readonly mapping = new Map<string, string>();
  private readonly changes: DistinctIdMapping[] = [];
  private version = 0;
  private readonly generateId: () => string;
  private readonly now: () => Date;

  constructor(options: { generateId?: () => string; now?: () => Date } = {}) {
    this.generateId = options.generateId ?? randomUUID;
    this.now = options.now ?? (() => new Date());
  }

  async identify(command: IdentifyCommand): Promise<IdentityResult> {
    const plan = planIdentify(
      {
        target: this.snapshot(command.projectId, command.distinctId),
        anonymous:
          command.anonymousDistinctId === null
            ? null
            : this.snapshot(command.projectId, command.anonymousDistinctId),
      },
      { ...command, newPersonId: this.generateId() },
    );
    this.applyActions(command.projectId, plan.actions);
    return {
      outcome: plan.outcome,
      personId: this.personIdOf(command.projectId, command.distinctId),
    };
  }

  async alias(command: AliasCommand): Promise<IdentityResult> {
    const plan = planAlias(
      {
        primary: this.snapshot(command.projectId, command.distinctId),
        secondary: this.snapshot(command.projectId, command.alias),
      },
      { ...command, newPersonId: this.generateId() },
    );
    this.applyActions(command.projectId, plan.actions);
    return {
      outcome: plan.outcome,
      personId: this.personIdOf(command.projectId, command.distinctId),
    };
  }

  async findPersonByDistinctId(projectId: string, distinctId: string): Promise<Person | null> {
    const person = this.personOf(projectId, distinctId);
    return person === null ? null : this.toPerson(person);
  }

  async listDistinctIdMappings(after: MappingCursor, limit: number): Promise<DistinctIdMapping[]> {
    return this.changes
      .filter((change) => compareCursor(change, after) > 0)
      .sort(compareCursor)
      .slice(0, limit);
  }

  /** Test helper: which person a distinct id resolves to, if any. */
  personIdOf(projectId: string, distinctId: string): string | null {
    return this.mapping.get(mappingKey(projectId, distinctId)) ?? null;
  }

  /** Test helper: identity-agnostic view of a project, ordered by smallest distinct id. */
  canonicalState(projectId: string): CanonicalPerson[] {
    return [...this.persons.values()]
      .filter((person) => person.projectId === projectId)
      .map((person) => ({
        distinctIds: [...person.distinctIds].sort(),
        isIdentified: person.isIdentified,
        properties: { ...person.properties },
      }))
      .sort((a, b) => (a.distinctIds[0] ?? "").localeCompare(b.distinctIds[0] ?? ""));
  }

  /** Test helper: applies a plan directly (the planner tests use this). */
  applyActions(projectId: string, actions: readonly IdentityAction[]): void {
    for (const action of actions) {
      this.apply(projectId, action);
    }
  }

  private apply(projectId: string, action: IdentityAction): void {
    switch (action.type) {
      case "create_person": {
        const timestamp = this.now();
        const person: StoredPerson = {
          id: action.personId,
          projectId,
          isIdentified: action.isIdentified,
          properties: { ...action.properties },
          distinctIds: new Set(),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        this.persons.set(person.id, person);
        for (const distinctId of action.distinctIds) {
          this.attach(person, distinctId);
        }
        return;
      }
      case "attach_distinct_id":
        this.attach(this.requirePerson(action.personId), action.distinctId);
        return;
      case "mark_identified": {
        const person = this.requirePerson(action.personId);
        person.isIdentified = true;
        person.updatedAt = this.now();
        return;
      }
      case "set_properties": {
        const person = this.requirePerson(action.personId);
        person.properties = { ...person.properties, ...action.properties };
        person.updatedAt = this.now();
        return;
      }
      case "merge_persons": {
        const source = this.requirePerson(action.sourcePersonId);
        const target = this.requirePerson(action.targetPersonId);
        target.properties = { ...mergeProperties(target.properties, source.properties) };
        for (const distinctId of source.distinctIds) {
          this.attach(target, distinctId);
        }
        this.persons.delete(source.id);
        return;
      }
    }
  }

  private attach(person: StoredPerson, distinctId: string): void {
    person.distinctIds.add(distinctId);
    person.updatedAt = this.now();
    this.mapping.set(mappingKey(person.projectId, distinctId), person.id);
    this.version += 1;
    this.changes.push({
      projectId: person.projectId,
      distinctId,
      personId: person.id,
      version: this.version,
      updatedAt: this.now(),
    });
  }

  private personOf(projectId: string, distinctId: string): StoredPerson | null {
    const personId = this.mapping.get(mappingKey(projectId, distinctId));
    return personId === undefined ? null : (this.persons.get(personId) ?? null);
  }

  private snapshot(projectId: string, distinctId: string): PersonSnapshot | null {
    const person = this.personOf(projectId, distinctId);
    return person === null ? null : this.toPerson(person);
  }

  private requirePerson(personId: string): StoredPerson {
    const person = this.persons.get(personId);
    if (person === undefined) {
      throw new Error(`identity model: unknown person ${personId}`);
    }
    return person;
  }

  private toPerson(person: StoredPerson): Person {
    return {
      id: person.id,
      projectId: person.projectId,
      isIdentified: person.isIdentified,
      properties: { ...person.properties },
      distinctIds: [...person.distinctIds].sort(),
      createdAt: person.createdAt,
      updatedAt: person.updatedAt,
    };
  }
}
