// Task 450: how a cafe name is shown. Many are stored all in capitals. Pure,
// client safe.

/** Words that stay in capitals in a name stored all in capitals. */
export const KEPT_FORMS: ReadonlySet<string> = new Set([
  "BBQ",
  "BK",
  "CUNY",
  "II",
  "III",
  "IV",
  "LES",
  "LIC",
  "LLC",
  "NYC",
  "NYU",
  "SUNY",
  "UES",
  "UWS",
]);

/** Small inside a name, with a word on both sides. */
const JOINING = /(?<=[\p{L}\p{M}\p{N}.]\s+)(?:And|At|Of|The)(?=\s)/gu;

function titleWord(word: string): string {
  if (KEPT_FORMS.has(word)) return word;
  // "5C" keeps its letter; "3RD" does not.
  if (/^\p{N}+\p{L}$/u.test(word)) return word;
  return (
    word
      .toLowerCase()
      // The first letter, unless a digit comes before it.
      .replace(/^(['’‘]*)(\p{L})/u, (_, mark, letter: string) => {
        return `${mark}${letter.toUpperCase()}`;
      })
      // "D'Amico", but not the "s" of "A's".
      .replace(/^(\p{L}['’‘])(\p{L})(?=\p{L})/u, (_, start, letter: string) => {
        return `${start}${letter.toUpperCase()}`;
      })
  );
}

/**
 * A name all in capitals in title case; a name with any lower-case letter
 * exactly as stored. Only the case of letters changes.
 */
export function displayName(name: string): string {
  if (/\p{Ll}/u.test(name)) return name;
  return name
    .replace(/[\p{L}\p{M}\p{N}'’‘]+/gu, titleWord)
    .replace(JOINING, (word) => word.toLowerCase());
}
