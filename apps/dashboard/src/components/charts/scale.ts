/** Pure chart maths. No DOM, no React: the part worth unit-testing. */

export interface Box {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface Plot {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export function plotArea(box: Box): Plot {
  return {
    x: box.left,
    y: box.top,
    width: Math.max(0, box.width - box.left - box.right),
    height: Math.max(0, box.height - box.top - box.bottom),
  };
}

/**
 * Round tick values covering 0..max, in steps of 1, 2 or 5 times a power of
 * ten. Always includes 0 and a top tick at or above `max`, so the axis reads
 * as clean numbers rather than the data's own maximum.
 */
export function niceTicks(max: number, targetCount = 4): number[] {
  if (!Number.isFinite(max) || max <= 0) {
    return [0, 1];
  }
  const rawStep = max / Math.max(1, targetCount);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalized = rawStep / magnitude;
  // Heckbert thresholds: round the raw step to the nearest of 1, 2, 5, 10.
  const niceStep =
    (normalized < 1.5 ? 1 : normalized < 3 ? 2 : normalized < 7 ? 5 : 10) * magnitude;
  const ticks: number[] = [];
  for (let value = 0; value < max + niceStep / 2; value += niceStep) {
    // Guard against binary drift accumulating over many additions.
    ticks.push(Number(value.toPrecision(12)));
  }
  if ((ticks.at(-1) ?? 0) < max) {
    ticks.push(Number(((ticks.at(-1) ?? 0) + niceStep).toPrecision(12)));
  }
  return ticks;
}

/** Maps 0..domainMax onto pixels, y growing downward from the plot top. */
export function verticalScale(domainMax: number, plot: Plot): (value: number) => number {
  const safeMax = domainMax > 0 ? domainMax : 1;
  return (value) => plot.y + plot.height - (value / safeMax) * plot.height;
}

/** Evenly spaced x positions, one per point, inset by half a step so end marks stay inside. */
export function pointPositions(count: number, plot: Plot): number[] {
  if (count <= 0) {
    return [];
  }
  if (count === 1) {
    return [plot.x + plot.width / 2];
  }
  const step = plot.width / (count - 1);
  return Array.from({ length: count }, (_, index) => plot.x + index * step);
}

export interface Band {
  readonly start: number;
  readonly center: number;
  readonly size: number;
}

/** Equal bands across the plot, each with a gap, for bar and cell charts. */
export function bands(count: number, extent: number, gap = 2, origin = 0): Band[] {
  if (count <= 0) {
    return [];
  }
  const step = extent / count;
  const size = Math.max(1, step - gap);
  return Array.from({ length: count }, (_, index) => {
    const start = origin + index * step + gap / 2;
    return { start, center: start + size / 2, size };
  });
}

/** The index whose position is nearest `x`; drives the crosshair snap. */
export function nearestIndex(positions: readonly number[], x: number): number {
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [index, position] of positions.entries()) {
    const distance = Math.abs(position - x);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
}

/** Straight-segment path. Sparse series are drawn as a single line through their zeros. */
export function linePath(xs: readonly number[], ys: readonly number[]): string {
  const commands: string[] = [];
  for (const [index, x] of xs.entries()) {
    const y = ys[index];
    if (y === undefined) {
      continue;
    }
    commands.push(`${commands.length === 0 ? "M" : "L"}${round(x)} ${round(y)}`);
  }
  return commands.join(" ");
}

/** Closes a line path down to the baseline for the single-series area wash. */
export function areaPath(xs: readonly number[], ys: readonly number[], baseline: number): string {
  const line = linePath(xs, ys);
  const first = xs[0];
  const last = xs.at(-1);
  if (line.length === 0 || first === undefined || last === undefined) {
    return "";
  }
  return `${line} L${round(last)} ${round(baseline)} L${round(first)} ${round(baseline)} Z`;
}

/**
 * A rectangle with only its data-end rounded: bars grow from a square
 * baseline and round at the tip. `radius` is clamped so short bars stay sane.
 */
export function barPath(
  x: number,
  y: number,
  width: number,
  height: number,
  orientation: "vertical" | "horizontal",
  radius = 4,
): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  if (r === 0) {
    return `M${round(x)} ${round(y)} h${round(width)} v${round(height)} h${round(-width)} Z`;
  }
  if (orientation === "vertical") {
    // Rounded at the top (the data end), square at the bottom (the baseline).
    return [
      `M${round(x)} ${round(y + height)}`,
      `V${round(y + r)}`,
      `Q${round(x)} ${round(y)} ${round(x + r)} ${round(y)}`,
      `H${round(x + width - r)}`,
      `Q${round(x + width)} ${round(y)} ${round(x + width)} ${round(y + r)}`,
      `V${round(y + height)}`,
      "Z",
    ].join(" ");
  }
  // Rounded at the right (the data end), square at the left (the baseline).
  return [
    `M${round(x)} ${round(y)}`,
    `H${round(x + width - r)}`,
    `Q${round(x + width)} ${round(y)} ${round(x + width)} ${round(y + r)}`,
    `V${round(y + height - r)}`,
    `Q${round(x + width)} ${round(y + height)} ${round(x + width - r)} ${round(y + height)}`,
    `H${round(x)}`,
    "Z",
  ].join(" ");
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Keeps a floating element inside its container. */
export function clampToWidth(x: number, elementWidth: number, containerWidth: number): number {
  return Math.max(0, Math.min(x, containerWidth - elementWidth));
}

/**
 * Position on a 0..1 sequential ramp. Zero is always the lightest step, so an
 * empty cell reads as empty rather than as the low end of the scale.
 */
export function rampIndex(value: number, max: number, steps: number): number {
  if (value <= 0 || max <= 0) {
    return 0;
  }
  const fraction = Math.min(1, value / max);
  return Math.max(1, Math.min(steps - 1, Math.ceil(fraction * (steps - 1))));
}
