"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { ApiError } from "../../api/client.ts";
import { useSession } from "../../auth/SessionProvider.tsx";
import { maskToken } from "../../auth/session.ts";
import { ProjectProvider, useProject } from "../../projects/ProjectProvider.tsx";
import { Button, cx, IconButton } from "../ui/primitives.tsx";
import {
  EventsIcon,
  FunnelIcon,
  OverviewIcon,
  ReportsIcon,
  RetentionIcon,
  SignOutIcon,
  TrendsIcon,
} from "./icons.tsx";
import { Logo } from "./Logo.tsx";
import { ProjectSwitcher } from "./ProjectSwitcher.tsx";
import { SetupGate } from "./SetupGate.tsx";
import { SignInGate } from "./SignInGate.tsx";
import { ThemeToggle } from "./ThemeToggle.tsx";

/** Groups are separated by a hairline in the rail: the overview, the three query types, the rest. */
const NAV: ReadonlyArray<
  ReadonlyArray<{ href: string; label: string; Icon: typeof OverviewIcon }>
> = [
  [{ href: "/", label: "Overview", Icon: OverviewIcon }],
  [
    { href: "/insights/", label: "Trends", Icon: TrendsIcon },
    { href: "/funnels/", label: "Funnels", Icon: FunnelIcon },
    { href: "/retention/", label: "Retention", Icon: RetentionIcon },
  ],
  [
    { href: "/explorer/", label: "Events", Icon: EventsIcon },
    { href: "/reports/", label: "Reports", Icon: ReportsIcon },
  ],
];

function isActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/**
 * Three gates in order: sign in with the admin token, create the first
 * project if there is none, then the rail shell with the project picker.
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
        className="sticky top-0 flex h-screen w-14 shrink-0 flex-col items-center border-r border-hairline bg-surface py-3"
      >
        <Link
          href="/"
          title="hiveit"
          className="flex size-8 items-center justify-center rounded-md text-ink transition-colors hover:bg-raised"
        >
          <Logo className="size-4" />
          <span className="sr-only">hiveit</span>
        </Link>
        <div className="mt-3 flex flex-1 flex-col items-center">
          {NAV.map((group, groupIndex) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: groups are a fixed, ordered list
            <ul key={groupIndex} className="flex flex-col items-center gap-0.5">
              {groupIndex > 0 && <li aria-hidden className="my-1.5 h-px w-6 bg-hairline" />}
              {group.map((item) => {
                const active = isActive(pathname, item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      title={item.label}
                      aria-current={active ? "page" : undefined}
                      className={cx(
                        "flex size-9 items-center justify-center rounded-md border transition-colors",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
                        active
                          ? "border-hairline bg-raised text-ink"
                          : "border-transparent text-ink-muted hover:bg-raised hover:text-ink",
                      )}
                    >
                      <item.Icon />
                      <span className="sr-only">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          ))}
        </div>
        <div className="flex flex-col items-center gap-2">
          <ThemeToggle />
          <IconButton
            label="Sign out"
            onClick={signOut}
            title={token === null ? "Sign out" : `Sign out (${maskToken(token)})`}
          >
            <SignOutIcon />
          </IconButton>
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
        className="w-full max-w-md rounded-lg border border-hairline bg-surface p-6"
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

/**
 * The toolbar: the project picker, then the page's title and description,
 * then the page's own controls on the right. One compact row, like the
 * chart chrome it sits above.
 */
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
    <header className="sticky top-0 z-10 flex min-h-14 items-center gap-4 border-b border-hairline bg-page px-4">
      <ProjectSwitcher />
      <div aria-hidden className="h-6 w-px shrink-0 bg-hairline" />
      <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
        <h1 className="shrink-0 text-[14px] font-medium tracking-tight text-ink">{title}</h1>
        {description !== undefined && (
          <p className="truncate text-[12px] text-ink-muted">{description}</p>
        )}
      </div>
      {actions !== undefined && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}
