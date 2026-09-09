import { describe, expect, it } from "vitest";
import { makeEvent } from "../../testing/fixtures.ts";
import { isIdentityEvent, toIdentityCommand } from "./events.ts";

describe("toIdentityCommand", () => {
  it("maps $identify with and without optional properties", () => {
    expect(
      toIdentityCommand(
        makeEvent({
          name: "$identify",
          distinctId: "user-1",
          properties: { $anon_distinct_id: "anon-1", $set: { plan: "pro" }, $extra: 1 },
        }),
      ),
    ).toEqual({
      kind: "identify",
      command: {
        projectId: makeEvent().projectId,
        distinctId: "user-1",
        anonymousDistinctId: "anon-1",
        setProperties: { plan: "pro" },
      },
    });
    expect(toIdentityCommand(makeEvent({ name: "$identify", distinctId: "user-1" }))).toMatchObject(
      {
        command: { anonymousDistinctId: null, setProperties: {} },
      },
    );
  });

  it("maps $create_alias", () => {
    expect(
      toIdentityCommand(
        makeEvent({ name: "$create_alias", distinctId: "user-1", properties: { $alias: "old" } }),
      ),
    ).toEqual({
      kind: "alias",
      command: { projectId: makeEvent().projectId, distinctId: "user-1", alias: "old" },
    });
  });

  it("ignores ordinary events", () => {
    expect(toIdentityCommand(makeEvent({ name: "signup" }))).toBeNull();
    expect(isIdentityEvent("signup")).toBe(false);
    expect(isIdentityEvent("$identify")).toBe(true);
  });

  it("rejects malformed reserved properties (guarded earlier by the ingest schema)", () => {
    expect(() => toIdentityCommand(makeEvent({ name: "$create_alias", properties: {} }))).toThrow();
    expect(() =>
      toIdentityCommand(makeEvent({ name: "$identify", properties: { $anon_distinct_id: 42 } })),
    ).toThrow();
  });
});
