/**
 * WCAG 2.x contrast ratio of two 6-digit hex colours (task 237). The mood
 * board test uses it, and the token task reuses it.
 *
 * The result is not rounded, so compare it with the threshold as it is: a
 * ratio of 4.499 does not meet 4.5.
 */

const HEX6 = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

export function isHex6(value: string): boolean {
  return HEX6.test(value);
}

/** Relative luminance, 0 (black) to 1 (white). Throws unless `#rrggbb`. */
export function relativeLuminance(hex: string): number {
  const parts = HEX6.exec(hex);
  if (parts === null) {
    throw new Error(`Expected a #rrggbb colour, got "${hex}"`);
  }
  const [red, green, blue] = parts.slice(1).map((pair) => {
    const channel = Number.parseInt(pair, 16) / 255;
    return channel <= 0.04045
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** Contrast ratio, 1 (equal) to 21 (black on white). Order does not matter. */
export function contrastRatio(one: string, other: string): number {
  const a = relativeLuminance(one);
  const b = relativeLuminance(other);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

const SURFACES = [
  "card",
  "popover",
  "primary",
  "secondary",
  "accent",
  "muted",
  "destructive",
  "warning",
  "success",
];

/**
 * The pairs the mood board (task 237) must meet: [foreground token, background
 * token, least ratio]. The app has its own list below.
 */
export const PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ["--foreground", "--background", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  ...SURFACES.map(
    (name) => [`--${name}-foreground`, `--${name}`, 4.5] as const,
  ),
  ["--input", "--background", 3],
  ["--ring", "--background", 3],
];

/** The pairs the app's tokens must meet in light and in dark (task 409). */
export const APP_PAIRS: ReadonlyArray<readonly [string, string, number]> = [
  ...SURFACES.map(
    (name) => [`--${name}-foreground`, `--${name}`, 4.5] as const,
  ),
  ["--foreground", "--background", 4.5],
  ["--foreground", "--card", 4.5],
  ["--foreground", "--muted", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  // The place line of a search result under the pointer.
  ["--muted-foreground", "--accent", 4.5],
  ["--primary", "--background", 4.5],
  ["--primary", "--card", 4.5],
  ["--destructive", "--background", 4.5],
  ["--destructive", "--card", 4.5],
  ["--input", "--background", 3],
  ["--input", "--card", 3],
  ["--ring", "--background", 3],
  ["--ring", "--card", 3],
];
