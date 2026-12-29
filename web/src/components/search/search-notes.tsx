// Task 282: what a search could not do, one short line for each reason.

import type { ParsedSearch } from "@/lib/search/parse";

interface SearchNotesProps {
  parsed: ParsedSearch;
  textUsed: boolean;
}

const quoted = (words: string) => `“${words}”`;

function noteLines({ parsed, textUsed }: SearchNotesProps): string[] {
  const lines: string[] = [];

  if (parsed.text.length > 0 && !textUsed) {
    // Quoted as one: a cafe must have all the words, so some other cafe may
    // well have one of them.
    const words = quoted([...new Set(parsed.text)].join(" "));
    lines.push(
      `No cafe here has ${words} in its name or address, so we left it out.`,
    );
  }

  const unused = [
    ...(parsed.nearMe ? ["Near me"] : []),
    ...(parsed.openNow ? ["Open now"] : []),
  ];
  if (unused.length > 0) {
    const verb = unused.length > 1 ? "do" : "does";
    lines.push(
      `${unused.map(quoted).join(" and ")} ${verb} not change the results yet.`,
    );
  }

  if (parsed.negated.length > 0) {
    const ignored = [...new Set(parsed.negated)].map(quoted).join(" and ");
    lines.push(`We cannot leave things out yet, so we ignored ${ignored}.`);
  }

  return lines;
}

export function SearchNotes(props: SearchNotesProps) {
  const lines = noteLines(props);
  if (lines.length === 0) return null;

  return (
    <div className="flex flex-col gap-1 text-sm wrap-anywhere text-muted-foreground">
      {lines.map((line) => (
        <p key={line}>{line} </p>
      ))}
    </div>
  );
}
