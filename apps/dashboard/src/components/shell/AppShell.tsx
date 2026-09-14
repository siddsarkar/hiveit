"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ApiError } from "../../api/client.ts";
import { useSession } from "../../auth/SessionProvider.tsx";
import { maskToken } from "../../auth/session.ts";
import { ProjectProvider, useProject } from "../../projects/ProjectProvider.tsx";
import { Button, cx } from "../ui/primitives.tsx";
import { Logo } from "./Logo.tsx";
import { ProjectSwitcher } from "./ProjectSwitcher.tsx";
import { SetupGate } from "./SetupGate.tsx";
import { SignInGate } from "./SignInGate.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";

const NAV = [
  { href: "/", label: "Overview" },
  { href: "/insights/", label: "Trends" },
  { href: "/funnels/", label: "Funnels" },
  { href: "/retention/", label: "Retention" },
  { href: "/explorer/", label: "Events" },
  { href: "/reports/", label: "Reports" },
] as const;

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/**
 * Three gates in order: sign in with the admin token, create the first
 * project if there is none, then the sidebar shell with the project picker.
 */
export function AppShell({ children }: { readonly children: ReactNode }) {
  const { token } = useSession();

  // null means storage has not been read yet: render the frame, not a flash of the gate.
  if (token === null) {
    return <div className="min-h-screen bg-page" />;
  }
  if (token === "") {
    return <SignInGate />;
  }
  return (
    <ProjectProvider>
      <Shell>{children}</Shell>
    </ProjectProvider>
  );
}

function Shell({ children }: { readonly children: ReactNode }) {
  const { token, signOut } = useSession();
  const { status, error, refetch, projects } = useProject();
  const pathname = usePathname();

  if (status === "loading") {
    return <div className="min-h-screen bg-page" />;
  }
  if (status === "error" && error !== null) {
    return <ProjectsError error={error} onRetry={refetch} onSignOut={signOut} />;
  }
  if (projects.length === 0) {
    return <SetupGate />;
  }

  return (
    <div className="flex min-h-screen">
      <nav
        aria-label="Sections"
        className="flex w-52 shrink-0 flex-col border-r border-hairline bg-surface"
      >
        <div className="flex h-12 items-center gap-2 border-b border-hairline px-4">
          <Logo className="size-4" />
          <span className="text-[13px] font-semibold tracking-tight">hiveit</span>
        </div>
        <ProjectSwitcher />
        <ul className="flex flex-1 flex-col gap-0.5 p-2">
          {NAV.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
                className={cx(
                  "block rounded-sm px-2 py-1.5 text-[13px] transition-colors",
                  isActive(pathname, item.href)
                    ? "bg-raised font-medium text-ink"
                    : "text-ink-secondary hover:bg-raised hover:text-ink",
                )}
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2 border-t border-hairline p-3">
          <ThemeToggle />
          <div className="flex items-center justify-between gap-2">
            <span
              className="truncate font-mono text-[11px] text-ink-muted"
              title="Signed in with the admin token"
            >
              {token === null ? "" : maskToken(token)}
            </span>
            <button
              type="button"
              onClick={signOut}
              className="shrink-0 text-[11px] text-ink-secondary underline-offset-2 hover:text-ink hover:underline"
            >
              Sign out
            </button>
          </div>
        </div>
      </nav>
      <main className="min-w-0 flex-1">{children}</main>
    </div>
  );
}

/** The project list is the first request after sign-in; if it fails there is nothing to show. */
function ProjectsError({
  error,
  onRetry,
  onSignOut,
}: {
  readonly error: Error;
  readonly onRetry: () => void;
  readonly onSignOut: () => void;
}) {
  const rejected = error instanceof ApiError && error.isUnauthorized;
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-6">
      <div
        role="alert"
        className="w-full max-w-md rounded-md border border-hairline bg-surface p-6"
      >
        <p className="text-[13px] font-medium text-danger">
          {rejected ? "The API no longer accepts this token" : "Could not load your projects"}
        </p>
        <p className="mt-1 text-[12px] text-ink-secondary">
          {rejected
            ? "HIVEIT_ADMIN_TOKEN has changed. Sign in again with the new one."
            : error.message}
        </p>
        <div className="mt-4 flex gap-2">
          {rejected ? (
            <Button variant="primary" onClick={onSignOut}>
              Sign in again
            </Button>
          ) : (
            <>
              <Button variant="primary" onClick={onRetry}>
                Try again
              </Button>
              <Button onClick={onSignOut}>Sign out</Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Page header: title on the left, the page's own controls on the right. */
export function PageHeader({
  title,
  description,
  actions,
}: {
  readonly title: string;
  readonly description?: string;
  readonly actions?: ReactNode;
}) {
  return (
    <header className="flex items-start justify-between gap-4 border-b border-hairline px-6 py-4">
      <div className="min-w-0">
        <h1 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h1>
        {description !== undefined && (
          <p className="mt-0.5 text-[12px] text-ink-secondary">{description}</p>
        )}
      </div>
      {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
