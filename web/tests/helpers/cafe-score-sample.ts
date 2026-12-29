// Task 357: a small document in the format of web/docs/cafe-score.md, to try
// the checks on. The facts are 16 of the real cafes (read-only select on
// `cafes`, `cafe_mentions` and `documents`, 2026-12-29: ids, public cafe names
// and stored values only), with the odd ones: two cafes with one name, an
// accent, "&", a hyphen, two facts on laptops in one mention, three documents
// that disagree, a cafe with only bad news. The weights are the planner's
// starting point. This is not the proposal: it has 16 cafes, and its floor
// counts are those of the sample.

/** Id, name, documents that mention it, then mention:document:fact:value. */
const CAFES: ReadonlyArray<readonly [number, string, number, string]> = [
  [
    184,
    "BLACK BRICK",
    3,
    "400:194:wifi:unreliable 2956:490:laptop_friendly:limited",
  ],
  [
    417,
    "CAPITAL ONE CAFE",
    3,
    "587:209:laptop_friendly:yes 587:209:outlets:many 587:209:wifi:available 611:210:laptop_friendly:yes 611:210:outlets:many 697:222:laptop_friendly:yes 697:222:outlets:many 697:222:seating:ample 697:222:wifi:good",
  ],
  [
    739,
    "FELIX ROASTING CO.",
    3,
    "490:202:outlets:none 490:202:wifi:available 508:203:outlets:few 508:203:wifi:available",
  ],
  [
    1055,
    "KOS KAFFE",
    4,
    "2068:409:laptop_friendly:limited 2945:488:laptop_friendly:limited 2945:488:wifi:available",
  ],
  [
    971,
    "IRVING FARM",
    2,
    "392:193:laptop_friendly:yes 392:193:seating:ample 1894:359:outlets:many 1894:359:seating:ample 1894:359:wifi:none",
  ],
  [
    4007,
    "Pause Cafe",
    3,
    "515:203:laptop_friendly:yes 515:203:outlets:many 515:203:wifi:good 1814:346:outlets:few 1814:346:seating:ample 1814:346:wifi:available 1845:352:laptop_friendly:yes 1845:352:outlets:few 1845:352:seating:ample 1845:352:wifi:available",
  ],
  [
    1599,
    "SEY COFFEE",
    7,
    "631:211:laptop_friendly:limited 631:211:laptop_policy:time_limit 2948:488:laptop_friendly:yes 2948:488:outlets:some 2948:488:wifi:available 2984:490:laptop_friendly:yes 2984:490:outlets:some 2984:490:wifi:available 3016:492:outlets:some 3016:492:wifi:good 3047:494:outlets:some 3047:494:wifi:available",
  ],
  [
    2652,
    "Devoción",
    4,
    "2942:488:laptop_friendly:yes 2942:488:wifi:weekdays_only 3010:492:outlets:many 3010:492:wifi:good 3041:494:laptop_friendly:yes 3041:494:outlets:many 3041:494:wifi:good",
  ],
  [
    497,
    "COFFEE & CHISME",
    2,
    "2066:409:outlets:some 2398:450:laptop_friendly:yes",
  ],
  [
    2003,
    "THE CHIPPED CUP",
    3,
    "519:203:laptop_friendly:yes 519:203:outlets:some 519:203:wifi:good 785:283:laptop_friendly:yes 785:283:seating:ample 785:283:wifi:unreliable 804:299:laptop_friendly:yes 804:299:noise:quiet 804:299:outlets:some 804:299:wifi:unreliable",
  ],
  // Not among the worked examples:
  [
    608,
    "DEVOCION",
    3,
    "489:202:laptop_friendly:yes 489:202:wifi:available 507:203:laptop_friendly:yes 698:223:laptop_friendly:yes 698:223:seating:limited 698:223:wifi:available",
  ],
  [611, "DEVOCION", 2, "2919:486:laptop_friendly:yes 2919:486:outlets:many"],
  [
    1201,
    "MADAME BONTE",
    6,
    "58:19:laptop_friendly:limited 75:25:laptop_friendly:yes 699:224:noise:quiet",
  ],
  [
    1351,
    "NGATSO CAFE",
    2,
    "544:204:laptop_friendly:yes 544:204:outlets:few 544:204:wifi:good",
  ],
  [
    3016,
    "Cafe-Flor",
    3,
    "67:22:wifi:available 505:203:outlets:many 505:203:wifi:available 1980:459:laptop_friendly:yes 1980:459:noise:moderate 1980:459:outlets:many 1980:459:wifi:available",
  ],
  [1987, "THAYER", 3, "773:275:wifi:available 1150:348:seating:limited"],
];

/** Subject, weight, then fact:value:reading. */
const WEIGHTS: ReadonlyArray<readonly [string, number, string]> = [
  [
    "Laptops",
    1.5,
    "laptop_friendly:yes:1 laptop_friendly:true:1 laptop_friendly:limited:-0.25 laptop_friendly:no:-1 laptop_friendly:false:-1 laptop_policy:allowed:1 laptop_policy:weekends_no_laptops:-0.25 laptop_policy:time_limit:-0.25 laptop_policy:no_laptops:-1",
  ],
  [
    "Wi-Fi",
    1,
    "wifi:good:1 wifi:available:0.5 wifi:weekdays_only:0 wifi:unreliable:-0.5 wifi:none:-1",
  ],
  [
    "Outlets",
    1,
    "outlets:many:1 outlets:some:0.5 outlets:few:-0.5 outlets:none:-1",
  ],
  [
    "Seating",
    0.75,
    "seating:ample:1 seating:limited:-0.5 seating:very_limited:-1",
  ],
  ["Noise", 0.75, "noise:quiet:1 noise:moderate:0 noise:loud:-1"],
];

