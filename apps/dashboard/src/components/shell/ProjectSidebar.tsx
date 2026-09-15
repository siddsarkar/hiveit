"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useReports } from "../../api/queries.ts";
import { REPORT_KIND_PATHS } from "../../lib/specs.ts";
import { useScope } from "../../projects/ProjectProvider.tsx";
import { cx, Kbd } from "../ui/primitives.tsx";
import {
  EventsIcon,
  FunnelIcon,
  OverviewIcon,
  ReportsIcon,
  RetentionIcon,
  SearchIcon,
  TrendsIcon,
} from "./icons.tsx";
import { ProjectSwitcher } from "./ProjectSwitcher.tsx";

interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly Icon: typeof OverviewIcon;
  /** Shown after the label in the quieter style, like a subtitle. */
  readonly hint?: string;
}

const GROUPS: ReadonlyArray<{ readonly label: string; readonly items: readonly NavItem[] }> = [
  { label: "Overview", items: [{ href: "/", label: "Overview", Icon: OverviewIcon }] },
  {
    label: "Analytics",
    items: [
      { href: "/insights/", label: "Trends", Icon: TrendsIcon },
      { href: "/funnels/", label: "Funnels", Icon: FunnelIcon },
      { href: "/retention/", label: "Retention", Icon: RetentionIcon },
    ],
  },
  { label: "Data", items: [{ href: "/explorer/", label: "Events", Icon: EventsIcon }] },
];

const KIND_ICONS = { insights: TrendsIcon, funnel: FunnelIcon, retention: RetentionIcon } as const;
const MAX_SIDEBAR_REPORTS = 8;

function isActive(pathname: string, href: string, search?: string): boolean {
  if (search !== undefined) {
    return false;
  }
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

/**
 * The project's navigation: the switcher, a search box that filters what is
 * below it (pages and saved reports), then the grouped pages. "/" focuses
 * the search from anywhere on the page.
 */
export function ProjectSidebar() {
  const pathname = usePathname();
  const scope = useScope();
  const reports = useReports(scope);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent): void {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (event.key === "/" && !typing) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const needle = query.trim().toLowerCase();
  const matches = (label: string) => needle.length === 0 || label.toLowerCase().includes(needle);
  const savedReports = useMemo(() => {
    const all = reports.data?.reports ?? [];
    return needle.length === 0
      ? all
      : all.filter((report) => report.name.toLowerCase().includes(needle));
  }, [reports.data, needle]);

  return (
    <div className="flex min-h-full flex-col">
      <div className="px-4 pt-4 pb-3">
        <ProjectSwitcher />
      </div>
      <div className="px-3">
        <label className="control flex h-9 items-center gap-2 text-ink-muted focus-within:ring-2 focus-within:ring-accent/50">
          <SearchIcon size={16} className="shrink-0" />
          <input
            ref={search}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search"
            aria-label="Search this project"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-muted"
          />
          {query.length === 0 && <Kbd>/</Kbd>}
        </label>
      </div>

      <nav aria-label="Sections" className="flex flex-1 flex-col gap-5 px-3 pt-5 pb-4">
        {GROUPS.map((group) => {
          const items = group.items.filter((item) => matches(item.label));
          if (items.length === 0) {
            return null;
          }
          return (
            <Group key={group.label} label={group.label}>
              {items.map((item) => (
                <NavLink
                  key={item.href}
                  href={item.href}
                  active={isActive(pathname, item.href)}
                  Icon={item.Icon}
                  label={item.label}
                />
              ))}
            </Group>
          );
        })}

        {(matches("Reports") || savedReports.length > 0) && (
          <Group label="Reports">
            {matches("Reports") && (
              <NavLink
                href="/reports/"
                active={isActive(pathname, "/reports/")}
                Icon={ReportsIcon}
                label="Saved reports"
                hint={reports.data === undefined ? undefined : String(reports.data.reports.length)}
              />
            )}
            {savedReports.slice(0, MAX_SIDEBAR_REPORTS).map((report) => {
              const Icon = KIND_ICONS[report.kind];
              return (
                <NavLink
                  key={report.id}
                  href={`${REPORT_KIND_PATHS[report.kind]}?report=${report.id}`}
                  active={false}
                  Icon={Icon}
                  label={report.name}
                  nested
                />
              );
            })}
          </Group>
        )}
      </nav>
    </div>
  );
}

function Group({ label, children }: { readonly label: string; readonly children: ReactNode }) {
  return (
    <div>
      <p className="eyebrow px-2.5 pb-1.5">{label}</p>
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </div>
  );
}

function NavLink({
  href,
  active,
  Icon,
  label,
  hint,
  nested = false,
}: NavItem & { readonly active: boolean; readonly nested?: boolean }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={cx(
          "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
          active
            ? "bg-accent-soft font-medium text-ink"
            : "text-ink-secondary hover:bg-raised hover:text-ink",
          nested && "text-[12.5px]",
        )}
      >
        <Icon
          size={nested ? 16 : 18}
          className={cx("shrink-0", active ? "text-accent" : "text-ink-muted")}
        />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {hint !== undefined && <span className="tabular text-[11.5px] text-ink-muted">{hint}</span>}
      </Link>
    </li>
  );
}
