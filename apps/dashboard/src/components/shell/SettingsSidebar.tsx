"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { cx } from "../ui/primitives.tsx";
import { AppearanceIcon, KeyIcon } from "./icons.tsx";

const ITEMS = [
  { href: "/settings/", label: "Projects & keys", Icon: KeyIcon },
  { href: "/settings/appearance/", label: "Appearance", Icon: AppearanceIcon },
] as const;

/** The settings space: instance-wide, not tied to the open project. */
export function SettingsSidebar() {
  const pathname = usePathname();
  const { projects } = useProject();

  return (
    <div className="flex min-h-full flex-col">
      <div className="px-4 pt-5 pb-3">
        <p className="text-[14px] font-medium text-ink">Settings</p>
        <p className="mt-0.5 text-[11.5px] text-ink-muted">
          {projects.length === 1 ? "1 project" : `${projects.length} projects`} on this instance
        </p>
      </div>
      <nav aria-label="Settings sections" className="px-3 pt-2">
        <p className="eyebrow px-2.5 pb-1.5">Instance</p>
        <ul className="flex flex-col gap-0.5">
          {ITEMS.map((item) => {
            const active = pathname === item.href;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cx(
                    "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                    active
                      ? "bg-accent-soft font-medium text-ink"
                      : "text-ink-secondary hover:bg-raised hover:text-ink",
                  )}
                >
                  <item.Icon
                    size={18}
                    className={cx("shrink-0", active ? "text-accent" : "text-ink-muted")}
                  />
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
