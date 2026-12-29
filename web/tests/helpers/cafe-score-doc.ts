// Task 357: reads web/docs/cafe-score.md and checks it against itself. The
// format is described at the top of tests/cafe-score-doc.test.ts.
//
// Every check takes the text of the document and returns what is wrong with
// it, in words; an empty list means it holds. No weight, setting or cafe count
// is written here: they all come from the document.

/** The class the search gives a stored value: attribute -> value -> class. */
export type SearchRules = ReadonlyMap<string, ReadonlyMap<string, string>>;

type Row = Readonly<Record<string, string>>;

export const SECTIONS = [
  "What the number means",
  "Inputs and weights",
  "How the points add up",
  "Unknown facts",
  "Evidence floor",
  "Trial scores",
  "Worked examples",
  "Questions for the owner",
] as const;
export const ANSWER = "Owner's answer";

const UNKNOWN = "unknown";
const key = (text: string): string => text.trim().toLowerCase();
const flat = (text: string): string => text.replace(/\s+/g, " ").trim();
const words = (text: string): number =>
  (text.match(/[\p{L}\d]+/gu) ?? []).length;

/** Text without code blocks, comments, bold and code marks. */
function shown(markdown: string): string {
  return markdown
    .replace(/\r\n/g, "\n")
    .replace(/^(```|~~~)[\s\S]*?^\1[^\n]*$/gm, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2212/g, "-")
    .replace(/\*\*|`/g, "")
    .replace(/\\([^\w\s|])/g, "$1");
}

interface Heading {
  level: number;
  title: string;
  body: string;
}

/** Each heading with the text up to the next heading of its level or above. */
function headings(markdown: string): Heading[] {
  const rows = shown(markdown).split("\n");
  const at = rows.flatMap((row, index) => {
    const hit = /^(#{1,6})\s+(.*?)\s*#*$/.exec(row);
    return hit ? [{ index, level: hit[1]!.length, title: hit[2]! }] : [];
  });
  return at.map(({ index, level, title }, n) => {
    const next = at.slice(n + 1).find((other) => other.level <= level);
    return {
      level,
      title: title.replace(/^\d+\.\s+/, ""),
      body: rows.slice(index + 1, next?.index).join("\n"),
    };
  });
}

function section(markdown: string, title: string): string {
  const found = headings(markdown).filter(
    (heading) => key(heading.title) === key(title),
  );
  if (found.length !== 1) {
    throw new Error(`${found.length} headings "${title}", expected one`);
  }
  return found[0]!.body;
}

function tables(text: string): Array<{ columns: string[]; rows: Row[] }> {
  const blocks = text.match(/(?:^[ \t]*\|.*(?:\n|$))+/gm) ?? [];
  return blocks.map((block) => {
    const [head = [], , ...body] = block
      .trim()
      .split("\n")
      .map((line) =>
        line
          .trim()
          .replace(/^\||(?<!\\)\|$/g, "")
          .split(/(?<!\\)\|/)
          .map((cell) => flat(cell.replace(/\\\|/g, "|"))),
      );
    const columns = head.map(key);
    return {
      columns,
      rows: body.map((cells) => {
        if (cells.length !== columns.length) {
          throw new Error(
            `Table row has the wrong length: ${cells.join(" | ")}`,
          );
        }
        return Object.fromEntries(columns.map((name, n) => [name, cells[n]!]));
      }),
    };
  });
}

/** The one table of `text` that has all these columns. */
function table(text: string, ...columns: string[]) {
  const found = tables(text).filter((one) =>
    columns.every((column) => one.columns.includes(key(column))),
  );
  if (found.length !== 1) {
    throw new Error(
      `${found.length} tables with columns ${columns.join(", ")}, expected one`,
    );
  }
  if (found[0]!.rows.length === 0) {
    throw new Error(`Table with columns ${columns.join(", ")} has no rows`);
  }
  return found[0]!;
}

function number(row: Row, column: string): number {
  const text = row[key(column)] ?? "";
  if (!/^[+-]?\d+(\.\d+)?$/.test(text)) {
    throw new Error(`${column} is not a number: "${text}" in ${show(row)}`);
  }
  return Number(text);
}

function whole(row: Row, column: string): number {
  const value = number(row, column);
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${column} is not a whole number in ${show(row)}`);
  }
  return value;
}

/** A number of at most two decimals, in hundredths, so that sums are exact. */
function cents(row: Row, column: string): number {
  const value = Math.round(number(row, column) * 100);
  if (/\.\d{3,}$/.test(row[key(column)]!)) {
    throw new Error(`${column} has over two decimals in ${show(row)}`);
  }
  return value;
}

const show = (row: Row): string => Object.values(row).join(" | ");
const repeated = <T>(values: readonly T[]): T[] =>
  values.filter((value, index) => values.indexOf(value) !== index);
const mean = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
/** Shown is the exact number rounded to hundredths, a half either way. */
const rounds = (shownCents: number, exact: number): boolean =>
  Math.abs(shownCents - exact * 100) <= 0.5 + 1e-6;

// --- What the document states ---

interface Value {
  subject: string;
  fact: string;
  value: string;
  reading: number;
  /** In points. */
  weight: number;
  row: Row;
}

function values(markdown: string): Value[] {
  const { rows } = table(
    section(markdown, "Inputs and weights"),
    ...["Subject", "Fact", "Stored value", "Reading", "Weight", "Points"],
  );
  return rows.map((row) => ({
    subject: key(row.subject!),
    fact: key(row.fact!),
    value: key(row["stored value"]!),
    reading: cents(row, "Reading") / 100,
    weight: cents(row, "Weight") / 100,
    row,
  }));
}

const subjects = (markdown: string): string[] => [
  ...new Set(values(markdown).map(({ subject }) => subject)),
];

function rule(markdown: string) {
  const { rows } = table(
    section(markdown, "How the points add up"),
    "Setting",
    "Value",
  );
  const setting = (name: string): Row => {
    const found = rows.filter((row) => key(row.setting!) === key(name));
    if (found.length !== 1) {
      throw new Error(`${found.length} settings "${name}", expected one`);
    }
    return found[0]!;
  };
  const half = key(setting("A total ending in .5 rounds").value!);
  if (half !== "up" && half !== "down") {
    throw new Error(
      `A total ending in .5 rounds "up" or "down", not "${half}"`,
    );
  }
  const backing = rows.flatMap((row) => {
    const hit = /^backed by (\d+)( or more)? documents?$/i.exec(row.setting!);
    return hit
      ? [
          {
            documents: Number(hit[1]),
            more: hit[2] !== undefined,
            factor: cents(row, "Value") / 100,
          },
        ]
      : [];
  });
  const start = cents(setting("Start"), "Value");
  const lowest = whole(setting("Lowest score"), "Value");
  const highest = whole(setting("Highest score"), "Value");
  return {
    start,
    lowest,
    highest,
    backing,
    factor(documents: number): number {
      const found =
        backing.find((one) => !one.more && one.documents === documents) ??
        backing
          .filter((one) => one.more && one.documents <= documents)
          .sort((a, b) => b.documents - a.documents)[0];
      if (!found) throw new Error(`No setting for ${documents} documents`);
      return found.factor;
    },
    score(total: number): number {
      const near =
        half === "up"
          ? Math.floor((total + 50) / 100)
          : Math.ceil((total - 50) / 100);
      return Math.min(highest, Math.max(lowest, near));
    },
  };
}

function floor(markdown: string) {
  const text = section(markdown, "Evidence floor");
  const options = table(
    text,
    ...["Option", "Known facts", "Documents", "Which documents count", "Cafes"],
  ).rows.map((row) => ({
    name: key(row.option!),
    known: whole(row, "Known facts"),
    documents: whole(row, "Documents"),
    which: row["which documents count"]!,
    cafes: whole(row, "Cafes"),
  }));
  const stated = [
    ...flat(text).matchAll(/Proposed floor: option (\w+) \((\d+) cafes\)/gi),
  ];
  const proposed = options.find(
    ({ name }) => name === key(stated[0]?.[1] ?? ""),
  );
  if (stated.length !== 1 || !proposed) {
    throw new Error('No single "Proposed floor: option A (<n> cafes)"');
  }
  return { options, proposed, stated: Number(stated[0]![2]) };
}

interface Scored {
  id: number;
  name: string;
  documents: number;
  known: number;
  /** Hundredths by subject; a subject without a number is unknown. */
  points: Map<string, number>;
  total: number;
  score: number;
}

function trial(markdown: string): Scored[] {
  const columns = subjects(markdown);
  const text = section(markdown, "Trial scores");
  const { rows } = table(
    text,
    ...["Id", "Cafe", "Documents", "Known facts", ...columns, "Total", "Score"],
  );
  return rows.map((row) => ({
    id: whole(row, "Id"),
    name: row.cafe!,
    documents: whole(row, "Documents"),
    known: whole(row, "Known facts"),
    points: points(row, columns),
    total: cents(row, "Total"),
    score: whole(row, "Score"),
  }));
}

function points(row: Row, columns: readonly string[]): Map<string, number> {
  return new Map(
    columns
      .filter((column) => key(row[column]!) !== UNKNOWN)
      .map((column) => [column, cents(row, column)]),
  );
}

interface Evidence {
  subject: string;
  mention: number;
  document: number;
  fact: string;
  value: string;
  reading: number;
}

interface Example extends Scored {
  evidence: Evidence[];
  /** Documents the sum table gives for each subject. */
  backing: Map<string, number>;
  start: number;
}

function examples(markdown: string) {
  const names = subjects(markdown);
  const parts = headings(section(markdown, "Worked examples"));
  const scored: Example[] = [];
  const below: Array<Pick<Scored, "id" | "name" | "known" | "documents">> = [];
  const other: string[] = [];
  for (const { title, body } of parts) {
    const hit = /^Example (\d+): (.+) \(cafe (\d+)\), score (\d+)$/i.exec(
      title,
    );
    const under = /^Below the floor: (.+) \(cafe (\d+)\), no score$/i.exec(
      title,
    );
    if (under) {
      const [row] = table(body, "Known facts", "Documents").rows;
      below.push({
        id: Number(under[2]),
        name: under[1]!,
        known: whole(row!, "Known facts"),
        documents: whole(row!, "Documents"),
      });
    } else if (hit) {
      const sum = table(body, "Part", "Documents", "Points").rows;
      const part = (name: string): Row => {
        const found = sum.filter((row) => key(row.part!) === name);
        if (found.length !== 1) {
          throw new Error(`${title}: ${found.length} parts "${name}"`);
        }
        return found[0]!;
      };
      if (sum.length !== names.length + 3) {
        throw new Error(
          `${title}: parts other than start, facts, total, score`,
        );
      }
      const known = names.filter((name) => key(part(name).points!) !== UNKNOWN);
      const evidence = table(
        body,
        ...[
          "Subject",
          "Mention",
          "Document",
          "Fact",
          "Stored value",
          "Reading",
        ],
      ).rows.map((row) => ({
        subject: key(row.subject!),
        mention: whole(row, "Mention"),
        document: whole(row, "Document"),
        fact: key(row.fact!),
        value: key(row["stored value"]!),
        reading: cents(row, "Reading") / 100,
      }));
      scored.push({
        id: Number(hit[3]),
        name: hit[2]!,
        documents: new Set(evidence.map(({ document }) => document)).size,
        known: known.length,
        points: new Map(
          known.map((name) => [name, cents(part(name), "Points")]),
        ),
        start: cents(part("start"), "Points"),
        total: cents(part("total"), "Points"),
        score: whole(part("score"), "Points"),
        evidence,
        backing: new Map(
          names.map((name) => [name, whole(part(name), "Documents")]),
        ),
      });
      if (whole(part("score"), "Points") !== Number(hit[4])) {
        other.push(`${title}: the heading and the sum give different scores`);
      }
    } else other.push(`Unexpected heading "${title}"`);
  }
  return { scored, below, other };
}

// --- The checks ---

/** Runs a check; what cannot be read at all is a problem too. */
const check =
  <Extra extends unknown[]>(
    find: (markdown: string, ...extra: Extra) => string[],
  ) =>
  (markdown: string, ...extra: Extra): string[] => {
    try {
      return find(markdown, ...extra);
    } catch (error) {
      return [(error as Error).message];
    }
  };

/** `problem` when `bad`. */
const when = (bad: boolean, problem: string): string[] =>
  bad ? [problem] : [];

/** Criterion 1. */
export const sectionProblems = check((markdown) => {
  const all = headings(markdown);
  const order = SECTIONS.map((title) =>
    all.findIndex(
      (heading) => heading.level === 2 && key(heading.title) === key(title),
    ),
  );
  return [
    ...SECTIONS.flatMap((title, n) => [
      ...when(order[n] === -1, `No section "${title}"`),
      ...when(
        order[n] !== -1 && words(section(markdown, title)) < 10,
        `Section "${title}" is empty`,
      ),
    ]),
    ...when(
      order.some((at, n) => n > 0 && at <= order[n - 1]!),
      "The sections are not in the order of the spec",
    ),
    ...when(section(markdown, ANSWER) === "", `No text under "${ANSWER}"`),
  ];
});

/** Criterion 2: 1, 5 and 10. */
export const meaningProblems = check((markdown) => {
  const text = section(markdown, "What the number means");
  return [1, 5, 10].flatMap((score) => {
    const found = [...text.matchAll(/^[-*]\s+(\d+):\s+(.+(?:\n {2,}.+)*)/gm)]
      .filter((hit) => Number(hit[1]) === score)
      .map((hit) => flat(hit[2]!));
    return [
      ...when(found.length !== 1, `${found.length} lines define ${score}`),
      ...found.flatMap((line) => [
        ...when(words(line) < 4, `${score} is not defined in a sentence`),
        ...when(/[.!?]\s+\S/.test(line), `${score} takes over one sentence`),
      ]),
    ];
  });
});

/** Criterion 2: the points table. */
export const pointsTableProblems = check(
  (markdown, rules: SearchRules, optional: readonly string[]) => {
    const all = values(markdown);
    const id = ({ fact, value }: Value) => `${fact}: ${value}`;
    const problems = all.flatMap(({ row, subject, fact, reading, weight }) => [
      ...when(
        !rules.has(fact) && !optional.includes(fact),
        `${fact} is not a fact the search reads`,
      ),
      ...when(Math.abs(reading) > 1, `Reading outside -1 to 1: ${show(row)}`),
      ...when(weight <= 0, `Weight is not above 0: ${show(row)}`),
      ...when(
        all.some((one) => one.subject === subject && one.weight !== weight),
        `${subject} has two weights`,
      ),
      ...when(
        all.some((one) => one.fact === fact && one.subject !== subject),
        `${fact} belongs to two subjects`,
      ),
      ...when(
        !rounds(cents(row, "Points"), reading * weight),
        `Points are not reading x weight: ${show(row)}`,
      ),
    ]);
    for (const [fact, classes] of rules) {
      const readings = (name: string) =>
        all
          .filter((one) => one.fact === fact && classes.get(one.value) === name)
          .map(({ reading }) => reading);
      for (const value of classes.keys()) {
        if (!all.some((one) => one.fact === fact && one.value === value)) {
          problems.push(`No points for ${fact}: ${value}`);
        }
      }
      if (Math.max(...readings("no")) >= Math.min(...readings("yes"))) {
        problems.push(`A bad value of ${fact} reads as well as a good one`);
      }
    }
    return [
      ...problems,
      ...repeated(all.map(id)).map((one) => `Two rows for ${one}`),
    ];
  },
);

/** Criterion 2: the inputs that were weighed up. */
export const inputProblems = check((markdown) => {
  const { rows } = table(
    section(markdown, "Inputs and weights"),
    ...["Input", "In or out", "Why"],
  );
  const names = [
    "Sentiment",
    "Food quality",
    "Recency",
    "Health grade",
    "work_friendly",
  ];
  return names.flatMap((name) => {
    const found = rows.filter((row) => key(row.input!).includes(key(name)));
    const [row] = found;
    if (!row || found.length > 1) return [`${found.length} rows for ${name}`];
    const answer = key(row["in or out"]!);
    return [
      ...when(answer !== "in" && answer !== "out", `${name} is not in or out`),
      ...when(words(row.why!) < 4, `No reason for ${name}`),
      ...when(
        name === "work_friendly" && answer !== "out",
        "work_friendly must not add points",
      ),
    ];
  });
});

/** Section 3: the settings make sense, and the text covers the hard cases. */
export const ruleProblems = check((markdown) => {
  const { start, lowest, highest, backing, factor } = rule(markdown);
  const text = flat(section(markdown, "How the points add up"));
  const factors = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(factor);
  return [
    ...when(lowest < 1 || highest > 10, "The limits are outside 1 to 10"),
    ...when(lowest >= highest, "The lowest score is not below the highest"),
    ...when(
      start < lowest * 100 || start > highest * 100,
      "The start is outside the limits",
    ),
    ...when(
      repeated(backing.map((one) => one.documents)).length > 0,
      "Two settings for one number of documents",
    ),
    ...when(
      factors.some((one, n) => one <= 0 || one < (factors[n - 1] ?? 0)),
      "More documents count for less",
    ),
    ...when(!/one voice/i.test(text), 'Nothing on one document as "one voice"'),
    ...when(!/disagree/i.test(text), "Nothing on sources that disagree"),
    ...when(!/round/i.test(text), "Nothing on rounding"),
  ];
});

/** Criterion 3: what the text says about unknown facts, and if it is true. */
export const unknownTextProblems = check((markdown) => {
  const text = flat(section(markdown, "Unknown facts"));
  const { start, score, highest, backing } = rule(markdown);
  const best = subjects(markdown)
    .map((subject) =>
      Math.max(
        ...values(markdown)
          .filter((one) => one.subject === subject)
          .map(({ reading, weight }) => reading * weight * 100),
      ),
    )
    .sort((a, b) => b - a)
    .slice(0, floor(markdown).proposed.known);
  const most = Math.max(...backing.map(({ factor }) => factor));
  const top = best.reduce((sum, one) => sum + one * most, start);
  return [
    ...when(
      !/unknown[^.]*\badds? 0 points/i.test(text),
      'Does not say that an unknown fact "adds 0 points"',
    ),
    ...when(!/middle/i.test(text), "Does not say who stays near the middle"),
    ...when(
      !/cannot reach 10/i.test(text),
      'Does not say who "cannot reach 10"',
    ),
    ...when(
      score(top) >= highest,
      "A cafe with the fewest known facts can reach the highest score",
    ),
  ];
});

/** Criterion 8. */
export const floorProblems = check((markdown) => {
  const { options, proposed, stated } = floor(markdown);
  const [a, b, c] = ["a", "b", "c"].map((name) =>
    options.find((option) => option.name === name),
  );
  if (!a || !b || !c) return ["Options A, B and C are not all there"];
  return [
    ...repeated(options.map(({ name }) => name)).map(
      (name) => `Two options ${name}`,
    ),
    ...when(
      !/mention/i.test(a.which),
      "A does not count documents that mention",
    ),
    ...when(
      !/back/i.test(b.which),
      "B does not count documents that back a fact",
    ),
    ...when(!/account/i.test(c.which), "C does not count different accounts"),
    ...[a, b, c].flatMap(({ name, known, documents, cafes }) => [
      ...when(cafes === 0, `Option ${name} has no cafes`),
      ...when(
        known !== 2 || documents !== 2,
        `Option ${name} is not 2 known facts and 2 documents`,
      ),
    ]),
    // B and C ask for more than A, of the same cafes.
    ...when(b.cafes > a.cafes, "B has more cafes than A"),
    ...when(c.cafes > a.cafes, "C has more cafes than A"),
    ...when(
      stated !== proposed.cafes,
      `The text says ${stated} cafes, the option ${proposed.cafes}`,
    ),
  ];
});

/** Criterion 4. */
export const countProblems = check((markdown) => {
  const rows = trial(markdown);
  const { proposed, stated } = floor(markdown);
  const counts = table(
    section(markdown, "Trial scores"),
    "Score",
    "Cafes",
  ).rows.map((row) => ({
    score: whole(row, "Score"),
    cafes: whole(row, "Cafes"),
  }));
  const sum = counts.reduce((total, { cafes }) => total + cafes, 0);
  const all = new Set([...rows, ...counts].map(({ score }) => score));
  return [
    ...when(
      rows.length !== stated,
      `The trial table has ${rows.length} rows, the text says ${stated}`,
    ),
    ...when(
      rows.length !== sum,
      `The trial table has ${rows.length} rows, the counts add up to ${sum}`,
    ),
    ...repeated(counts.map(({ score }) => score)).map(
      (score) => `Two counts for score ${score}`,
    ),
    ...[...all].flatMap((score) => {
      const real = rows.filter((row) => row.score === score).length;
      const given = counts.find((one) => one.score === score)?.cafes ?? 0;
      return when(real !== given, `${real} cafes score ${score}, not ${given}`);
    }),
    ...repeated(rows.map(({ id }) => id)).map(
      (id) => `Two rows for cafe ${id}`,
    ),
    ...rows.flatMap(({ id, name, known, documents }) => [
      ...when(name === "", `Cafe ${id} has no name`),
      ...when(
        known < proposed.known || documents < proposed.documents,
        `Cafe ${id} is below the floor`,
      ),
    ]),
    ...when(
      !/data read on \d{4}-\d{2}-\d{2}/i.test(flat(shown(markdown))),
      'Does not say "Data read on YYYY-MM-DD"',
    ),
  ];
});

/** Criterion 5. */
export const spreadProblems = check((markdown) => {
  const scores = trial(markdown).map(({ score }) => score);
  const different = [...new Set(scores)];
  return [
    ...different
      .filter((score) => score < 1 || score > 10)
      .map((score) => `Score ${score} is outside 1 to 10`),
    ...when(different.length < 4, `Only ${different.length} different scores`),
    ...different
      .filter(
        (one) => scores.filter((s) => s === one).length * 2 > scores.length,
      )
      .map((score) => `Over half of the cafes score ${score}`),
  ];
});

const totalOf = (start: number, parts: ReadonlyMap<string, number>): number =>
  [...parts.values()].reduce((sum, one) => sum + one, start);

/** Criteria 3 and 6: every row of the trial table, by the document's rule. */
export const trialProblems = check((markdown) => {
  const { start, score, factor } = rule(markdown);
  const all = values(markdown);
  return trial(markdown).flatMap((row) => {
    const cafe = `Cafe ${row.id}`;
    const total = totalOf(start, row.points);
    return [
      ...when(
        row.points.size !== row.known,
        `${cafe}: ${row.points.size} facts have points, ${row.known} are known`,
      ),
      ...when(
        total !== row.total,
        `${cafe}: the points give ${total / 100}, not ${row.total / 100}`,
      ),
      ...when(
        score(row.total) !== row.score,
        `${cafe}: the rule gives ${score(row.total)}, not ${row.score}`,
      ),
      // No document count is given per fact, so only the range can be checked.
      ...[...row.points].flatMap(([subject, given]) => {
        const possible = all
          .filter((one) => one.subject === subject)
          .map((one) => one.reading * one.weight * 100 * factor(row.documents));
        return when(
          given > Math.max(...possible, 0) + 0.5 + 1e-6 ||
            given < Math.min(...possible, 0) - 0.5 - 1e-6,
          `${cafe}: no value of ${subject} gives ${given / 100}`,
        );
      }),
    ];
  });
});

/** Criterion 7: the sums of the worked examples. */
export const exampleSumProblems = check((markdown) => {
  const { start, score, factor } = rule(markdown);
  const table_ = values(markdown);
  const { scored, other } = examples(markdown);
  const problems = [...other];
  const owner = new Map<number, string>();
  for (const example of scored) {
    const say = (bad: boolean, problem: string) =>
      problems.push(...when(bad, `Cafe ${example.id}: ${problem}`));
    say(example.start !== start, "another start than the rule");
    say(
      totalOf(example.start, example.points) !== example.total,
      "the parts do not add up to the total",
    );
    say(score(example.total) !== example.score, "the rule gives another score");
    for (const one of example.evidence) {
      const found = table_.find(
        (value) => value.fact === one.fact && value.value === one.value,
      );
      say(!found, `${one.fact}: ${one.value} is not in the points table`);
      say(
        found !== undefined &&
          (found.reading !== one.reading || found.subject !== one.subject),
        `${one.fact}: ${one.value} differs from the points table`,
      );
      // A mention is of one cafe and from one document.
      const place = `${example.id} ${one.document}`;
      say(
        (owner.get(one.mention) ?? place) !== place,
        `mention ${one.mention} has two documents or cafes`,
      );
      owner.set(one.mention, place);
    }
    say(
      repeated(example.evidence.map((one) => `${one.mention} ${one.fact}`))
        .length > 0,
      "the same fact of a mention is listed twice",
    );
    for (const [subject, documents] of example.backing) {
      const readings = Map.groupBy(
        example.evidence.filter((one) => one.subject === subject),
        ({ document }) => document,
      );
      const given = example.points.get(subject);
      say(
        readings.size !== documents,
        `${subject} lists ${readings.size} documents, not ${documents}`,
      );
      say(
        (given === undefined) !== (readings.size === 0),
        given === undefined
          ? `${subject} is unknown but has evidence`
          : `${subject} has points but no evidence`,
      );
      if (given === undefined || readings.size === 0) continue;
      // One document is one voice: its readings are averaged first.
      const reading = mean(
        [...readings.values()].map((rows) => mean(rows.map((r) => r.reading))),
      );
      const { weight } = table_.find((value) => value.subject === subject)!;
      const exact = reading * weight * factor(readings.size);
      say(
        !rounds(given, exact),
        `${subject} gives ${exact.toFixed(3)}, not ${given / 100}`,
      );
    }
  }
  return problems;
});

/** Criterion 7: which cafes the worked examples are. */
export const exampleChoiceProblems = check((markdown, rules: SearchRules) => {
  const rows = trial(markdown);
  const { scored, below } = examples(markdown);
  const scores = rows.map(({ score }) => score);
  const { proposed } = floor(markdown);
  const negative = scored.filter(({ points }) =>
    [...points.values()].some((one) => one < 0),
  );
  // As the site says "Reports vary": two documents, two classes of value.
  const disagree = scored.filter(({ evidence }) =>
    evidence.some((one) =>
      evidence.some(
        (two) =>
          one.subject === two.subject &&
          one.document !== two.document &&
          rules.get(one.fact)?.get(one.value) !==
            rules.get(two.fact)?.get(two.value),
      ),
    ),
  );
  return [
    ...when(scored.length !== 10, `${scored.length} worked examples, not 10`),
    ...repeated(scored.map(({ id }) => id)).map((id) => `Cafe ${id} twice`),
    ...scored.flatMap((one) => {
      const row = rows.find(({ id }) => id === one.id);
      if (!row) return [`Cafe ${one.id} is not in the trial table`];
      const same =
        row.name === one.name &&
        row.total === one.total &&
        row.score === one.score &&
        row.known === one.known &&
        row.documents >= one.documents &&
        [...one.points].every(
          ([name, value]) => row.points.get(name) === value,
        );
      return when(!same, `Cafe ${one.id} differs from the trial table`);
    }),
    ...when(negative.length < 3, `${negative.length} with negative points`),
    ...when(disagree.length === 0, "No example where sources disagree"),
    ...[Math.min(...scores), Math.max(...scores)].flatMap((end) =>
      when(
        !scored.some(({ score }) => score === end),
        `No example scores ${end}`,
      ),
    ),
    ...when(below.length !== 1, `${below.length} cafes below the floor, not 1`),
    ...below.flatMap(({ id, known, documents }) => [
      ...when(
        rows.some((row) => row.id === id),
        `Cafe ${id} below the floor has a score`,
      ),
      ...when(
        Math.max(0, proposed.known - known) +
          Math.max(0, proposed.documents - documents) !==
          1,
        `Cafe ${id} is not just below the floor`,
      ),
    ]),
  ];
});

/** Criterion 9: the questions. */
export const questionProblems = check((markdown) => {
  const [text = ""] = section(markdown, "Questions for the owner").split(
    /^#+\s/m,
  );
  const asked = text
    .split(/^\s*(?:[-*]|\d+\.)\s+/m)
    .slice(1)
    .map(flat)
    .filter((item) => item.includes("?"));
  const about: ReadonlyArray<readonly [string, RegExp]> = [
    ["the heuristic", /heuristic|weights?\b/i],
    ["the floor", /floor/i],
    ["what the score means", /\bmeans?\b/i],
  ];
  return [
    ...when(asked.length < 3, `${asked.length} questions, not 3 or more`),
    ...about.flatMap(([name, pattern]) =>
      when(!asked.some((item) => pattern.test(item)), `No question on ${name}`),
    ),
  ];
});

/** Criterion 9: nothing is answered on the owner's behalf. */
export const waitingProblems = check((markdown) => [
  ...when(
    flat(section(markdown, ANSWER)) !== "Status: waiting for the owner",
    `"${ANSWER}" holds more or less than "Status: waiting for the owner"`,
  ),
  ...when(
    /\bowner (?:has |have )?(?:already )?(?:approved|accepted|agreed|confirmed|signed off)|approved by the owner/i.test(
      flat(shown(markdown)),
    ),
    "Claims that the owner approved something",
  ),
]);