const split = (text: string): string[][] =>
  text.split(" ").map((one) => one.split(":"));
const row = (...cells: Array<string | number>): string =>
  `| ${cells.join(" | ")} |`;
const head = (...cells: string[]): string =>
  `${row(...cells)}\n${row(...cells.map(() => "---"))}`;
const average = (all: number[]): number =>
  all.reduce((sum, one) => sum + one, 0) / all.length;
/** To hundredths, a half away from zero. */
const cents = (value: number): number =>
  Math.sign(value) * Math.round(Math.abs(value) * 100 + 1e-6);

const READINGS = new Map(
  WEIGHTS.flatMap(([subject, weight, list]) =>
    split(list).map(([fact, value, reading]) => [
      `${fact}:${value}`,
      { subject, weight, reading: Number(reading) },
    ]),
  ),
);

const scored = CAFES.map(([id, name, documents, list]) => {
  const evidence = split(list).map(([mention, document, fact, value]) => ({
    ...{ mention, document, fact, value },
    ...READINGS.get(`${fact}:${value}`)!,
  }));
  const parts = WEIGHTS.map(([subject, weight]) => {
    const voices = Map.groupBy(
      evidence.filter((one) => one.subject === subject),
      ({ document }) => document,
    );
    const reading = average(
      [...voices.values()].map((all) => average(all.map((r) => r.reading))),
    );
    const points =
      voices.size === 0
        ? null
        : cents(reading * weight * (voices.size > 1 ? 1 : 0.6));
    return { subject, documents: voices.size, points };
  });
  const total = parts.reduce((sum, { points }) => sum + (points ?? 0), 500);
  return {
    ...{ id, name, documents, evidence, parts, total },
    score: Math.floor((total + 50) / 100),
    known: parts.filter(({ points }) => points !== null).length,
  };
});

const cell = (points: number | null): string =>
  points === null ? "unknown" : (points / 100).toFixed(2);

export function sampleDocument(): string {
  const scores = [...new Set(scored.map(({ score }) => score))].sort(
    (a, b) => a - b,
  );
  const names = WEIGHTS.map(([subject]) => subject);
  return `# Cafe score

## 1. What the number means

The score says how good a place to work a cafe is.

- **1**: the reports say you cannot work here.
- **5**: nothing we know makes it better or worse than most
  for working.
- **10**: every fact we look for is confirmed and good.

## 2. Inputs and weights

${head("Subject", "Fact", "Stored value", "Reading", "Weight", "Points")}
${WEIGHTS.flatMap(([subject, weight, list]) =>
  split(list).map(([fact, value, reading]) =>
    row(
      ...[subject, `\`${fact}\``, `\`${value}\``, reading!, weight],
      cents(Number(reading) * weight) / 100,
    ),
  ),
).join("\n")}

${head("Input", "In or out", "Why")}
| Sentiment | out | Nearly every report is positive, so it separates nothing. |
| Food quality | out | We do not store how good the food is. |
| Recency | out | Too few of the reports have a date. |
| Health grade | out | It says nothing about working there. |
| \`cafes.work_friendly\` | out | There is no mention behind it to show. |

## 3. How the points add up

Several mentions from one document are one voice. When sources disagree, their
readings are averaged. The total is rounded to a whole number.

${head("Setting", "Value")}
| Start | 5 |
| Backed by 1 document | 0.6 |
| Backed by 2 or more documents | 1 |
| A total ending in .5 rounds | up |
| Lowest score | 1 |
| Highest score | 10 |

## 4. Unknown facts

An unknown fact adds 0 points and is listed as unknown. So a cafe with few known
facts stays near the middle and cannot reach 10.

## 5. Evidence floor

${head("Option", "Known facts", "Documents", "Which documents count", "Cafes")}
| A | 2 | 2 | Any that mention the cafe | ${scored.length} |
| B | 2 | 2 | Only those that each back a scored fact | 14 |
| C | 2 | 2 | Only those from different accounts | 13 |

**Proposed floor: option A (${scored.length} cafes)**

## 6. Trial scores

Data read on 2026-12-29.

${head("Id", "Cafe", "Documents", "Known facts", ...names, "Total", "Score")}
${scored
  .map((cafe) =>
    row(
      ...[cafe.id, cafe.name, cafe.documents, cafe.known],
      ...cafe.parts.map(({ points }) => cell(points)),
      ...[cell(cafe.total), cafe.score],
    ),
  )
  .join("\n")}

${head("Score", "Cafes")}
${scores
  .map((score) =>
    row(score, scored.filter((cafe) => cafe.score === score).length),
  )
  .join("\n")}

## 7. Worked examples

${scored
  .slice(0, 10)
  .map(
    (
      cafe,
      n,
    ) => `### Example ${n + 1}: ${cafe.name} (cafe ${cafe.id}), score ${cafe.score}

${head("Subject", "Mention", "Document", "Fact", "Stored value", "Reading")}
${cafe.evidence
  .map((one) =>
    row(
      ...[one.subject, one.mention!, one.document!, `\`${one.fact}\``],
      ...[`\`${one.value}\``, one.reading],
    ),
  )
  .join("\n")}

${head("Part", "Documents", "Points")}
| Start | | 5.00 |
${cafe.parts.map((part) => row(part.subject, part.documents, cell(part.points))).join("\n")}
| Total | | ${cell(cafe.total)} |
| Score | | ${cafe.score} |
`,
  )
  .join("\n")}
### Below the floor: ABRACO (cafe 41), no score

${head("Known facts", "Documents")}
| 1 | 2 |

## 8. Questions for the owner

1. Is "how good a place to work" what the score should mean?
2. Are the weights right?
3. Is option A the right floor?

### Owner's answer

Status: waiting for the owner
`;
}
