/**
 * Finds hard-coded colours in component source. Used by the design-token
 * sweep (task 102, criterion 6): components must take every colour from a
 * token defined in `src/app/globals.css`.
 */

export type ColourFindingKind = "hex" | "function" | "palette";

export interface ColourFinding {
  line: number;
  match: string;
  kind: ColourFindingKind;
}

// #rgb, #rgba, #rrggbb, #rrggbbaa. Not flagged: HTML entities (&#123;), URL
// fragments (/page#abc) and in-page anchors (href="#cafe"), which only look
// like colours.
const HEX =
  /(?<![\w&/])(?<!href=\{?["'`])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;

// rgb(12 34 56), hsl(200, 50%, 50%), oklch(0.7 0.1 200) and friends with
// literal numbers. hsl(var(--primary)) is a token and is not flagged.
const COLOUR_FUNCTION =
  /(?<![\w-])(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(\s*[\d.]/gi;

// Tailwind's built-in palette (bg-red-500, text-white, border-black/50).
// These bypass the theme tokens just as a hex literal does.
const PALETTE =
  /(?<![\w-])(?:bg|text|border(?:-[trblxyse])?|ring|ring-offset|outline|fill|stroke|from|via|to|divide|decoration|shadow|accent|caret|placeholder)-(?:(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-(?:50|[1-9]00|950)|white|black)(?![\w-])/g;

const PATTERNS: ReadonlyArray<readonly [ColourFindingKind, RegExp]> = [
  ["hex", HEX],
  ["function", COLOUR_FUNCTION],
  ["palette", PALETTE],
];

export function findHardCodedColours(source: string): ColourFinding[] {
  const findings: ColourFinding[] = [];
  source.split(/\r?\n/).forEach((text, index) => {
    for (const [kind, pattern] of PATTERNS) {
      for (const hit of text.matchAll(pattern)) {
        findings.push({ line: index + 1, match: hit[0], kind });
      }
    }
  });
  return findings;
}
