export const TOP_CHROME_FALLBACK = 64;

/**
 * Height of the floating top-chrome safe band, read from the CSS variable
 * `--top-chrome-h` so it stays in sync with the responsive media query.
 * Falls back to the desktop value when there is no DOM (unit tests).
 */
export function topChromeHeight(): number {
  if (
    typeof document === "undefined" ||
    typeof getComputedStyle !== "function"
  ) {
    return TOP_CHROME_FALLBACK;
  }
  const value = Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(
      "--top-chrome-h",
    ),
  );
  return Number.isFinite(value) ? value : TOP_CHROME_FALLBACK;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function countLabel(
  count: number,
  singular: string,
  plural: string,
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
