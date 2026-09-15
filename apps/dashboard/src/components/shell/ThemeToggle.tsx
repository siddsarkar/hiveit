"use client";

import { useId } from "react";
import { type ThemeChoice, useTheme } from "../../app/ThemeProvider.tsx";
import { cx } from "../ui/primitives.tsx";
import { MoonIcon, SunIcon } from "./icons.tsx";

const CHOICES: ReadonlyArray<{ value: ThemeChoice; label: string; Icon: typeof SunIcon }> = [
  { value: "dark", label: "Dark", Icon: MoonIcon },
  { value: "light", label: "Light", Icon: SunIcon },
];

/**
 * Real radio inputs behind styled labels: keyboard and screen readers get the
 * native control. Stacked, so it fits the icon rail.
 */
export function ThemeToggle() {
  const { choice, setChoice } = useTheme();
  const name = useId();

  return (
    <fieldset className="flex flex-col gap-0.5 rounded-md border border-hairline bg-page p-0.5">
      <legend className="sr-only">Color theme</legend>
      {CHOICES.map((option) => (
        <label
          key={option.value}
          title={`${option.label} theme`}
          className={cx(
            "flex cursor-pointer flex-col items-center gap-0.5 rounded-[6px] border px-1 py-1.5 text-[9.5px] font-medium leading-none transition-colors",
            "focus-within:ring-2 focus-within:ring-accent/40",
            choice === option.value
              ? "border-hairline bg-raised text-ink"
              : "border-transparent text-ink-muted hover:text-ink",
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
          <option.Icon size={15} />
          {option.label}
        </label>
      ))}
    </fieldset>
  );
}
