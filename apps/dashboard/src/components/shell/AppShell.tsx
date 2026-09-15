"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { ApiError } from "../../api/client.ts";
import { useSession } from "../../auth/SessionProvider.tsx";
import { maskToken } from "../../auth/session.ts";
import { ProjectProvider, useProject } from "../../projects/ProjectProvider.tsx";
import { Button, cx, IconButton } from "../ui/primitives.tsx";
import { CloseIcon, HomeIcon, MenuIcon, SettingsIcon, SignOutIcon } from "./icons.tsx";
import { Logo } from "./Logo.tsx";
import { ProjectSidebar } from "./ProjectSidebar.tsx";
import { SettingsSidebar } from "./SettingsSidebar.tsx";
import { SetupGate } from "./SetupGate.tsx";
import { SignInGate } from "./SignInGate.tsx";

/**
 * The rail picks a space; the sidebar beside it holds that space's
 * navigation. Two spaces: the open project, and the instance's settings.
 */
const SPACES = [
  { key: "project", href: "/", label: "Home", Icon: HomeIcon },
  { key: "settings", href: "/settings/", label: "Settings", Icon: SettingsIcon },
] as const;

type SpaceKey = (typeof SPACES)[number]["key"];

function spaceFor(pathname: string): SpaceKey {
  return pathname.startsWith("/settings") ? "settings" : "project";
}

/**
 * Three gates in order: sign in with the admin token, create the first
 * project if there is none, then the rail, the sidebar and the page.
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
  const [drawerOpen, setDrawerOpen] = useState(false);
  const space = spaceFor(pathname);

  // Navigating closes the drawer on small screens.
  // biome-ignore lint/correctness/useExhaustiveDependencies: pathname is the trigger, not a value used inside
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  if (status === "loading") {
    return <div className="min-h-screen bg-page" />;
  }
  if (status === "error" && error !== null) {
    return <ProjectsError error={error} onRetry={refetch} onSignOut={signOut} />;
  }
  if (projects.length === 0) {
    return <SetupGate />;
  }

  const sidebar = space === "settings" ? <SettingsSidebar /> : <ProjectSidebar />;

  const rail = (
    <nav
      aria-label="Spaces"
      className="flex h-full w-14 shrink-0 flex-col items-center bg-surface py-3"
    >
      <Link
        href="/"
        title="hiveit"
        className="flex size-9 items-center justify-center rounded-md text-ink transition-colors hover:bg-raised"
      >
        <Logo className="size-4" />
        <span className="sr-only">hiveit</span>
      </Link>
      <ul className="mt-4 flex flex-1 flex-col items-center gap-1">
        {SPACES.map((item) => {
          const active = item.key === space;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex size-9 items-center justify-center rounded-md transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-ink-muted hover:bg-raised hover:text-ink",
                )}
              >
                <item.Icon size={19} />
                <span className="sr-only">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <IconButton
        label="Sign out"
        onClick={signOut}
        title={token === null ? "Sign out" : `Sign out (${maskToken(token)})`}
      >
        <SignOutIcon size={19} />
      </IconButton>
    </nav>
  );

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Wide screens: rail and sidebar are fixed columns. */}
      <div className="sticky top-0 hidden h-screen shrink-0 lg:flex">
        {rail}
        <div className="w-60 shrink-0 bg-surface scroll-quiet overflow-y-auto">{sidebar}</div>
      </div>

      {/* Small screens: a top bar and a drawer holding the same two columns. */}
      <div className="lg:hidden">
        <div className="sticky top-0 z-20 flex h-13 items-center gap-2 bg-surface px-3">
          <IconButton label="Open navigation" onClick={() => setDrawerOpen(true)}>
            <MenuIcon size={20} />
          </IconButton>
          <Link href="/" className="flex items-center gap-2 text-[14px] font-medium text-ink">
            <Logo className="size-4" />
            hiveit
          </Link>
        </div>
        {drawerOpen && (
          <div className="fixed inset-0 z-40 flex">
            <button
              type="button"
              aria-label="Close navigation"
              className="absolute inset-0 bg-page/70"
              onClick={() => setDrawerOpen(false)}
            />
            <div className="relative flex h-full max-w-[85vw] shadow-popover">
              {rail}
              <div className="w-60 bg-surface scroll-quiet overflow-y-auto">{sidebar}</div>
            </div>
            <IconButton
              label="Close navigation"
              className="absolute top-2 left-[calc(min(85vw,19rem)+0.5rem)] bg-surface text-ink"
              onClick={() => setDrawerOpen(false)}
            >
              <CloseIcon size={18} />
            </IconButton>
          </div>
        )}
      </div>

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
      <div role="alert" className="w-full max-w-md rounded-lg bg-surface p-6">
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
 * The page's title row: title and description on the left, the page's own
 * controls on the right, wrapping onto a second line on narrow screens.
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
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 pt-6 pb-4 lg:px-7">
      <div className="min-w-0">
        <h1 className="text-[18px] font-medium tracking-tight text-ink">{title}</h1>
        {description !== undefined && (
          <p className="mt-0.5 text-[12.5px] text-ink-muted">{description}</p>
        )}
      </div>
      {actions !== undefined && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

/** The content column beneath a PageHeader: consistent gutters at every width. */
export function PageBody({ children }: { readonly children: ReactNode }) {
  return <div className="flex flex-col gap-4 px-5 pb-8 lg:px-7">{children}</div>;
}
