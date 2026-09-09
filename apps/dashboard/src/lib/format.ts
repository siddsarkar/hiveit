const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const full = new Intl.NumberFormat("en-US");

/** 1284 -> "1.3K" for tiles and axes; exact figures belong in tables and tooltips. */
export function formatCompact(value: number): string {
  return Math.abs(value) < 1000 ? full.format(value) : compact.format(value);
}

export function formatNumber(value: number): string {
  return full.format(value);
}

/** 0.3333 -> "33.3%"; whole percentages drop the decimal. */
export function formatPercent(ratio: number, digits = 1): string {
  const percent = ratio * 100;
  const rounded = Number(percent.toFixed(digits));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(digits)}%`;
}

/** Durations for conversion windows and tooltips: 5400 -> "1.5h". */
export function formatDuration(seconds: number): string {
  const units: Array<[string, number]> = [
    ["d", 86_400],
    ["h", 3600],
    ["m", 60],
    ["s", 1],
  ];
  for (const [suffix, size] of units) {
    if (seconds >= size) {
      const value = seconds / size;
      return `${Number.isInteger(value) ? value : value.toFixed(1)}${suffix}`;
    }
  }
  return "0s";
}

/** Truncates long ids and property values for table cells. */
export function truncate(text: string, max = 48): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}
