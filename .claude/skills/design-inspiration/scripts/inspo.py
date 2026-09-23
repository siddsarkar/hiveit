#!/usr/bin/env python3
"""Inventory the design-inspiration reference collection.

Prints every reference image with its dimensions and file size, grouped by
subfolder, then dumps NOTES.md so the user's annotations land in context
alongside the file list.

Usage:
    python3 inspo.py              # inventory everything
    python3 inspo.py dashboards   # only the dashboards/ subfolder
"""

import os
import sys

IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp", ".svg"}

SKILL_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INSPO_DIR = os.path.join(SKILL_DIR, "inspiration")


def dimensions(path):
    """Return 'WxH' if it can be read cheaply, otherwise an empty string."""
    try:
        from PIL import Image  # noqa: PLC0415
    except ImportError:
        return ""
    try:
        with Image.open(path) as img:
            return f"{img.width}x{img.height}"
    except Exception:
        return ""


def human_size(n):
    if n < 1024:
        return f"{n}B"
    if n < 1024 * 1024:
        return f"{n / 1024:.0f}K"
    return f"{n / (1024 * 1024):.1f}M"


def collect(root):
    """Map of relative folder -> sorted list of image paths."""
    groups = {}
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = sorted(d for d in dirnames if not d.startswith("."))
        images = sorted(
            os.path.join(dirpath, f)
            for f in filenames
            if os.path.splitext(f)[1].lower() in IMAGE_EXTS and not f.startswith(".")
        )
        if images:
            rel = os.path.relpath(dirpath, root)
            groups["." if rel == "." else rel] = images
    return groups


def main():
    scope = sys.argv[1] if len(sys.argv) > 1 else None
    root = os.path.join(INSPO_DIR, scope) if scope else INSPO_DIR

    print(f"skill:       {SKILL_DIR}")
    print(f"inspiration: {root}")
    print()

    if not os.path.isdir(root):
        print(f"No such folder: {root}")
        return 1

    groups = collect(root)
    total = sum(len(v) for v in groups.values())

    if total == 0:
        print("No reference images yet.")
        print()
        print(f"Drop screenshots into {INSPO_DIR} and they will be picked up")
        print("automatically. Name them by what they show, not where they came from.")
    else:
        label = "image" if total == 1 else "images"
        print(f"{total} reference {label}:")
        print()
        for folder in sorted(groups):
            if folder != ".":
                print(f"  {folder}/")
            for path in groups[folder]:
                dims = dimensions(path)
                size = human_size(os.path.getsize(path))
                meta = f"{dims}, {size}" if dims else size
                indent = "    " if folder != "." else "  "
                print(f"{indent}{os.path.basename(path):<48} {meta}")
                print(f"{indent}  {path}")
            print()

        print("Open each relevant image with the view tool before designing.")
        print("Filenames are not a substitute for looking at them.")

    notes = os.path.join(INSPO_DIR, "NOTES.md")
    if os.path.isfile(notes):
        with open(notes, encoding="utf-8") as fh:
            body = fh.read().strip()
        print()
        print("=" * 72)
        print("NOTES.md")
        print("=" * 72)
        print(body if body else "(empty)")

    return 0


if __name__ == "__main__":
    sys.exit(main())
