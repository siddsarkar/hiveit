"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { useProject } from "../../projects/ProjectProvider.tsx";
import { cx } from "../ui/primitives.tsx";

/**
 * The sidebar's project picker: the open project, a list to switch to, and
 * the way to add one. Closes on Escape, on a click outside, and on a choice.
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
    <div ref={container} className="relative border-b border-hairline p-2">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((value) => !value)}
        className={cx(
          "flex w-full items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40",
          open ? "bg-raised" : "hover:bg-raised",
        )}
      >
        <span className="min-w-0">
          <span className="block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
            Project
          </span>
          <span className="block truncate text-[13px] font-medium text-ink">{current.name}</span>
        </span>
        <span className="sr-only">Switch project</span>
        <svg
          aria-hidden
          viewBox="0 0 16 16"
          className="size-3.5 shrink-0 text-ink-muted"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="Projects"
          className="absolute inset-x-2 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-sm border border-hairline bg-surface py-1 shadow-lg"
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
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition-colors hover:bg-raised",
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
              className="flex items-center gap-2 px-3 py-1.5 text-[13px] text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
            >
              <span aria-hidden className="w-1.5 text-center leading-none">
                +
              </span>
              New project
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
