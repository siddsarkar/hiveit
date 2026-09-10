"use client";

import { useEffect, useRef, useState } from "react";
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
import { Button, cx, TextInput } from "../ui/primitives.tsx";

/**
 * Presets as rows, because nobody fights a calendar for "last 30 days";
 * the custom range sits behind a hairline in the footer.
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

  useEffect(() => {
    if (!open) {
      return;
    }
    function onDocumentPointerDown(event: PointerEvent): void {
      if (container.current !== null && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", onDocumentPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onDocumentPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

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
        <span className="text-ink-muted">Range</span>
        <span className="font-medium">{label}</span>
      </Button>
      {open && (
        <div
          role="dialog"
          aria-label="Date range"
          className="absolute left-0 top-9 z-20 w-64 rounded-md border border-hairline bg-surface py-1 shadow-sm"
        >
          <ul>
            {DATE_PRESETS.map((preset) => (
              <li key={preset}>
                <button
                  type="button"
                  onClick={() => choosePreset(preset)}
                  className={cx(
                    "flex w-full items-center justify-between px-3 py-1.5 text-left text-[13px] hover:bg-raised",
                    selected === preset ? "font-medium text-ink" : "text-ink-secondary",
                  )}
                >
                  {PRESET_LABELS[preset]}
                  {selected === preset && (
                    <span aria-hidden className="text-[16px] font-bold text-accent">
                      ✓
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-1 border-t border-hairline px-3 pb-2 pt-2">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-muted">Custom</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <TextInput
                type="date"
                aria-label="Start date"
                value={customFrom}
                onChange={(event) => setCustomFrom(event.target.value)}
              />
              <span aria-hidden className="text-ink-muted">
                –
              </span>
              <TextInput
                type="date"
                aria-label="End date"
                value={customTo}
                onChange={(event) => setCustomTo(event.target.value)}
              />
            </div>
            {customError !== null && (
              <p role="alert" className="mt-1 text-[11px] text-danger">
                {customError}
              </p>
            )}
            <Button variant="primary" className="mt-2 w-full justify-center" onClick={applyCustom}>
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
