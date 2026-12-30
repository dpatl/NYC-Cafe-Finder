// Task 460: how a street address is shown. Many are stored all in capitals.
// Pure, client safe.

const COMPASS: ReadonlySet<string> = new Set([
  "N",
  "S",
  "E",
  "W",
  "NE",
  "NW",
  "SE",
  "SW",
]);

function titleWord(word: string): string {
  if (COMPASS.has(word)) return word;
  if (/^\p{N}+(?:ST|ND|RD|TH)$/u.test(word)) return word.toLowerCase();
  // "532B" and "1000S" keep their letter.
  if (/^\p{N}/u.test(word)) return word;
  return (
    word
      .toLowerCase()
      .replace(/^(['’‘]*)(\p{L})/u, (_, mark, letter: string) => {
        return `${mark}${letter.toUpperCase()}`;
      })
      // "O'Neill", but not the "s" of "Mark's".
      .replace(/^(\p{L}['’‘])(\p{L})(?=\p{L})/u, (_, start, letter: string) => {
        return `${start}${letter.toUpperCase()}`;
      })
  );
}

/**
 * An address all in capitals in title case; one with any lower-case letter
 * exactly as stored. Only the case of letters changes, and no street word is
 * rewritten.
 */
export function displayAddress(address: string): string {
  if (/\p{Ll}/u.test(address)) return address;
  // An apostrophe is part of its word, so the "S" of "MARK'S" is not South.
  return address.replace(/[\p{L}\p{M}\p{N}'’‘]+/gu, titleWord);
}
