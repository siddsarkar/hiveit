"use client";

import { useId } from "react";
import { type ThemeChoice, useTheme } from "../../app/ThemeProvider.tsx";
import { cx } from "../ui/primitives.tsx";
import { MoonIcon, SunIcon } from "./icons.tsx";

const CHOICES: ReadonlyArray<{
  value: ThemeChoice;
  label: string;
  hint: string;
  Icon: typeof SunIcon;
}> = [
  { value: "dark", label: "Dark", hint: "The design as drawn", Icon: MoonIcon },
  { value: "light", label: "Light", hint: "Same layout on pale surfaces", Icon: SunIcon },
];

/** Real radio inputs behind styled cards: keyboard and screen readers get the native control. */
export function ThemeToggle() {
  const { choice, setChoice } = useTheme();
  const name = useId();

  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="sr-only">Color theme</legend>
      {CHOICES.map((option) => {
        const active = choice === option.value;
        return (
          <label
            key={option.value}
            className={cx(
              "flex cursor-pointer items-center gap-3 rounded-lg p-4 transition-colors",
              "focus-within:ring-2 focus-within:ring-accent/50",
              active ? "bg-accent-soft" : "bg-raised hover:bg-overlay",
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={active}
              onChange={() => setChoice(option.value)}
              className="sr-only"
            />
            <span
              className={cx(
                "flex size-9 shrink-0 items-center justify-center rounded-md",
                active ? "bg-accent text-accent-ink" : "bg-surface text-ink-secondary",
              )}
            >
              <option.Icon size={18} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13px] font-medium text-ink">{option.label}</span>
              <span className="block text-[11.5px] text-ink-muted">{option.hint}</span>
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}
