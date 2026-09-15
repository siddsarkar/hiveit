"use client";

import Link from "next/link";
import { useId, useRef, useState } from "react";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { Popover, useDismiss } from "../ui/Dropdown.tsx";
import { cx } from "../ui/primitives.tsx";
import { CheckIcon, ChevronDownIcon, PlusIcon } from "./icons.tsx";

/**
 * The sidebar's heading is the project picker: the open project's name with
 * a chevron, a list to switch to, and the way to add one. Closes on Escape,
 * on a click outside, and on a choice.
 */
export function ProjectSwitcher() {
  const { projects, current, select } = useProject();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();
  useDismiss(container, open, () => setOpen(false));

  if (current === null) {
    return null;
  }

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
          open ? "bg-raised" : "hover:bg-raised",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="truncate text-[14px] font-medium text-ink">{current.name}</span>
            <ChevronDownIcon size={15} className="shrink-0 text-ink-muted" />
          </span>
          <span className="block text-[11.5px] text-ink-muted">Product analytics</span>
        </span>
        <span className="sr-only">Switch project</span>
      </button>
      <Popover open={open} id={listId} role="listbox" aria-label="Projects" width="100%">
        {projects.map((project) => {
          const selected = project.id === current.id;
          return (
            <button
              key={project.id}
              type="button"
              role="option"
              aria-selected={selected}
              onClick={() => {
                select(project.id);
                setOpen(false);
              }}
              className={cx(
                "flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] transition-colors hover:bg-raised",
                selected ? "font-medium text-ink" : "text-ink-secondary hover:text-ink",
              )}
            >
              <span className="truncate">{project.name}</span>
              {selected && <CheckIcon size={15} className="shrink-0 text-accent" />}
            </button>
          );
        })}
        <div className="mt-1.5 pt-1.5">
          <Link
            href="/projects/new/"
            onClick={() => setOpen(false)}
            className="flex items-center gap-2 px-3 py-2 text-[13px] text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
          >
            <PlusIcon size={15} className="shrink-0" />
            New project
          </Link>
        </div>
      </Popover>
    </div>
  );
}
