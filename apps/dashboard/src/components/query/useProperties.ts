"use client";

import { useMemo } from "react";
import type { Scope } from "../../api/client.ts";
import { useEvents } from "../../api/queries.ts";
import type { Suggestion } from "../ui/Dropdown.tsx";

const SAMPLE_SIZE = 200;

/**
 * Property names and values as suggestions, learned from a sample of recent
 * events (optionally of one event name). The API has no property catalogue,
 * and a recent sample is what a person building a filter wants anyway.
 */
export function useProperties(
  scope: Scope | null,
  eventName?: string,
): {
  readonly keys: readonly Suggestion[];
  readonly valuesFor: (property: string) => readonly Suggestion[];
} {
  const sample = useEvents(
    scope,
    {
      event: eventName !== undefined && eventName.length > 0 ? eventName : undefined,
      limit: SAMPLE_SIZE,
    },
    { staleTime: 60_000 },
  );

  return useMemo(() => {
    const keyCounts = new Map<string, number>();
    const values = new Map<string, Map<string, number>>();
    for (const event of sample.data?.events ?? []) {
      for (const [key, raw] of Object.entries(event.properties)) {
        keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
        const value = typeof raw === "string" ? raw : JSON.stringify(raw);
        const bucket = values.get(key) ?? new Map<string, number>();
        bucket.set(value, (bucket.get(value) ?? 0) + 1);
        values.set(key, bucket);
      }
    }
    const byCount = (a: [string, number], b: [string, number]) => b[1] - a[1];
    return {
      keys: [...keyCounts.entries()].sort(byCount).map(([value]) => ({ value })),
      valuesFor: (property: string) =>
        [...(values.get(property)?.entries() ?? [])]
          .sort(byCount)
          .slice(0, 40)
          .map(([value, count]) => ({ value, hint: `${count}` })),
    };
  }, [sample.data]);
}
