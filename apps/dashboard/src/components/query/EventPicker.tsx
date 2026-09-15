"use client";

import { useMemo } from "react";
import { useEventNames } from "../../api/queries.ts";
import { formatCompact } from "../../lib/format.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";
import { Combobox } from "../ui/Dropdown.tsx";

/**
 * Free text with the names actually seen recently as suggestions, busiest
 * first: the reader is never blocked from typing a name that has not fired yet.
 */
export function EventPicker({
  value,
  onChange,
  placeholder = "Event name",
  ariaLabel,
  id,
  className,
}: {
  readonly value: string;
  readonly onChange: (name: string) => void;
  readonly placeholder?: string;
  readonly ariaLabel: string;
  readonly id?: string;
  readonly className?: string;
}) {
  const scope = useScope();
  const { data } = useEventNames(scope);
  const suggestions = useMemo(
    () =>
      (data?.events ?? []).map((event) => ({
        value: event.name,
        hint: formatCompact(event.count),
      })),
    [data],
  );

  return (
    <Combobox
      id={id}
      label={ariaLabel}
      value={value}
      onChange={onChange}
      suggestions={suggestions}
      placeholder={placeholder}
      className={className}
      emptyHint="No events in the last 30 days"
    />
  );
}
