/**
 * Chart colors, all as CSS custom properties so light and dark swap in one
 * place (see globals.css). Series hues are assigned by slot in a fixed order
 * and never cycled: past the eighth series the caller folds the tail together.
 */

export const SERIES_SLOTS = 8;

/** Categorical hue for series `index`, in fixed order. */
export function seriesColor(index: number): string {
  return `var(--series-${Math.min(index, SERIES_SLOTS - 1) + 1})`;
}

/** Single-hue sequential ramp, lightest first; index 0 means "nothing here". */
export const SEQUENTIAL_RAMP = [
  "var(--ramp-100)",
  "var(--ramp-200)",
  "var(--ramp-300)",
  "var(--ramp-400)",
  "var(--ramp-500)",
  "var(--ramp-600)",
  "var(--ramp-700)",
] as const;

/**
 * Ink for text inside a filled ramp cell. The ramp does not change with the
 * theme, so neither can its ink: a token like --ink would flip to white in
 * dark mode and leave white text on the palest blue.
 */
export function rampInk(step: number): string {
  return step >= 4 ? "#ffffff" : "#0b0b0b";
}

export const CHART_INK = {
  primary: "var(--ink)",
  secondary: "var(--ink-secondary)",
  muted: "var(--ink-muted)",
  grid: "var(--hairline)",
  axis: "var(--axis)",
  surface: "var(--surface)",
} as const;

export const CHART_MARKS = {
  lineWidth: 2,
  markerRadius: 4,
  markerRing: 2,
  barMaxThickness: 24,
  barRadius: 4,
  surfaceGap: 2,
  areaOpacity: 0.1,
} as const;
