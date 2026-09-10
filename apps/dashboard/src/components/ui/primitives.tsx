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
    <section className={cx("rounded-md border border-hairline bg-surface", className)}>
      {(title !== undefined || actions !== undefined) && (
        <header className="flex items-start justify-between gap-3 border-b border-hairline px-4 py-3">
          <div className="min-w-0">
            {title !== undefined && <h2 className="text-[13px] font-semibold text-ink">{title}</h2>}
            {subtitle !== undefined && (
              <p className="mt-0.5 text-[12px] text-ink-secondary">{subtitle}</p>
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
  primary: "bg-accent text-accent-ink border-accent hover:opacity-90",
  default: "bg-surface text-ink border-hairline hover:bg-raised",
  ghost: "bg-transparent text-ink-secondary border-transparent hover:bg-raised hover:text-ink",
  danger: "bg-surface text-danger border-hairline hover:bg-raised",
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
        "inline-flex h-8 items-center gap-1.5 rounded-sm border px-2.5 text-[13px] font-medium transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
        "disabled:cursor-not-allowed disabled:opacity-50",
        BUTTON_VARIANTS[variant],
        className,
      )}
      {...props}
    />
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
    <label
      htmlFor={htmlFor}
      className="block text-[11px] font-medium uppercase tracking-wide text-ink-muted"
    >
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
    <div className={cx("flex flex-col gap-1", className)}>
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
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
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
      className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center"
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
        "inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium",
        tone === "accent"
          ? "border-accent/30 bg-accent/10 text-ink"
          : "border-hairline bg-raised text-ink-secondary",
      )}
    >
      {children}
    </span>
  );
}
