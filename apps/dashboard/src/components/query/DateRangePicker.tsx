"use client";

import { useRef, useState } from "react";
import {
  DATE_PRESETS,
  type DatePreset,
  type DateRange,
  matchPreset,
  PRESET_LABELS,
  presetRange,
  rangeFromDateInputs,
  toDateInput,
} from "../../lib/dates.ts";
import { CalendarIcon, CheckIcon, ChevronDownIcon } from "../shell/icons.tsx";
import { Popover, useDismiss } from "../ui/Dropdown.tsx";
import { Button, cx, TextInput } from "../ui/primitives.tsx";

/**
 * Presets as rows, because nobody fights a calendar for "last 30 days";
 * the custom range sits beneath them.
 */
export function DateRangePicker({
  value,
  onChange,
}: {
  readonly value: DateRange;
  readonly onChange: (range: DateRange) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(() => toDateInput(value.from));
  const [customTo, setCustomTo] = useState(() => toDateInput(value.to));
  const [customError, setCustomError] = useState<string | null>(null);
  const container = useRef<HTMLDivElement | null>(null);
  const selected = matchPreset(value);
  useDismiss(container, open, () => setOpen(false));

  function choosePreset(preset: DatePreset): void {
    onChange(presetRange(preset));
    setOpen(false);
  }

  function applyCustom(): void {
    const range = rangeFromDateInputs(customFrom, customTo);
    if (range === null) {
      setCustomError("Enter a start date on or before the end date.");
      return;
    }
    setCustomError(null);
    onChange(range);
    setOpen(false);
  }

  const label =
    selected === null
      ? `${toDateInput(value.from)} → ${toDateInput(value.to)}`
      : PRESET_LABELS[selected];

  return (
    <div ref={container} className="relative">
      <Button aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((prev) => !prev)}>
        <CalendarIcon size={15} className="text-ink-muted" />
        <span>{label}</span>
        <ChevronDownIcon size={14} className="text-ink-muted" />
      </Button>
      <Popover open={open} align="end" width={264} role="dialog" aria-label="Date range">
        <ul>
          {DATE_PRESETS.map((preset) => (
            <li key={preset}>
              <button
                type="button"
                onClick={() => choosePreset(preset)}
                className={cx(
                  "flex w-full items-center justify-between px-3 py-2 text-left text-[13px] transition-colors hover:bg-raised",
                  selected === preset ? "font-medium text-ink" : "text-ink-secondary",
                )}
              >
                {PRESET_LABELS[preset]}
                {selected === preset && <CheckIcon size={15} className="text-accent" />}
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-1.5 px-3 pt-2 pb-2">
          <p className="eyebrow">Custom</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <TextInput
              type="date"
              aria-label="Start date"
              className="px-2 text-[12px]"
              value={customFrom}
              onChange={(event) => setCustomFrom(event.target.value)}
            />
            <TextInput
              type="date"
              aria-label="End date"
              className="px-2 text-[12px]"
              value={customTo}
              onChange={(event) => setCustomTo(event.target.value)}
            />
          </div>
          {customError !== null && (
            <p role="alert" className="mt-1.5 text-[11px] text-danger">
              {customError}
            </p>
          )}
          <Button variant="primary" className="mt-2 w-full justify-center" onClick={applyCustom}>
            Apply
          </Button>
        </div>
      </Popover>
    </div>
  );
}
