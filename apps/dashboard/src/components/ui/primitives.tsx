"use client";

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

/** A titled surface. Everything on a page sits in one of these: a tone, never an outline. */
export function Card({
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  readonly title?: ReactNode;
  readonly subtitle?: ReactNode;
  readonly actions?: ReactNode;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <section className={cx("rounded-lg bg-surface", className)}>
      {(title !== undefined || actions !== undefined) && (
        <header className="flex min-h-12 flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-4 pb-2">
          <div className="min-w-0">
            {title !== undefined && <h2 className="text-[14px] font-medium text-ink">{title}</h2>}
            {subtitle !== undefined && (
              <p className="mt-0.5 text-[12px] text-ink-muted">{subtitle}</p>
            )}
          </div>
          {actions !== undefined && (
            <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

type ButtonVariant = "primary" | "default" | "ghost" | "danger";

const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: "bg-ink text-page hover:opacity-90",
  default: "bg-raised text-ink hover:bg-overlay",
  ghost: "bg-transparent text-ink-secondary hover:bg-raised hover:text-ink",
  danger: "bg-transparent text-danger hover:bg-raised",
};

export function Button({
  variant = "default",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly variant?: ButtonVariant }) {
  return (
    <button
      type={type}
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-[13px] font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        "disabled:cursor-not-allowed disabled:opacity-40",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}

/** A square ghost button holding one icon; the label is for assistive tech and the tooltip. */
export function IconButton({
  label,
  className,
  type = "button",
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { readonly label: string }) {
  return (
    <button
      type={type}
      title={label}
      className={cx(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-ink-secondary transition-colors",
        "hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
        "disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
      {...props}
    >
      {children}
      <span className="sr-only">{label}</span>
    </button>
  );
}

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: ReactNode;
}

/**
 * A row of short options where exactly one is active: the toolbar pill from
 * the chart chrome. Options are real buttons, so each is reachable by name.
 */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: {
  readonly options: ReadonlyArray<SegmentedOption<T>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly label: string;
  readonly className?: string;
}) {
  return (
    <fieldset
      className={cx(
        "inline-flex h-9 shrink-0 items-center gap-0.5 rounded-md bg-raised p-1",
        className,
      )}
    >
      <legend className="sr-only">{label}</legend>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={cx(
              "inline-flex h-full items-center rounded-[6px] px-3 text-[12.5px] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
              active ? "bg-surface text-ink" : "text-ink-muted hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </fieldset>
  );
}

export function TextInput({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx("control w-full", className)} {...props} />;
}

/** Small uppercase label above a control or a value. */
export function FieldLabel({
  children,
  htmlFor,
}: {
  readonly children: ReactNode;
  readonly htmlFor?: string;
}) {
  return (
    <label htmlFor={htmlFor} className="eyebrow block">
      {children}
    </label>
  );
}

export function Field({
  label,
  htmlFor,
  children,
  className,
}: {
  readonly label: ReactNode;
  readonly htmlFor?: string;
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <div className={cx("flex min-w-0 flex-col gap-1.5", className)}>
      <FieldLabel htmlFor={htmlFor}>{label}</FieldLabel>
      {children}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  action,
}: {
  readonly title: string;
  readonly hint?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {hint !== undefined && <p className="max-w-md text-[12px] text-ink-secondary">{hint}</p>}
      {action !== undefined && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
}: {
  readonly error: Error;
  readonly onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-2 px-6 py-16 text-center"
    >
      <p className="text-[13px] font-medium text-danger">Query failed</p>
      <p className="max-w-lg text-[12px] text-ink-secondary">{error.message}</p>
      {onRetry !== undefined && (
        <Button className="mt-2" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** A hairline progress strip: the frame stays, so charts never jump on refetch. */
export function LoadingBar({ active }: { readonly active: boolean }) {
  return (
    <div aria-hidden={!active} className="h-px w-full overflow-hidden bg-transparent">
      {active && <div className="h-px w-1/3 animate-pulse bg-accent" />}
    </div>
  );
}

export function Badge({
  children,
  tone = "muted",
}: {
  readonly children: ReactNode;
  readonly tone?: "muted" | "accent" | "success" | "danger";
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium",
        tone === "accent" && "bg-accent-soft text-accent",
        tone === "muted" && "bg-raised text-ink-secondary",
        tone === "success" && "bg-success/15 text-success",
        tone === "danger" && "bg-danger/15 text-danger",
      )}
    >
      {children}
    </span>
  );
}

/** A keyboard hint, as in the search box's "/" shortcut. */
export function Kbd({ children }: { readonly children: ReactNode }) {
  return (
    <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] bg-overlay px-1.5 font-mono text-[10.5px] text-ink-muted">
      {children}
    </kbd>
  );
}
