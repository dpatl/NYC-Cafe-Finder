/**
 * Finds leftovers of the old bold look in component source (task 241,
 * criterion 1): 2px borders on any side, the hard shadow, the empty shadow
 * (`shadow-soft`, removed by task 410) and the extra-bold weight, with any variant (`hover:`) or `!` around them, also when the same
 * value is written in brackets (`border-[2px]`, `font-[800]`).
 */
export interface OldLookFinding {
  line: number;
  match: string;
}

const OLD_LOOK =
  /(?<![\w-])(?:border(?:-[xytrblse])?-(?:2|\[2px\])|shadow-(?:pop|soft)|font-(?:extrabold|\[800\]))(?![\w.-])/g;

export function findOldLook(source: string): OldLookFinding[] {
  return source.split(/\r?\n/).flatMap((text, index) =>
    [...text.matchAll(OLD_LOOK)].map((hit) => ({
      line: index + 1,
      match: hit[0],
    })),
  );
}

/** The opening tags of every h1 and h2 in JSX, attributes included. */
export function headingTags(source: string): string[] {
  return [...source.matchAll(/<h[12](?=[\s>])/g)].map((hit) => {
    let depth = 0;
    for (let at = hit.index; at < source.length; at += 1) {
      const char = source[at];
      if (char === "{") depth += 1;
      else if (char === "}") depth -= 1;
      // A ">" inside braces belongs to an expression such as `() => x`.
      else if (char === ">" && depth === 0) {
        return source.slice(hit.index, at + 1);
      }
    }
    throw new Error(`Heading tag never closes: ${source.slice(hit.index)}`);
  });
}
