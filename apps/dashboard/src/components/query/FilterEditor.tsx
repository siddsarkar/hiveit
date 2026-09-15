"use client";

import { FILTER_OPERATORS, type FilterOperator, type PropertyFilter } from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";
import { CloseIcon, PlusIcon } from "../shell/icons.tsx";
import { Combobox, Select } from "../ui/Dropdown.tsx";
import { Button, IconButton } from "../ui/primitives.tsx";
import { useProperties } from "./useProperties.ts";

/** Switching operators keeps the property and, where the new operator takes one, the value. */
function withOperator(filter: PropertyFilter, operator: FilterOperator): PropertyFilter {
  if (operator === "is_set" || operator === "is_not_set") {
    return { property: filter.property, operator };
  }
  return { property: filter.property, operator, value: "value" in filter ? filter.value : "" };
}

/**
 * Property filters as rows: property, operator, and a value where the
 * operator takes one. Properties and values are suggested from recent
 * events, narrowed to `eventName` when the caller has one.
 */
export function FilterEditor({
  filters,
  onChange,
  label = "Filters",
  eventName,
}: {
  readonly filters: readonly PropertyFilter[];
  readonly onChange: (filters: PropertyFilter[]) => void;
  readonly label?: string;
  readonly eventName?: string;
}) {
  const scope = useScope();
  const properties = useProperties(scope, eventName);

  function update(index: number, next: PropertyFilter): void {
    onChange(filters.map((filter, position) => (position === index ? next : filter)));
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="eyebrow">{label}</span>
        <Button
          variant="ghost"
          onClick={() => onChange([...filters, { property: "", operator: "eq", value: "" }])}
        >
          <PlusIcon size={15} />
          Filter
        </Button>
      </div>
      {filters.length === 0 ? (
        <p className="text-[12px] text-ink-muted">No filters: every event counts.</p>
      ) : (
        filters.map((filter, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: filters are an ordered list with no stable id
          <div key={index} className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto] sm:items-center">
            <Combobox
              label={`Filter ${index + 1} property`}
              placeholder="property"
              value={filter.property}
              onChange={(property) => update(index, { ...filter, property })}
              suggestions={properties.keys}
              emptyHint="No properties seen yet"
            />
            <Select
              label={`Filter ${index + 1} operator`}
              className="sm:w-44"
              options={FILTER_OPERATORS}
              value={filter.operator}
              onChange={(operator) => update(index, withOperator(filter, operator))}
            />
            {"value" in filter ? (
              <Combobox
                label={`Filter ${index + 1} value`}
                placeholder="value"
                value={filter.value}
                onChange={(value) => update(index, { ...filter, value })}
                suggestions={properties.valuesFor(filter.property)}
                emptyHint="No values seen for this property"
              />
            ) : (
              <span className="hidden sm:block" />
            )}
            <IconButton
              label={`Remove filter ${index + 1}`}
              className="justify-self-end"
              onClick={() => onChange(filters.filter((_, position) => position !== index))}
            >
              <CloseIcon size={16} />
            </IconButton>
          </div>
        ))
      )}
    </div>
  );
}
