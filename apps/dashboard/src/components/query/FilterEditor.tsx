"use client";

import { FILTER_OPERATORS, type FilterOperator, type PropertyFilter } from "../../lib/specs.ts";
import { Button, Select, TextInput } from "../ui/primitives.tsx";

/** Switching operators keeps the property and, where the new operator takes one, the value. */
function withOperator(filter: PropertyFilter, operator: FilterOperator): PropertyFilter {
  if (operator === "is_set" || operator === "is_not_set") {
    return { property: filter.property, operator };
  }
  return { property: filter.property, operator, value: "value" in filter ? filter.value : "" };
}

/** Property filters as rows: property, operator, and a value where the operator takes one. */
export function FilterEditor({
  filters,
  onChange,
  label = "Filters",
}: {
  readonly filters: readonly PropertyFilter[];
  readonly onChange: (filters: PropertyFilter[]) => void;
  readonly label?: string;
}) {
  function update(index: number, next: PropertyFilter): void {
    onChange(filters.map((filter, position) => (position === index ? next : filter)));
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">
          {label}
        </span>
        <Button
          variant="ghost"
          onClick={() => onChange([...filters, { property: "", operator: "eq", value: "" }])}
        >
          + Filter
        </Button>
      </div>
      {filters.length === 0 ? (
        <p className="text-[12px] text-ink-muted">No filters: every event counts.</p>
      ) : (
        filters.map((filter, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: filters are an ordered list with no stable id
          <div key={index} className="flex items-center gap-1.5">
            <TextInput
              className="flex-1"
              aria-label={`Filter ${index + 1} property`}
              placeholder="property"
              value={filter.property}
              onChange={(event) => update(index, { ...filter, property: event.target.value })}
            />
            <Select
              aria-label={`Filter ${index + 1} operator`}
              value={filter.operator}
              onChange={(event) =>
                update(index, withOperator(filter, event.target.value as FilterOperator))
              }
            >
              {FILTER_OPERATORS.map((operator) => (
                <option key={operator.value} value={operator.value}>
                  {operator.label}
                </option>
              ))}
            </Select>
            {"value" in filter && (
              <TextInput
                className="flex-1"
                aria-label={`Filter ${index + 1} value`}
                placeholder="value"
                value={filter.value}
                onChange={(event) => update(index, { ...filter, value: event.target.value })}
              />
            )}
            <Button
              variant="ghost"
              aria-label={`Remove filter ${index + 1}`}
              onClick={() => onChange(filters.filter((_, position) => position !== index))}
            >
              ✕
            </Button>
          </div>
        ))
      )}
    </div>
  );
}
