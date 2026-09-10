"use client";

import { useId } from "react";
import { type ThemeChoice, useTheme } from "../../app/ThemeProvider.tsx";
import { cx } from "../ui/primitives.tsx";

const CHOICES: ReadonlyArray<{ value: ThemeChoice; label: string }> = [
  { value: "system", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** Real radio inputs behind styled labels: keyboard and screen readers get the native control. */
export function ThemeToggle() {
  const { choice, setChoice } = useTheme();
  const name = useId();

  return (
    <fieldset className="flex rounded-sm border border-hairline p-0.5">
      <legend className="sr-only">Color theme</legend>
      {CHOICES.map((option) => (
        <label
          key={option.value}
          className={cx(
            "flex-1 cursor-pointer rounded-[3px] px-1.5 py-1 text-center text-[11px] transition-colors",
            "focus-within:ring-2 focus-within:ring-accent/40",
            choice === option.value
              ? "bg-raised font-medium text-ink"
              : "text-ink-muted hover:text-ink",
          )}
        >
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={choice === option.value}
            onChange={() => setChoice(option.value)}
            className="sr-only"
          />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
