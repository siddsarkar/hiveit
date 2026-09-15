"use client";

import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { CheckIcon, ChevronDownIcon } from "../shell/icons.tsx";
import { cx } from "./primitives.tsx";

/**
 * Closes a floating panel on a click outside `ref` or on Escape. Shared by
 * every dropdown so they all behave the same way.
 */
export function useDismiss(
  ref: { readonly current: HTMLElement | null },
  open: boolean,
  onClose: () => void,
): void {
  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointerDown(event: PointerEvent): void {
      if (ref.current !== null && !ref.current.contains(event.target as Node)) {
        onClose();
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        onClose();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [ref, open, onClose]);
}

/** The floating panel itself: below its trigger, aligned to either edge. */
export function Popover({
  open,
  align = "start",
  width,
  children,
  className,
  ...props
}: {
  readonly open: boolean;
  readonly align?: "start" | "end";
  readonly width?: number | string;
  readonly children: ReactNode;
  readonly className?: string;
  readonly id?: string;
  readonly role?: string;
  readonly "aria-label"?: string;
}) {
  if (!open) {
    return null;
  }
  return (
    <div
      {...props}
      className={cx(
        "popover absolute top-full z-30 mt-1.5 max-h-80 overflow-y-auto py-1.5 scroll-quiet",
        align === "start" ? "left-0" : "right-0",
        className,
      )}
      style={{ width: width ?? "100%", minWidth: 160 }}
    >
      {children}
    </div>
  );
}

export interface SelectOption<T extends string> {
  readonly value: T;
  readonly label: ReactNode;
  readonly hint?: ReactNode;
}

/**
 * A single-choice dropdown: a button showing the current option and a
 * listbox beneath it. Arrow keys move, Enter picks, Escape closes, and
 * typing jumps to the first option starting with that letter.
 */
export function Select<T extends string>({
  options,
  value,
  onChange,
  label,
  id,
  placeholder = "Choose…",
  className,
  align = "start",
}: {
  readonly options: ReadonlyArray<SelectOption<T>>;
  readonly value: T | null;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly id?: string;
  readonly placeholder?: string;
  readonly className?: string;
  readonly align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();
  useDismiss(container, open, () => setOpen(false));

  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex === -1 ? undefined : options[selectedIndex];

  function show(): void {
    setActive(Math.max(0, selectedIndex));
    setOpen(true);
  }

  function choose(index: number): void {
    const option = options[index];
    if (option !== undefined) {
      onChange(option.value);
    }
    setOpen(false);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>): void {
    if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === " ")) {
      event.preventDefault();
      show();
      return;
    }
    if (!open) {
      return;
    }
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive((index) => Math.min(options.length - 1, index + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((index) => Math.max(0, index - 1));
        break;
      case "Home":
        event.preventDefault();
        setActive(0);
        break;
      case "End":
        event.preventDefault();
        setActive(options.length - 1);
        break;
      case "Enter":
      case " ":
        event.preventDefault();
        choose(active);
        break;
      case "Tab":
        setOpen(false);
        break;
      default: {
        if (event.key.length === 1) {
          const letter = event.key.toLowerCase();
          const index = options.findIndex((option) =>
            String(option.value).toLowerCase().startsWith(letter),
          );
          if (index !== -1) {
            setActive(index);
          }
        }
      }
    }
  }

  return (
    <div ref={container} className={cx("relative min-w-0", className)}>
      <button
        type="button"
        id={id}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={cx(
          "control flex w-full items-center justify-between gap-2 text-left",
          open && "bg-overlay",
        )}
      >
        <span className={cx("min-w-0 truncate", selected === undefined && "text-ink-muted")}>
          {selected?.label ?? placeholder}
        </span>
        <ChevronDownIcon size={15} className="shrink-0 text-ink-muted" />
      </button>
      <Popover open={open} align={align} id={listId} role="listbox" aria-label={label}>
        {options.map((option, index) => {
          const isSelected = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={isSelected}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(index)}
              className={cx(
                "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] transition-colors",
                index === active ? "bg-raised text-ink" : "text-ink-secondary",
              )}
            >
              <span className="min-w-0">
                <span className={cx("block truncate", isSelected && "font-medium text-ink")}>
                  {option.label}
                </span>
                {option.hint !== undefined && (
                  <span className="block truncate text-[11.5px] text-ink-muted">{option.hint}</span>
                )}
              </span>
              {isSelected && <CheckIcon size={15} className="shrink-0 text-accent" />}
            </button>
          );
        })}
        {options.length === 0 && (
          <p className="px-3 py-2 text-[12px] text-ink-muted">Nothing to choose from</p>
        )}
      </Popover>
    </div>
  );
}

export interface Suggestion {
  readonly value: string;
  readonly hint?: ReactNode;
}

/**
 * Free text with suggestions: the value is whatever was typed, and the
 * dropdown offers what has been seen before. Filtering is a substring match,
 * so "sign" finds "signup_started" as well as "signup".
 */
export function Combobox({
  value,
  onChange,
  suggestions,
  label,
  id,
  placeholder,
  className,
  emptyHint = "No suggestions yet",
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly suggestions: readonly Suggestion[];
  readonly label: string;
  readonly id?: string;
  readonly placeholder?: string;
  readonly className?: string;
  readonly emptyHint?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();
  useDismiss(container, open, () => setOpen(false));

  const matches = useMemo(() => {
    const needle = value.trim().toLowerCase();
    const filtered =
      needle.length === 0
        ? suggestions
        : suggestions.filter((suggestion) => suggestion.value.toLowerCase().includes(needle));
    return filtered.slice(0, 50);
  }, [suggestions, value]);

  function pick(index: number): void {
    const match = matches[index];
    if (match !== undefined) {
      onChange(match.value);
    }
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>): void {
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setOpen(true);
        setActive((index) => Math.min(matches.length - 1, index + 1));
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive((index) => Math.max(-1, index - 1));
        break;
      case "Enter":
        if (open && active >= 0) {
          event.preventDefault();
          pick(active);
        }
        break;
      case "Tab":
        setOpen(false);
        break;
      default:
        break;
    }
  }

  return (
    <div ref={container} className={cx("relative min-w-0", className)}>
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        className="control w-full"
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      <Popover open={open} id={listId} role="listbox" aria-label={`${label} suggestions`}>
        {matches.map((match, index) => (
          <button
            key={match.value}
            id={`${listId}-${index}`}
            type="button"
            role="option"
            aria-selected={match.value === value}
            tabIndex={-1}
            onMouseEnter={() => setActive(index)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(index)}
            className={cx(
              "flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[13px] transition-colors",
              index === active ? "bg-raised text-ink" : "text-ink-secondary",
            )}
          >
            <span
              className={cx("min-w-0 truncate", match.value === value && "font-medium text-ink")}
            >
              {match.value}
            </span>
            {match.hint !== undefined && (
              <span className="tabular shrink-0 text-[11.5px] text-ink-muted">{match.hint}</span>
            )}
          </button>
        ))}
        {matches.length === 0 && (
          <p className="px-3 py-2 text-[12px] text-ink-muted">
            {suggestions.length === 0 ? emptyHint : "No match; the typed value is used as is"}
          </p>
        )}
      </Popover>
    </div>
  );
}
