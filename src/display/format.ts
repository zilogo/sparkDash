/** Formatting shared by the display board. Every "no data" path is "—", never 0. */
export const DASH = "—";

export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return Math.round(value).toLocaleString("en-US");
}

export function formatDecimal(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  return value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** 0.123 → "12.3%"; null → "—". */
export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio == null || !Number.isFinite(ratio)) return DASH;
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** Compact token counts for bars: 1.24 B, 412.3 M, 8.6 k. */
export function formatCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return DASH;
  const n = Math.abs(value);
  if (n >= 1e12) return `${(value / 1e12).toFixed(2)} T`;
  if (n >= 1e9) return `${(value / 1e9).toFixed(2)} B`;
  if (n >= 1e6) return `${(value / 1e6).toFixed(1)} M`;
  if (n >= 1e3) return `${(value / 1e3).toFixed(1)} k`;
  return Math.round(value).toString();
}

/** A date-time for the event stream, 24-hour clock in the viewer's locale. */
export function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString("zh-CN", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
