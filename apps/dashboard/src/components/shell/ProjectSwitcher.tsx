"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { cx } from "../ui/primitives.tsx";
import { ChevronUpDownIcon, PlusIcon } from "./icons.tsx";

/**
 * The toolbar's project picker: the open project as a pill, a list to switch
 * to, and the way to add one. Closes on Escape, on a click outside, and on a
 * choice.
 */
export function ProjectSwitcher() {
  const { projects, current, select } = useProject();
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    function onPointerDown(event: MouseEvent): void {
      if (container.current !== null && !container.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent): void {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (current === null) {
    return null;
  }

  return (
    <div ref={container} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "flex h-8 max-w-56 items-center gap-2 rounded-md border px-2.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
          open ? "border-axis bg-raised" : "border-hairline bg-surface hover:border-axis",
        )}
      >
        <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-accent" />
        <span className="eyebrow shrink-0 normal-case tracking-normal">Project</span>
        <span className="min-w-0 truncate text-[13px] font-medium text-ink">{current.name}</span>
        <span className="sr-only">Switch project</span>
        <ChevronUpDownIcon size={14} className="shrink-0 text-ink-muted" />
      </button>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Projects"
          className="absolute left-0 top-full z-20 mt-1 max-h-72 w-60 overflow-y-auto rounded-lg border border-hairline bg-raised py-1"
        >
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
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-surface",
                  selected ? "font-medium text-ink" : "text-ink-secondary hover:text-ink",
                )}
              >
                <span
                  aria-hidden
                  className={cx(
                    "size-1.5 shrink-0 rounded-full",
                    selected ? "bg-accent" : "bg-transparent",
                  )}
                />
                <span className="truncate">{project.name}</span>
              </button>
            );
          })}
          <div className="mt-1 border-t border-hairline pt-1">
            <Link
              href="/projects/new/"
              onClick={() => setOpen(false)}
              className="flex items-center gap-2 px-3 py-1.5 text-[13px] text-ink-secondary transition-colors hover:bg-surface hover:text-ink"
            >
              <PlusIcon size={14} className="shrink-0" />
              New project
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
