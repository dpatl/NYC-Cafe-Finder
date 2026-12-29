// Task 336: what a visitor may not read on a public page. Test-only.

/** The words of criterion 3, looked for anywhere in the text, in any case. */
export const OWNER_WORDS = [
  "viewer",
  "read-only",
  "fixture",
  "snapshot",
  "conflicts",
  "explore",
  "evidence",
  "CAFE_DATA_SOURCE",
  ".env",
  "database",
  "data not loaded",
  "loaded 20",
] as const;

export const PLAIN_PROBLEM =
  "We cannot show cafes right now. Please try again in a little while.";

export function ownerWordsIn(text: string): string[] {
  const all = text.replace(/\s+/g, " ").toLowerCase();
  return OWNER_WORDS.filter((word) => all.includes(word.toLowerCase()));
}

/** The text of a page, and the attributes that are drawn as text. */
export function visibleText(root: Element): string {
  const drawn = [...root.querySelectorAll("[placeholder], [alt]")].flatMap(
    (each) => [each.getAttribute("placeholder"), each.getAttribute("alt")],
  );
  // Each piece apart, so that two of them never make a word together.
  const pieces: string[] = [];
  const walk = (node: Node): void => {
    if (node.nodeType === 3) pieces.push(node.textContent ?? "");
    if (/^(?:script|style)$/i.test(node.nodeName)) return;
    node.childNodes.forEach(walk);
  };
  walk(root);
  return [...pieces, ...drawn].join(" ");
}

/** Everything given to a spied console method, with the text of errors. */
export function logged(calls: readonly (readonly unknown[])[]): string {
  return calls
    .flat()
    .map((part) =>
      part instanceof Error ? `${part.name}: ${part.message}` : String(part),
    )
    .join("\n");
}
