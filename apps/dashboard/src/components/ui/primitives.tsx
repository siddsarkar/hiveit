"use client";

import type {
  ButtonHTMLAttributes,
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
} from "react";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

/** A titled surface. Everything on a page sits in one of these. */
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
    <section className={cx("rounded-lg border border-hairline bg-surface", className)}>
      {(title !== undefined || actions !== undefined) && (
        <header className="flex min-h-11 items-center justify-between gap-3 border-b border-hairline px-4 py-2">
          <div className="min-w-0">
            {title !== undefined && <h2 className="text-[13px] font-medium text-ink">{title}</h2>}
            {subtitle !== undefined && (
              <p className="mt-px text-[11.5px] text-ink-muted">{subtitle}</p>
            )}
          </div>
          {actions !== undefined && (
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

type ButtonVariant = "primary" | "default" | "ghost" | "danger";

const BUTTON_VARIANTS: Readonly<Record<ButtonVariant, string>> = {
  primary: "bg-ink text-page border-ink hover:opacity-90",
  default: "bg-raised text-ink border-hairline hover:border-axis",
  ghost: "bg-transparent text-ink-secondary border-transparent hover:bg-raised hover:text-ink",
  danger: "bg-transparent text-danger border-hairline hover:bg-raised",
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
        "inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[12.5px] font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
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
        "inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-transparent text-ink-secondary transition-colors",
        "hover:bg-raised hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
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
        "inline-flex h-8 shrink-0 items-center gap-0.5 rounded-md border border-hairline bg-page p-0.5",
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
              "inline-flex h-full items-center rounded-[6px] border px-2.5 text-[12px] font-medium transition-colors",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
              active
                ? "border-hairline bg-raised text-ink"
                : "border-transparent text-ink-muted hover:text-ink",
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

export function Select({ className, children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx("control", className)} {...props}>
      {children}
    </select>
  );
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
    <div className={cx("flex flex-col gap-1.5", className)}>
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
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center">
      <p className="text-[13px] font-medium text-ink">{title}</p>
      {hint !== undefined && <p className="max-w-md text-[12px] text-ink-secondary">{hint}</p>}
      {action !== undefined && <div className="mt-1">{action}</div>}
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
      className="flex flex-col items-center justify-center gap-2 px-6 py-14 text-center"
    >
      <p className="text-[13px] font-medium text-danger">Query failed</p>
      <p className="max-w-lg text-[12px] text-ink-secondary">{error.message}</p>
      {onRetry !== undefined && (
        <Button className="mt-1" onClick={onRetry}>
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
  readonly tone?: "muted" | "accent";
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
        tone === "accent"
          ? "border-accent/40 bg-accent/15 text-ink"
          : "border-hairline bg-raised text-ink-secondary",
      )}
    >
      {children}
    </span>
  );
}
