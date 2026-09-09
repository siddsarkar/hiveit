"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useSession } from "../../auth/SessionProvider.tsx";
import { maskKey } from "../../auth/session.ts";
import { cx } from "../ui/primitives.tsx";
import { ConnectGate } from "./ConnectGate.tsx";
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

export function AppShell({ children }: { readonly children: ReactNode }) {
  const { readKey, disconnect } = useSession();
  const pathname = usePathname();

  // null means storage has not been read yet: render the frame, not a flash of the gate.
  if (readKey === null) {
    return <div className="min-h-screen bg-page" />;
  }
  if (readKey === "") {
    return <ConnectGate />;
  }

  return (
    <div className="flex min-h-screen">
      <nav
        aria-label="Sections"
        className="flex w-48 shrink-0 flex-col border-r border-hairline bg-surface"
      >
        <div className="flex h-12 items-center gap-2 border-b border-hairline px-4">
          <span aria-hidden className="size-2 rounded-full bg-accent" />
          <span className="text-[13px] font-semibold tracking-tight">hiveit</span>
        </div>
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
              title="Connected read key"
            >
              {maskKey(readKey)}
            </span>
            <button
              type="button"
              onClick={disconnect}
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
