"use client";

import { useId } from "react";
import { useEventNames } from "../../api/queries.ts";
import { useReadKey } from "../../auth/SessionProvider.tsx";
import { TextInput } from "../ui/primitives.tsx";

/**
 * A free-text input backed by a datalist of the names actually seen recently:
 * the reader gets suggestions without being blocked from typing a name that
 * has not fired yet.
 */
export function EventPicker({
  value,
  onChange,
  placeholder = "Event name",
  ariaLabel,
}: {
  readonly value: string;
  readonly onChange: (name: string) => void;
  readonly placeholder?: string;
  readonly ariaLabel: string;
}) {
  const readKey = useReadKey();
  const { data } = useEventNames(readKey);
  const listId = useId();

  return (
    <>
      <TextInput
        list={listId}
        value={value}
        aria-label={ariaLabel}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
      />
      <datalist id={listId}>
        {(data?.events ?? []).map((event) => (
          <option key={event.name} value={event.name}>
            {event.count.toLocaleString("en-US")} in the last 30 days
          </option>
        ))}
      </datalist>
    </>
  );
}
