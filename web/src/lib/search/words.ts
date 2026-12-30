// Task 281 (moved by task 455): matching typed words against a cafe. Alone in
// its file so that client code can use it without reaching the data layer.

import { normalizeWords } from "./places";

/** Every word starts a word of the cafe's name or address. */
export function hasWords(
  cafe: { name: string; address: string | null },
  words: readonly string[],
): boolean {
  const own = normalizeWords(`${cafe.name} ${cafe.address ?? ""}`);
  return words.every((word) => own.some((other) => other.startsWith(word)));
}
