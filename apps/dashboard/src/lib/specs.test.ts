import { describe, expect, it } from "vitest";
import {
  defaultFunnelSpec,
  defaultInsightsSpec,
  defaultRetentionSpec,
  isFunnelSpecReady,
  isInsightsSpecReady,
  isRetentionSpecReady,
  normalizeInsightsSpec,
  normalizeRetentionSpec,
  operatorNeedsValue,
} from "./specs.ts";

const range = { from: "2026-09-01T00:00:00.000Z", to: "2026-09-08T00:00:00.000Z" };

describe("spec readiness", () => {
  it("requires named events before a query can run", () => {
    expect(isInsightsSpecReady(defaultInsightsSpec(range, "day"))).toBe(false);
    expect(
      isInsightsSpecReady({ ...defaultInsightsSpec(range, "day"), events: [{ name: "signup" }] }),
    ).toBe(true);
    expect(isFunnelSpecReady(defaultFunnelSpec(range))).toBe(false);
    expect(
      isFunnelSpecReady({
        ...defaultFunnelSpec(range),
        steps: [
          { name: "a", filters: [] },
          { name: "b", filters: [] },
        ],
      }),
    ).toBe(true);
    expect(isRetentionSpecReady(defaultRetentionSpec(range))).toBe(false);
    expect(
      isRetentionSpecReady({
        ...defaultRetentionSpec(range),
        start_event: { name: "signup", filters: [] },
        return_event: { name: "", filters: [] },
      }),
    ).toBe(false);
  });
});

describe("normalisation", () => {
  it("drops an empty breakdown and an empty return event", () => {
    const insights = normalizeInsightsSpec({
      ...defaultInsightsSpec(range, "day"),
      events: [{ name: "signup" }],
      breakdown: { property: "" },
    });
    expect(insights.breakdown).toBeUndefined();
    expect(
      normalizeInsightsSpec({ ...insights, breakdown: { property: "plan", limit: 10 } }).breakdown,
    ).toEqual({ property: "plan", limit: 10 });

    const retention = normalizeRetentionSpec({
      ...defaultRetentionSpec(range),
      start_event: { name: "signup", filters: [] },
      return_event: { name: "", filters: [] },
    });
    expect(retention.return_event).toBeUndefined();
  });

  it("knows which operators take a value", () => {
    expect(operatorNeedsValue("eq")).toBe(true);
    expect(operatorNeedsValue("is_set")).toBe(false);
  });
});
