"use client";

import { type RefObject, useEffect, useRef, useState } from "react";

/**
 * Measures the container so charts render at their real pixel width. SVG
 * `viewBox` scaling would distort strokes and text, so the geometry is
 * computed against actual pixels instead.
 */
export function useChartSize(fallbackWidth = 640): {
  readonly ref: RefObject<HTMLDivElement | null>;
  readonly width: number;
} {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(fallbackWidth);

  useEffect(() => {
    const element = ref.current;
    if (element === null) {
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry !== undefined) {
        setWidth(Math.max(240, Math.round(entry.contentRect.width)));
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return { ref, width };
}
