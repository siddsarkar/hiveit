import { describe, expect, it } from "vitest";
import { TEST_PROJECT_ID } from "../../../testing/fixtures.ts";
import { compileEventNamesQuery, compileListEventsQuery } from "./compile.ts";

describe("compileListEventsQuery", () => {
  it("adds only the requested narrowing conditions", () => {
    const plain = compileListEventsQuery(TEST_PROJECT_ID, {
      eventName: null,
      distinctId: null,
      before: null,
      limit: 20,
    });
    expect(plain.sql).toContain("WHERE project_id = {project_id:UUID}\nORDER BY timestamp DESC");
    expect(plain.params).toEqual({ project_id: TEST_PROJECT_ID, limit: 20 });

    const narrowed = compileListEventsQuery(TEST_PROJECT_ID, {
      eventName: "signup'); DROP TABLE events; --",
      distinctId: "u1",
      before: new Date("2026-09-10T12:00:00.000Z"),
      limit: 5,
    });
    expect(narrowed.sql).toContain("AND event_name = {event_name:String}");
    expect(narrowed.sql).toContain("AND distinct_id = {distinct_id:String}");
    expect(narrowed.sql).toContain(
      "AND timestamp < fromUnixTimestamp64Milli({before_ms:Int64}, 'UTC')",
    );
    expect(narrowed.sql).not.toContain("DROP TABLE");
    expect(narrowed.params).toEqual({
      project_id: TEST_PROJECT_ID,
      limit: 5,
      event_name: "signup'); DROP TABLE events; --",
      distinct_id: "u1",
      before_ms: Date.UTC(2026, 8, 10, 12),
    });
  });
});

describe("compileEventNamesQuery", () => {
  it("counts per name since a point in time", () => {
    const { sql, params } = compileEventNamesQuery(TEST_PROJECT_ID, new Date(1000));
    expect(sql).toContain("GROUP BY event_name");
    expect(sql).toContain("ORDER BY count DESC, event_name ASC");
    expect(params).toEqual({ project_id: TEST_PROJECT_ID, since_ms: 1000, limit: 500 });
  });
});
